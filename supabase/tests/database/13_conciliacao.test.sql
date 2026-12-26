-- Conciliação bancária: extrato sem repetição, par certo automático, conferência
-- na tela, extrato do serviço de cobrança, papéis e isolamento.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(68);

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

create or replace function pg_temp.l(p_id text, p_dias int, p_valor numeric, p_desc text) returns jsonb language sql as $$
  select jsonb_build_object('externo_id', p_id, 'data', public.hoje_sp() - p_dias, 'valor', p_valor, 'descricao', p_desc) $$;
create or replace function pg_temp.enviar(p_conta text, variadic p_linhas jsonb[]) returns jsonb language sql as $$
  select public.importar_extrato(jsonb_build_object('identificacao', p_conta, 'nome', 'Banco ' || p_conta, 'saldo', 10,
    'saldo_em', public.hoje_sp()), to_jsonb(p_linhas)) $$;
create or replace function pg_temp.conta(p_tipo text, p_desc text, p_valor numeric, p_parte uuid default null, p_extra jsonb default '{}')
returns uuid language sql as $$
  select public.criar_lancamento(jsonb_build_object('tipo', p_tipo, 'descricao', p_desc, 'valor', p_valor,
    'categoria', case p_tipo when 'receber' then 'servicos_pecas' else 'compra_pecas' end, 'vencimento', public.hoje_sp() + 5,
    case p_tipo when 'receber' then 'cliente_id' else 'fornecedor_id' end, p_parte) || p_extra) $$;
create or replace function pg_temp.lin(p text) returns uuid language sql security definer as $$
  select id from public.extrato_linhas where externo_id = p order by created_at desc limit 1 $$;
create or replace function pg_temp.sit(p text) returns text language sql security definer as $$
  select situacao || coalesce('/' || motivo, '') from public.extrato_linhas where externo_id = p order by created_at desc limit 1 $$;
create or replace function pg_temp.st(p text) returns text language sql security definer as $$
  select status || coalesce('/' || valor_pago || '/' || forma_pagamento, '') from public.lancamentos where id = pg_temp.v(p) $$;

-- ---------------------------------------------------------------- empresa A
select pg_temp.ana();
select public.criar_empresa('Retífica A');
insert into t select 'ten_a', public.current_tenant_id();
insert into public.clientes (tipo, nome, cpf_cnpj) values
  ('pf', 'Carlos Pereira', '52998224725'), ('pf', 'Maria de Souza Lima', '11144477735');
insert into t select 'carlos', id from public.clientes where nome like 'Carlos%';
insert into t select 'maria', id from public.clientes where nome like 'Maria%';
insert into public.fornecedores (nome, nome_fantasia, cpf_cnpj) values ('Distribuidora Diesel Ltda', 'DieselPeças', '60746948000112');
insert into t select 'forn', id from public.fornecedores;

-- Reconhecimento
select pg_temp.servidor();
select ok(public.extrato_cita(public.extrato_texto('Pix recebido - CARLOS PEREIRA DA SILVA'), 'Carlos Pereira', null), 'nome completo');
select ok(not public.extrato_cita(public.extrato_texto('Pix recebido - CARLOS ANDRADE'), 'Carlos Pereira', null), 'só o primeiro nome não basta');
select ok(public.extrato_cita(public.extrato_texto('PIX MARIA DE SOUZA LI'), 'Maria de Souza Lima Costa', null) is false, 'duas palavras de quatro não bastam');
select ok(public.extrato_cita(public.extrato_texto('PIX MARIA DE SOUZA LIMA CO'), 'Maria de Souza Lima Costa', null), 'nome cortado com três palavras');
select ok(public.extrato_cita(public.extrato_texto('TED 529.982.247-25'), 'Outro Nome', '52998224725'), 'documento com pontuação');
select ok(not public.extrato_cita(public.extrato_texto('PIX CARLOS'), 'Carlos', null), 'nome de uma palavra não identifica');

