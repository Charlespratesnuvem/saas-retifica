-- Fase 5: CNPJ alfanumérico, OS separada em notas, papéis (contador corrige, não
-- emite), Simples, envio sem repetição, conserto, recebidas e isolamento.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(104);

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


create or replace function pg_temp.como(p text) returns void language sql as $$
  select case p
    when 'tiago' then pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com')
    when 'bia' then pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'bia@a.com')
    when 'caio' then pg_temp.login('00000000-0000-0000-0000-0000000000a4', 'caio@a.com')
    when 'bruno' then pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com')
    else pg_temp.ana() end $$;

-- ---------------------------------------------------------------- documentos
select ok(public.documento_valido('12ABC34501DE35'), 'CNPJ alfanumérico do exemplo da Receita');
select ok(not public.documento_valido('12ABC34501DE36'), 'dígito errado no alfanumérico');
select ok(public.documento_valido('11222333000181'), 'CNPJ numérico continua valendo');
select ok(public.documento_valido('52998224725'), 'CPF continua valendo');
select ok(not public.documento_valido('12abc34501de35'), 'minúsculas são recusadas');

-- ---------------------------------------------------------------- empresa A
select pg_temp.ana();
select public.criar_empresa('Retífica A', 'Retífica A Ltda', '12.abc.345/01de-35');
insert into t select 'ta', public.current_tenant_id();
select is((select cnpj from public.tenants), '12ABC34501DE35', 'empresa com CNPJ alfanumérico');
select is((select ambiente || regime_tributario from public.fiscal_config), 'homologacao1', 'começa em homologação no Simples');
select is((select count(*)::int from public.grupos_fiscais), 3, 'grupos fiscais padrão');
select is((select count(*)::int from public.grupos_fiscais where padrao), 2, 'um padrão por tipo');

insert into t select 'conv_' || papel, public.criar_convite(email, papel)
from (values ('tiago@a.com', 'tecnico'), ('bia@a.com', 'atendente'), ('caio@a.com', 'contador')) x(email, papel);
select pg_temp.como('tiago'); select public.aceitar_convite(pg_temp.s('conv_tecnico'));
select pg_temp.como('bia'); select public.aceitar_convite(pg_temp.s('conv_atendente'));
select pg_temp.como('caio'); select public.aceitar_convite(pg_temp.s('conv_contador'));
select pg_temp.ana();

update public.checklist_modelos set fotos_minimas = 0;
select public.criar_ficha_padrao((select id from public.modelos_motor where modelo = 'OM 366'));
update public.tenants set cep = '01001000', logradouro = 'Rua A', numero = '1', bairro = 'Centro', cidade = 'São Paulo', uf = 'SP', codigo_ibge = '3550308';
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Carlos Pereira', '52998224725');
insert into t select 'cli', id from public.clientes;
insert into public.servicos (codigo, descricao, unidade, preco) values ('RET', 'Retífica de bloco', 'un', 100);
insert into public.pecas (codigo, descricao, unidade, preco_venda) values ('PIS', 'Pistão', 'un', 100);
insert into t select 'peca', id from public.pecas;
insert into t select 'serv', id from public.servicos where codigo = 'RET';

-- OS com serviços, peças da retífica, peça do cliente e desconto
insert into t select 'os', pg_temp.os_aprovada(pg_temp.v('cli'), 100);
select throws_ok($$ select public.gerar_notas_da_os(pg_temp.v('os')) $$, '22023', 'A OS é faturada quando fica pronta', 'só fatura OS pronta');
reset role;
set local session_replication_role = replica;
insert into public.os_itens (tenant_id, os_id, tipo, descricao, quantidade, valor_unitario, origem_peca, peca_id)
  values (pg_temp.v('ta'), pg_temp.v('os'), 'peca', 'Pistão', 2, 100, 'retifica', pg_temp.v('peca'));
