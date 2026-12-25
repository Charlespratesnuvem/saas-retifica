-- Quadro de produção: entrada autorizada, volta para análise, falta de peça,
-- ligar hoje, cobrança sem autorização, faturada e isolamento entre empresas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(64);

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
insert into t select 'conv', public.criar_convite('tiago@a.com', 'tecnico');
update public.checklist_modelos set fotos_minimas = 0;
update public.servicos set preco = 80, preco_oficina = 60 where descricao = 'Lavagem química';
update public.servicos set preco = 120 where descricao = 'Análise Dimensional e Diagnóstico';
insert into public.clientes (tipo, nome, cpf_cnpj) values ('oficina_parceira', 'Oficina do Zé', '11222333000181');
insert into public.motores (cliente_id, modelo_motor_id)
  select (select id from public.clientes), id from public.modelos_motor where modelo = 'OM 366';
insert into t select 'cli', id from public.clientes;
insert into t select 'mot', id from public.motores;
insert into t select 'tenant', id from public.tenants;

-- Configuração
select is((select cardinality(servicos_sem_autorizacao) from public.quadro_config), 2, 'lavação e análise já vêm escolhidas');
select ok((select not usa_desmontagem and not usa_montagem from public.quadro_config), 'etapas opcionais nascem desligadas');
select throws_ok($$ select public.salvar_quadro_config(false, false, true, '{3,1}', 15::smallint, '{}') $$, '22023',
  'Informe os dias de ligação em ordem crescente, por exemplo 1, 3, 7', 'dias fora de ordem');
select throws_ok($$ select public.salvar_quadro_config(false, false, true, '{1,3,7}', 7::smallint, '{}') $$, '22023',
  'O prazo para decidir precisa ser maior que o último dia de ligação', 'decidir vem depois de ligar');
select throws_ok($$ update public.quadro_config set usa_montagem = true $$, '42501', null, 'configuração só muda pela função');

-- -------------------------------------------------------------------------
-- Entrada autorizada
-- -------------------------------------------------------------------------
select throws_ok($$ select public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'), p_entrada => 'autorizada',
  p_itens => '[]', p_autorizado_por => 'Zé Dono', p_canal => 'balcao') $$, '22023', 'Inclua o serviço autorizado', 'sem serviço não abre');
select throws_ok($$ select public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'), p_entrada => 'autorizada',
  p_itens => '[{"descricao":"Plaina de cabeçote","valor_unitario":150}]', p_canal => 'balcao') $$, '22023',
  'Informe quem autorizou o serviço', 'precisa dizer quem autorizou');
insert into t select 'aut', public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'), p_numero_externo => ' 4521 ', p_entrada => 'autorizada',
  p_itens => '[{"descricao":"Plaina de cabeçote","quantidade":2,"valor_unitario":150}]', p_autorizado_por => 'Zé Dono', p_canal => 'whatsapp');
select is((select numero_externo from public.ordens_servico where id = pg_temp.v('aut')), '4521', 'guarda o número do Master Key');
select throws_ok($$ select public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'), p_numero_externo => '4521') $$, '22023',
  'Já existe uma OS com o número 4521 do Master Key', 'número do Master Key não repete');
select is((select count(*)::int from public.os_checklist_itens where os_id = pg_temp.v('aut')), 0, 'entrada curta não tem checklist');
select throws_ok($$ select public.avancar_os(pg_temp.v('aut'), 'aprovada') $$, '22023',
  'Tire pelo menos 1 foto da peça antes de liberar para a produção', 'sem foto não libera');
insert into public.os_fotos (os_id, etapa, storage_path)
  select pg_temp.v('aut'), 'recepcao', (select valor from t where chave = 'tenant') || '/os/' || (select valor from t where chave = 'aut') || '/f.png';
select public.avancar_os(pg_temp.v('aut'), 'aprovada');
select is((select status from public.ordens_servico where id = pg_temp.v('aut')), 'aprovada', 'com foto vai direto para a fila da usinagem');
select is((select orcamento_aprovacao ->> 'nome' from public.ordens_servico where id = pg_temp.v('aut')), 'Zé Dono', 'mantém quem autorizou');
select is((select valor from public.lancamentos where os_id = pg_temp.v('aut')), 300.00, 'nasce a conta a receber');
select is((select etapa from public.leads where os_id = pg_temp.v('aut')), 'aprovado', 'funil marca aprovado');

