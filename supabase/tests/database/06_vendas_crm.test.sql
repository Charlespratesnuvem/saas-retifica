-- Fase 2: leads, funil sincronizado com a OS, orçamento, aprovação pública,
-- entrada externa de leads e isolamento entre empresas.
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

-- Prepara uma OS em análise com análise concluída.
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

-- ---------------------------------------------------------------- empresa A
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.criar_empresa('Retífica A');
update public.checklist_modelos set fotos_minimas = 0;
select public.criar_ficha_padrao((select id from public.modelos_motor where modelo = 'OM 366'));

select is((select count(*)::int from public.motivos_perda), 7, 'motivos de perda semeados');
select is((select count(*)::int from public.servicos), 14, 'serviços usuais semeados');
select is((select count(*)::int from public.integracoes_vendas), 1, 'tokens de integração criados');
insert into t select 'webhook', webhook_token from public.integracoes_vendas;
insert into t select 'form', formulario_token from public.integracoes_vendas;

-- Lead pela tela
insert into public.leads (nome, telefone, motor, canal, utm_campaign)
values ('Marcos Oficina', '11988887777', 'MWM 4.10', 'whatsapp', 'promo-dezembro');
insert into t select 'lead1', id from public.leads where nome = 'Marcos Oficina';
select is((select etapa from public.leads where id = pg_temp.v('lead1')), 'novo', 'lead começa como novo');
select is((select count(*)::int from public.lead_historico where lead_id = pg_temp.v('lead1')), 1, 'histórico registra a criação');
select throws_ok($$ update public.leads set etapa = 'aprovado' $$, '42501', null, 'etapa não é editável direto');

-- Perda exige motivo
select throws_ok($$ select public.marcar_lead_perdido(pg_temp.v('lead1'), gen_random_uuid()) $$, '22023',
  'Escolha o motivo da perda', 'perder exige motivo válido');

-- Lead vira cliente e OS
insert into public.clientes (tipo, nome, cpf_cnpj, whatsapp) values ('oficina_parceira', 'Oficina do Marcos', '11222333000181', '11988887777');
insert into t select 'cli1', id from public.clientes where cpf_cnpj = '11222333000181';
select lives_ok($$ select public.vincular_lead_cliente(pg_temp.v('lead1'), pg_temp.v('cli1')) $$, 'lead ligado ao cliente');
insert into t select 'os1', pg_temp.os_em_analise(pg_temp.v('cli1'))::text;
select is((select os_id from public.leads where id = pg_temp.v('lead1')), pg_temp.v('os1'), 'nova OS do cliente pega o lead aberto');
select is((select etapa from public.leads where id = pg_temp.v('lead1')), 'em_orcamento', 'OS em análise = lead em orçamento');
select is((select count(*)::int from public.leads), 1, 'não criou lead de balcão duplicado');

-- Itens do orçamento
select throws_ok($$ insert into public.os_itens (os_id, tipo, descricao, origem_peca, valor_unitario)
  values (pg_temp.v('os1'), 'peca', 'Pistões do cliente', 'cliente', 100) $$, '23514', null,
  'peça do cliente não tem valor');
select throws_ok($$ insert into public.os_itens (os_id, tipo, descricao, valor_unitario)
  values (pg_temp.v('os1'), 'peca', 'Jogo de bronzinas', 100) $$, '23514', null,
  'peça precisa dizer de quem é');
select throws_ok($$ select public.avancar_os(pg_temp.v('os1'), 'aguardando_aprovacao') $$, '22023',
  'Inclua os serviços e peças do orçamento antes de enviar para aprovação', 'sem itens não envia');
insert into public.os_itens (os_id, tipo, servico_id, descricao, quantidade, valor_unitario)
  select pg_temp.v('os1'), 'servico', id, descricao, 6, 80 from public.servicos where descricao like 'Retífica de cilindros%';
insert into public.os_itens (os_id, tipo, descricao, quantidade, valor_unitario, origem_peca)
  values (pg_temp.v('os1'), 'peca', 'Jogo de bronzinas', 1, 350.50, 'retifica'),
         (pg_temp.v('os1'), 'peca', 'Pistões (trazidos pelo cliente)', 6, 0, 'cliente');
update public.ordens_servico set orcamento_desconto = 2000 where id = pg_temp.v('os1');
select throws_ok($$ select public.avancar_os(pg_temp.v('os1'), 'aguardando_aprovacao') $$, '22023',
  'O desconto é maior que o valor do orçamento', 'desconto não passa do subtotal');
