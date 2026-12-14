#!/usr/bin/env bash
# ===========================================================================
# The end-to-end stack.
#
# ## Why this exists rather than `supabase start`
#
# Supabase's local stack needs Docker, which this project's development and CI
# sandboxes do not have. Without a way to *run* the application, Phases 1–8
# shipped 2,584 tests and three defects that every one of them missed: every
# authenticated page rendered an error boundary, `/users` returned a 500, and
# no payment could be recorded at all. Each was found in the first ten minutes
# of actually opening the application in a browser.
#
# So this assembles the same thing out of real parts:
#
#   PostgreSQL   real, with every migration applied from zero
#   PostgREST    the real binary — the same server Supabase runs
#   auth shim    the one substitution: a minimal GoTrue-compatible service
#   Next.js      the production build, not the dev server
#
# Only the auth service is replaced, and only because GoTrue is distributed as
# a container. Everything the application's own code touches — Row Level
# Security, the SECURITY DEFINER functions, PostgREST's embedding rules, the
# JWT claims — is the real thing. That matters: the `/users` defect was a
# PostgREST relationship ambiguity, which no amount of talking to PostgreSQL
# directly would have found.
#
# ## Usage
#
#   tests/e2e/harness/stack.sh up     start everything and seed
#
#   E2E_STORAGE=1 tests/e2e/harness/stack.sh up
#                                     ...and a real Supabase Storage service,
#                                     so document upload can be driven through
#                                     a browser. See storage.sh.
#
#   E2E_OPENING_BUSINESS=1 tests/e2e/harness/stack.sh up
#                                     every migration, then nothing but the
#                                     first Owner — no seed and no book, so a
#                                     browser can walk an opening business.
#   tests/e2e/harness/stack.sh down   stop everything
#   tests/e2e/harness/stack.sh env    print the environment for a client
# ===========================================================================
set -euo pipefail

HARNESS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${HARNESS_DIR}/../../.." && pwd)"
RUN_DIR="${E2E_RUN_DIR:-${PROJECT_ROOT}/.e2e}"

PG_PORT="${E2E_PG_PORT:-5433}"
PG_USER="${E2E_PG_USER:-lending}"
PG_DB="${E2E_PG_DB:-lending_e2e}"
POSTGREST_PORT="${E2E_POSTGREST_PORT:-3001}"
SHIM_PORT="${E2E_SHIM_PORT:-8443}"
APP_PORT="${E2E_APP_PORT:-3000}"
# Polytos: when 1, a real Supabase Storage service is brought up alongside
# everything else and `/storage/v1` is proxied to it. Off by default, so the
# existing stack, both CI gates and every suite behave exactly as before.
STORAGE="${E2E_STORAGE:-0}"
STORAGE_PORT="${E2E_STORAGE_PORT:-5000}"

# Polytos: when 1, the stack is brought up as a business opening for the first
# time — every migration applied, and then nothing but the one bootstrap a
# real installation gets. No seed, no book, no staff but the first Owner.
#
# Phase 8 §16.4 recorded that the empty-installation path was verified at the
# database layer and not in a browser, and said why: "the harness seeds a
# working book before the application starts, so no browser session exists
# against a database with no company in it". This is that missing stack.
OPENING="${E2E_OPENING_BUSINESS:-0}"
OPENING_OWNER_NAME="${E2E_OPENING_OWNER_NAME:-Nakabugo Christine Ssali}"
OPENING_OWNER_PHONE="${E2E_OPENING_OWNER_PHONE:-0772400401}"

# The harness's own credentials. Synthetic, local-only, and never a secret:
# the database listens on loopback, the shim signs with a key generated into
# .e2e, and nothing here reaches a hosted project. They are named rather than
# random so a failed run can be inspected afterwards.
PG_PASSWORD="e2e-harness-only"
POSTGREST_ROLE_PASSWORD="e2e-harness-only"

# The API keys the application presents to the shim. One definition, exported
# to both sides: the shim reads them from the environment and `print_env`
# hands the same values to Next.js. They were once written out twice, and the
# two copies disagreed — see the note in shim.mjs.
PUBLISHABLE_KEY="sb_publishable_harness_only_key"
SECRET_KEY="sb_secret_harness_only_key"