-- Importação sem repetição
select pg_temp.ana();
select is(pg_temp.enviar('1', pg_temp.l('a1', 3, 10, 'Um'), pg_temp.l('a2', 3, 10, 'Um'), pg_temp.l('a3', 2, -5, 'Dois')) ->> 'novas', '3', 'duas linhas iguais no mesmo arquivo valem');
select is(pg_temp.enviar('1', pg_temp.l('a1', 3, 10, 'Um'), pg_temp.l('a2', 3, 10, 'Um'), pg_temp.l('a3', 2, -5, 'Dois'), pg_temp.l('a4', 1, 7, 'Três')) ->> 'novas', '1', 'mesmo período: só entra o novo');
select is(pg_temp.enviar('1', pg_temp.l('z1', 3, 10, 'Um'), pg_temp.l('z2', 3, 10, 'Um'), pg_temp.l('z3', 3, 10, 'Um')) ->> 'novas', '1', 'banco trocou os códigos: só entra a linha a mais');
select is(pg_temp.enviar('1', pg_temp.l('f1', -2, 10, 'Agendado')) ->> 'novas', '0', 'lançamento futuro fica de fora');
select is((select count(*)::int from public.contas_bancarias), 1, 'a mesma conta não duplica');

-- Baixa automática com identificação
insert into t select 'r1', pg_temp.conta('receber', 'Retífica', 800, pg_temp.v('carlos'));
select pg_temp.enviar('1', pg_temp.l('b1', 0, 800, 'PIX RECEBIDO CARLOS PEREIRA'));
select is(pg_temp.sit('b1'), 'conciliada', 'valor e cliente batem');
select is(pg_temp.st('r1'), 'pago/800.00/pix', 'a conta recebe baixa com a forma do extrato');

insert into t select 'r2', pg_temp.conta('receber', 'Outro serviço', 333, pg_temp.v('carlos'));
select pg_temp.enviar('1', pg_temp.l('b2', 0, 333, 'PIX RECEBIDO JOANA PRADO'));
select is(pg_temp.sit('b2') || ' ' || pg_temp.st('r2'), 'pendente aberto', 'só o valor igual não dá baixa');
select is((select sugestoes -> 0 ->> 'id' from public.extrato_sugestoes(array[pg_temp.lin('b2')])), pg_temp.s('r2'), 'mas vira sugestão');

insert into t select 'r3', pg_temp.conta('receber', 'Serviço A', 450, pg_temp.v('maria'));
insert into t select 'r4', pg_temp.conta('receber', 'Serviço B', 450, pg_temp.v('maria'));
select pg_temp.enviar('1', pg_temp.l('b3', 0, 450, 'PIX MARIA DE SOUZA LIMA'));
select is(pg_temp.sit('b3'), 'pendente', 'duas contas possíveis: a pessoa escolhe');
select is((select jsonb_array_length(sugestoes) from public.extrato_sugestoes(array[pg_temp.lin('b3')])), 2, 'as duas aparecem');

insert into t select 'p1', pg_temp.conta('receber', 'Parcelado', 600, pg_temp.v('carlos'), '{"modo":"parcelado","quantidade":3}');
select pg_temp.enviar('1', pg_temp.l('b4', 0, 200, 'PIX CARLOS PEREIRA'));
select is((select string_agg(status, ',' order by parcela) from public.lancamentos where descricao = 'Parcelado'), 'pago,aberto,aberto', 'parcelas iguais: paga a mais antiga');

insert into t select 'r5', pg_temp.conta('receber', 'Pago antes de lançar', 77, pg_temp.v('carlos'));
select pg_temp.enviar('1', pg_temp.l('b5', 3, 77, 'PIX CARLOS PEREIRA'));
select is(pg_temp.st('r5'), 'aberto', 'pagamento anterior ao lançamento não dá baixa sozinho');

insert into t select 'd1', pg_temp.conta('pagar', 'NF 10', 900, pg_temp.v('forn'));
select pg_temp.enviar('1', pg_temp.l('b6', 0, -900, 'PAGAMENTO BOLETO DISTRIBUIDORA DIESEL'));
select is(pg_temp.st('d1'), 'pago/900.00/boleto', 'conta a pagar pelo fornecedor');

-- Conta já paga à mão
insert into t select 'm1', pg_temp.conta('receber', 'Balcão', 123, pg_temp.v('maria'));
select public.baixar_lancamento(pg_temp.v('m1'), 123, public.hoje_sp() - 1, 'pix');
select pg_temp.enviar('1', pg_temp.l('c1', 0, 123, 'PIX JOSE MARIDO'));
select is(pg_temp.sit('c1'), 'conciliada', 'já paga e única com o valor');
insert into t select 'm2', pg_temp.conta('receber', 'Balcão 2', 124, pg_temp.v('maria'));
select public.baixar_lancamento(pg_temp.v('m2'), 124, public.hoje_sp(), 'dinheiro');
select pg_temp.enviar('1', pg_temp.l('c2', 0, 124, 'PIX MARIA DE SOUZA LIMA'));
select is(pg_temp.sit('c2'), 'pendente', 'paga em dinheiro não passa pelo banco');
insert into t select 'm3', pg_temp.conta('receber', 'Balcão 3', 125, pg_temp.v('maria'));
select public.baixar_lancamento(pg_temp.v('m3'), 125, public.hoje_sp(), 'pix');
select pg_temp.enviar('1', pg_temp.l('c3', 0, 125, 'PIX X'), pg_temp.l('c4', 1, 125, 'PIX Y'));
select is(pg_temp.sit('c3') || pg_temp.sit('c4'), 'pendentependente', 'dois movimentos com o mesmo valor: não adivinha');

