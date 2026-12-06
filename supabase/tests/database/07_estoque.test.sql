-- Fase 3: peças, custo médio, nota de entrada, reserva e baixa pela OS,
-- saldo nunca negativo, papéis e isolamento entre empresas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(56);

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
grant all on t to authenticated, anon, service_role;
create or replace function pg_temp.v(p text) returns uuid language sql as $$ select valor::uuid from t where chave = p $$;
create or replace function pg_temp.s(p text) returns text language sql as $$ select valor from t where chave = p $$;

create or replace function pg_temp.os_em_analise(p_cliente uuid) returns uuid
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
  return v_os;
end;
$$;

-- Nota de compra no formato que o servidor monta a partir do XML.
create or replace function pg_temp.nota(p_chave text, p_qtd numeric, p_custo numeric) returns jsonb
language sql as $$
  select jsonb_build_object(
    'chave', p_chave, 'numero', 4521, 'serie', 1, 'modelo', 55, 'emissao', '2026-12-05T10:00:00-03:00',
    'natureza_operacao', 'Venda de mercadoria', 'destinatario_cnpj', '11222333000181',
    'emitente', jsonb_build_object('cpf_cnpj', '60746948000112', 'nome', 'Distribuidora de Peças Ltda',
      'nome_fantasia', 'DistriPeças', 'uf', 'SP', 'cidade', 'São Paulo'),
    'totais', jsonb_build_object('produtos', 1000, 'frete', 50, 'total', 1050),
    'duplicatas', jsonb_build_array(jsonb_build_object('numero', '001', 'vencimento', '2027-01-05', 'valor', 1050)),
    'itens', jsonb_build_array(
      jsonb_build_object('numero_item', 1, 'codigo_produto', 'BR-366', 'descricao', 'JOGO BRONZINA MANCAL OM366 STD',
        'gtin', '7891234567895', 'ncm', '84833090', 'cfop', '5102', 'origem', '0', 'unidade', 'JG',
        'quantidade', p_qtd, 'valor_unitario', 100, 'valor_produto', p_qtd * 100, 'custo_total', p_custo),
      jsonb_build_object('numero_item', 2, 'codigo_produto', 'FRETE', 'descricao', 'ETIQUETAS',
        'gtin', 'SEM GTIN', 'unidade', 'UN', 'quantidade', 1, 'valor_unitario', 5, 'valor_produto', 5, 'custo_total', 5)
    )
  )
$$;

-- ---------------------------------------------------------------- empresa A
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.criar_empresa('Retífica A');
update public.checklist_modelos set fotos_minimas = 0;
select public.criar_ficha_padrao((select id from public.modelos_motor where modelo = 'OM 366'));

-- Cadastro
insert into public.pecas (descricao, unidade, estoque_minimo, preco_venda, ncm)
values ('Jogo de bronzinas de mancal OM 366', 'jg', 2, 450, '84833090');
insert into t select 'bronz', id from public.pecas where descricao like 'Jogo de bronzinas%';
select is((select codigo from public.pecas where id = pg_temp.v('bronz')), 'P00001', 'código interno automático');
select is((select saldo from public.pecas where id = pg_temp.v('bronz')), 0.000, 'peça começa sem saldo');
select throws_ok($$ update public.pecas set saldo = 10 $$, '42501', null, 'saldo não é editável direto');
select throws_ok($$ insert into public.estoque_movimentos (tenant_id, peca_id, tipo, quantidade, saldo_apos, custo_medio_apos)
  values (public.current_tenant_id(), pg_temp.v('bronz'), 'ajuste', 5, 5, 0) $$, '42501', null, 'movimento não é gravado direto');
insert into public.pecas_aplicacoes (peca_id, modelo_motor_id)
  select pg_temp.v('bronz'), id from public.modelos_motor where modelo = 'OM 366';
select is((select count(*)::int from public.pecas_aplicacoes), 1, 'motor compatível ligado à peça');