mkdir -p "${RUN_DIR}"

# ---------------------------------------------------------------------------
# What this stack was actually brought up against
#
# `up` honours E2E_PG_DB, E2E_STORAGE and E2E_OPENING_BUSINESS, and the three
# isolated projects each need their own. `env` used to re-resolve them from
# its own environment, so a caller who ran
#
#     E2E_PG_DB=lending_int_e2e stack.sh up
#     eval "$(stack.sh env)"            # <- no E2E_PG_DB in scope
#
# got an environment naming `lending_e2e` while the application and PostgREST
# were serving `lending_int_e2e`. Nothing failed loudly. The specs' own
# `queryHarness` wrote to one database and the pages they then read were
# served from another, so every assertion about something the test had just
# created failed — on a screen that was working perfectly — and the failures
# read exactly like product defects. Preliminary integration lost twelve tests
# to this before the cause was found.
#
# So `up` records what it chose and `env` reads it back. The variable still
# wins if it is set, which keeps `E2E_PG_DB=… stack.sh env` working for anyone
# who passes it deliberately; the recorded value is the fallback, and the
# hard-coded default is the last resort.
# ---------------------------------------------------------------------------
STATE_FILE="${RUN_DIR}/stack-state.env"

# Only `env` reads it back. `up` must start from what its own caller asked
# for, or a stale file from the last run would quietly redirect a plain
# `stack.sh up` to somebody else's database — the same class of defect in the
# other direction.
if [[ "${1:-up}" == "env" && -f "${STATE_FILE}" ]]; then
  # shellcheck disable=SC1090
  . "${STATE_FILE}"
  PG_DB="${E2E_PG_DB:-${STATE_PG_DB:-${PG_DB}}}"
  PG_PORT="${E2E_PG_PORT:-${STATE_PG_PORT:-${PG_PORT}}}"
  PG_USER="${E2E_PG_USER:-${STATE_PG_USER:-${PG_USER}}}"
  STORAGE="${E2E_STORAGE:-${STATE_STORAGE:-${STORAGE}}}"
  STORAGE_PORT="${E2E_STORAGE_PORT:-${STATE_STORAGE_PORT:-${STORAGE_PORT}}}"
  OPENING="${E2E_OPENING_BUSINESS:-${STATE_OPENING:-${OPENING}}}"
fi

write_state() {
  cat > "${STATE_FILE}" <<STATE
# Written by stack.sh up. Read by stack.sh env and stack.sh down, so that a
# stack brought up against a database other than the default is reported
# correctly to a client that was not told its name. Do not edit by hand.
STATE_PG_DB="${PG_DB}"
STATE_PG_PORT="${PG_PORT}"
STATE_PG_USER="${PG_USER}"
STATE_STORAGE="${STORAGE}"
STATE_STORAGE_PORT="${STORAGE_PORT}"
STATE_OPENING="${OPENING}"
STATE
}

log() { printf '  %s\n' "$*"; }

# Kill the processes matching a pattern whose working directory is this
# checkout. Scoped deliberately: a bare `pkill -f next-server` on a shared
# machine would take down somebody else's work.
kill_ours() {
  local pattern="$1" pid cwd
  for pid in $(pgrep -f "${pattern}" 2>/dev/null || true); do
    cwd="$(readlink "/proc/${pid}/cwd" 2>/dev/null || true)"
    if [[ "${cwd}" == "${PROJECT_ROOT}" ]]; then
      kill "${pid}" 2>/dev/null || true
    fi
  done
}

# ---------------------------------------------------------------------------
# PostgREST
# ---------------------------------------------------------------------------
postgrest_binary() {
  if [[ -n "${E2E_POSTGREST:-}" ]]; then
    echo "${E2E_POSTGREST}"
  elif command -v postgrest >/dev/null 2>&1; then
    command -v postgrest
  elif [[ -x "${RUN_DIR}/postgrest" ]]; then
    echo "${RUN_DIR}/postgrest"
  else
    echo ""
  fi
}

