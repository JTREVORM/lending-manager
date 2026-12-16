#!/usr/bin/env bash
set -euo pipefail

# The two sides of the release being run: 276 before, 279 after.
#
# Read from production itself on 16 December 2026, not from a preflight
# report: `select count(*) from supabase_migrations.schema_migrations`
# answered 276, latest `20261214000100`. An earlier revision of this file
# said 275/4 on the strength of the 14 December preflight, which was taken
# before `20261214000100_a_withdrawn_record_is_not_the_live_one` was applied.
# It has since been applied, so this release carries three migrations and
# not four: 20261215000100, 20261215000200, 20261215000300.
case "${MEMBERSHIP_RELEASE_PHASE:-}" in
  before) expected=276 ;;
  after) expected=279 ;;
  *) echo 'Choose the before or after membership release check.'; exit 1 ;;
esac
case "${DB_URL:-}" in
  postgresql://postgres.lbmgfummtfqivjrjdcbx:*@*.pooler.supabase.com:5432/postgres*) ;;
  *) echo 'Refusing a connection outside the production session pooler.'; exit 1 ;;
esac

tmp=$(mktemp -d)
cleanup() {
  if [ -f "$tmp/pg/postmaster.pid" ]; then
    pg_ctl -D "$tmp/pg" -m fast -w stop >/dev/null
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
live() {
  PGOPTIONS='-c default_transaction_read_only=on' psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 "$@"
}

live -c 'select version from supabase_migrations.schema_migrations order by version' > "$tmp/live-versions"
disk=(supabase/migrations/*.sql)
test "${#disk[@]}" -eq 279
printf '%s\n' "${disk[@]}" | sed 's|.*/||; s|_.*||' > "$tmp/repo-versions"
head -n "$expected" "$tmp/repo-versions" > "$tmp/expected-versions"
diff -u "$tmp/expected-versions" "$tmp/live-versions"
if [ "$expected" -eq 276 ]; then
  printf '%s\n' 20261215000100 20261215000200 20261215000300 \
    > "$tmp/expected-pending"
  tail -n 3 "$tmp/repo-versions" | diff -u "$tmp/expected-pending" -
fi
echo "Production migration history matches the expected $expected versions."

initdb -D "$tmp/pg" -U lending --auth-local=trust --encoding=UTF8 --locale=C >/dev/null
pg_ctl -D "$tmp/pg" -l "$tmp/local.log" -o "-k '$tmp' -c listen_addresses=''" -w start >/dev/null
local_db() { psql -h "$tmp" -U lending -d postgres -X -qAt -v ON_ERROR_STOP=1 "$@"; }
{
  local_db -f tests/helpers/supabase-shim.sql
  for sql in "${disk[@]:0:expected}"; do
    local_db -f "$sql"
  done
} > "$tmp/local-migrations.log" 2>&1 || { tail -25 "$tmp/local-migrations.log"; exit 1; }

local_db -f scripts/membership-production-schema.sql > "$tmp/expected-schema"
live -f scripts/membership-production-schema.sql > "$tmp/live-schema"
if ! diff -u "$tmp/expected-schema" "$tmp/live-schema"; then
  diff -u <(grep -v '^functions|' "$tmp/expected-schema") \
    <(grep -v '^functions|' "$tmp/live-schema")
  local_db -v function_details=on -f scripts/membership-production-schema.sql > "$tmp/expected-functions"
  live -v function_details=on -f scripts/membership-production-schema.sql > "$tmp/live-functions"
  # The only observed difference was formatting in this existing function.
  # Pin both definitions and require the rest of the catalogue to match exactly.
  signature='provision_client_portal_account|p_client_id uuid, p_phone text, p_full_name text, p_email text|'
  grep -Fx "${signature}85416d2ff364196c86f23a0e56dab6ad" "$tmp/expected-functions"
  grep -Fx "${signature}1132e70da0f3665685622ad036bc5802" "$tmp/live-functions"
  diff -u <(grep -vF "$signature" "$tmp/expected-functions") \
    <(grep -vF "$signature" "$tmp/live-functions")

  provision="select json_build_object(
    'body', p.prosrc,
    'header', split_part(pg_get_functiondef(p.oid), 'AS ' || chr(36) || 'function' || chr(36), 1),
    'anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
    'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    from pg_proc p where p.oid = 'public.provision_client_portal_account(uuid,text,text,text)'::regprocedure"
  local_db -c "$provision" > "$tmp/expected-provisioning"
  live -c "$provision" > "$tmp/live-provisioning"
  python3 - "$tmp/expected-provisioning" "$tmp/live-provisioning" <<'PY'
import json
from pathlib import Path
import re
import sys

expected, live = [json.loads(Path(path).read_text()) for path in sys.argv[1:]]
pattern = re.compile(r"(--[^\r\n]*|\s+)|('(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"|[A-Za-z0-9_]+|::|:=|[+*/<>=~!@#%^&|`?\-]+|.)")
def tokens(body):
    return [match[2] for match in pattern.finditer(body) if not match[1]]

expected['body'] = tokens(expected['body'])
live['body'] = tokens(live['body'])
if expected != live or live['anon'] or not live['authenticated']:
    sys.exit('Portal provisioning has different code, function attributes or operator grants.')
print('Portal provisioning matches in SQL tokens, function attributes and operator grants.')
PY
fi
echo 'All seven application schema categories match, accounting for verified source formatting.'

if [ "$MEMBERSHIP_RELEASE_PHASE" = after ]; then
  live -c "select count(*) = 2 and bool_and(
    p.prosecdef and not has_function_privilege('anon', p.oid, 'EXECUTE')
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    and pg_get_functiondef(p.oid) like '%public.user_can_see_branch%')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('enrol_member', 'record_membership_fee')" | grep -qx t
  live -c "select not public from storage.buckets where id = 'client-documents'" | grep -qx t
  echo 'Both membership RPCs deny anonymous execution and enforce branch scope. Client documents are private.'
fi

live -c "select count(*) from (
  select membership_id from public.membership_fee_receipts where status = 'posted'
  group by membership_id having count(*) > 1
) duplicate_fees" | grep -qx 0
live -c "select count(*) from public.membership_fee_receipts r
  left join public.journal_entries e on e.id = r.journal_entry_id
  where e.id is null or e.source_type <> 'membership_fee' or e.source_id is distinct from r.id
     or e.branch_id is distinct from r.branch_id" | grep -qx 0
echo 'Membership receipts have unique postings and matching journal references.'

result=0
PGOPTIONS='-c default_transaction_read_only=on' DATABASE_URL="$DB_URL" \
  node scripts/certify-financial-reconciliation.mjs --json "$tmp/reconciliation.json" \
  > "$tmp/reconciliation.log" 2>&1 || result=$?
if [ ! -s "$tmp/reconciliation.json" ]; then
  printf '%s\n' 'Financial reconciliation could not complete.'
  exit 1
fi
jq -c '.totals' "$tmp/reconciliation.json"
if [ "$result" -ne 0 ]; then
  jq -r '[.checks[] | select(.status == "FAIL") | .group] | unique[] | "Failing reconciliation group: \(.)"' \
    "$tmp/reconciliation.json"
fi
test "$result" -eq 0
