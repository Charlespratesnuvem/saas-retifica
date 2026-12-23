-- Fase 4: conta a receber pela OS, contas a pagar pela nota, parcelas, baixa,
-- cobrança online com webhook repetido e fora de ordem, papéis e isolamento.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(74);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com', '{"nome":"Tiago"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'bia@a.com', '{"nome":"Bia"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a4', 'caio@a.com', '{"nome":"Caio"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_id uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'email', p_email, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create or replace function pg_temp.ana() returns void language sql as
$$ select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com') $$;
create or replace function pg_temp.servidor() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end;
$$;

create temporary table t (chave text primary key, valor text);
grant all on t to authenticated, anon, service_role;
create or replace function pg_temp.v(p text) returns uuid language sql as $$ select valor::uuid from t where chave = p $$;
create or replace function pg_temp.s(p text) returns text language sql as $$ select valor from t where chave = p $$;

create or replace function pg_temp.os_aprovada(p_cliente uuid, p_valor numeric) returns uuid
language plpgsql as $$
declare v_os uuid; v_an uuid;
begin
  insert into public.motores (cliente_id, modelo_motor_id)
    select p_cliente, id from public.modelos_motor where modelo = 'OM 366';
  v_os := public.criar_os(p_cliente, (select id from public.motores where cliente_id = p_cliente order by created_at desc limit 1));
  update public.os_checklist_itens set recebido = true where os_id = v_os;
  perform public.avancar_os(v_os, 'em_analise');
  v_an := public.iniciar_analise(v_os);
  insert into public.analise_medicoes (analise_id, tolerancia_id, posicao, leituras)
    select v_an, id, 1, array[0.01] from public.tolerancias where medida = 'Altura' limit 1;
  update public.analises_dimensionais set diagnostico = 'Motor recuperável.' where id = v_an;
  perform public.concluir_analise(v_an);
  insert into public.os_itens (os_id, tipo, descricao, quantidade, valor_unitario)
    values (v_os, 'servico', 'Retífica completa', 1, p_valor);
  insert into public.os_itens (os_id, tipo, descricao, quantidade, valor_unitario, origem_peca)
    values (v_os, 'peca', 'Pistões do cliente', 6, 0, 'cliente');
  perform public.avancar_os(v_os, 'aguardando_aprovacao');
  perform public.avancar_os(v_os, 'aprovada');
  return v_os;
end;
$$;

create or replace function pg_temp.evento(p_hash text, p_id text, p_status text, p_ref text, p_dados jsonb,
  p_forcar boolean default false) returns text language sql as $$
  select public.receber_evento_cobranca('asaas', p_hash, p_id, 'TESTE', p_status, p_ref, p_dados, p_forcar, '{}'::jsonb)
$$;

-- ---------------------------------------------------------------- empresa A
select pg_temp.ana();
select public.criar_empresa('Retífica A');
update public.checklist_modelos set fotos_minimas = 0;
select public.criar_ficha_padrao((select id from public.modelos_motor where modelo = 'OM 366'));
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Carlos Pereira', '52998224725');
insert into t select 'cli', id from public.clientes;

-- OS → conta a receber
insert into t select 'os1', pg_temp.os_aprovada(pg_temp.v('cli'), 1000);
insert into t select 'l1', id from public.lancamentos where os_id = pg_temp.v('os1');
select is((select count(*)::int from public.lancamentos), 1, 'aprovar a OS cria uma conta');
select is((select tipo || '/' || origem || '/' || status || '/' || valor from public.lancamentos), 'receber/os/aberto/1000.00',
  'conta a receber com o valor aprovado, sem a peça do cliente');
select is((select vencimento from public.lancamentos), public.hoje_sp() + 7, 'sem previsão nem prazo, vence em 7 dias');
select throws_ok($$ select public.gerar_receber_os(pg_temp.v('os1')) $$, '22023', null, 'não duplica a conta da OS');
select throws_ok($$ update public.lancamentos set valor = 1 $$, '42501', null, 'lançamento não é editável direto');
select throws_ok($$ insert into public.lancamentos (tenant_id, tipo, descricao, categoria, valor, vencimento)
  values (public.current_tenant_id(), 'receber', 'xx', 'venda_avulsa', 1, current_date) $$, '42501', null, 'nem gravado direto');
select throws_ok($$ select public.editar_lancamento(pg_temp.v('l1'), 'OS', 'servicos_pecas', 900, current_date) $$, '22023', null,
  'valor que vem da OS não se edita');

-- Parcelar
select throws_ok($$ select public.parcelar_lancamento(pg_temp.v('l1'), 1, public.hoje_sp()) $$, '22023', null, 'uma parcela só não é parcelar');
select lives_ok($$ select public.parcelar_lancamento(pg_temp.v('l1'), 3, '2027-01-31', 100) $$, 'entrada + 3 parcelas');
select is((select count(*)::int from public.lancamentos where os_id = pg_temp.v('os1')), 4, 'são 4 contas');
select is((select sum(valor) from public.lancamentos where os_id = pg_temp.v('os1')), 1000.00, 'a soma não muda');
select is((select array_agg(vencimento order by parcela) from public.lancamentos where os_id = pg_temp.v('os1') and parcela > 1),
  array['2027-01-31', '2027-02-28', '2027-03-31']::date[], 'vencimentos mensais no fim do mês');

-- Baixa manual
select throws_ok($$ select public.baixar_lancamento(pg_temp.v('l1'), 60, public.hoje_sp(), 'dinheiro') $$, '22023', null,
  'valor menor exige escolha');
select throws_ok($$ select public.baixar_lancamento(pg_temp.v('l1'), 100, public.hoje_sp() + 1, 'dinheiro') $$, '22023', null,
  'data futura é recusada');
select lives_ok($$ select public.baixar_lancamento(pg_temp.v('l1'), 60, public.hoje_sp(), 'dinheiro', 'aberto') $$, 'baixa parcial');
select is((select sum(valor) filter (where status = 'aberto') || '/' || sum(valor_pago) from public.lancamentos where os_id = pg_temp.v('os1')),
  '940.00/60.00', 'o restante continua em aberto');
select throws_ok($$ select public.baixar_lancamento(pg_temp.v('l1'), 60, public.hoje_sp(), 'pix') $$, '22023', 'Esta conta já está paga',
  'não paga duas vezes');
select throws_ok($$ select public.desfazer_baixa(pg_temp.v('l1'), '') $$, '22023', null, 'desfazer exige motivo');
select lives_ok($$ select public.desfazer_baixa(pg_temp.v('l1'), 'Lançado na conta errada') $$, 'desfaz a baixa');
select is((select status || coalesce(valor_pago::text, '-') from public.lancamentos where id = pg_temp.v('l1')), 'aberto-', 'volta a ficar aberta');
select lives_ok($$ select public.baixar_lancamento(pg_temp.v('l1'), 50, public.hoje_sp(), 'pix', 'desconto') $$, 'baixa com desconto');
select is((select count(*)::int from public.lancamentos where os_id = pg_temp.v('os1')), 5, 'desconto não cria outra conta');

-- Contas manuais
insert into t select 'alug', public.criar_lancamento(jsonb_build_object('tipo', 'pagar', 'descricao', 'Aluguel do galpão',
  'categoria', 'aluguel', 'valor', 2500, 'vencimento', public.hoje_sp(), 'modo', 'repetir', 'quantidade', 3));
select is((select count(*) || '/' || sum(valor) from public.lancamentos where categoria = 'aluguel'), '3/7500.00', 'conta que se repete');
select public.criar_lancamento(jsonb_build_object('tipo', 'pagar', 'descricao', 'Torno usado', 'categoria', 'ferramentas_manutencao',
  'valor', 100, 'vencimento', public.hoje_sp(), 'modo', 'parcelado', 'quantidade', 3));
select is((select array_agg(valor order by parcela) from public.lancamentos where descricao = 'Torno usado'),
  array[33.33, 33.33, 33.34], 'centavos na última parcela');
select throws_ok($$ select public.criar_lancamento('{"tipo":"pagar","descricao":"Xis","categoria":"venda_avulsa","valor":1,"vencimento":"2027-01-01"}') $$,
  '23514', null, 'categoria de receita não serve para despesa');
select lives_ok($$ select public.cancelar_lancamento(pg_temp.v('alug'), 'Contrato encerrado') $$, 'cancela conta');
select is((public.indicadores_financeiro(public.hoje_sp(), public.hoje_sp()) ->> 'recebido')::numeric, 50.00, 'resumo soma o recebido');

-- Nota de compra → contas a pagar
create or replace function pg_temp.nota(p_chave text, p_dups jsonb) returns uuid language plpgsql as $$
declare v uuid;
begin
  v := public.importar_nota_entrada(jsonb_build_object(
    'chave', p_chave, 'numero', 4521, 'serie', 1, 'modelo', 55, 'emissao', '2026-12-05T10:00:00-03:00',
    'emitente', jsonb_build_object('cpf_cnpj', '60746948000112', 'nome', 'Distribuidora Ltda', 'nome_fantasia', 'DistriPeças'),
    'totais', jsonb_build_object('produtos', 300, 'total', 300), 'duplicatas', p_dups,
    'itens', jsonb_build_array(jsonb_build_object('numero_item', 1, 'codigo_produto', 'X' || p_chave, 'descricao', 'Bronzina',
      'unidade', 'UN', 'quantidade', 1, 'valor_unitario', 300, 'valor_produto', 300, 'custo_total', 300))));
  perform public.criar_peca_do_item((select id from public.notas_entrada_itens where nota_id = v));
  perform public.lancar_nota_entrada(v);
  return v;
end;
$$;
insert into t select 'n1', pg_temp.nota(repeat('1', 44),
  '[{"numero":"002","vencimento":"2027-02-05","valor":150},{"numero":"001","vencimento":"2027-01-05","valor":150}]');
select is((select array_agg(vencimento || ':' || valor || ':' || parcela order by parcela) from public.lancamentos where nota_entrada_id = pg_temp.v('n1')),
  array['2027-01-05:150.00:1', '2027-02-05:150.00:2'], 'uma conta a pagar por duplicata');
insert into t select 'n2', pg_temp.nota(repeat('2', 44), '[]');
select is((select valor || '/' || vencimento from public.lancamentos where nota_entrada_id = pg_temp.v('n2')), '300.00/2026-12-05',
  'nota sem duplicata vira uma conta com o total');
select lives_ok($$ select public.estornar_nota_entrada(pg_temp.v('n1'), 'Nota errada') $$, 'estorno da nota');
select is((select count(*)::int from public.lancamentos where nota_entrada_id = pg_temp.v('n1') and status = 'aberto'), 0,
  'estorno cancela as contas abertas');
select public.baixar_lancamento((select id from public.lancamentos where nota_entrada_id = pg_temp.v('n2')), 300, public.hoje_sp(), 'pix');
select throws_like($$ select public.estornar_nota_entrada(pg_temp.v('n2'), 'Nota errada') $$, 'Esta nota tem conta a pagar já paga%',
  'nota com conta paga não estorna');

-- ---------------------------------------------------------------- cobrança
insert into t select 'os2', pg_temp.os_aprovada(pg_temp.v('cli'), 800);
insert into t select 'l2', id from public.lancamentos where os_id = pg_temp.v('os2');
select throws_like($$ select public.iniciar_cobranca(pg_temp.v('l2'), 'pix') $$, 'Conecte um serviço de cobrança%', 'sem conexão não cobra');
select throws_ok($$ select public.salvar_integracao_cobranca(public.current_tenant_id(), 'asaas', 'teste', '1', 'A', 'x') $$, '42501', null,
  'usuário não grava conexão direto');
insert into t select 'ten_a', public.current_tenant_id();
select pg_temp.servidor();
insert into t select 'int_a', public.salvar_integracao_cobranca(pg_temp.v('ten_a'), 'asaas', 'teste', '111', 'Conta A', 'cifrada');
update public.integracoes_cobranca_credenciais set webhook_token_hash = repeat('a', 64) where integracao_id = pg_temp.v('int_a');
select pg_temp.ana();
select throws_ok($$ select * from public.integracoes_cobranca_credenciais $$, '42501', null, 'nem o dono lê a chave');
select throws_ok($$ select * from public.cobranca_eventos $$, '42501', null, 'eventos só no servidor');

insert into t select 'c1', public.iniciar_cobranca(pg_temp.v('l2'), 'pix');
select throws_like($$ select public.iniciar_cobranca(pg_temp.v('l2'), 'pix') $$, 'A cobrança está sendo criada%', 'dois cliques não criam duas cobranças');
select throws_like($$ select public.baixar_lancamento(pg_temp.v('l2'), 800, public.hoje_sp(), 'pix') $$, 'Esta conta tem uma cobrança aberta%',
  'conta com cobrança aberta não recebe baixa manual');
select throws_ok($$ select public.cobranca_gravar_situacao(public.current_tenant_id(), pg_temp.v('c1'), 'recebida', '{}') $$, '42501', null,
  'usuário não marca cobrança como paga');

select pg_temp.servidor();
select public.cobranca_falhou(pg_temp.v('ten_a'), pg_temp.v('c1'), 'Sem resposta', false);
select pg_temp.ana();
select is(public.iniciar_cobranca(pg_temp.v('l2'), 'pix'), pg_temp.v('c1'), 'tentar de novo continua a mesma cobrança');
select pg_temp.servidor();
-- Aviso chega antes da resposta da criação: acha pela referência.
select is(pg_temp.evento(repeat('a', 64), 'e0', 'pendente', pg_temp.s('c1'), '{"externo_id":"pay_1"}'), 'processado', 'evento pela referência');
select is((select externo_id || '/' || status from public.cobrancas where id = pg_temp.v('c1')), 'pay_1/pendente', 'cobrança identificada');
select throws_ok($$ select pg_temp.evento(repeat('f', 64), 'e1', 'recebida', null, '{"externo_id":"pay_1"}') $$, '42501', 'Token inválido',
  'token errado é recusado');
select is(pg_temp.evento(repeat('a', 64), 'e1', 'recebida', null,
  '{"externo_id":"pay_1","valor":800,"valor_liquido":798.01,"pago_em":"2026-12-20","forma":"pix"}'), 'processado', 'pagamento recebido');
select is((select status || '/' || valor_pago || '/' || pago_em || '/' || forma_pagamento from public.lancamentos where id = pg_temp.v('l2')),
  'pago/800.00/2026-12-20/pix', 'baixa automática');
select is(pg_temp.evento(repeat('a', 64), 'e1', 'recebida', null, '{"externo_id":"pay_1"}'), 'repetido', 'evento repetido não faz nada');
select pg_temp.evento(repeat('a', 64), 'e2', 'vencida', null, '{"externo_id":"pay_1"}');
select pg_temp.evento(repeat('a', 64), 'e3', 'confirmada', null, '{"externo_id":"pay_1"}');
select is((select status from public.cobrancas where id = pg_temp.v('c1')), 'recebida', 'evento atrasado não volta a situação');
select is(pg_temp.evento(repeat('a', 64), 'e4', 'recebida', null, '{"externo_id":"pay_desconhecido"}'), 'ignorado',
  'cobrança criada fora do sistema é ignorada');
select is(pg_temp.evento(repeat('a', 64), 'e5', 'recebida', null, '{"externo_id":"pay_1","pago_em":"data ruim","valor":"abc"}'), 'erro',
  'falha fica guardada sem derrubar o webhook');
select is((select count(*)::int from public.cobranca_eventos where erro is not null), 1, 'evento com erro registrado');

select pg_temp.ana();
select is((public.indicadores_financeiro('2026-12-20', '2026-12-20') ->> 'taxas')::numeric, 1.99, 'taxa da cobrança no resumo');
select is(public.avisos_cobranca_com_erro(), 1, 'dono vê quantos avisos falharam');
select throws_like($$ select public.desfazer_baixa(pg_temp.v('l2'), 'Teste') $$, 'Este pagamento veio da cobrança online%',
  'baixa automática não se desfaz à mão');
select pg_temp.servidor();
select pg_temp.evento(repeat('a', 64), 'e6', 'estornada', null, '{"externo_id":"pay_1"}');
select is((select status from public.lancamentos where id = pg_temp.v('l2')), 'aberto', 'estorno reabre a conta');
select is(pg_temp.evento(repeat('a', 64), 'e7', 'confirmada', null, '{"externo_id":"pay_1"}'), 'processado', 'confirmação velha chega depois');
select is((select status from public.lancamentos where id = pg_temp.v('l2')), 'aberto', 'e não paga de novo');

-- Pagamento de cobrança cancelada, com a conta já paga na mão
select pg_temp.ana();
insert into t select 'c2', public.iniciar_cobranca(pg_temp.v('l2'), 'boleto');
select pg_temp.servidor();
select public.cobranca_gravar_situacao(pg_temp.v('ten_a'), pg_temp.v('c2'), 'pendente', '{"externo_id":"pay_2","link_pagamento":"https://x"}');
select public.cobranca_gravar_situacao(pg_temp.v('ten_a'), pg_temp.v('c2'), 'cancelada', '{}');
select pg_temp.ana();
select lives_ok($$ select public.baixar_lancamento(pg_temp.v('l2'), 800, public.hoje_sp(), 'dinheiro') $$, 'cobrança cancelada libera a baixa manual');
select pg_temp.servidor();
select pg_temp.evento(repeat('a', 64), 'e8', 'recebida', null, '{"externo_id":"pay_2","valor":800}');
select is((select forma_pagamento from public.lancamentos where id = pg_temp.v('l2')), 'dinheiro', 'a baixa manual fica como está');
select matches((select alerta from public.cobrancas where id = pg_temp.v('c2')), 'já estava paga', 'e a cobrança ganha um alerta');

-- Trocar de conta mantém a antiga recebendo avisos
insert into t select 'int_a2', public.salvar_integracao_cobranca(pg_temp.v('ten_a'), 'asaas', 'producao', '222', 'Conta PJ', 'cifrada2');
select is((select count(*)::int from public.integracoes_cobranca where ativo), 1, 'só uma conexão ativa');
select isnt(pg_temp.v('int_a2'), pg_temp.v('int_a'), 'outra conta é outra conexão');
select is(pg_temp.evento(repeat('a', 64), 'e9', null, null, '{"externo_id":"pay_2"}'), 'processado', 'conta antiga continua recebendo avisos');

-- ---------------------------------------------------------------- papéis
select pg_temp.ana();
insert into t select 'cv2', public.criar_convite('tiago@a.com', 'tecnico');
insert into t select 'cv3', public.criar_convite('bia@a.com', 'atendente');
insert into t select 'cv4', public.criar_convite('caio@a.com', 'contador');
select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select public.aceitar_convite(pg_temp.s('cv2'));
select is((select count(*)::int from public.lancamentos) + (select count(*)::int from public.cobrancas), 0, 'técnico não vê o financeiro');
select pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'bia@a.com');
select public.aceitar_convite(pg_temp.s('cv3'));
select ok((select count(*) filter (where tipo = 'receber') > 0 and count(*) filter (where tipo = 'pagar') = 0 from public.lancamentos),
  'atendente só vê o que é a receber');
