-- Clientes, contatos, modelos de motor e motores: isolamento, papéis e regras.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(25);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com', '{"nome":"Tiago"}', 'authenticated', 'authenticated');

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

-- Validação de documento ----------------------------------------------------
select ok(public.documento_valido('52998224725'), 'CPF válido aceito');
select ok(not public.documento_valido('52998224724'), 'CPF com dígito errado recusado');
select ok(public.documento_valido('11222333000181'), 'CNPJ válido aceito');
select ok(not public.documento_valido('11111111111111'), 'CNPJ de dígitos repetidos recusado');

-- Ana cria a Retífica A e recebe o pacote padrão de modelos -------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.criar_empresa('Retífica A');
select is((select count(*)::int from public.modelos_motor), 8, 'nova empresa recebe 8 modelos padrão');

select lives_ok($$
  insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João da Silva', '52998224725')
$$, 'atendimento cadastra cliente PF com CPF');

select throws_ok($$
  insert into public.clientes (tipo, nome, cpf_cnpj) values ('frotista_pj', 'Frota X', '52998224725')
$$, '23514', null, 'frotista com CPF é recusado');

select throws_ok($$
  insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Outro João', '52998224725')
$$, '23505', null, 'documento repetido na mesma empresa é recusado');

select throws_ok($$
  insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'CPF ruim', '12345678900')
$$, '23514', null, 'CPF inválido é recusado pelo banco');

select is(
  (select count(*)::int from public.clientes where busca like '%joao da silva%'),
  1,
  'busca ignora acentos e maiúsculas'
);

select lives_ok($$
  insert into public.motores (cliente_id, modelo_motor_id, numero_motor, placa)
  select c.id, m.id, 'ABC123', 'ABC1D23'
  from public.clientes c, public.modelos_motor m
  where c.cpf_cnpj = '52998224725' and m.modelo = 'OM 366'
$$, 'motor ligado ao cliente e ao modelo do catálogo');

select throws_ok($$
  insert into public.motores (cliente_id) select id from public.clientes limit 1
$$, '23514', null, 'motor sem modelo e sem descrição é recusado');

select lives_ok($$
  insert into public.cliente_contatos (cliente_id, nome, cargo)
  select id, 'Maria', 'Compras' from public.clientes limit 1
$$, 'contato cadastrado');

select throws_ok($$
  update public.clientes set tenant_id = gen_random_uuid()
$$, '42501', null, 'tenant_id não pode ser alterado');

select throws_ok($$
  delete from public.clientes
$$, '42501', null, 'cliente não pode ser excluído, só desativado');

-- Ana convida Tiago como técnico ---------------------------------------------
create temporary table conv (token text);
grant all on conv to authenticated;
insert into conv select public.criar_convite('tiago@a.com', 'tecnico');

select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select public.aceitar_convite((select token from conv));

select is((select count(*)::int from public.clientes), 1, 'técnico vê os clientes da empresa');
select throws_ok($$
  insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Pelo técnico', '11144477735')
$$, '42501', null, 'técnico não cadastra cliente');
select is_empty($$
  update public.motores set km_atual = 10 returning id
$$, 'técnico não altera motor');
select lives_ok($$
  insert into public.modelos_motor (fabricante, modelo) values ('Scania', 'DC13')
$$, 'técnico cadastra modelo de motor');

-- Bruno, de outra empresa, não enxerga nada da Retífica A ---------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');

select is((select count(*)::int from public.clientes), 0, 'outra empresa não vê clientes');
select is((select count(*)::int from public.motores), 0, 'outra empresa não vê motores');
select is((select count(*)::int from public.cliente_contatos), 0, 'outra empresa não vê contatos');
select is((select count(*)::int from public.modelos_motor), 8, 'outra empresa vê só o próprio catálogo');

select lives_ok($$
  insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João na B', '52998224725')
$$, 'mesmo CPF é permitido em outra empresa');

-- Ligar o motor a um cliente da outra empresa falha na chave composta.
select pg_temp.logout();
create temporary table cli_a as
  select c.id from public.clientes c join public.tenants t on t.id = c.tenant_id
  where t.nome_fantasia = 'Retífica A';
grant select on cli_a to authenticated;

select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select throws_ok($$
  insert into public.motores (cliente_id, descricao) select id, 'Motor intruso' from cli_a
$$, '23503', null, 'motor não pode apontar para cliente de outra empresa');

select * from finish();
rollback;
