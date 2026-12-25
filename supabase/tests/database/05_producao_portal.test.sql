-- Chão de fábrica (etapas, tempos, retrabalho, regras do Kanban) e portal.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(22);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com', '{"nome":"Tiago"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_id uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'email', p_email, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create temporary table t (chave text primary key, valor text);
grant all on t to authenticated, anon;
create or replace function pg_temp.v(p text) returns uuid language sql as $$ select valor::uuid from t where chave = p $$;

select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.criar_empresa('Retífica A');
-- Esta empresa usa as duas etapas opcionais.
select public.salvar_quadro_config(true, true, true, '{1,3,7}', 15::smallint, '{}');
update public.checklist_modelos set fotos_minimas = 0;
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João Pereira', '52998224725');
insert into public.motores (cliente_id, modelo_motor_id)
  select (select id from public.clientes), id from public.modelos_motor where modelo = 'OM 366';
insert into t select 'os', public.criar_os((select id from public.clientes), (select id from public.motores))::text;
insert into t select 'token', public_token from public.ordens_servico;
insert into t select 'conv', public.criar_convite('tiago@a.com', 'tecnico');
update public.os_checklist_itens set recebido = true;

select is((select count(*)::int from public.os_etapas), 0, 'na recepção ainda não há etapa de fábrica');
select public.avancar_os(pg_temp.v('os'), 'em_analise');
select is((select etapa from public.os_etapas where finalizada_em is null), 'desmontagem', 'em análise abre a desmontagem');

select throws_ok($$ select public.mover_etapa(pg_temp.v('os'), 'usinagem') $$, '22023',
  'Usinagem e montagem só depois da aprovação do orçamento', 'sem aprovação não vai para usinagem');

-- Tiago assume e move
select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select public.aceitar_convite((select valor from t where chave = 'conv'));
select lives_ok($$ select public.assumir_etapa(pg_temp.v('os')) $$, 'técnico assume a desmontagem');
select lives_ok($$ select public.mover_etapa(pg_temp.v('os'), 'lavagem_quimica') $$, 'técnico move para lavagem');
select is((select count(*)::int from public.os_etapas where finalizada_em is not null), 1, 'desmontagem encerrada');
select is((select operador_id from public.os_etapas where etapa = 'desmontagem'),
  '00000000-0000-0000-0000-0000000000a2'::uuid, 'operador registrado');
select ok((select duracao_min is not null from public.os_etapas where etapa = 'desmontagem'), 'duração calculada');
select lives_ok($$ select public.mover_etapa(pg_temp.v('os'), 'desmontagem', 'Faltou soltar o volante') $$, 'voltar é permitido');
select ok((select retrabalho from public.os_etapas where finalizada_em is null), 'voltar conta como retrabalho');
select is((select observacao from public.os_etapas where finalizada_em is null), 'Faltou soltar o volante', 'observação gravada');
select lives_ok($$ select public.mover_etapa(pg_temp.v('os'), 'desmontagem') $$, 'mover para a mesma etapa não faz nada');
select is((select count(*)::int from public.os_etapas), 3, 'sem linha nova ao repetir a etapa');

-- Análise e aprovação (dona), depois Kanban leva até a expedição
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.mover_etapa(pg_temp.v('os'), 'analise_dimensional');
select public.criar_ficha_padrao((select id from public.modelos_motor where modelo = 'OM 366'));
insert into t select 'an', public.iniciar_analise(pg_temp.v('os'))::text;
insert into public.analise_medicoes (analise_id, tolerancia_id, posicao, leituras)
  select pg_temp.v('an'), id, 1, array[0.01] from public.tolerancias where medida = 'Altura';
update public.analises_dimensionais set diagnostico = 'Motor em bom estado geral.';
select public.concluir_analise(pg_temp.v('an'));
insert into public.os_itens (os_id, tipo, descricao, valor_unitario) values (pg_temp.v('os'), 'servico', 'Retífica completa', 1000);
select public.avancar_os(pg_temp.v('os'), 'aguardando_aprovacao');
select public.avancar_os(pg_temp.v('os'), 'aprovada');

select throws_ok($$ select public.mover_etapa(pg_temp.v('os'), 'montagem') $$, '22023',
  'Com a OS aprovada, o próximo passo é a usinagem', 'aprovada só vai para usinagem');
select public.mover_etapa(pg_temp.v('os'), 'usinagem');
select is((select status from public.ordens_servico), 'em_execucao', 'ir para usinagem inicia a execução');
select public.mover_etapa(pg_temp.v('os'), 'montagem');
select public.mover_etapa(pg_temp.v('os'), 'controle_qualidade');
select public.mover_etapa(pg_temp.v('os'), 'expedicao');
select is((select status from public.ordens_servico), 'pronta', 'expedição marca a OS como pronta');
select public.avancar_os(pg_temp.v('os'), 'entregue');
select is((select count(*)::int from public.os_etapas where finalizada_em is null), 0, 'entrega encerra a etapa aberta');

select ok(
  (select sum(passagens) from public.relatorio_tempos(current_date, current_date)) >= 8,
  'relatório de tempos traz as etapas encerradas'
);
select ok(
  exists (select 1 from public.relatorio_tempos(current_date, current_date) where operador = 'Tiago' and etapa = 'desmontagem'),
  'relatório mostra o nome do operador'
);

-- Portal: anônimo lê pelo token, só o que pode
update public.os_fotos set visivel_portal = false;
set local role anon;
select is((public.portal_os((select valor from t where chave = 'token')) ->> 'cliente'), 'João',
  'portal mostra só o primeiro nome do cliente');
select ok(public.portal_os('0000') is null, 'token inválido não acha nada');

-- Outra empresa
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.relatorio_tempos(current_date, current_date))
  + (select count(*)::int from public.os_etapas), 0, 'outra empresa não vê etapas nem tempos');

select * from finish();
rollback;
