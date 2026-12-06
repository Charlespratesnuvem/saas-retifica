-- Análise Dimensional e Diagnóstico: ficha de tolerâncias, cálculos,
-- travas, exigência para aprovação e isolamento.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(24);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a4', 'at@a.com', '{"nome":"Atendente"}', 'authenticated', 'authenticated'),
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
grant all on t to authenticated;
create or replace function pg_temp.v(p text) returns uuid language sql as $$ select valor::uuid from t where chave = p $$;

-- Preparação: empresa, modelo com ficha, cliente, motor e OS em análise ------
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.criar_empresa('Retífica A');
insert into t select 'modelo', id::text from public.modelos_motor where modelo = 'OM 366';

select is(public.criar_ficha_padrao(pg_temp.v('modelo')), 8, 'ficha padrão cria 8 medidas');
select is(
  (select posicoes from public.tolerancias where medida = 'Diâmetro' and componente = 'Cilindros'),
  6::smallint, 'cilindros da ficha seguem o modelo (6)'
);
select throws_ok($$ select public.criar_ficha_padrao(pg_temp.v('modelo')) $$, '22023', 'Este modelo já tem ficha técnica',
  'ficha padrão não duplica');

update public.tolerancias set valor_nominal = 97.5, minimo = 97.49, maximo = 97.53, max_ovalizacao = 0.02, max_conicidade = 0.02
where componente = 'Cilindros';
update public.tolerancias set maximo = 0.05 where componente = 'Cabeçote' and medida = 'Empenamento';
insert into t select 'tol_cil', id::text from public.tolerancias where componente = 'Cilindros';
insert into t select 'tol_emp', id::text from public.tolerancias where componente = 'Cabeçote' and medida = 'Empenamento';
insert into t select 'tol_alt', id::text from public.tolerancias where componente = 'Cabeçote' and medida = 'Altura';

select throws_ok($$
  update public.tolerancias set minimo = 2, maximo = 1 where componente = 'Bielas'
$$, '23514', null, 'mínimo maior que máximo é recusado');

insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João', '52998224725');
insert into public.motores (cliente_id, modelo_motor_id) select c.id, pg_temp.v('modelo') from public.clientes c;
update public.checklist_modelos set fotos_minimas = 0;
insert into t select 'os', public.criar_os(
  (select id from public.clientes), (select id from public.motores))::text;

select throws_ok($$ select public.iniciar_analise(pg_temp.v('os')) $$, '22023',
  'A análise só pode ser feita com a OS em análise', 'análise exige OS em análise');

update public.os_checklist_itens set recebido = true;
select public.avancar_os(pg_temp.v('os'), 'em_analise');
select is((select etapa_atual from public.ordens_servico), 'desmontagem', 'OS em análise começa na desmontagem');

select throws_ok($$ select public.avancar_os(pg_temp.v('os'), 'aguardando_aprovacao') $$, '22023',
  'Conclua a Análise Dimensional e Diagnóstico antes de enviar para aprovação', 'aprovação exige análise concluída');

insert into t select 'analise', public.iniciar_analise(pg_temp.v('os'))::text;
select is(public.iniciar_analise(pg_temp.v('os')), pg_temp.v('analise'), 'iniciar de novo devolve a mesma análise');

-- Cálculos -----------------------------------------------------------------
insert into public.analise_medicoes (analise_id, tolerancia_id, posicao, leituras) values
  (pg_temp.v('analise'), pg_temp.v('tol_cil'), 1, array[97.50, 97.51, 97.50, 97.50]),
  (pg_temp.v('analise'), pg_temp.v('tol_cil'), 2, array[97.52, 97.49, 97.50, 97.50]),
  (pg_temp.v('analise'), pg_temp.v('tol_emp'), 1, array[0.08]),
  (pg_temp.v('analise'), pg_temp.v('tol_alt'), 1, array[92.1]);

select is((select ovalizacao from public.analise_medicoes where posicao = 1 and tolerancia_id = pg_temp.v('tol_cil')),
  0.0100::numeric, 'ovalização = maior diferença entre X e Y');