update public.ordens_servico set status = 'pronta', orcamento_desconto = 10 where id = pg_temp.v('os');
set local session_replication_role = origin;
select pg_temp.como('bia');
select throws_ok($$ select public.gerar_notas_da_os(pg_temp.v('os')) $$, '42501', null, 'atendente não fatura');
select pg_temp.como('caio');
select throws_ok($$ select public.gerar_notas_da_os(pg_temp.v('os')) $$, '42501', null, 'contador não emite');
select pg_temp.ana();
select is(public.gerar_notas_da_os(pg_temp.v('os')), 2, 'separa em duas notas');
insert into t select tipo, id from public.notas_fiscais;
select is((select string_agg(tipo || '/' || valor_total, ' ' order by tipo) from public.notas_fiscais), 'nfe/193.33 nfse/96.67',
  'desconto rateado sem perder centavo');
select is((select sum(valor_total) from public.notas_fiscais), 290.00, 'as duas somam o valor da OS');
select is((select count(*)::int from public.notas_fiscais_itens), 2, 'peça do cliente fica fora das notas');
select is((select cfop || csosn from public.notas_fiscais_itens where cfop is not null), '5102102', 'tributação do grupo padrão');
select is((select codigo_servico from public.notas_fiscais_itens where codigo_servico is not null), '140301', 'serviço 14.03 da LC 116');
select throws_ok($$ select public.gerar_notas_da_os(pg_temp.v('os')) $$, '22023', 'As notas desta OS já foram geradas', 'não duplica');
select throws_ok($$ update public.notas_fiscais set status = 'autorizada' $$, '42501', null, 'situação não se muda direto');
select throws_ok($$ insert into public.notas_fiscais_eventos (tenant_id, nota_id, tipo) values (pg_temp.v('ta'), pg_temp.v('nfe'), 'autorizada') $$,
  '42501', null, 'histórico não se grava direto');

-- Pendências
select ok(public.fiscal_pendencias(pg_temp.v('nfe'))::text like '%NCM de%', 'aponta NCM faltando');
select ok(public.fiscal_pendencias(pg_temp.v('nfe'))::text like '%certificado%', 'aponta certificado');
select ok(public.fiscal_pendencias(pg_temp.v('nfe'))::text like '%Endereço completo do cliente%', 'aponta endereço do cliente');
select throws_ok($$ select public.iniciar_emissao(pg_temp.v('nfe')) $$, '22023', null, 'não envia com pendência');

-- ---------------------------------------------------------------- contador
select pg_temp.como('caio');
select lives_ok($$ update public.notas_fiscais_itens set ncm = '84099114', origem = 0 where peca_id is not null $$, 'contador corrige o rascunho');
select is((select ncm from public.notas_fiscais_itens where peca_id is not null), '84099114', 'correção gravada');
select lives_ok($$ select public.corrigir_fiscal_peca(pg_temp.v('peca'), '{"ncm":"84099114","origem":"0","cest":"0102800"}') $$, 'contador corrige a peça');
select is((select ncm || preco_venda from public.pecas), '84099114100.00', 'sem mexer no preço');
update public.pecas set preco_venda = 1;
select is((select preco_venda from public.pecas), 100.00, 'contador não muda o preço');
select lives_ok($$ update public.fiscal_config set ie = '110042490114' $$, 'contador preenche a inscrição estadual');
select lives_ok($$ select public.conferir_dados_fiscais() $$, 'contador marca como conferido');
select isnt((select conferido_em from public.fiscal_config), null, 'conferido');
update public.grupos_fiscais set csosn = '500' where nome like 'Peças%';
select is((select conferido_em from public.fiscal_config), null, 'mudar a tributação desfaz a conferência');
update public.grupos_fiscais set csosn = '102' where nome like 'Peças%';
select throws_ok($$ select public.definir_ambiente_fiscal('producao') $$, '42501', null, 'contador não liga a produção');
select throws_ok($$ update public.fiscal_config set certificado_valido_ate = now() + interval '1 year' $$, '42501', null, 'certificado só pelo servidor');
select throws_ok($$ select * from public.fiscal_credenciais $$, '42501', null, 'ninguém lê os tokens');
select ok(exists (select 1 from public.fiscal_config), 'contador vê a configuração');