select throws_ok($$ select public.criar_lancamento('{"tipo":"pagar","descricao":"Luz","categoria":"contas_consumo","valor":1,"vencimento":"2027-01-01"}') $$,
  '42501', null, 'atendente não lança conta a pagar');
select throws_ok($$ select public.desfazer_baixa(pg_temp.v('l1'), 'Teste') $$, '42501', null, 'atendente não desfaz pagamento');
select throws_ok($$ select public.desconectar_cobranca() $$, '42501', null, 'atendente não desconecta o serviço');
select pg_temp.login('00000000-0000-0000-0000-0000000000a4', 'caio@a.com');
select public.aceitar_convite(pg_temp.s('cv4'));
select ok((select count(*) > 0 from public.lancamentos where tipo = 'pagar'), 'contador consulta');
select throws_ok($$ select public.cancelar_lancamento((select id from public.lancamentos where status = 'aberto' limit 1), 'Teste') $$, '42501', null,
  'contador não altera');

-- ---------------------------------------------------------------- empresa B
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
insert into t select 'ten_b', public.current_tenant_id();
select is((select count(*)::int from public.lancamentos) + (select count(*)::int from public.cobrancas)
  + (select count(*)::int from public.integracoes_cobranca), 0, 'outra empresa não vê nada');
select throws_ok($$ select public.baixar_lancamento(pg_temp.v('l1'), 1, public.hoje_sp(), 'pix', 'desconto') $$, 'P0002', null, 'nem dá baixa');
select throws_ok($$ select public.gerar_receber_os(pg_temp.v('os1')) $$, 'P0002', null, 'nem gera conta da OS alheia');
select pg_temp.servidor();
insert into t select 'int_b', public.salvar_integracao_cobranca(pg_temp.v('ten_b'), 'asaas', 'teste', '333', 'Conta B', 'x');
update public.integracoes_cobranca_credenciais set webhook_token_hash = repeat('b', 64) where integracao_id = pg_temp.v('int_b');
select is(pg_temp.evento(repeat('b', 64), 'z1', 'estornada', pg_temp.s('c1'), '{"externo_id":"pay_1"}'), 'ignorado',
  'o token de uma empresa não mexe na cobrança de outra');
select throws_ok($$ select public.cobranca_gravar_situacao(pg_temp.v('ten_b'), pg_temp.v('c1'), 'recebida', '{}') $$, 'P0002', null,
  'gravação confere a empresa');

select * from finish();
rollback;