-- Entrada manual e custo médio
select lives_ok($$ select public.entrada_manual_estoque(pg_temp.v('bronz'), 2, 300, 'Compra avulsa') $$, 'entrada manual');
select is((select custo_medio from public.pecas where id = pg_temp.v('bronz')), 300.0000, 'custo médio da primeira entrada');

-- Nota de entrada
select throws_ok($$ select public.importar_nota_entrada(pg_temp.nota('123', 2, 840)) $$, '22023', 'Chave de acesso inválida',
  'chave precisa ter 44 dígitos');
insert into t select 'nota1', public.importar_nota_entrada(pg_temp.nota(repeat('1', 44), 2, 840), '<nfeProc/>');
select is((select status from public.notas_entrada where id = pg_temp.v('nota1')), 'conferencia', 'nota entra em conferência');
select is((select nome_fantasia from public.fornecedores), 'DistriPeças', 'fornecedor criado pelo CNPJ');
select is((select count(*)::int from public.notas_entrada_itens where nota_id = pg_temp.v('nota1')), 2, 'itens importados');
select is((select peca_id from public.notas_entrada_itens where nota_id = pg_temp.v('nota1') and numero_item = 1), null::uuid,
  'peça sem GTIN cadastrado fica sem vínculo');
select throws_ok($$ select public.importar_nota_entrada(pg_temp.nota(repeat('1', 44), 2, 840)) $$, '22023',
  'Esta nota já foi importada (NF 4521)', 'nota repetida é recusada');
select throws_ok($$ select public.lancar_nota_entrada(pg_temp.v('nota1')) $$, '22023', null, 'não lança com item sem vínculo');

update public.notas_entrada_itens set peca_id = pg_temp.v('bronz') where nota_id = pg_temp.v('nota1') and numero_item = 1;
update public.notas_entrada_itens set acao = 'ignorar' where nota_id = pg_temp.v('nota1') and numero_item = 2;
select lives_ok($$ select public.lancar_nota_entrada(pg_temp.v('nota1')) $$, 'nota lançada');
select is((select saldo from public.pecas where id = pg_temp.v('bronz')), 4.000, 'saldo = 2 manual + 2 da nota');
select is((select custo_medio from public.pecas where id = pg_temp.v('bronz')), 360.0000,
  'custo médio = (2 × 300 + 840) / 4');
select is((select ultimo_custo from public.pecas where id = pg_temp.v('bronz')), 420.0000, 'último custo inclui o frete do item');
select is((select gtin from public.pecas where id = pg_temp.v('bronz')), '7891234567895', 'GTIN da nota completa o cadastro');
select is((select count(*)::int from public.pecas_fornecedor_codigos), 1, 'vínculo do fornecedor memorizado');
select is((select count(*)::int from public.notas_entrada_itens i join public.estoque_movimentos m on m.id = i.movimento_id
  where i.nota_id = pg_temp.v('nota1')), 1, 'item ignorado não movimenta');
select is_empty($$ update public.notas_entrada_itens set fator_conversao = 2 where nota_id = pg_temp.v('nota1') returning 1 $$,
  'itens travados depois do lançamento');

-- Próxima nota do mesmo fornecedor já vem ligada
insert into t select 'nota2', public.importar_nota_entrada(pg_temp.nota(repeat('2', 44), 1, 400));
select is((select peca_id from public.notas_entrada_itens where nota_id = pg_temp.v('nota2') and numero_item = 1),
  pg_temp.v('bronz'), 'vínculo memorizado é usado na próxima nota');
select lives_ok($$ select public.criar_peca_do_item((select id from public.notas_entrada_itens
  where nota_id = pg_temp.v('nota2') and numero_item = 2)) $$, 'cria peça a partir do item');
select is((select codigo_fabricante || '/' || unidade from public.pecas where descricao = 'ETIQUETAS'), 'FRETE/un',
  'peça criada com os dados do item');
select lives_ok($$ delete from public.notas_entrada where id = pg_temp.v('nota2') $$, 'nota em conferência pode ser excluída');

