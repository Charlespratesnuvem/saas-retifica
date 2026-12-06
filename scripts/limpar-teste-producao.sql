-- Apaga as contas e empresas criadas pelos testes ponta a ponta em produção.
-- Uso (como superusuário, ex.: supabase_admin):
--   psql -v desde="'2026-12-06 00:00+00'" -f scripts/limpar-teste-producao.sql
-- Só apaga usuários @teste.com criados depois de :desde e as empresas em que
-- TODOS os membros são esses usuários. Empresas reais nunca entram na lista.
begin;
set local session_replication_role = replica; -- sem FKs nem triggers de auditoria

create temp table e2e_usuarios on commit drop as
  select id from auth.users where email like '%@teste.com' and created_at >= :desde;

create temp table e2e_empresas on commit drop as
  select m.tenant_id as id from public.memberships m
  group by m.tenant_id
  having bool_and(m.user_id in (select id from e2e_usuarios))
     and bool_or(m.user_id in (select id from e2e_usuarios));

select (select count(*) from e2e_usuarios) as usuarios, (select count(*) from e2e_empresas) as empresas;

do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
    join information_schema.tables tb using (table_schema, table_name)
    where c.table_schema = 'public' and c.column_name = 'tenant_id' and tb.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where tenant_id in (select id from e2e_empresas)', t);
  end loop;
end $$;

delete from storage.objects where bucket_id = 'os-fotos'
  and (storage.foldername(name))[1] in (select id::text from e2e_empresas);
delete from public.tenants where id in (select id from e2e_empresas);
delete from public.profiles where id in (select id from e2e_usuarios);
delete from auth.users where id in (select id from e2e_usuarios);
commit;