select pg_temp.como('tiago');
select is((select count(*)::int from public.notas_fiscais), 0, 'técnico não vê notas');
select is((select count(*)::int from public.fiscal_config), 0, 'nem a configuração');
select throws_ok($$ select public.fiscal_resumo_simples() $$, '42501', null, 'nem a receita');
select throws_ok($$ select public.corrigir_fiscal_peca(pg_temp.v('peca'), '{}') $$, '42501', null, 'nem corrige dado fiscal');
select pg_temp.como('bia');
select is((select count(*)::int from public.notas_fiscais), 2, 'atendente vê as notas');
update public.fiscal_config set im = '1';
select is((select im from public.fiscal_config), null, 'atendente não configura');
select is((select count(*)::int from public.fiscal_receitas), 0, 'nem vê receita');

-- ---------------------------------------------------------------- Simples
select pg_temp.ana();
select is(public.fiscal_resumo_simples() -> 'servicos' ->> 'meses_faltando', '12', 'sem receita, não inventa alíquota');
select is(public.fiscal_resumo_simples() -> 'servicos' ->> 'efetiva', null, 'efetiva fica vazia');
insert into public.fiscal_receitas (mes, valor)
  select m::date, 100000 from generate_series('2025-01-01'::date, '2028-12-01', interval '1 month') m;
reset role;
select is(public.fiscal_calcular_aliquota(pg_temp.v('ta'), 'III', '2026-12-10') ->> 'efetiva', '13.0300', 'Anexo III com R$ 1,2 milhão');
select is(public.fiscal_calcular_aliquota(pg_temp.v('ta'), 'III', '2026-12-10') ->> 'cbs', '0.0000', 'sem CBS em 2026');
select is(public.fiscal_calcular_aliquota(pg_temp.v('ta'), 'III', '2027-01-10') ->> 'cbs', '2.1382', 'CBS dentro do Simples em 2027');
select is(public.fiscal_calcular_aliquota(pg_temp.v('ta'), 'I', '2027-01-10') ->> 'efetiva', '8.8250', 'Anexo I com R$ 1,2 milhão');
select is((select min(mes) || '/' || max(mes) from public.fiscal_receitas_janela(pg_temp.v('ta'), '2026-12-10')), '2025-12-01/2026-11-01', 'janela até 2026');
select is((select min(mes) || '/' || max(mes) from public.fiscal_receitas_janela(pg_temp.v('ta'), '2027-01-10')), '2025-12-01/2026-11-01', 'janeiro de 2027 usa a janela da LC 214');
select is((select min(mes) || '/' || max(mes) from public.fiscal_receitas_janela(pg_temp.v('ta'), '2027-05-10')), '2026-04-01/2027-03-01', 'maio de 2027');
update public.fiscal_receitas set valor = 290000;
select is(public.fiscal_calcular_aliquota(pg_temp.v('ta'), 'III', '2027-01-10') ->> 'icms_iss', '5.0000', 'ISS travado em 5%');
update public.fiscal_receitas set valor = 500000;
select is(public.fiscal_calcular_aliquota(pg_temp.v('ta'), 'III', '2027-01-10') ->> 'acima_do_limite', 'true', 'avisa acima de R$ 4,8 milhões');
update public.fiscal_config set aliquota_servicos_manual = 12.5 where tenant_id = pg_temp.v('ta');
select is(public.fiscal_calcular_aliquota(pg_temp.v('ta'), 'III', '2027-01-10') ->> 'efetiva', '12.5000', 'alíquota do contador tem prioridade');
update public.fiscal_config set aliquota_servicos_manual = null where tenant_id = pg_temp.v('ta');
update public.fiscal_receitas set valor = 100000;