-- OS: reserva na aprovação e baixa quando fica pronta
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João Pereira', '52998224725');
insert into t select 'cli', id from public.clientes where cpf_cnpj = '52998224725';
insert into t select 'os1', pg_temp.os_em_analise(pg_temp.v('cli'))::text;
select throws_ok($$ insert into public.os_itens (os_id, tipo, descricao, origem_peca, peca_id)
  values (pg_temp.v('os1'), 'peca', 'Bronzinas do cliente', 'cliente', pg_temp.v('bronz')) $$, '23514', null,
  'peça do cliente não liga ao estoque');
insert into public.os_itens (os_id, tipo, descricao, quantidade, unidade, valor_unitario, origem_peca, peca_id)
  values (pg_temp.v('os1'), 'peca', 'Jogo de bronzinas de mancal OM 366', 3, 'jg', 450, 'retifica', pg_temp.v('bronz')),
         (pg_temp.v('os1'), 'peca', 'Pistões (trazidos pelo cliente)', 6, 'un', 0, 'cliente', null);
insert into public.os_itens (os_id, tipo, descricao, valor_unitario) values (pg_temp.v('os1'), 'servico', 'Retífica do virabrequim', 600);
select public.avancar_os(pg_temp.v('os1'), 'aguardando_aprovacao');
select is((select count(*)::int from public.os_itens where os_id = pg_temp.v('os1') and estoque_situacao is not null), 0,
  'nada reservado antes da aprovação');
select public.avancar_os(pg_temp.v('os1'), 'aprovada');
select is((select estoque_situacao from public.os_itens where os_id = pg_temp.v('os1') and peca_id is not null), 'reservada',
  'aprovação reserva a peça da retífica');
select is((select count(*)::int from public.os_itens where os_id = pg_temp.v('os1') and origem_peca = 'cliente' and estoque_situacao is null), 1,
  'peça do cliente não reserva');
select is((select reservado || '/' || disponivel from public.pecas_estoque where id = pg_temp.v('bronz')), '3.000/1.000',
  'reservado e disponível calculados');
select is((select saldo from public.pecas where id = pg_temp.v('bronz')), 4.000, 'reserva não baixa o saldo');

-- Segunda OS reserva além do saldo: aprovação não trava, peça vai para "a comprar"
insert into t select 'os2', pg_temp.os_em_analise(pg_temp.v('cli'))::text;
insert into public.os_itens (os_id, tipo, descricao, quantidade, unidade, valor_unitario, origem_peca, peca_id)
  values (pg_temp.v('os2'), 'peca', 'Jogo de bronzinas de mancal OM 366', 2, 'jg', 450, 'retifica', pg_temp.v('bronz'));
select public.avancar_os(pg_temp.v('os2'), 'aguardando_aprovacao');
select lives_ok($$ select public.avancar_os(pg_temp.v('os2'), 'aprovada') $$, 'aprovação não é bloqueada por falta');
select ok((select a_comprar from public.pecas_estoque where id = pg_temp.v('bronz')), 'peça aparece em a comprar');
select is((public.indicadores_estoque() ->> 'a_comprar')::int, 1, 'indicador de peças a comprar');

-- Baixa da OS 1
select public.avancar_os(pg_temp.v('os1'), 'em_execucao');
select lives_ok($$ select public.avancar_os(pg_temp.v('os1'), 'pronta') $$, 'OS pronta baixa as peças');
select is((select saldo from public.pecas where id = pg_temp.v('bronz')), 1.000, 'saldo baixou 3');
select is((select estoque_situacao || '/' || custo_unitario from public.os_itens where os_id = pg_temp.v('os1') and peca_id is not null),
  'baixada/360.0000', 'item baixado com o custo médio');
select is((select count(*)::int from public.estoque_movimentos where os_id = pg_temp.v('os1') and tipo = 'saida_os'), 1,
  'movimento de saída ligado à OS');

