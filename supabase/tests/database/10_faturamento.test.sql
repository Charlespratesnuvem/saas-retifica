-- Faturamento automático: quando a OS entra na fila, emissão sem usuário,
-- pendências, modo de teste x produção, Faturar OS, custos e isolamento.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(46);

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
  perform public.avancar_os(v_os, 'em_execucao');
  return v_os;
end;
$$;



create or replace function pg_temp.pagar(p_os uuid) returns void language sql as $$
  select public.baixar_lancamento(id, valor, public.hoje_sp(), 'pix') from public.lancamentos where os_id = p_os and status = 'aberto' $$;

select pg_temp.ana();
select public.criar_empresa('Retífica A', 'Retífica A Ltda', '11.222.333/0001-81');
insert into t select 'ta', public.current_tenant_id();
insert into t select 'conv', public.criar_convite('bia@a.com', 'atendente');
select pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'bia@a.com');
select public.aceitar_convite(pg_temp.s('conv'));
select pg_temp.ana();
update public.checklist_modelos set fotos_minimas = 0;
select public.criar_ficha_padrao((select id from public.modelos_motor where modelo = 'OM 366'));
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Carlos Pereira', '52998224725');
insert into t select 'cli', id from public.clientes;

select is((select emissao_automatica from public.fiscal_config), false, 'emissão automática nasce desligada');
update public.fiscal_config set emissao_automatica = true;

-- ---------------------------------------------------------------- fila
insert into t select 'os1', pg_temp.os_aprovada(pg_temp.v('cli'), 100);
select pg_temp.pagar(pg_temp.v('os1'));
select is((select count(*)::int from public.faturamentos), 0, 'pagou antes de ficar pronta: ainda não fatura');
select public.avancar_os(pg_temp.v('os1'), 'pronta');
select is((select motivo || '/' || status || '/' || ambiente from public.faturamentos), 'pagamento/pendente/homologacao', 'paga e pronta entra na fila');

insert into t select 'os2', pg_temp.os_aprovada(pg_temp.v('cli'), 200);
select public.avancar_os(pg_temp.v('os2'), 'pronta');
select is((select count(*)::int from public.faturamentos where os_id = pg_temp.v('os2')), 0, 'pronta sem pagar não fatura');
select public.baixar_lancamento((select id from public.lancamentos where os_id = pg_temp.v('os2')), 50, public.hoje_sp(), 'pix', 'aberto');
select is((select count(*)::int from public.faturamentos where os_id = pg_temp.v('os2')), 0, 'pagamento parcial não fatura');
select public.avancar_os(pg_temp.v('os2'), 'entregue');
select is((select motivo from public.faturamentos where os_id = pg_temp.v('os2')), 'entrega', 'entregue fatura mesmo com valor em aberto');

select throws_ok($$ insert into public.faturamentos (os_id, tenant_id, motivo, ambiente) values (pg_temp.v('os1'), pg_temp.v('ta'), 'manual', 'producao') $$, '42501', null, 'fila não se grava direto');
select throws_ok($$ select * from public.faturamento_preparar(pg_temp.v('ta'), pg_temp.v('os1')) $$, '42501', null, 'rotina é só do servidor');
select throws_ok($$ select public.fiscal_reservar_envio(pg_temp.v('ta'), gen_random_uuid()) $$, '42501', null, 'envio interno é só do servidor');

-- ---------------------------------------------------------------- rotina
select pg_temp.servidor();
select is((select count(*)::int from public.faturamento_reservar(pg_temp.v('ta'), null, 10)), 2, 'reserva as duas');
select is((select count(*)::int from public.faturamento_reservar(pg_temp.v('ta'), null, 10)), 0, 'e não repete');
select is((select count(*)::int from public.faturamento_preparar(pg_temp.v('ta'), pg_temp.v('os1'))), 0, 'com pendência não envia');
select is((select status from public.faturamentos where os_id = pg_temp.v('os1')), 'conferir', 'fica para conferência');
select ok((select mensagem like '%Conecte o serviço de emissão%' from public.faturamentos where os_id = pg_temp.v('os1')), 'dizendo o que falta');
select is((select count(*)::int from public.notas_fiscais where os_id = pg_temp.v('os1') and status = 'rascunho'), 1, 'e o rascunho já existe');
update public.fiscal_config set provedor = 'focusnfe', empresa_externa_id = '1', certificado_valido_ate = now() + interval '90 days', aliquota_servicos_manual = 10 where tenant_id = pg_temp.v('ta');
select pg_temp.ana();
update public.tenants set cep = '01001000', logradouro = 'Rua A', numero = '1', bairro = 'Centro', cidade = 'São Paulo', uf = 'SP', codigo_ibge = '3550308';
select pg_temp.servidor();
select is((select count(*)::int from public.faturamento_preparar(pg_temp.v('ta'), pg_temp.v('os1'))), 1, 'corrigido, envia sozinho');
select is((select status || '/' || numero from public.notas_fiscais where os_id = pg_temp.v('os1')), 'processando/1', 'nota numerada e em envio');
select is((select status from public.faturamentos where os_id = pg_temp.v('os1')), 'concluido', 'faturamento concluído');
select is((select count(*)::int from public.faturamento_preparar(pg_temp.v('ta'), pg_temp.v('os1'))), 0, 'chamar de novo não duplica');
select is((select count(*)::int from public.notas_fiscais where os_id = pg_temp.v('os1')), 1, 'continua uma nota');
select throws_ok($$ select * from public.faturamento_preparar(gen_random_uuid(), pg_temp.v('os1')) $$, 'P0002', null, 'empresa errada não fatura');