-- ---------------------------------------------------------------- envio
select pg_temp.ana();
update public.clientes set cep = '01001000', logradouro = 'Rua B', numero = '2', bairro = 'Centro', cidade = 'São Paulo', uf = 'SP', codigo_ibge = '3550308';
select throws_ok($$ select public.definir_ambiente_fiscal('producao') $$, '22023', null, 'produção exige provedor');
select pg_temp.servidor();
update public.fiscal_config set provedor = 'focusnfe', empresa_externa_id = '1', certificado_valido_ate = now() - interval '1 day' where tenant_id = pg_temp.v('ta');
select pg_temp.ana();
select throws_ok($$ select public.definir_ambiente_fiscal('producao') $$, '22023', null, 'certificado vencido não vai para produção');
select pg_temp.servidor();
update public.fiscal_config set certificado_valido_ate = now() + interval '90 days' where tenant_id = pg_temp.v('ta');
select pg_temp.ana();
select throws_ok($$ select public.definir_ambiente_fiscal('producao') $$, '22023', null, 'produção exige conferência do contador');
update public.notas_fiscais set forma_pagamento = '17' where tipo = 'nfe';
select is(public.fiscal_pendencias(pg_temp.v('nfe')), '[]'::jsonb, 'NF-e sem pendências');
select is(public.fiscal_pendencias(pg_temp.v('nfse')), '[]'::jsonb, 'NFS-e sem pendências');
select lives_ok($$ select public.iniciar_emissao(pg_temp.v('nfse')) $$, 'envia a NFS-e');
select is((select status || '/' || serie || '/' || numero || '/' || ambiente from public.notas_fiscais where tipo = 'nfse'), 'processando/1/1/homologacao', 'numera a DPS');
select throws_ok($$ select public.iniciar_emissao(pg_temp.v('nfse')) $$, '22023', 'Esta nota já foi enviada', 'dois cliques não enviam duas vezes');
update public.notas_fiscais_itens set codigo_servico = '140101' where nota_id = pg_temp.v('nfse');
select is((select codigo_servico from public.notas_fiscais_itens where nota_id = pg_temp.v('nfse')), '140301', 'nota enviada não se edita');
select throws_ok($$ select public.excluir_nota_rascunho(pg_temp.v('nfse')) $$, '22023', null, 'nem se exclui');
select throws_ok($$ select public.nota_gravar_resultado(pg_temp.v('ta'), pg_temp.v('nfse'), 'autorizada', '{}') $$, '42501', null, 'resultado só pelo servidor');
select pg_temp.servidor();
select is(public.nota_gravar_resultado(pg_temp.v('ta'), pg_temp.v('nfse'), 'rejeitada', '{"mensagem":"Código inválido"}'), 'rejeitada', 'rejeição gravada');
select pg_temp.ana();
select lives_ok($$ select public.iniciar_emissao(pg_temp.v('nfse')) $$, 'reenvia depois de corrigir');
select is((select numero from public.notas_fiscais where tipo = 'nfse'), 1::bigint, 'com o mesmo número');
select pg_temp.servidor();
select is(public.nota_gravar_resultado(pg_temp.v('ta'), pg_temp.v('nfse'), 'autorizada', '{"chave":"X1","xml":"<a/>"}'), 'autorizada', 'autorizada');
select is(public.nota_gravar_resultado(pg_temp.v('ta'), pg_temp.v('nfse'), 'rejeitada', '{}'), 'autorizada', 'aviso atrasado não desfaz');
select is(public.nota_gravar_resultado(pg_temp.v('ta'), pg_temp.v('nfse'), 'cancelada', '{"motivo":"Erro de digitação no valor"}'), 'cancelada', 'cancela');
select throws_ok($$ select public.nota_gravar_resultado(gen_random_uuid(), pg_temp.v('nfe'), 'autorizada', '{}') $$, 'P0002', null, 'empresa errada não grava');
select pg_temp.ana();
select is(public.gerar_notas_da_os(pg_temp.v('os')), 1, 'cancelada libera nova nota só do serviço');
select is((select valor_total from public.notas_fiscais where tipo = 'nfse' and status = 'rascunho'), 96.67, 'com o mesmo valor');
select public.iniciar_emissao((select id from public.notas_fiscais where tipo = 'nfse' and status = 'rascunho'));
select is((select numero from public.notas_fiscais where tipo = 'nfse' and status = 'processando'), 2::bigint, 'e o próximo número');