-- OS 2 não fica pronta sem saldo
select public.avancar_os(pg_temp.v('os2'), 'em_execucao');
select throws_like($$ select public.avancar_os(pg_temp.v('os2'), 'pronta') $$,
  'Falta peça no estoque: Jogo de bronzinas de mancal OM 366 (P00001) tem saldo 1 e a OS precisa de 2%',
  'falta de saldo bloqueia a OS');
select is((select status from public.ordens_servico where id = pg_temp.v('os2')), 'em_execucao', 'OS continua em execução');
select is((select saldo from public.pecas where id = pg_temp.v('bronz')), 1.000, 'nada foi baixado');

-- Estorno da nota não deixa o saldo negativo
select throws_ok($$ select public.estornar_nota_entrada(pg_temp.v('nota1'), 'Nota errada') $$, '22023', null,
  'estorno sem saldo é recusado');

-- Ajuste de inventário
select throws_ok($$ select public.ajustar_estoque(pg_temp.v('bronz'), -1, 'Contagem') $$, '22023', null, 'saldo contado não é negativo');
select lives_ok($$ select public.ajustar_estoque(pg_temp.v('bronz'), 5, 'Inventário de dezembro') $$, 'ajuste de inventário');
select lives_ok($$ select public.avancar_os(pg_temp.v('os2'), 'pronta') $$, 'com saldo a OS fica pronta');
select is((select saldo from public.pecas where id = pg_temp.v('bronz')), 3.000, 'saldo depois da segunda OS');
select lives_ok($$ select public.estornar_nota_entrada(pg_temp.v('nota1'), 'Nota lançada em duplicidade') $$, 'estorno com saldo');
select is((select status from public.notas_entrada where id = pg_temp.v('nota1')), 'conferencia', 'estorno volta para conferência');

-- Cancelar OS libera a reserva
insert into t select 'os3', pg_temp.os_em_analise(pg_temp.v('cli'))::text;
insert into public.os_itens (os_id, tipo, descricao, quantidade, valor_unitario, origem_peca, peca_id)
  values (pg_temp.v('os3'), 'peca', 'Bronzinas', 1, 450, 'retifica', pg_temp.v('bronz'));
select public.avancar_os(pg_temp.v('os3'), 'aguardando_aprovacao');
select public.avancar_os(pg_temp.v('os3'), 'aprovada');
-- (o fluxo não cancela OS aprovada; o gatilho protege mesmo assim)
reset role;
update public.ordens_servico set status = 'cancelada', motivo_cancelamento = 'Teste' where id = pg_temp.v('os3');
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select is((select estoque_situacao from public.os_itens where os_id = pg_temp.v('os3')), null, 'cancelar libera a reserva');

-- Técnico consulta mas não lança nem cadastra
insert into t select 'conv', public.criar_convite('tiago@a.com', 'tecnico');
select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select public.aceitar_convite(pg_temp.s('conv'));
select ok((select count(*) from public.pecas_estoque) > 0, 'técnico consulta o estoque');
select throws_ok($$ select public.entrada_manual_estoque(pg_temp.v('bronz'), 1, 10) $$, '42501', null, 'técnico não lança entrada');
select throws_ok($$ insert into public.pecas (descricao) values ('Peça do técnico') $$, '42501', null, 'técnico não cadastra peça');

-- ---------------------------------------------------------------- empresa B
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is(
  (select count(*)::int from public.pecas) + (select count(*)::int from public.estoque_movimentos)
  + (select count(*)::int from public.notas_entrada) + (select count(*)::int from public.fornecedores)
  + (select count(*)::int from public.pecas_estoque) + (select count(*)::int from public.pecas_fornecedor_codigos),
  0, 'outra empresa não vê peças, movimentos, notas nem fornecedores');
select throws_ok($$ select public.entrada_manual_estoque(pg_temp.v('bronz'), 1, 10) $$, 'P0002', null,
  'outra empresa não movimenta a peça');
select lives_ok($$ select public.importar_nota_entrada(pg_temp.nota(repeat('1', 44), 1, 100)) $$,
  'a mesma nota pode existir em outra empresa');

select * from finish();
rollback;
