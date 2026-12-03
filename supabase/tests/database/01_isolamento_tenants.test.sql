-- Isolamento entre tenants e regras de papel da Fase 0.
-- Rode com: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

-- Usuários de teste --------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-00000000000a', 'ana@retificaa.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'bruno@retificab.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000c', 'carla@retificaa.com', '{"nome":"Carla"}', 'authenticated', 'authenticated');

select is(
  (select count(*)::int from public.profiles where id in (
    '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b',
    '00000000-0000-0000-0000-00000000000c')),
  3,
  'perfil criado automaticamente para cada usuário'
);

-- Helper: entrar como um usuário ------------------------------------------
create or replace function pg_temp.login(p_id uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'email', p_email, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create or replace function pg_temp.logout() returns void
language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Ana cria a Retífica A ------------------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-00000000000a', 'ana@retificaa.com');
select lives_ok(
  $$ select public.criar_empresa('Retífica A', 'Retifica A Ltda', '11.222.333/0001-81') $$,
  'Ana cria a Retífica A'
);
select is(public.current_role_in_tenant(), 'owner', 'Ana é dona da Retífica A');
select is((select count(*)::int from public.tenants), 1, 'Ana vê só a própria empresa');
select is((select cnpj from public.tenants), '11222333000181', 'CNPJ guardado só com números');
select is(public.next_number('os'), 1::bigint, 'primeira OS da Retífica A é 1');
select is(public.next_number('os'), 2::bigint, 'segunda OS da Retífica A é 2');

-- Bruno cria a Retífica B ----------------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-00000000000b', 'bruno@retificab.com');
select lives_ok($$ select public.criar_empresa('Retífica B') $$, 'Bruno cria a Retífica B');
select is((select nome_fantasia from public.tenants), 'Retífica B', 'Bruno vê só a Retífica B');
select is(public.next_number('os'), 1::bigint, 'numeração de OS é independente por empresa');
select is(
  (select count(*)::int from public.memberships),
  1,
  'Bruno não vê vínculos da Retífica A'
);
select is(
  (select count(*)::int from public.profiles),
  1,
  'Bruno vê só o próprio perfil'
);

-- Tentativa de alterar dados de outra empresa (sem erro, mas sem efeito) ---
select pg_temp.logout();
create temporary table ids as
  select id, nome_fantasia from public.tenants;
grant select on ids to authenticated;

select pg_temp.login('00000000-0000-0000-0000-00000000000b', 'bruno@retificab.com');
select throws_ok(
  $$ select public.trocar_empresa((select id from ids where nome_fantasia = 'Retífica A')) $$,
  '42501',
  'Você não tem acesso a esta empresa',
  'Bruno não consegue ativar uma empresa sem vínculo'
);
update public.tenants set nome_fantasia = 'Invadida'
  where id = (select id from ids where nome_fantasia = 'Retífica A');
select pg_temp.logout();
select is(
  (select nome_fantasia from public.tenants where id = (select id from ids where nome_fantasia = 'Retífica A')),
  'Retífica A',
  'Bruno não altera a Retífica A'
);

-- Convite: Ana convida Carla como técnica --------------------------------
select pg_temp.login('00000000-0000-0000-0000-00000000000a', 'ana@retificaa.com');
create temporary table tok (token text);
grant all on tok to authenticated;
insert into tok select public.criar_convite('Carla@RetificaA.com', 'tecnico');
select is((select count(*)::int from public.convites), 1, 'Ana vê o convite pendente');

-- Bruno não pode aceitar o convite da Carla
select pg_temp.login('00000000-0000-0000-0000-00000000000b', 'bruno@retificab.com');
select throws_ok(
  $$ select public.aceitar_convite((select token from tok)) $$,
  '42501',
  'Este convite foi enviado para outro e-mail',
  'convite só vale para o e-mail convidado'
);
select is((select count(*)::int from public.convites), 0, 'Bruno não vê convites da Retífica A');

-- Carla aceita
select pg_temp.login('00000000-0000-0000-0000-00000000000c', 'carla@retificaa.com');
select lives_ok($$ select public.aceitar_convite((select token from tok)) $$, 'Carla aceita o convite');
select is(public.current_role_in_tenant(), 'tecnico', 'Carla entra como técnica');
select throws_ok(
  $$ select public.criar_convite('outro@retificaa.com', 'admin') $$,
  '42501',
  null,
  'técnico não convida usuários'
);
select is(
  (select count(*)::int from public.listar_membros()),
  0,
  'técnico não lista membros com e-mail'
);
select throws_ok(
  $$ update public.memberships set role = 'owner' $$,
  '42501',
  null,
  'ninguém altera vínculos direto na tabela'
);

-- Regras de dono -------------------------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-00000000000a', 'ana@retificaa.com');
select throws_ok(
  $$ select public.alterar_papel(
       (select id from public.memberships where user_id = '00000000-0000-0000-0000-00000000000a'), 'admin') $$,
  '22023',
  'A empresa precisa de pelo menos um dono ativo',
  'o último dono não pode deixar de ser dono'
);
select lives_ok(
  $$ select public.definir_membro_ativo(
       (select id from public.memberships where user_id = '00000000-0000-0000-0000-00000000000c'), false) $$,
  'Ana desativa a Carla'
);

-- Carla desativada perde o acesso
select pg_temp.login('00000000-0000-0000-0000-00000000000c', 'carla@retificaa.com');
select is(public.current_tenant_id(), null, 'usuário desativado fica sem empresa ativa');

select * from finish();
rollback;