-- Produção: a nota de teste autorizada não impede a de verdade
select public.iniciar_emissao(pg_temp.v('nfe'));
select pg_temp.servidor();
select public.nota_gravar_resultado(pg_temp.v('ta'), pg_temp.v('nfe'), 'autorizada', '{"numero":10,"serie":"1"}');
select pg_temp.ana();
select throws_ok($$ select public.gerar_notas_da_os(pg_temp.v('os')) $$, '22023', null, 'em homologação continua valendo');
select public.conferir_dados_fiscais();
select lives_ok($$ select public.definir_ambiente_fiscal('producao') $$, 'liga a produção');
select is(public.gerar_notas_da_os(pg_temp.v('os')), 1, 'gera a NF-e de verdade');
select lives_ok($$ select public.excluir_nota_rascunho((select id from public.notas_fiscais where status = 'rascunho')) $$, 'exclui rascunho');

-- Conserto
select lives_ok($$ insert into t select 'ent', public.gerar_nota_conserto(pg_temp.v('os'), 'entrada_conserto', 5000, '84099114') $$, 'entrada do motor');
select is((select cfop || csosn || atividade_simples from public.notas_fiscais_itens where nota_id = pg_temp.v('ent')), '191540090', 'CFOP de entrada para conserto');
select throws_ok($$ select public.gerar_nota_conserto(pg_temp.v('os'), 'entrada_conserto', 5000, '84099114') $$, '22023', null, 'uma por OS');
select lives_ok($$ insert into t select 'ret', public.gerar_nota_conserto(pg_temp.v('os'), 'retorno_conserto', 5000, '84099114') $$, 'retorno do motor');
select is((select cfop from public.notas_fiscais_itens where nota_id = pg_temp.v('ret')), '5916', 'CFOP de retorno');

-- Recebidas e rotina
select pg_temp.servidor();
select is(public.gravar_notas_recebidas(pg_temp.v('ta'), jsonb_build_array(jsonb_build_object('chave', repeat('1', 44),
  'emitente_nome', 'Fornecedor', 'valor', 10.5, 'emissao', now(), 'situacao', 'autorizada', 'versao', 7)), 7), 1, 'grava nota recebida');
select is((select recebidas_versao from public.fiscal_config where tenant_id = pg_temp.v('ta')), 7::bigint, 'guarda a versão');
select is((select count(*)::int from public.fiscal_reservar_sincronizacao('6 hours', 10) x where x = pg_temp.v('ta')), 1, 'reserva a empresa');
select is((select count(*)::int from public.fiscal_reservar_sincronizacao('6 hours', 10) x where x = pg_temp.v('ta')), 0, 'e não repete');

-- ---------------------------------------------------------------- isolamento
select pg_temp.como('bruno');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.notas_fiscais), 0, 'B não vê notas de A');
select is((select count(*)::int from public.notas_fiscais_itens), 0, 'nem itens');
select is((select count(*)::int from public.notas_fiscais_eventos), 0, 'nem eventos');
select is((select count(*)::int from public.notas_recebidas), 0, 'nem recebidas');
select is((select count(*)::int from public.fiscal_receitas), 0, 'nem receitas');
select is((select count(*)::int from public.fiscal_inutilizacoes), 0, 'nem inutilizações');
select is((select count(*)::int from public.fiscal_config), 1, 'só a própria configuração');
select is((select count(*)::int from public.grupos_fiscais), 3, 'só os próprios grupos');
select throws_ok($$ select public.gerar_notas_da_os(pg_temp.v('os')) $$, 'P0002', null, 'B não fatura OS de A');
select throws_ok($$ select public.iniciar_emissao(pg_temp.v('ent')) $$, 'P0002', null, 'B não envia nota de A');
select throws_ok($$ select public.fiscal_pendencias(pg_temp.v('ent')) $$, 'P0002', null, 'nem vê pendências');
select throws_ok($$ select public.corrigir_fiscal_peca(pg_temp.v('peca'), '{}') $$, 'P0002', null, 'nem corrige peça de A');
select throws_ok($$ insert into public.servicos (codigo, descricao, unidade, preco, grupo_fiscal_id)
  select 'X', 'Teste', 'un', 1, valor::uuid from t where chave = 'peca' $$, '23503', null, 'grupo fiscal precisa ser da própria empresa');

select * from finish();
rollback;
