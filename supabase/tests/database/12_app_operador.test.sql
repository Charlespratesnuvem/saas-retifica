-- App dos operadores: lançar, não repetir, hora do operador, conferir e isolamento.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(41);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com', '{"nome":"Tiago"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'rita@a.com', '{"nome":"Rita"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated');
create or replace function pg_temp.login(p_id uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'email', p_email, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create temporary table t (chave text primary key, valor text);
grant all on t to authenticated, anon;
create or replace function pg_temp.v(p text) returns uuid language sql as $$ select valor::uuid from t where chave = p $$;
create or replace function pg_temp.lancar(p_n int, p_os text, p_tipo text, p_etapa text, p_seg int default 0, p_med text default null, p_nota text default null)
returns text language sql as $$
  select public.registrar_lancamento(('00000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid, pg_temp.v(p_os), p_tipo, p_etapa, p_seg, p_med, p_nota) ->> 'situacao'
$$;
create or replace function pg_temp.estado(p_os text) returns text language sql as $$
  select (select x ->> 'etapa' || ':' || (x ->> 'estado') from jsonb_array_elements(public.pecas_do_operador() -> 'pecas') x where x ->> 'os_id' = pg_temp.v(p_os)::text)
$$;

select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.criar_empresa('Retífica A');
insert into t select 'c2', public.criar_convite('tiago@a.com', 'tecnico');
insert into t select 'c3', public.criar_convite('rita@a.com', 'tecnico');
update public.checklist_modelos set fotos_minimas = 0;
insert into public.clientes (tipo, nome, cpf_cnpj) values ('oficina_parceira', 'Oficina do Zé', '11222333000181');
insert into public.motores (cliente_id, modelo_motor_id)
  select (select id from public.clientes), id from public.modelos_motor where modelo = 'OM 366';
insert into t select 'cli', id from public.clientes;
insert into t select 'mot', id from public.motores;
insert into t select 'tenant', id from public.tenants;
insert into t select 'u' || n, public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'), p_entrada => 'autorizada',
  p_itens => '[{"descricao":"Plaina de cabeçote","valor_unitario":150}]', p_autorizado_por => 'Zé Dono', p_canal => 'balcao')
  from generate_series(1, 3) n;
insert into public.os_fotos (os_id, etapa, storage_path)
  select pg_temp.v('u' || n), 'recepcao', pg_temp.v('tenant') || '/os/' || pg_temp.v('u' || n) || '/a.jpg' from generate_series(1, 3) n;
select public.avancar_os(pg_temp.v('u' || n), 'aprovada') from generate_series(1, 3) n;
insert into t select 'l1', public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'));
update public.os_checklist_itens set recebido = true where os_id = pg_temp.v('l1');
select public.avancar_os(pg_temp.v('l1'), 'em_analise');

select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select public.aceitar_convite((select valor from t where chave = 'c2')) is not null;
select pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'rita@a.com');
select public.aceitar_convite((select valor from t where chave = 'c3')) is not null;
select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');

-- Lista
select is(pg_temp.estado('u1'), 'usinagem:fila', 'autorizada aparece na fila da usinagem');
select is(pg_temp.estado('l1'), 'lavagem_quimica:fila', 'lavação que o balcão abriu está na fila, não com o balcão');
select ok(public.pecas_do_operador()::text !~ '(Oficina do Zé|150)', 'a lista não leva cliente nem preço');

-- Lavação: começa e termina com a hora do operador
select is(pg_temp.lancar(1, 'l1', 'comecou', 'lavagem_quimica', 7200), 'aplicado', 'começou a lavação há 2 horas');
select is(pg_temp.estado('l1'), 'lavagem_quimica:fazendo', 'fica em Fazendo agora');
select is(pg_temp.lancar(2, 'l1', 'terminou', 'lavagem_quimica', 3600), 'aplicado', 'terminou há 1 hora');
select is(pg_temp.estado('l1'), null, 'no diagnóstico sai do app');
select is((select etapa_atual from public.ordens_servico where id = pg_temp.v('l1')), 'analise_dimensional', 'foi para o diagnóstico');
select is((select duracao_min from public.os_etapas where os_id = pg_temp.v('l1') and etapa = 'lavagem_quimica'), 60.0, 'tempo é o do operador');
select ok((select operador_id is null from public.os_etapas where os_id = pg_temp.v('l1') and finalizada_em is null), 'próxima etapa sem dono');

-- Usinagem
select is(pg_temp.lancar(3, 'u1', 'terminou', 'usinagem'), 'conferir', 'terminar sem começar vai para conferir');
select is((select status from public.ordens_servico where id = pg_temp.v('u1')), 'aprovada', 'e não mexe na OS');
select is(pg_temp.lancar(4, 'u1', 'comecou', 'usinagem', 600), 'aplicado', 'começou a usinagem');
select is((select status from public.ordens_servico where id = pg_temp.v('u1')), 'em_execucao', 'a OS entrou em execução');
select is(pg_temp.lancar(4, 'u1', 'comecou', 'usinagem', 600), 'aplicado', 'enviar de novo é aceito');
select is((select count(*)::int from public.os_lancamentos where tipo = 'comecou' and os_id = pg_temp.v('u1')), 1, 'e não repete');
select is(pg_temp.lancar(5, 'u1', 'falta_peca', 'usinagem', 300, null, 'Jogo de juntas'), 'aplicado', 'falta peça');
select is(pg_temp.estado('u1'), 'usinagem:falta', 'aparece esperando peça');
select throws_ok($$ select pg_temp.lancar(6, 'u1', 'falta_peca', 'usinagem', 0, null, ' ') $$, '22023', 'Informe qual peça falta', 'precisa dizer a peça');
select is(pg_temp.lancar(7, 'u1', 'peca_chegou', 'usinagem', 200), 'aplicado', 'peça chegou');
select is(pg_temp.estado('u1'), 'usinagem:fazendo', 'volta para quem estava fazendo');

-- Outra pessoa
select pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'rita@a.com');
select is(pg_temp.estado('u1'), null, 'Rita não vê o que Tiago está fazendo');
select is(pg_temp.lancar(8, 'u1', 'comecou', 'usinagem'), 'conferir', 'começar o que é de outro vai para conferir');
select is((select motivo from public.os_lancamentos where id = '00000000-0000-0000-0000-000000000008'), 'Outra pessoa já tinha começado esta etapa', 'com o motivo');
select throws_ok($$ select pg_temp.lancar(4, 'u1', 'comecou', 'usinagem') $$, '22023', 'Lançamento inválido', 'identificador de outra pessoa é recusado');
select throws_ok($$ select public.conferir_lancamento('00000000-0000-0000-0000-000000000008') $$, '42501', null, 'operador não confere');