-- Precisou de análise
select throws_ok($$ select public.devolver_para_analise(pg_temp.v('aut'), '') $$, '22023',
  'Informe por que a peça precisa de análise', 'volta exige motivo');
select public.mover_etapa(pg_temp.v('aut'), 'usinagem');
select public.devolver_para_analise(pg_temp.v('aut'), 'Apareceu trinca');
select is((select status || '/' || etapa_atual || '/' || entrada from public.ordens_servico where id = pg_temp.v('aut')),
  'em_analise/lavagem_quimica/completa', 'segue o caminho completo');
select is((select status from public.lancamentos where os_id = pg_temp.v('aut')), 'cancelado', 'conta a receber desfeita');
select ok((select orcamento_snapshot is null and orcamento_aprovado_em is null from public.ordens_servico where id = pg_temp.v('aut')), 'aprovação desfeita');
select throws_ok($$ select public.mover_etapa(pg_temp.v('aut'), 'usinagem') $$, '22023',
  'Usinagem e montagem só depois da aprovação do orçamento', 'agora só usina com análise e autorização');
select throws_ok($$ select public.avancar_os(pg_temp.v('aut'), 'aprovada') $$, '22023', null, 'não pula a autorização');

-- OS completa não usa o atalho
insert into t select 'comp', public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'));
select throws_ok($$ select public.avancar_os(pg_temp.v('comp'), 'aprovada') $$, '22023', null, 'peça não autorizada não vai direto');

-- -------------------------------------------------------------------------
-- Até aguardar autorização
-- -------------------------------------------------------------------------
select public.criar_ficha_padrao((select id from public.modelos_motor where modelo = 'OM 366'));
create or replace function pg_temp.ate_aguardando(p_os uuid) returns void language plpgsql as $$
declare v_an uuid;
begin
  if (select status from public.ordens_servico where id = p_os) = 'recebida' then
    update public.os_checklist_itens set recebido = true where os_id = p_os;
    perform public.avancar_os(p_os, 'em_analise');
  end if;
  v_an := public.iniciar_analise(p_os);
  insert into public.analise_medicoes (analise_id, tolerancia_id, posicao, leituras)
    select v_an, id, 1, array[0.01] from public.tolerancias where medida = 'Altura';
  update public.analises_dimensionais set diagnostico = 'Motor recuperável.' where id = v_an;
  perform public.concluir_analise(v_an);
  insert into public.os_itens (os_id, tipo, descricao, valor_unitario) values (p_os, 'servico', 'Retífica completa', 1000);
  perform public.avancar_os(p_os, 'aguardando_aprovacao');
end;
$$;
select pg_temp.ate_aguardando(pg_temp.v('comp'));
insert into t select 'link', orcamento_token from public.ordens_servico where id = pg_temp.v('comp');

select is(public.proximo_dia_util('2026-12-26'), '2026-12-28'::date, 'sábado passa para segunda');
select is(public.proximo_dia_util('2026-12-27'), '2026-12-28'::date, 'domingo passa para segunda');
select is(public.proximo_dia_util('2026-12-25'), '2026-12-25'::date, 'dia de semana não muda');
select is((select contato_proximo_em from public.ordens_servico where id = pg_temp.v('comp')),
  public.proximo_dia_util(public.hoje_sp() + 1), 'primeira ligação no dia seguinte');
select is((select count(*)::int from public.ligar_hoje()), 0, 'no dia do envio não precisa ligar');
select is((public.sem_autorizacao_da_os(pg_temp.v('comp')) ->> 'total')::numeric, 180.00,
  'lavação pelo preço da oficina e análise pelo preço geral');
select is((public.orcamento_publico((select valor from t where chave = 'link')) -> 'sem_autorizacao' ->> 'total')::numeric, 180.00,
  'cliente vê no link o que paga mesmo sem autorizar');

-- Passam 3 dias
reset role;
update public.ordens_servico set orcamento_enviado_em = now() - interval '3 days', contato_proximo_em = public.hoje_sp()
where id = pg_temp.v('comp');
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select is((select dias || '/' || total || '/' || decidir from public.ligar_hoje()), '3/1000.00/false', 'aparece em ligar hoje');
select throws_ok($$ select public.registrar_contato(pg_temp.v('comp'), 'retornar_em', null, public.hoje_sp()) $$, '22023',
  'Informe a data para ligar de novo, a partir de amanhã', 'data precisa ser futura');