# ---------------------------------------------------------------------------
# up
# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# Wait for a service, and fail if it never arrives.
#
# The loops this replaces were written as `if <probe>; then break; fi` with
# nothing after the loop, so thirty failed attempts fell through to the next
# step as though they had succeeded. A stack with no auth shim therefore
# reported itself up: `/login` rendered, sign-in could not work, and the
# browser suite failed in `auth.setup.ts` with four twenty-second timeouts and
# 519 specs "did not run" — with nothing anywhere saying the shim was missing.
# That is exactly what CI had been doing.
#
# On failure this prints the service's own log, which is where the reason is.
# The harness credentials in it are synthetic, local-only literals that are
# already committed to this repository.
await_service() {
  local label="$1" logfile="$2"
  shift 2

  local attempt
  for attempt in $(seq 1 30); do
    if "$@" 2>/dev/null; then return 0; fi
    sleep 1
  done

  echo "error: ${label} did not come up on time." >&2
  if [[ -f "${logfile}" ]]; then
    echo "--- ${logfile} (last 20 lines) ---" >&2
    tail -20 "${logfile}" >&2
  else
    echo "       (${logfile} does not exist — it never started)" >&2
  fi
  exit 1
}

start() {
  local pgrst
  pgrst="$(postgrest_binary)"

  # Refuse to start over a stack that is already up: a stale server would
  # answer the readiness probe below and the new build would never be tested.
  if curl -sf -o /dev/null --max-time 2 "http://127.0.0.1:${APP_PORT}/login"; then
    echo "error: something is already serving port ${APP_PORT}." >&2
    echo "       Run '$0 down' first." >&2
    exit 1
  fi

  if [[ -z "${pgrst}" ]]; then
    echo "error: no postgrest binary found." >&2
    echo "       Set E2E_POSTGREST, put one on PATH, or drop one in ${RUN_DIR}." >&2
    exit 1
  fi

  log "database"
  if [[ -n "${E2E_REAL_AUTH_BINARY:-}" ]]; then
    node "${HARNESS_DIR}/real-auth-bootstrap.mjs"
  elif [[ "${STORAGE}" == "1" ]]; then
    # The real storage schema has to exist before this project's migrations
    # run — 20261001000700 inserts into `storage.buckets` and three later
    # migrations create policies on `storage.objects`. `storage.sh prepare`
    # creates the database and lets the real service install its own schema
    # into it; the migrations then go on top, which is the order a hosted
    # project is already in. `storage.sh` explains what happens if they are
    # applied the other way round.
    #
    # The cluster has to be up before the database can be created, and
    # `pg-local.sh start` is idempotent.
    PGLOCAL_PORT="${PG_PORT}" PGLOCAL_DB="${PG_DB}" \
      "${PROJECT_ROOT}/scripts/pg-local.sh" init >/dev/null
    PGLOCAL_PORT="${PG_PORT}" PGLOCAL_DB="${PG_DB}" \
      "${PROJECT_ROOT}/scripts/pg-local.sh" start >/dev/null
    E2E_PG_PORT="${PG_PORT}" E2E_PG_USER="${PG_USER}" E2E_PG_DB="${PG_DB}" \
    E2E_RUN_DIR="${RUN_DIR}" E2E_STORAGE_PORT="${STORAGE_PORT}" \
      "${HARNESS_DIR}/storage.sh" prepare
    PGLOCAL_KEEP_DATABASE=1 PGLOCAL_PORT="${PG_PORT}" PGLOCAL_DB="${PG_DB}" \
      "${PROJECT_ROOT}/scripts/pg-local.sh" migrate >/dev/null
  else
  PGLOCAL_PORT="${PG_PORT}" PGLOCAL_DB="${PG_DB}" "${PROJECT_ROOT}/scripts/pg-local.sh" setup >/dev/null 2>&1 ||
    PGLOCAL_PORT="${PG_PORT}" PGLOCAL_DB="${PG_DB}" "${PROJECT_ROOT}/scripts/pg-local.sh" migrate >/dev/null
  fi

  log "auth shim schema"
  psql "postgresql://${PG_USER}@127.0.0.1:${PG_PORT}/${PG_DB}" \
    -v ON_ERROR_STOP=1 -q -f "${HARNESS_DIR}/harness.sql" \
    -v password="'${POSTGREST_ROLE_PASSWORD}'" >/dev/null

  if [[ "${STORAGE}" == "1" && -z "${E2E_REAL_AUTH_BINARY:-}" ]]; then
    # The clean cluster only has the authenticator after harness.sql runs.
    E2E_PG_PORT="${PG_PORT}" E2E_PG_USER="${PG_USER}" E2E_PG_DB="${PG_DB}" \
      E2E_RUN_DIR="${RUN_DIR}" E2E_STORAGE_PORT="${STORAGE_PORT}" \
      "${HARNESS_DIR}/storage.sh" grants
  fi

  log "tls certificate"
  if [[ ! -f "${RUN_DIR}/cert.pem" ]]; then
    openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
      -keyout "${RUN_DIR}/key.pem" -out "${RUN_DIR}/cert.pem" \
      -subj "/CN=127.0.0.1" -addext "subjectAltName=IP:127.0.0.1,DNS:localhost" \
      > "${RUN_DIR}/openssl.log" 2>&1 ||
      { echo "error: could not generate the harness certificate." >&2
        tail -5 "${RUN_DIR}/openssl.log" >&2; exit 1; }
  fi

  log "postgrest"
  sed -e "s|@DB_URI@|postgres://authenticator:${POSTGREST_ROLE_PASSWORD}@127.0.0.1:${PG_PORT}/${PG_DB}|" \
      -e "s|@PORT@|${POSTGREST_PORT}|" \
      "${HARNESS_DIR}/postgrest.conf" > "${RUN_DIR}/postgrest.conf"
  setsid "${pgrst}" "${RUN_DIR}/postgrest.conf" </dev/null > "${RUN_DIR}/postgrest.log" 2>&1 &
  echo $! > "${RUN_DIR}/postgrest.pid"

  # PostgREST builds its schema cache once at boot and reloads it on a
  # `pgrst` NOTIFY — which is how a hosted project picks up a migration. A
  # stale cache answers PGRST202 ("could not find the function") for a
  # function that plainly exists, so the notify is sent explicitly rather
  # than relied upon.
  await_service "postgrest" "${RUN_DIR}/postgrest.log" \
    curl -sf -o /dev/null "http://127.0.0.1:${POSTGREST_PORT}/"
  psql "postgresql://${PG_USER}@127.0.0.1:${PG_PORT}/${PG_DB}" \
    -q -c "notify pgrst, 'reload schema';" >/dev/null

  # Empty unless storage mode is on, in which case the shim proxies
  # `/storage/v1` to it. Empty means the shim answers 503 there with the
  # reason, which a suite can tell apart from a refusal.
  #
  # It is passed below even when empty, so the shim must read it with `||`
  # rather than `??`. It did not, once, and an ordinary stack's first signed
  # URL killed the shim rather than being refused. Both halves are now
  # written to tolerate the other; do not tighten either back.
  local storage_url=""
  if [[ "${STORAGE}" == "1" ]]; then
    storage_url="http://127.0.0.1:${STORAGE_PORT}"
  fi

  log "auth shim"
  if [[ -n "${E2E_REAL_AUTH_BINARY:-}" ]]; then
    setsid node "${HARNESS_DIR}/real-auth-serve.mjs" </dev/null > "${RUN_DIR}/real-auth.log" 2>&1 &
    echo $! > "${RUN_DIR}/real-auth.pid"
    await_service "real Auth" "${RUN_DIR}/real-auth.log" curl -sf -o /dev/null http://127.0.0.1:9999/health
    export E2E_REAL_AUTH_URL="http://127.0.0.1:9999"
  fi
  E2E_RUN_DIR="${RUN_DIR}" \
  E2E_PG_PORT="${PG_PORT}" E2E_PG_DB="${PG_DB}" E2E_PG_USER="${PG_USER}" \
  E2E_POSTGREST_PORT="${POSTGREST_PORT}" E2E_SHIM_PORT="${SHIM_PORT}" \
  E2E_PUBLISHABLE_KEY="${PUBLISHABLE_KEY}" E2E_SECRET_KEY="${SECRET_KEY}" \
  E2E_STORAGE_URL="${storage_url}" \
    setsid node "${HARNESS_DIR}/shim.mjs" </dev/null > "${RUN_DIR}/shim.log" 2>&1 &
  echo $! > "${RUN_DIR}/shim.pid"

  await_service "the auth shim" "${RUN_DIR}/shim.log" \
    curl -skf -o /dev/null "https://127.0.0.1:${SHIM_PORT}/auth/v1/health"

  if [[ "${OPENING}" == "1" ]]; then
    # The one thing a real installation is given, by the real script, through
    # the real API: `scripts/bootstrap-owner.ts`. It is the only path in the
    # system that creates authority from nothing, it needs the secret key, it
    # refuses to run twice, and it leaves the account owing a password change.
    # Nothing else is written — no company, no product, no client, no
    # membership terms — because the point of this stack is that the Owner has
    # to configure all of it through the interface.
    log "opening business (bootstrap owner only — no seed)"
    # shellcheck disable=SC1090
    source <(print_env)
    BOOTSTRAP_OWNER_PASSWORD="${HARNESS_PASSWORD:-Screenshot#Demo2026}" \
      npx tsx "${PROJECT_ROOT}/scripts/bootstrap-owner.ts" \
        --name "${OPENING_OWNER_NAME}" \
        --phone "${OPENING_OWNER_PHONE}" > "${RUN_DIR}/bootstrap.log" 2>&1 ||
      { tail -20 "${RUN_DIR}/bootstrap.log" >&2; exit 1; }
  else
  log "seed"
  E2E_DATABASE_URL="postgresql://${PG_USER}@127.0.0.1:${PG_PORT}/${PG_DB}" \
    node "${HARNESS_DIR}/seed.mjs" > "${RUN_DIR}/seed.log" 2>&1 ||
    { tail -20 "${RUN_DIR}/seed.log" >&2; exit 1; }
  fi

  log "application"
  if [[ -n "${E2E_REAL_AUTH_BINARY:-}" ]]; then
    node "${HARNESS_DIR}/real-auth-provision.mjs"
  fi
  # The production build, not the dev server: the dev overlay injects scripts
  # the Content-Security-Policy is not written for, and the thing under test
  # is what ships.
  # shellcheck disable=SC1090
  source <(print_env)
  (cd "${PROJECT_ROOT}" && npx next build > "${RUN_DIR}/build.log" 2>&1) ||
    { tail -20 "${RUN_DIR}/build.log" >&2; exit 1; }

  (cd "${PROJECT_ROOT}" && setsid npx next start -p "${APP_PORT}" </dev/null > "${RUN_DIR}/next.log" 2>&1 &
   echo $! > "${RUN_DIR}/next.pid")

  for _ in $(seq 1 30); do
    if curl -sf -o /dev/null "http://127.0.0.1:${APP_PORT}/login"; then
      # Serving a page is not the same as being able to authenticate, and the
      # browser suite needs the second one. `verify.mjs` checks the two things
      # the probes above cannot: that the shim's certificate is acceptable to
      # Node (the probe uses `-k`, the application does not) and that the
      # sign-in path answers. A stack that fails between those points is
      # exactly what produced four `auth.setup.ts` timeouts and 519 specs
      # "did not run" in CI, with nothing in the output to say why.
      if [[ "${OPENING}" == "1" ]]; then
        # `verify.mjs` checks the sign-in path against the seed manifest, and
        # the opening stack has no manifest and no seeded owner. The
        # equivalent check here is the bootstrapped Owner's own sign-in, which
        # is the first thing the suite does and the only account that exists.
        log "opening business: ${OPENING_OWNER_PHONE} owes a password change"
      else
      log "verifying the sign-in path"
      if ! E2E_POSTGREST_URL="http://127.0.0.1:${POSTGREST_PORT}" \
           node "${HARNESS_DIR}/verify.mjs"; then
        echo "error: the stack is serving but cannot sign anybody in." >&2
        exit 1
      fi
      fi
      write_state
      log "ready on http://127.0.0.1:${APP_PORT} (database ${PG_DB})"
      return 0
    fi
    sleep 1
  done

  echo "error: the application did not come up." >&2
  tail -20 "${RUN_DIR}/next.log" >&2
  exit 1
}