-- Forma de pagamento
select is(public.fiscal_forma_pagamento_os(pg_temp.v('ta'), pg_temp.v('os1')), '17', 'paga no Pix');
select is(public.fiscal_forma_pagamento_os(pg_temp.v('ta'), pg_temp.v('os2')), '91', 'com saldo em aberto é pagamento posterior');

-- Ligar a produção não emite o que ficou do modo de teste
select pg_temp.ana();
select public.conferir_dados_fiscais();
select public.definir_ambiente_fiscal('producao');
reset role;
update public.faturamentos set proxima_em = now();
select pg_temp.servidor();
select is((select count(*)::int from public.faturamento_reservar(pg_temp.v('ta'), null, 10)), 0, 'nada antigo sai em produção sozinho');
select pg_temp.ana();
select public.avancar_os(pg_temp.v('os1'), 'entregue');
select is((select ambiente || '/' || status from public.faturamentos where os_id = pg_temp.v('os1')), 'producao/pendente', 'entregue depois da produção: sai a nota de verdade');

-- Desligada
update public.fiscal_config set emissao_automatica = false;
insert into t select 'os3', pg_temp.os_aprovada(pg_temp.v('cli'), 300);
select public.avancar_os(pg_temp.v('os3'), 'pronta');
insert into t select 'os4', pg_temp.os_aprovada(pg_temp.v('cli'), 400);
select pg_temp.pagar(pg_temp.v('os4'));
select public.avancar_os(pg_temp.v('os4'), 'pronta');
select is((select count(*)::int from public.faturamentos where os_id = pg_temp.v('os4')), 0, 'desligada, não fatura sozinha');

-- ---------------------------------------------------------------- Faturar OS
select throws_ok($$ select * from public.faturar_os(pg_temp.v('os3'), 3, public.hoje_sp() + 30, true, true) $$, '22023', 'Conecte um serviço de cobrança em Configurações antes de cobrar', 'boleto exige serviço conectado');
select throws_ok($$ select * from public.faturar_os(pg_temp.v('os3'), 1, public.hoje_sp() - 1, false, true) $$, '22023', null, 'vencimento no passado');
reset role;
insert into public.integracoes_cobranca (tenant_id, provedor, ambiente, conta_externa_id) values (pg_temp.v('ta'), 'asaas', 'teste', '1');
select pg_temp.ana();
select is((select count(*)::int from public.faturar_os(pg_temp.v('os3'), 3, public.hoje_sp() + 30, true, true)), 3, 'três contas a cobrar');
select is((select sum(valor) || '/' || count(*) from public.lancamentos where os_id = pg_temp.v('os3')), '300.00/3', 'parcelas somam a OS');
select is((select motivo from public.faturamentos where os_id = pg_temp.v('os3')), 'manual', 'pede as notas mesmo com o automático desligado');
select throws_ok($$ select * from public.faturar_os(pg_temp.v('os3'), 2, public.hoje_sp() + 30, true, true) $$, '22023', null, 'não parcela duas vezes');
select public.iniciar_cobranca((select id from public.lancamentos where os_id = pg_temp.v('os3') order by parcela limit 1), 'boleto');
reset role;
update public.cobrancas set status = 'pendente';
select pg_temp.ana();
select is((select count(*)::int from public.faturar_os(pg_temp.v('os3'), 1, public.hoje_sp() + 5, true, false)), 2, 'repetir cobra só o que falta');
select pg_temp.servidor();
select is((select count(*)::int from public.faturamento_reservar(pg_temp.v('ta'), pg_temp.v('os3'), 1)), 1, 'servidor pega o pedido manual');
select is((select count(*)::int from public.faturamento_preparar(pg_temp.v('ta'), pg_temp.v('os3'))), 1, 'e a nota sai antes do pagamento');
select pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'bia@a.com');
select throws_ok($$ select * from public.faturar_os(pg_temp.v('os3'), 1, public.hoje_sp(), false, true) $$, '42501', null, 'atendente não fatura');
select throws_ok($$ select public.resultado_os(pg_temp.v('os3')) $$, '42501', null, 'nem vê custos');
select throws_ok($$ select public.lancar_custo_os(pg_temp.v('os3'), 'Solda', 'servicos_terceiros', 40, public.hoje_sp()) $$, '42501', null, 'nem lança custo');

-- ---------------------------------------------------------------- custos
select pg_temp.ana();
select lives_ok($$ select public.lancar_custo_os(pg_temp.v('os3'), 'Solda do bloco', 'servicos_terceiros', 40, public.hoje_sp()) $$, 'custo de terceiro');
select is((select tipo || '/' || status from public.lancamentos where custo_os_id = pg_temp.v('os3')), 'pagar/aberto', 'vira conta a pagar');
select is((public.resultado_os(pg_temp.v('os3')) ->> 'lucro')::numeric, 260.00, 'lucro desconta o custo');
select throws_ok($$ select public.lancar_custo_os(pg_temp.v('os3'), 'Solda', 'servicos_pecas', 40, public.hoje_sp()) $$, '23514', null, 'categoria de receita não é custo');

-- ---------------------------------------------------------------- isolamento
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.faturamentos), 0, 'B não vê a fila de A');
select throws_ok($$ select * from public.faturar_os(pg_temp.v('os3'), 1, public.hoje_sp(), false, true) $$, 'P0002', null, 'B não fatura OS de A');
select throws_ok($$ select public.resultado_os(pg_temp.v('os3')) $$, 'P0002', null, 'nem vê o resultado');
select throws_ok($$ select public.lancar_custo_os(pg_temp.v('os3'), 'Solda', 'servicos_terceiros', 40, public.hoje_sp()) $$, 'P0002', null, 'nem lança custo');

select * from finish();
rollback;