select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select is(pg_temp.lancar(9, 'u1', 'terminou', 'usinagem', 60, '85,02'), 'aplicado', 'terminou a usinagem');
select is(pg_temp.estado('u1'), 'controle_qualidade:fila', 'montagem desligada: vai para a fila da conferência');
select is((select observacao from public.os_etapas where os_id = pg_temp.v('u1') and etapa = 'usinagem'), 'Medida final: 85,02', 'guarda a medida');
select is(jsonb_array_length(public.pecas_do_operador() -> 'terminadas'), 2, 'terminadas hoje');
select is(pg_temp.lancar(10, 'u1', 'comecou', 'controle_qualidade'), 'aplicado', 'começou a conferência');
select is(pg_temp.lancar(11, 'u1', 'terminou', 'controle_qualidade'), 'aplicado', 'terminou a conferência');
select is((select status from public.ordens_servico where id = pg_temp.v('u1')), 'pronta', 'a OS ficou pronta');

-- A OS mudou enquanto o operador estava sem internet
select pg_temp.lancar(12, 'u2', 'comecou', 'usinagem', 500);
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.mover_etapa(pg_temp.v('u2'), 'controle_qualidade');
select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select is(pg_temp.lancar(13, 'u2', 'terminou', 'usinagem', 100), 'conferir', 'terminou o que o balcão já tinha movido');
select is((select motivo from public.os_lancamentos where id = '00000000-0000-0000-0000-000000000013'), 'A OS já não estava em Usinagem', 'explica');
select throws_ok($$ insert into public.os_lancamentos (id, tenant_id, os_id, user_id, tipo, etapa, feito_em)
  values (gen_random_uuid(), pg_temp.v('tenant'), pg_temp.v('u2'), auth.uid(), 'comecou', 'usinagem', now()) $$, '42501', null, 'escrita só pela função');
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select lives_ok($$ select public.conferir_lancamento('00000000-0000-0000-0000-000000000013') $$, 'o balcão confere');
select throws_ok($$ select public.conferir_lancamento('00000000-0000-0000-0000-000000000013') $$, 'P0002', null, 'uma vez só');

-- Isolamento
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.os_lancamentos), 0, 'outra empresa não vê lançamentos');
select throws_ok($$ select pg_temp.lancar(20, 'u3', 'comecou', 'usinagem') $$, 'P0002', 'OS não encontrada', 'nem lança na OS dos outros');
select throws_ok($$ select public.conferir_lancamento('00000000-0000-0000-0000-000000000008') $$, 'P0002', null, 'nem confere');

select * from finish();
rollback;