-- Conferência na tela
select public.conciliar_linha(pg_temp.lin('b2'), array[pg_temp.v('r2')]);
select is(pg_temp.sit('b2') || ' ' || pg_temp.st('r2'), 'conciliada pago/333.00/pix', 'aceitar a sugestão dá baixa');
select throws_like($$ select public.conciliar_linha(pg_temp.lin('b2'), array[pg_temp.v('r3')]) $$, 'Este movimento já foi conferido', 'não confere duas vezes');
select throws_like($$ select public.conciliar_linha(pg_temp.lin('b3'), array[pg_temp.v('r2')]) $$, 'Uma das contas já está ligada%', 'uma conta, um movimento');
select throws_ok($$ select public.conciliar_linha(pg_temp.lin('b3'), array[pg_temp.v('d1')]) $$, 'P0002', null, 'entrada não quita conta a pagar');

select pg_temp.enviar('1', pg_temp.l('e1', 0, 900, 'PIX MARIA'));
select public.conciliar_linha(pg_temp.lin('e1'), array[pg_temp.v('r3'), pg_temp.v('r4')]);
select is(pg_temp.st('r3') || ' ' || pg_temp.st('r4'), 'pago/450.00/pix pago/450.00/pix', 'um Pix quita duas contas');

insert into t select 'g1', pg_temp.conta('receber', 'Cartão', 1000, pg_temp.v('maria'));
select pg_temp.enviar('1', pg_temp.l('g1', 0, 960, 'CREDITO MAQUININHA'));
select throws_like($$ select public.conciliar_linha(pg_temp.lin('g1'), array[pg_temp.v('g1')]) $$, 'A soma das contas não bate%', 'diferença precisa de explicação');
select throws_like($$ select public.conciliar_linha(pg_temp.lin('g1'), array[pg_temp.v('g1')], 'juros') $$, 'A soma das contas não bate%', 'juros não explica valor menor');
select public.conciliar_linha(pg_temp.lin('g1'), array[pg_temp.v('g1')], 'taxa');
select is(pg_temp.st('g1'), 'pago/1000.00/cartao_credito', 'a conta é paga inteira');
select is((select valor from public.lancamentos where descricao = 'Taxa: CREDITO MAQUININHA'), 40.00, 'e a taxa da maquininha vira despesa');
select public.desfazer_conciliacao(pg_temp.lin('g1'));
select is(pg_temp.st('g1') || ' ' || (select status from public.lancamentos where descricao = 'Taxa: CREDITO MAQUININHA'), 'aberto cancelado', 'desfazer reabre a conta e cancela a taxa');
select public.conciliar_linha(pg_temp.lin('g1'), array[pg_temp.v('g1')], 'aberto');
select is((select string_agg(status || valor, ',' order by valor desc) from public.lancamentos where descricao = 'Cartão'), 'pago960.00,aberto40.00', 'restante continua em aberto');

insert into t select 'j1', pg_temp.conta('receber', 'Com juros', 100, pg_temp.v('maria'));
select pg_temp.enviar('1', pg_temp.l('j1', 0, 103, 'PIX M'));
select public.conciliar_linha(pg_temp.lin('j1'), array[pg_temp.v('j1')], 'juros');
select is(pg_temp.st('j1'), 'pago/103.00/pix', 'juros');

select pg_temp.enviar('1', pg_temp.l('h1', 0, -12.9, 'TARIFA MENSAL'));
select throws_like($$ select public.lancar_da_linha(pg_temp.lin('h1'), 'Tarifa', 'servicos_pecas') $$, 'Escolha a categoria', 'categoria do tipo errado');
select public.lancar_da_linha(pg_temp.lin('h1'), 'Tarifa do banco', 'taxas_bancarias');
select is((select tipo || status || valor from public.lancamentos where descricao = 'Tarifa do banco'), 'pagarpago12.90', 'lança a tarifa já paga');

