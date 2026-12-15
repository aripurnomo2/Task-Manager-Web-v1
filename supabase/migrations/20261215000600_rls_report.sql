-- Lists every table in public with its RLS flag, so a new table without RLS fails the isolation test.

create function public.rls_report()
returns table (table_name text, rls_enabled boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.relname::text, c.relrowsecurity
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
  order by c.relname;
$$;

revoke execute on function public.rls_report() from public, anon, authenticated;
grant execute on function public.rls_report() to service_role;