update public.ordens_servico set orcamento_desconto = 30.50, orcamento_prazo_dias = 10,
  orcamento_validade = current_date + 7 where id = pg_temp.v('os1');
select lives_ok($$ select public.avancar_os(pg_temp.v('os1'), 'aguardando_aprovacao') $$, 'orçamento enviado');
select ok((select orcamento_token ~ '^[0-9a-f]{48}$' from public.ordens_servico where id = pg_temp.v('os1')), 'link gerado');
select is((select etapa from public.leads where id = pg_temp.v('lead1')), 'aguardando_aprovacao', 'lead aguardando aprovação');
insert into t select 'tok1', orcamento_token from public.ordens_servico where id = pg_temp.v('os1');

-- Travas depois do envio
select is_empty($$ update public.os_itens set valor_unitario = 1 where os_id = pg_temp.v('os1') returning id $$,
  'itens travados aguardando aprovação');
select throws_ok($$ update public.ordens_servico set orcamento_desconto = 0 where id = pg_temp.v('os1') $$, '22023', null,
  'desconto travado aguardando aprovação');

-- Link público (anônimo)
set local role anon;
select is((public.orcamento_publico(pg_temp.s('tok1')) -> 'orcamento' ->> 'total')::numeric, 800.00,
  'total = 6 × 80 + 350,50 − 30,50');
select is(public.orcamento_publico(pg_temp.s('tok1')) ->> 'situacao', 'aguardando', 'situação aguardando');
select is(public.orcamento_publico(pg_temp.s('tok1')) ->> 'cliente', 'Oficina', 'só o primeiro nome');
select is((select count(*)::int from jsonb_array_elements(public.orcamento_publico(pg_temp.s('tok1')) -> 'orcamento' -> 'itens') i
  where i ->> 'origem_peca' = 'cliente'), 1, 'peça do cliente aparece no orçamento');
select throws_ok($$ select public.aprovar_orcamento_publico(pg_temp.s('tok1'), 'Marcos', '1.2.3.4') $$, '42501', null,
  'anônimo não aprova direto pela API');
select throws_ok($$ select * from public.leads $$, '42501', null, 'anônimo não lê leads');

-- Aprovação pelo servidor do app
reset role;
set local role service_role;
select throws_ok($$ select public.aprovar_orcamento_publico(pg_temp.s('tok1'), '') $$, '22023',
  'Informe o seu nome para aprovar', 'aprovação exige nome');
select lives_ok($$ select public.aprovar_orcamento_publico(pg_temp.s('tok1'), 'Marcos Silva', '200.100.50.25', 'Teste') $$,
  'cliente aprova pelo link');
select throws_ok($$ select public.aprovar_orcamento_publico(pg_temp.s('tok1'), 'Marcos Silva') $$, '22023', null,
  'não aprova duas vezes');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select is((select status from public.ordens_servico where id = pg_temp.v('os1')), 'aprovada', 'OS aprovada');
select is((select orcamento_aprovacao ->> 'ip' from public.ordens_servico where id = pg_temp.v('os1')), '200.100.50.25', 'IP gravado');
select is((select (orcamento_snapshot ->> 'total')::numeric from public.ordens_servico where id = pg_temp.v('os1')), 800.00,
  'snapshot guarda o total aprovado');
select is((select etapa from public.leads where id = pg_temp.v('lead1')), 'aprovado', 'lead aprovado');
select ok((select aprovado_em is not null from public.leads where id = pg_temp.v('lead1')), 'data da conversão');
select ok(exists (select 1 from public.os_historico where os_id = pg_temp.v('os1') and observacao like 'Aprovado pelo cliente no link por Marcos Silva (IP 200.100.50.25)'),
  'histórico da OS mostra a aprovação');

-- OS de balcão (sem lead) entra no funil
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João Pereira', '52998224725');
insert into t select 'cli2', id from public.clientes where cpf_cnpj = '52998224725';
insert into t select 'os2', pg_temp.os_em_analise(pg_temp.v('cli2'))::text;
select is((select canal from public.leads where os_id = pg_temp.v('os2')), 'balcao', 'OS sem lead cria lead de balcão');

