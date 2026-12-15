#!/usr/bin/env bash
# ===========================================================================
# Real Supabase Storage for the end-to-end harness.
#
# ## Why this exists
#
# Phase 4 recorded one limitation it could not close (L-1), and Phase 8
# restated it as the first of its outstanding limitations and as the one that
# gates production acceptance:
#
#   "Supporting-document upload is not verified through a browser against
#    real object storage. The harness has no object store."
#
# That was true of the harness, not of the feature. `stack.sh` assembles a
# real PostgreSQL, the real PostgREST binary and the production Next.js build,
# and substitutes only GoTrue — but it had nothing at all behind
# `/storage/v1`, so `supabase.storage.from(...).upload()` had nowhere to go.
# `tests/helpers/supabase-shim.sql` stands in a *reduced* `storage.objects`
# so the Row Level Security policies can be evaluated by SQL, and that is all
# it is for.
#
# So this adds the real thing: `supabase/storage-api`, the same service a
# hosted Supabase project runs, on its own loopback port, with
#
#   STORAGE_BACKEND=file     the bytes land on a local disk instead of S3
#
# `FILE_SIZE_LIMIT` is the service's own global ceiling and has no default in
# this image: without it the multipart parser is built with `NaN` and every
# upload is refused with "Limit fileSize is not a valid number" — which the
# application reports, correctly but unhelpfully, as "that file could not be
# saved". Fifty megabytes, which is a hosted project's default, so the limit
# that actually binds is each bucket's own `file_size_limit` (10 MiB for
# documents, 2 MiB for company assets) exactly as in production.
#
# Everything else is the real service. It mints its own signed URLs, enforces
# the bucket's `allowed_mime_types` and `file_size_limit`, writes the real
# `storage.objects` row, and — the part that matters — evaluates this
# project's own fifteen RLS policies on that table as the signed-in caller,
# because it connects to the same PostgreSQL and sets `request.jwt.claims`
# and the role exactly as PostgREST does.
#
# Nothing here is a paid service and nothing leaves the machine. The image is
# the public one; the bucket contents are synthetic test documents.
#
# ## Ordering, which is not optional
#
# Migration `20261001000700_storage_buckets` inserts into `storage.buckets`,
# and `20261003000700`, `20261013000500` and `20261022000600` create policies
# on `storage.objects`. In a hosted project those tables already exist,
# maintained by the storage service. So the real schema has to be installed
# *before* this project's migrations run — the reverse order was measured and
# it fails outright:
#
#   Migration failed ... 'add_owner_id_column_deprecate_owner' ...
#   column "owner" of relation "storage.buckets" does not exist
#
# — because the reduced shim table has no `owner` column for the real
# migration to deprecate. Hence `prepare`, which is called by `stack.sh`
# before it migrates, and `grants`, called after.
#
# ## Usage
#
#   storage.sh prepare   create the database and install the real storage schema
#   storage.sh grants    the privileges a hosted project's role install grants
#   storage.sh up        (re)start the service against an existing database
#   storage.sh down      stop and remove the service
#   storage.sh url       print the service's base URL
#   storage.sh available is a container runtime usable here at all?
#
# `stack.sh` calls the first two itself when E2E_STORAGE=1.
# ===========================================================================
set -euo pipefail

HARNESS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${HARNESS_DIR}/../../.." && pwd)"
RUN_DIR="${E2E_RUN_DIR:-${PROJECT_ROOT}/.e2e}"

PG_PORT="${E2E_PG_PORT:-5433}"
PG_USER="${E2E_PG_USER:-lending}"
PG_DB="${E2E_PG_DB:-lending_e2e}"

STORAGE_PORT="${E2E_STORAGE_PORT:-5000}"
STORAGE_IMAGE="${E2E_STORAGE_IMAGE:-supabase/storage-api:v1.28.3}"
CONTAINER="${E2E_STORAGE_CONTAINER:-polytos-e2e-storage}"
FILES_DIR="${E2E_STORAGE_FILES:-${RUN_DIR}/storage-objects}"

# The same throwaway secret `shim.mjs` signs its tokens with. The storage
# service has to verify the very tokens the application presents, so there is
# one value, not two — the shim and PostgREST already learned that lesson.
# Harness-only, loopback-only, and already committed to this repository.
JWT_SECRET="${E2E_JWT_SECRET:-harness-only-jwt-secret-not-a-real-key-32+}"

DOCKER="${E2E_CONTAINER_RUNTIME:-docker}"

log() { printf '  %s\n' "$*"; }

psql_db() {
  psql "postgresql://${PG_USER}@127.0.0.1:${PG_PORT}/${PG_DB}" "$@"
}

# ---------------------------------------------------------------------------
# available
# ---------------------------------------------------------------------------
# Reports, rather than assumes. The browser gate runs where a container
# runtime may or may not be reachable, and a suite that cannot tell the
# difference between "refused" and "not available" is a suite that reports a
# missing daemon as a broken upload.
available() {
  command -v "${DOCKER}" >/dev/null 2>&1 || {
    echo "no ${DOCKER} on PATH"
    return 1
  }
  "${DOCKER}" info >/dev/null 2>&1 || {
    echo "${DOCKER} is installed but its daemon is not reachable"
    return 1
  }
  echo "ok"
}

