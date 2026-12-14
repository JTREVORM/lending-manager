begin read only;
set local search_path = pg_catalog;

\if :{?function_details}
select p.proname, pg_get_function_identity_arguments(p.oid), md5(pg_get_functiondef(p.oid))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind in ('f', 'p', 'w')
order by p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C";
\else
with public_relations as (
  select c.*
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
), objects(kind, definition) as (
  select 'relations', jsonb_build_array(c.relname, c.relkind, c.relrowsecurity,
    c.relforcerowsecurity, c.reloptions,
    case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid) end)
  from public_relations c
  union all
  select 'columns', jsonb_build_array(c.relname, a.attname, a.attnum,
    format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated,
    pg_get_expr(d.adbin, d.adrelid))
  from public_relations c join pg_attribute a on a.attrelid = c.oid
  left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
  where a.attnum > 0 and not a.attisdropped
  union all
  select 'functions', jsonb_build_array(p.proname, pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f', 'p', 'w')
  union all
  select 'policies', jsonb_build_array(tablename, policyname, permissive, cmd, roles,
    qual, with_check)
  from pg_policies where schemaname = 'public'
  union all
  select 'constraints', jsonb_build_array(c.relname, k.conname, k.convalidated,
    pg_get_constraintdef(k.oid))
  from public_relations c join pg_constraint k on k.conrelid = c.oid
  union all
  select 'indexes', jsonb_build_array(c.relname, i.indisvalid, pg_get_indexdef(i.indexrelid))
  from public_relations c join pg_index i on i.indrelid = c.oid
  union all
  select 'triggers', jsonb_build_array(c.relname, t.tgname, t.tgenabled, pg_get_triggerdef(t.oid))
  from public_relations c join pg_trigger t on t.tgrelid = c.oid
  where not t.tgisinternal
)
select kind, count(*), md5(string_agg(definition::text, E'\n' order by definition::text collate "C"))
from objects group by kind order by kind;
\endif

commit;