-- Recusa pelo link
insert into public.os_itens (os_id, tipo, descricao, valor_unitario) values (pg_temp.v('os2'), 'servico', 'Retífica completa', 1500);
select public.avancar_os(pg_temp.v('os2'), 'aguardando_aprovacao');
insert into t select 'tok2', orcamento_token from public.ordens_servico where id = pg_temp.v('os2');
set local role service_role;
select lives_ok($$ select public.recusar_orcamento_publico(pg_temp.s('tok2'), 'Achei caro', '10.0.0.1') $$, 'cliente recusa');
reset role;
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select is((select etapa from public.leads where os_id = pg_temp.v('os2')), 'perdido', 'recusa perde o lead');
select ok((select perda_observacao like '%Achei caro%' from public.leads where os_id = pg_temp.v('os2')), 'motivo da recusa no lead');
select public.avancar_os(pg_temp.v('os2'), 'em_analise', 'Revisar valores');
select is((select etapa from public.leads where os_id = pg_temp.v('os2')), 'em_orcamento', 'revisar volta o lead para orçamento');
select is((public.orcamento_publico(pg_temp.s('tok2')) ->> 'situacao'), 'em_revisao', 'link antigo mostra em revisão');

-- Perder lead com OS cancela a OS; reabrir solta a OS
select public.marcar_lead_perdido((select id from public.leads where os_id = pg_temp.v('os2')),
  (select id from public.motivos_perda where nome = 'Preço alto'), 'Foi para outra retífica');
select is((select status from public.ordens_servico where id = pg_temp.v('os2')), 'cancelada', 'perder o lead cancela a OS');
select ok((select motivo_cancelamento like 'Lead perdido: Preço alto%' from public.ordens_servico where id = pg_temp.v('os2')),
  'motivo vai para a OS');
select lives_ok($$ select public.reabrir_lead((select id from public.leads where cliente_id = pg_temp.v('cli2'))) $$, 'lead reaberto');
select is((select etapa || coalesce(os_id::text, '-') from public.leads where cliente_id = pg_temp.v('cli2')), 'novo-',
  'reaberto volta a novo sem OS');

-- Técnico lança item mas não mexe em leads
insert into t select 'conv', public.criar_convite('tiago@a.com', 'tecnico');
select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select public.aceitar_convite(pg_temp.s('conv'));
select throws_ok($$ insert into public.leads (nome) values ('Teste técnico') $$, '42501', null, 'técnico não cria lead');
select is((select count(*)::int from public.integracoes_vendas), 0, 'técnico não vê os tokens');

-- Entrada externa
reset role;
set local role service_role;
select throws_ok($$ select public.receber_lead_webhook(repeat('0', 48), '{"nome":"X"}') $$, '42501', 'Token inválido',
  'webhook com token errado é recusado');
insert into t select 'lead_wh', public.receber_lead_webhook(pg_temp.s('webhook'),
  '{"nome":"Paula Frotas","telefone":"+55 (21) 99999-1111","canal":"meta_ads","utm_source":"facebook","utm_campaign":"diesel"}', '8.8.8.8');
select is((select telefone || '/' || utm_campaign from public.leads where id = pg_temp.v('lead_wh')), '21999991111/diesel',
  'webhook grava telefone normalizado e UTM');
select is(public.receber_lead_webhook(pg_temp.s('webhook'), '{"nome":"Paula","telefone":"21999991111","mensagem":"oi de novo"}'),
  pg_temp.v('lead_wh'), 'mesmo telefone não duplica o lead');
select lives_ok($$ select public.receber_lead_formulario(pg_temp.s('form'), jsonb_build_object('nome', 'Robô ' || g), '9.9.9.9')
  from generate_series(1, 5) g $$, 'formulário aceita até 5 por IP');
select throws_ok($$ select public.receber_lead_formulario(pg_temp.s('form'), '{"nome":"Robô 6"}', '9.9.9.9') $$, '22023', null,
  'sexto envio do mesmo IP em uma hora é bloqueado');
reset role;

select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select is((public.indicadores_vendas((now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date) -> 'resumo' ->> 'aprovados')::int, 1, 'indicadores contam o aprovado');

-- ---------------------------------------------------------------- empresa B
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is(
  (select count(*)::int from public.leads) + (select count(*)::int from public.os_itens)
  + (select count(*)::int from public.lead_historico),
  0, 'outra empresa não vê leads, itens nem histórico');
select is((select count(*)::int from public.servicos), 14, 'outra empresa só vê os próprios serviços');
select isnt((select webhook_token from public.integracoes_vendas), pg_temp.s('webhook'), 'tokens são por empresa');

select * from finish();
rollback;