# ---------------------------------------------------------------------------
# prepare — the database, then the real storage schema, before migrations
# ---------------------------------------------------------------------------
prepare() {
  log "database '${PG_DB}' (dropped and recreated)"
  # The bytes go with the rows. Without this the backend directory outlives
  # the database that referenced it, so a later run counts objects from runs
  # that no longer exist anywhere — which is a misleading number to put in an
  # evidence log.
  rm -rf "${FILES_DIR}"
  psql "postgresql://${PG_USER}@127.0.0.1:${PG_PORT}/postgres" -v ON_ERROR_STOP=1 -q \
    -c "drop database if exists ${PG_DB} with (force)" \
    -c "create database ${PG_DB}" >/dev/null

  # Storage installs its schema before pg-local applies the rest of the test
  # shim. On a fresh cluster the roles its migrations refer to must exist first.
  psql_db -v ON_ERROR_STOP=1 -q <<'SQL'
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;
SQL

  start_service

  # The service installs its schema at boot and only then listens, so a
  # healthy /status means the 44 tenant migrations are in.
  local applied
  applied="$(psql_db -tA -c 'select count(*) from storage.migrations' 2>/dev/null || echo 0)"
  if [[ "${applied}" -lt 40 ]]; then
    echo "error: the real storage schema was not installed (${applied} migrations)." >&2
    "${DOCKER}" logs "${CONTAINER}" 2>&1 | tail -20 >&2
    exit 1
  fi
  log "real storage schema installed (${applied} migrations)"
}

# ---------------------------------------------------------------------------
# grants — what a hosted project's role install would have granted
# ---------------------------------------------------------------------------
# The service's own `0002-storage-schema` migration grants these, but only
# when it is allowed to create the roles as well. Here the roles already
# exist, cluster-wide, before Storage starts — so the service runs
# with DB_INSTALL_ROLES=false and that whole block is skipped, grants
# included. They are reproduced here instead.
#
# Broad table privileges with RLS enabled is exactly what a hosted project
# has: the fifteen policies on `storage.objects` are the control, not the
# GRANT. Without this, `storage.prefixes` — which the service's own insert
# trigger writes — is unreachable and every upload fails on a table the
# application has never heard of.
grants() {
  log "storage grants"
  psql_db -v ON_ERROR_STOP=1 -q <<'SQL'
grant usage on schema storage to anon, authenticated, service_role, authenticator;
grant all privileges on all tables in schema storage
  to anon, authenticated, service_role;
grant all privileges on all sequences in schema storage
  to anon, authenticated, service_role;
grant execute on all functions in schema storage
  to anon, authenticated, service_role;
SQL
}

# ---------------------------------------------------------------------------
# the service
# ---------------------------------------------------------------------------
start_service() {
  mkdir -p "${FILES_DIR}"
  chmod 777 "${FILES_DIR}"

  "${DOCKER}" rm -f "${CONTAINER}" >/dev/null 2>&1 || true

  log "storage service (${STORAGE_IMAGE}) on 127.0.0.1:${STORAGE_PORT}"
  "${DOCKER}" run -d --name "${CONTAINER}" --network host \
    -e "ANON_KEY=anon-harness-only" \
    -e "SERVICE_KEY=service-harness-only" \
    -e "AUTH_JWT_SECRET=${JWT_SECRET}" \
    -e "AUTH_JWT_ALGORITHM=HS256" \
    -e "DATABASE_URL=postgresql://${PG_USER}@127.0.0.1:${PG_PORT}/${PG_DB}" \
    -e "DB_INSTALL_ROLES=false" \
    -e "PGOPTIONS=-c search_path=storage,public" \
    -e "FILE_SIZE_LIMIT=52428800" \
    -e "UPLOAD_FILE_SIZE_LIMIT=52428800" \
    -e "UPLOAD_FILE_SIZE_LIMIT_STANDARD=52428800" \
    -e "STORAGE_BACKEND=file" \
    -e "FILE_STORAGE_BACKEND_PATH=/var/lib/storage" \
    -e "TENANT_ID=polytos-harness" \
    -e "REGION=local" \
    -e "GLOBAL_S3_BUCKET=none" \
    -e "PORT=${STORAGE_PORT}" \
    -v "${FILES_DIR}:/var/lib/storage" \
    "${STORAGE_IMAGE}" >/dev/null

  local attempt
  for attempt in $(seq 1 45); do
    if curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:${STORAGE_PORT}/status"; then
      return 0
    fi
    sleep 1
  done

  echo "error: the storage service did not come up on time." >&2
  "${DOCKER}" logs "${CONTAINER}" 2>&1 | tail -25 >&2
  exit 1
}

stop_service() {
  "${DOCKER}" rm -f "${CONTAINER}" >/dev/null 2>&1 || true
  log "storage service stopped"
}

case "${1:-up}" in
  available) available ;;
  prepare)   prepare ;;
  grants)    grants ;;
  up)        start_service ;;
  down)      stop_service ;;
  url)       echo "http://127.0.0.1:${STORAGE_PORT}" ;;
  *) echo "usage: $0 {prepare|grants|up|down|url|available}" >&2; exit 2 ;;
esac