# ---------------------------------------------------------------------------
# down
# ---------------------------------------------------------------------------
stop() {
  for name in next shim postgrest real-auth; do
    if [[ -f "${RUN_DIR}/${name}.pid" ]]; then
      kill "$(cat "${RUN_DIR}/${name}.pid")" 2>/dev/null || true
      rm -f "${RUN_DIR}/${name}.pid"
    fi
  done

  # `npx next start` is a wrapper: the recorded pid is the wrapper's, and
  # killing it leaves `next-server` running. A second `up` then builds,
  # cannot bind, and the readiness probe is answered by the *old* server —
  # so the stack looks healthy while serving the previous build. That is an
  # hour of chasing a bug that was already fixed, so cleanup goes by what is
  # actually running, not by what we remember starting.
  #
  # `lsof -i` does not see these listeners in the project's sandbox, so the
  # ports cannot be used to find them. The working-directory check is what
  # keeps this precise: only processes whose cwd is this checkout are killed,
  # never another project's server on the same machine.
  kill_ours "next-server"
  kill_ours "shim.mjs"
  kill_ours "postgrest"

  # Removed unconditionally rather than only in storage mode: `down` is also
  # how a stack brought up with E2E_STORAGE=1 is cleared by someone who has
  # forgotten they set it, and leaving the container behind would hold the
  # port and the database open.
  if command -v "${E2E_CONTAINER_RUNTIME:-docker}" >/dev/null 2>&1; then
    E2E_RUN_DIR="${RUN_DIR}" "${HARNESS_DIR}/storage.sh" down >/dev/null 2>&1 || true
  fi

  # The stack is gone, so the record of what it was must go too: an `env`
  # after a `down` should describe nothing rather than the last stack.
  rm -f "${STATE_FILE}"
  log "stopped"
}