select throws_ok($$ select public.registrar_contato(pg_temp.v('comp'), 'recusou') $$, '22023', 'Informe o motivo da recusa', 'recusa tem motivo');
select public.registrar_contato(pg_temp.v('comp'), 'vai_pensar', 'Vai falar com o sócio');
select is((select contato_proximo_em from public.ordens_servico where id = pg_temp.v('comp')),
  public.proximo_dia_util(public.hoje_sp() + 4), 'vai pensar: próxima ligação no 7º dia');
select public.registrar_contato(pg_temp.v('comp'), 'nao_atendeu');
select is((select contato_proximo_em from public.ordens_servico where id = pg_temp.v('comp')),
  public.proximo_dia_util(public.hoje_sp() + 1), 'não atendeu: tenta no próximo dia útil');
select public.registrar_contato(pg_temp.v('comp'), 'retornar_em', null, public.hoje_sp() + 10);
select is((select contato_proximo_em from public.ordens_servico where id = pg_temp.v('comp')),
  public.proximo_dia_util(public.hoje_sp() + 10), 'respeita a data combinada');
select is((select count(*)::int from public.ligar_hoje()), 0, 'com data combinada sai da lista de hoje');
reset role;
update public.ordens_servico set orcamento_enviado_em = now() - interval '16 days', contato_proximo_em = public.hoje_sp()
where id = pg_temp.v('comp');
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select ok((select decidir from public.ligar_hoje()), 'depois de 15 dias pede decisão');

-- Autorizou por telefone, falta peça
select public.registrar_contato(pg_temp.v('comp'), 'autorizou', 'Falei com o Zé');
select is((select status || '/' || (orcamento_aprovacao ->> 'canal') from public.ordens_servico where id = pg_temp.v('comp')),
  'aprovada/telefone', 'autorizou no telefone aprova a OS');
select ok((select contato_proximo_em is null from public.ordens_servico where id = pg_temp.v('comp')), 'para de cobrar resposta');
select throws_ok($$ select public.marcar_peca_chegou(pg_temp.v('comp')) $$, '22023', 'Esta OS não está aguardando peças', 'nada a receber');

select pg_temp.login('00000000-0000-0000-0000-0000000000a2', 'tiago@a.com');
select public.aceitar_convite((select valor from t where chave = 'conv'));
select lives_ok($$ select public.marcar_falta_peca(pg_temp.v('comp'), 'Jogo de bronzinas') $$, 'técnico avisa a falta de peça');
select throws_ok($$ select public.mover_etapa(pg_temp.v('comp'), 'usinagem') $$, '22023',
  'Esta OS está aguardando peças. Marque que a peça chegou antes de mover.', 'aguardando peça não anda');
select public.marcar_peca_chegou(pg_temp.v('comp'));
select lives_ok($$ select public.mover_etapa(pg_temp.v('comp'), 'usinagem') $$, 'peça chegou, segue');
select throws_ok($$ select public.mover_etapa(pg_temp.v('comp'), 'montagem') $$, '22023',
  'Esta etapa está desligada em Configurações, Quadro de produção', 'montagem desligada');
select throws_ok($$ select public.registrar_contato(pg_temp.v('comp'), 'nao_atendeu') $$, '42501', null, 'técnico não registra ligação');
select throws_ok($$ select public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'), p_entrada => 'autorizada') $$, '42501', null,
  'técnico não abre serviço já autorizado');
select throws_ok($$ select public.salvar_quadro_config(true, true, true, '{1}', 15::smallint, '{}') $$, '42501', null,
  'técnico não muda o quadro');
select public.mover_etapa(pg_temp.v('comp'), 'controle_qualidade');
select public.mover_etapa(pg_temp.v('comp'), 'expedicao');