-- Transferência entre contas
select pg_temp.enviar('2', pg_temp.l('t1', 1, 5000, 'TED RECEBIDA'));
select pg_temp.enviar('1', pg_temp.l('t2', 1, -5000, 'TED ENVIADA'));
select ok((select transferencia from public.extrato_sugestoes(array[pg_temp.lin('t2')])), 'percebe a transferência');
select public.ignorar_linha(pg_temp.lin('t2'), 'transferencia');
select is(pg_temp.sit('t1') || ' ' || pg_temp.sit('t2'), 'ignorada/transferencia ignorada/transferencia', 'as duas pontas saem juntas');
select throws_like($$ select public.ignorar_linha(pg_temp.lin('c3'), 'outro') $$, 'Informe o motivo', 'ignorar exige motivo');

-- Desfazer pelo Financeiro solta o extrato e a rotina não repete
select public.desfazer_baixa(pg_temp.v('r1'), 'Era outro cliente');
select is(pg_temp.sit('b1') || ' ' || pg_temp.st('r1'), 'pendente aberto', 'desfazer a baixa devolve o movimento');
select pg_temp.servidor();
select public.extrato_conciliar(pg_temp.v('ten_a'));
select is(pg_temp.sit('b1'), 'pendente', 'e a rotina não concilia de novo sozinha');

-- Repetição
select pg_temp.ana();
select pg_temp.enviar('1', pg_temp.l('b2', 0, 333, 'PIX RECEBIDO JOANA PRADO'), pg_temp.l('k1', 0, 333, 'PIX RECEBIDO JOANA PRADO'));
select ok((select repetida from public.extrato_sugestoes(array[pg_temp.lin('k1')])), 'avisa possível pagamento em dobro');

-- Conta lançada depois do extrato: a rotina acha o par
select pg_temp.enviar('1', pg_temp.l('n1', 0, 678, 'PIX CARLOS PEREIRA'));
insert into t select 'n1', pg_temp.conta('receber', 'Depois', 678, pg_temp.v('carlos'));
select pg_temp.servidor();
select public.extrato_conciliar_pendentes();
select is(pg_temp.st('n1'), 'pago/678.00/pix', 'conta lançada depois do extrato');

-- ---------------------------------------------------------------- serviço de cobrança
insert into t select 'int_a', public.salvar_integracao_cobranca(pg_temp.v('ten_a'), 'asaas', 'producao', '111', 'Conta A', 'cifrada');
insert into t select 'cb', conta_id from public.extrato_reservar_sincronizacao('1 hour', 5, pg_temp.v('ten_a'));
select is((select nome from public.contas_bancarias where id = pg_temp.v('cb')), 'Asaas', 'a conta nasce da conexão');
select is((select count(*)::int from public.extrato_reservar_sincronizacao('1 hour', 5)), 0, 'não lê de novo antes da hora');

select pg_temp.ana();
insert into t select 'q1', pg_temp.conta('receber', 'Cobrada', 500, pg_temp.v('carlos'));
insert into t select 'cob', public.iniciar_cobranca(pg_temp.v('q1'), 'pix');
select pg_temp.enviar('1', pg_temp.l('q0', 0, 500, 'PIX CARLOS PEREIRA'));
select is(pg_temp.st('q1'), 'aberto', 'conta com cobrança aberta não recebe baixa pelo extrato');
select ok((select (sugestoes -> 0 ->> 'cobranca_aberta')::boolean from public.extrato_sugestoes(array[pg_temp.lin('q0')])), 'mas a tela avisa');
select pg_temp.servidor();
select public.cobranca_gravar_situacao(pg_temp.v('ten_a'), pg_temp.v('cob'), 'pendente', '{"externo_id":"pay_1"}');
create or replace function pg_temp.asaas(p_id text, p_valor numeric, p_nat text, p_pay text) returns jsonb language sql as $$
  select pg_temp.l(p_id, 0, p_valor, 'Movimento ' || p_id) || jsonb_build_object('natureza', p_nat, 'cobranca_externa_id', p_pay) $$;
select public.extrato_receber(pg_temp.v('ten_a'), pg_temp.v('cb'), jsonb_build_array(
  pg_temp.asaas('x1', 500, 'cobranca', 'pay_1'), pg_temp.asaas('x2', -1.99, 'taxa_cobranca', 'pay_1'),
  pg_temp.asaas('x3', -0.55, 'taxa', null), pg_temp.asaas('x4', 90, 'cobranca', 'pay_fora')), 100);
