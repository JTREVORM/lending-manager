#!/usr/bin/env bash
set -euo pipefail

case "${MEMBERSHIP_RELEASE_PHASE:-}" in
  before) expected=273 ;;
  after) expected=275 ;;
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
test "${#disk[@]}" -eq 275
printf '%s\n' "${disk[@]}" | sed 's|.*/||; s|_.*||' > "$tmp/repo-versions"
head -n "$expected" "$tmp/repo-versions" > "$tmp/expected-versions"
diff -u "$tmp/expected-versions" "$tmp/live-versions"
if [ "$expected" -eq 273 ]; then
  printf '%s\n' 20261213051528 20261213051529 > "$tmp/expected-pending"
  tail -n 2 "$tmp/repo-versions" | diff -u "$tmp/expected-pending" -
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
  local_db -v function_details=on -f scripts/membership-production-schema.sql > "$tmp/expected-functions"
  live -v function_details=on -f scripts/membership-production-schema.sql > "$tmp/live-functions"
  diff -u --label 'Reconstructed functions' "$tmp/expected-functions" \
    --label 'Production functions' "$tmp/live-functions" || true
  # The online-account RPC is in the enrolment flow. Diagnose it without
  # printing a production function body or any string literals it contains.
  provision="select json_build_object('body', p.prosrc,
    'header', split_part(pg_get_functiondef(p.oid), 'AS ' || chr(36) || 'function' || chr(36), 1))
    from pg_proc p where p.oid = 'public.provision_client_portal_account(uuid,text,text,text)'::regprocedure"
  local_db -c "$provision" > "$tmp/expected-provisioning"
  live -c "$provision" > "$tmp/live-provisioning"
  python3 - "$tmp/expected-provisioning" "$tmp/live-provisioning" <<'PY'
import difflib
import json
from pathlib import Path
import re
import sys

expected, live = [json.loads(Path(path).read_text()) for path in sys.argv[1:]]
print('Portal provisioning header matches:', expected['header'] == live['header'])
pattern = re.compile(r"(--[^\r\n]*|\s+)|('(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"|[A-Za-z0-9_]+|:=|::|<>|>=|<=|.)")
def tokens(body):
    return [match[2] for match in pattern.finditer(body) if not match[1]]

reference, production = [tokens(item['body']) for item in (expected, live)]
print('Portal provisioning code tokens match:', reference == production)
known = set(reference)
def safe(token):
    if token.startswith(("'", '"')):
        return '<literal>'
    return token if token in known else '<unrecognized token>'

for op, first, last, start, end in difflib.SequenceMatcher(None, reference, production, autojunk=False).get_opcodes():
    if op != 'equal':
        print(f'Portal provisioning {op} at tokens {first}:{last}:')
        print('  expected:', ' '.join(map(safe, reference[first:last][:40])))
        print('  live:    ', ' '.join(map(safe, production[start:end][:40])))
PY
  exit 1
fi
echo 'All seven application schema fingerprints match.'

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
test "$result" -eq 0