-- -------------------------------------------------------------------------
-- Faturada
-- -------------------------------------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select ok((select a_faturar from public.ordens_servico where id = pg_temp.v('comp')), 'pronta fica a faturar');
select public.avancar_os(pg_temp.v('comp'), 'entregue');
select ok((select a_faturar from public.ordens_servico where id = pg_temp.v('comp')), 'entregue sem faturar continua no quadro');
select count(*) from public.faturar_os(pg_temp.v('comp'), 1, public.hoje_sp(), false, true);
select ok((select a_faturar from public.ordens_servico where id = pg_temp.v('comp')), 'pedir as notas ainda não é faturar');
reset role;
select public.fiscal_gerar_notas(pg_temp.v('tenant'), pg_temp.v('comp'));
update public.notas_fiscais set status = 'processando', ambiente = 'homologacao' where os_id = pg_temp.v('comp');
update public.notas_fiscais set status = 'autorizada' where os_id = pg_temp.v('comp');
select ok((select faturada_em is not null and not a_faturar from public.ordens_servico where id = pg_temp.v('comp')), 'notas autorizadas: faturada');
update public.notas_fiscais set status = 'cancelada' where os_id = pg_temp.v('comp');
select ok((select a_faturar from public.ordens_servico where id = pg_temp.v('comp')), 'nota cancelada volta a faturar');
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select count(*) from public.faturar_os(pg_temp.v('comp'), 1, public.hoje_sp(), false, false);
select ok((select not a_faturar from public.ordens_servico where id = pg_temp.v('comp')), 'faturar sem nota também conclui');

-- -------------------------------------------------------------------------
-- Cliente não autorizou
-- -------------------------------------------------------------------------
select pg_temp.ate_aguardando(pg_temp.v('aut'));
select throws_ok($$ select public.encerrar_nao_autorizada(pg_temp.v('aut'), 'Achou caro', '[]') $$, '22023',
  'Informe o valor da lavação e da análise, ou o motivo para não cobrar', 'precisa cobrar ou dispensar');
select public.registrar_contato(pg_temp.v('aut'), 'recusou', 'Achou caro');
select ok((select decidir from public.ligar_hoje() where os_id = pg_temp.v('aut')), 'recusado fica na lista até encerrar');
select public.encerrar_nao_autorizada(pg_temp.v('aut'), 'Achou caro',
  '[{"descricao":"Lavagem química","valor":60},{"descricao":"Análise Dimensional e Diagnóstico","valor":120}]');
select is((select status || '/' || (orcamento_snapshot ->> 'total') || '/' || (orcamento_recusado ->> 'total')
  from public.ordens_servico where id = pg_temp.v('aut')), 'pronta/180.00/1300.00', 'cobra só lavação e análise e guarda o recusado');
select is((select sum(valor) from public.lancamentos where os_id = pg_temp.v('aut') and status = 'aberto'), 180.00, 'conta a receber só do cobrado');
select is((select etapa from public.leads where os_id = pg_temp.v('aut')), 'perdido', 'funil marca perdido');
select throws_ok($$ select public.mover_etapa(pg_temp.v('aut'), 'usinagem') $$, '22023',
  'O cliente não autorizou o serviço. Para executar agora, abra uma nova OS.', 'não autorizada não vai para a usinagem');
insert into t select 'disp', public.abrir_os(pg_temp.v('cli'), pg_temp.v('mot'));
select pg_temp.ate_aguardando(pg_temp.v('disp'));
select public.encerrar_nao_autorizada(pg_temp.v('disp'), 'Vendeu o carro', '[]', 'Cliente antigo');
select ok((select not a_faturar and status = 'pronta' from public.ordens_servico where id = pg_temp.v('disp'))
  and not exists (select 1 from public.lancamentos where os_id = pg_temp.v('disp')), 'dispensada vai direto para a retirada');

-- -------------------------------------------------------------------------
-- Outra empresa
-- -------------------------------------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.os_contatos) + (select count(*)::int from public.ligar_hoje())
  + (select count(*)::int from public.quadro_config where tenant_id = pg_temp.v('tenant')), 0,
  'outra empresa não vê contatos, ligações nem configuração');
select ok(public.sem_autorizacao_da_os(pg_temp.v('disp')) is null, 'outra empresa não vê os valores');
select throws_ok($$ select public.marcar_falta_peca(pg_temp.v('comp'), 'Bronzina') $$, '22023', null, 'outra empresa não mexe na OS');
select throws_ok($$ select public.salvar_quadro_config(false, false, true, '{1,3,7}', 15::smallint,
  (select array_agg(valor::uuid) from t where chave = 'cli')) $$, 'P0002', 'Serviço não encontrado', 'serviço tem de ser da empresa');

select * from finish();
rollback;