select is((select conicidade from public.analise_medicoes where posicao = 2 and tolerancia_id = pg_temp.v('tol_cil')),
  0.0200::numeric, 'conicidade = maior diferença entre topo e base');
select is((select resultado from public.analise_medicoes where posicao = 1 and tolerancia_id = pg_temp.v('tol_cil')),
  'dentro', 'cilindro 1 dentro da tolerância');
select is((select resultado from public.analise_medicoes where posicao = 2 and tolerancia_id = pg_temp.v('tol_cil')),
  'fora', 'cilindro 2 fora (ovalização 0,03 > 0,02)');
select is((select resultado from public.analise_medicoes where tolerancia_id = pg_temp.v('tol_emp')),
  'fora', 'empenamento acima do máximo fica fora');
select ok((select resultado is null from public.analise_medicoes where tolerancia_id = pg_temp.v('tol_alt')),
  'medida sem limites fica sem resultado');

select throws_ok($$
  insert into public.analise_medicoes (analise_id, tolerancia_id, posicao, leituras)
  values (pg_temp.v('analise'), pg_temp.v('tol_cil'), 7, array[1, 1, 1, 1])
$$, '22023', 'Posição 7 não existe nesta medida (máximo 6)', 'posição além do número de cilindros é recusada');
select throws_ok($$
  insert into public.analise_medicoes (analise_id, tolerancia_id, posicao, leituras)
  values (pg_temp.v('analise'), pg_temp.v('tol_cil'), 3, array[97.5])
$$, '22023', 'Diâmetro exige 4 leituras (topo X, topo Y, base X, base Y)', 'diâmetro exige 4 leituras');

-- Mudar a ficha não altera medições já feitas
update public.tolerancias set maximo = 0.10 where id = pg_temp.v('tol_emp');
select is((select maximo from public.analise_medicoes where tolerancia_id = pg_temp.v('tol_emp')),
  0.0500::numeric, 'medição guarda o limite da época');

-- Conclusão ------------------------------------------------------------------
select throws_ok($$ select public.concluir_analise(pg_temp.v('analise')) $$, '22023',
  'Escreva o diagnóstico antes de concluir', 'conclusão exige diagnóstico');
update public.analises_dimensionais set diagnostico = 'Cilindro 2 ovalizado; cabeçote empenado.',
  recomendacoes = 'Retificar cilindros e plainar cabeçote.';
select lives_ok($$ select public.concluir_analise(pg_temp.v('analise')) $$, 'análise concluída');
select is_empty($$ update public.analise_medicoes set leituras = array[0.01] where tolerancia_id = pg_temp.v('tol_emp') returning id $$,
  'medições travadas depois de concluída');

-- Atendente não mede nem reabre
insert into t select 'conv', public.criar_convite('at@a.com', 'atendente');
select pg_temp.login('00000000-0000-0000-0000-0000000000a4', 'at@a.com');
select public.aceitar_convite((select valor from t where chave = 'conv'));
select throws_ok($$ select public.reabrir_analise(pg_temp.v('analise')) $$, '42501', null, 'atendente não reabre análise');
insert into public.os_itens (os_id, tipo, descricao, valor_unitario) values (pg_temp.v('os'), 'servico', 'Retífica completa', 1000);
select lives_ok($$ select public.avancar_os(pg_temp.v('os'), 'aguardando_aprovacao') $$,
  'com a análise concluída a OS vai para aprovação');

-- Dona reabre? Não: a OS já saiu de análise.
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select throws_ok($$ select public.reabrir_analise(pg_temp.v('analise')) $$, '22023', null,
  'análise não reabre depois que a OS saiu de análise');

-- Outra empresa
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.tolerancias) + (select count(*)::int from public.analises_dimensionais)
  + (select count(*)::int from public.analise_medicoes), 0, 'outra empresa não vê fichas nem análises');

select * from finish();
rollback;