select public.extrato_conciliar(pg_temp.v('ten_a'));
select is(pg_temp.sit('x1') || pg_temp.sit('x2'), 'pendentependente', 'aviso perdido: espera a cobrança');
select is((select array_agg(c) from public.extrato_cobrancas_desatualizadas(pg_temp.v('ten_a'), pg_temp.v('cb')) c), array[pg_temp.v('cob')], 'e diz qual consultar');
select public.cobranca_gravar_situacao(pg_temp.v('ten_a'), pg_temp.v('cob'), 'recebida', '{"valor":500,"valor_liquido":498.01,"forma":"pix"}');
select public.extrato_conciliar(pg_temp.v('ten_a'));
select is(pg_temp.sit('x1') || ' ' || pg_temp.sit('x2'), 'conciliada conciliada/taxa_cobranca', 'cobrança e taxa conferidas');
select is((select count(*)::int from public.lancamentos where valor = 1.99), 0, 'taxa já descontada não vira despesa');
select is((select status || categoria from public.lancamentos where valor = 0.55), 'pagotaxas_bancarias', 'taxa avulsa vira despesa paga');
select is(pg_temp.sit('x4'), 'pendente', 'cobrança criada fora do sistema fica para conferir');
select pg_temp.ana();
select throws_like($$ select public.desfazer_conciliacao(pg_temp.lin('x1')) $$, 'Este movimento veio da cobrança online%', 'segue a cobrança');
select pg_temp.servidor();
select public.cobranca_gravar_situacao(pg_temp.v('ten_a'), pg_temp.v('cob'), 'estornada', '{}');
select public.extrato_receber(pg_temp.v('ten_a'), pg_temp.v('cb'), jsonb_build_array(pg_temp.asaas('x5', -500, 'estorno', 'pay_1')), null);
select public.extrato_conciliar(pg_temp.v('ten_a'));
select is(pg_temp.sit('x1') || ' ' || pg_temp.sit('x5'), 'conciliada/estorno conciliada/estorno', 'estorno anula a entrada');
select is((select status from public.lancamentos where valor = 1.99), 'pago', 'e a taxa perdida vira despesa');

-- ---------------------------------------------------------------- papéis
select pg_temp.ana();
insert into t select 'cv3', public.criar_convite('bia@a.com', 'atendente');
insert into t select 'cv4', public.criar_convite('caio@a.com', 'contador');
select pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'bia@a.com');
select public.aceitar_convite(pg_temp.s('cv3'));
select is((select count(*)::int from public.extrato_linhas) + (select count(*)::int from public.contas_bancarias)
  + (select count(*)::int from public.extrato_sugestoes(array[pg_temp.lin('c3')])), 0, 'atendente não vê o extrato');
select throws_ok($$ select pg_temp.enviar('9', pg_temp.l('w', 0, 1, 'x')) $$, '42501', null, 'nem envia');
select throws_ok($$ select public.ignorar_linha(pg_temp.lin('c3'), 'transferencia') $$, '42501', null, 'nem confere');
select pg_temp.login('00000000-0000-0000-0000-0000000000a4', 'caio@a.com');
select public.aceitar_convite(pg_temp.s('cv4'));
select ok((select count(*) > 0 from public.extrato_linhas), 'contador consulta');
select throws_ok($$ select public.desfazer_conciliacao(pg_temp.lin('b2')) $$, '42501', null, 'contador não altera');
select throws_ok($$ update public.extrato_linhas set situacao = 'ignorada' $$, '42501', null, 'ninguém escreve direto');
select throws_ok($$ select public.extrato_conciliar(pg_temp.v('ten_a')) $$, '42501', null, 'rotina é só do servidor');

-- ---------------------------------------------------------------- empresa B
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.extrato_linhas) + (select count(*)::int from public.contas_bancarias)
  + (select count(*)::int from public.extrato_vinculos)
  + (select count(*)::int from public.extrato_sugestoes(array[pg_temp.lin('c3')])), 0, 'outra empresa não vê nada');
select throws_ok($$ select public.conciliar_linha(pg_temp.lin('c3'), array[pg_temp.v('r5')]) $$, 'P0002', null, 'nem confere movimento alheio');
insert into t select 'b_r', pg_temp.conta('receber', 'Da B', 10);
select pg_temp.enviar('1', pg_temp.l('bb', 0, 77, 'PIX CARLOS PEREIRA'));
select is(pg_temp.st('r5'), 'aberto', 'extrato de B não paga conta de A');
select throws_ok($$ select public.conciliar_linha(pg_temp.lin('bb'), array[pg_temp.v('r5')]) $$, 'P0002', null, 'nem por escolha');

select * from finish();
rollback;