# ---------------------------------------------------------------------------
# env
# ---------------------------------------------------------------------------
print_env() {
  cat <<ENV
export NEXT_PUBLIC_SUPABASE_URL="https://127.0.0.1:${SHIM_PORT}"
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${PUBLISHABLE_KEY}"
export NEXT_PUBLIC_APP_ENV="test"
export SUPABASE_SECRET_KEY="${SECRET_KEY}"
export NODE_EXTRA_CA_CERTS="${RUN_DIR}/cert.pem"
export NODE_TLS_REJECT_UNAUTHORIZED="1"
export E2E_BASE_URL="http://127.0.0.1:${APP_PORT}"
export E2E_DATABASE_URL="postgresql://${PG_USER}@127.0.0.1:${PG_PORT}/${PG_DB}"
# The three parts of that URL, separately, because assertTestDatabaseUrl
# checks the URL against them rather than trusting it. Without these a
# client defaults to lending_e2e on 5433 as lending, and a stack brought
# up on any other database is refused by the guard that exists to keep a
# destructive suite off anything but a throwaway — correctly, but with a
# message about the URL rather than about what was not told to it.
#
# Polytos Phase 8 is where that bit: the fresh-installation project runs
# against a second throwaway database, and nothing was passing its name on.
export E2E_PG_DB="${PG_DB}"
export E2E_PG_USER="${PG_USER}"
export E2E_PG_PORT="${PG_PORT}"
# Polytos: set only in storage mode. A suite reads it to decide whether this
# stack has an object store at all, rather than guessing from a failed upload.
export E2E_STORAGE="${STORAGE}"
# Polytos: 1 when this stack is an installation opening for the first time.
export E2E_OPENING_BUSINESS="${OPENING}"
export E2E_OPENING_OWNER_PHONE="${OPENING_OWNER_PHONE}"
export E2E_OPENING_OWNER_NAME="${OPENING_OWNER_NAME}"
$(if [[ "${STORAGE}" == "1" ]]; then echo "export E2E_STORAGE_URL=\"http://127.0.0.1:${STORAGE_PORT}\""; fi)
ENV
}

case "${1:-up}" in
  up) start ;;
  down) stop ;;
  env) print_env ;;
  *) echo "usage: $0 {up|down|env}" >&2; exit 2 ;;
esac
