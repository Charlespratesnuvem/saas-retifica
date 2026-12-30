-- Assistente e Relatórios: números do relatório, papéis, gravação da conversa,
-- reserva do resumo diário e isolamento entre empresas e entre usuários.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(44);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'adm@a.com', '{"nome":"Adão"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'tec@a.com', '{"nome":"Téo"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated');

create or replace function pg_temp.como(p_n text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_n,
    'email', case p_n when 'a1' then 'ana@a.com' when 'a2' then 'adm@a.com' when 'a3' then 'tec@a.com' else 'bruno@b.com' end,
    'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;
create or replace function pg_temp.servidor() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end;
$$;
create temporary table t (chave text primary key, valor text);
grant all on t to authenticated, service_role;
create or replace function pg_temp.v(p text) returns uuid language sql as $$ select valor::uuid from t where chave = p $$;

-- ---------------------------------------------------------------- empresas
select pg_temp.como('a1');
insert into t select 'ta', public.criar_empresa('Retífica A');
insert into t select 'c2', public.criar_convite('adm@a.com', 'admin');
insert into t select 'c3', public.criar_convite('tec@a.com', 'tecnico');
select pg_temp.como('a2');
select public.aceitar_convite((select valor from t where chave = 'c2'));
select pg_temp.como('a3');
select public.aceitar_convite((select valor from t where chave = 'c3'));
select pg_temp.como('b1');
insert into t select 'tb', public.criar_empresa('Retífica B');
select public.criar_lancamento(jsonb_build_object('tipo', 'pagar', 'descricao', 'Aluguel B', 'categoria', 'aluguel', 'valor', 999, 'vencimento', public.hoje_sp()));

-- ---------------------------------------------------------------- dados
select pg_temp.como('a1');
insert into t select 'cli', gen_random_uuid();
with c as (insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João', '52998224725') returning id)
update t set valor = (select id from c)::text where chave = 'cli';
insert into public.motores (cliente_id, modelo_motor_id) select pg_temp.v('cli'), id from public.modelos_motor limit 1;
insert into t select 'os', public.criar_os(pg_temp.v('cli'), (select id from public.motores limit 1), null, null, public.hoje_sp() - 2);
insert into public.leads (nome, canal) values ('Lead 1', 'site');
insert into public.pecas (codigo, descricao, estoque_minimo) values ('P1', 'Bronzina', 2);
insert into t select 'l1', public.criar_lancamento(jsonb_build_object('tipo', 'receber', 'descricao', 'Venda', 'categoria', 'venda_avulsa', 'valor', 500, 'vencimento', public.hoje_sp()));
select public.baixar_lancamento(pg_temp.v('l1'), 500, public.hoje_sp(), 'pix');
select public.criar_lancamento(jsonb_build_object('tipo', 'receber', 'descricao', 'Atrasada', 'categoria', 'venda_avulsa', 'valor', 80, 'vencimento', public.hoje_sp() - 5));
insert into t select 'l3', public.criar_lancamento(jsonb_build_object('tipo', 'pagar', 'descricao', 'Luz', 'categoria', 'contas_consumo', 'valor', 120, 'vencimento', public.hoje_sp()));
select public.baixar_lancamento(pg_temp.v('l3'), 120, public.hoje_sp(), 'pix');
select public.criar_lancamento(jsonb_build_object('tipo', 'pagar', 'descricao', 'Semana', 'categoria', 'aluguel', 'valor', 30, 'vencimento', public.hoje_sp() + 7));
select public.criar_lancamento(jsonb_build_object('tipo', 'pagar', 'descricao', 'Depois', 'categoria', 'aluguel', 'valor', 40, 'vencimento', public.hoje_sp() + 8));

-- ---------------------------------------------------------------- relatório
create temporary table r as select public.relatorio_geral(public.hoje_sp(), public.hoje_sp()) as j;
grant select on r to authenticated;
select is((select j #>> '{financeiro,recebido}' from r), '500.00', 'recebido no dia');
select is((select j #>> '{financeiro,pago}' from r), '120.00', 'pago no dia, sem a empresa B');
select is((select j #>> '{financeiro,receber_atrasado}' from r), '80.00', 'em atraso');
select is((select j #>> '{financeiro,a_pagar_total}' from r), '70.00', 'a pagar em aberto');
select is((select j #>> '{vendas,leads}' from r), '2', 'leads do dia: o do site e o que a OS abriu');
select is((select j #>> '{operacao,os_abertas}' from r), '1', 'OS abertas');
select is((select j #>> '{operacao,por_situacao,recebida}' from r), '1', 'por situação');
select is((select j #>> '{pendencias,os_atrasadas,total}' from r), '1', 'OS atrasada');
select is((select j #>> '{pendencias,os_atrasadas,itens,0,cliente}' from r), 'João', 'com o cliente');
select is((select j #>> '{pendencias,pagar_proximas,total}' from r), '1', 'vence em até 7 dias, não em 8');
select is((select j #>> '{pendencias,receber_atrasadas,itens,0,descricao}' from r), 'Atrasada', 'conta em atraso listada');
select is((select j #>> '{pendencias,pecas_comprar,itens,0,codigo}' from r), 'P1', 'peça abaixo do mínimo');
select is((select j #> '{pendencias,notas_rejeitadas,itens}' from r), '[]'::jsonb, 'lista vazia é lista');
select is(public.relatorio_geral(public.hoje_sp() - 9, public.hoje_sp() - 1) #>> '{financeiro,recebido}', '0', 'fora do período não conta');
select is(
  (select (j -> 'financeiro' -> 'recebido')::numeric from r),
  (public.indicadores_financeiro(public.hoje_sp(), public.hoje_sp()) ->> 'recebido')::numeric,
  'bate com a tela do financeiro');
select throws_ok($$ select public.relatorio_geral(public.hoje_sp(), public.hoje_sp() - 1) $$, '22023', null, 'período invertido');
select throws_ok($$ select public.relatorio_empresa(pg_temp.v('tb'), public.hoje_sp(), public.hoje_sp()) $$, '42501', null, 'versão com empresa só para o servidor');
select pg_temp.como('a3');
select throws_ok($$ select public.relatorio_geral(public.hoje_sp(), public.hoje_sp()) $$, '42501', null, 'técnico não vê relatórios');
select throws_ok($$ select public.salvar_resumo_diario(true, 7) $$, '42501', null, 'nem liga o resumo');
select throws_ok($$ select public.assistente_consumo() $$, '42501', null, 'nem vê consumo');

-- ---------------------------------------------------------------- conversa
insert into t values ('conv', gen_random_uuid()), ('acao', gen_random_uuid());
select pg_temp.servidor();
select lives_ok($$ select public.assistente_gravar(pg_temp.v('ta'), '00000000-0000-0000-0000-0000000000a1', pg_temp.v('conv'), 'Como vai?',
  '[{"papel":"user","conteudo":[{"type":"text","text":"Como vai?"}],"texto":"Como vai?"},
    {"papel":"assistant","conteudo":[{"z":1,"a":2}],"texto":"Bem.","entrada":10,"saida":5,"cache_lido":3}]',
  jsonb_build_array(jsonb_build_object('id', pg_temp.v('acao'), 'tipo', 'mudar_vencimento', 'dados', '{}'::jsonb, 'resumo', '{"titulo":"x","linhas":[]}'::jsonb)),
  '{}') $$, 'grava a primeira pergunta');
select is((select conteudo::text from public.assistente_mensagens where papel = 'assistant'), '[{"z":1,"a":2}]', 'conteúdo guardado sem mudar a ordem');
update public.assistente_conversas set ocupada_em = now() where id = pg_temp.v('conv');
update public.assistente_acoes set status = 'recusada';
select lives_ok($$ select public.assistente_gravar(pg_temp.v('ta'), '00000000-0000-0000-0000-0000000000a1', pg_temp.v('conv'), 'Outro',
  '[{"papel":"user","conteudo":"E hoje?","texto":"E hoje?"}]', '[]', array[pg_temp.v('acao')]) $$, 'grava a segunda');
select is((select titulo || coalesce(ocupada_em::text, '') from public.assistente_conversas), 'Como vai?', 'mantém o título e libera a conversa');
select ok((select informada from public.assistente_acoes), 'resultado da proposta já informado');
select throws_ok($$ select public.assistente_gravar(pg_temp.v('tb'), '00000000-0000-0000-0000-0000000000b1', pg_temp.v('conv'), 'X', '[]', '[]', '{}') $$,
  'P0002', null, 'conversa de outra empresa não recebe mensagem');
select throws_ok($$ select public.assistente_gravar(pg_temp.v('ta'), '00000000-0000-0000-0000-0000000000a2', pg_temp.v('conv'), 'X', '[]', '[]', '{}') $$,
  'P0002', null, 'nem de outro usuário');

select pg_temp.como('a1');
select is((select count(*)::int from public.assistente_mensagens), 3, 'a dona lê a própria conversa');
select is((select count(*)::int from public.assistente_acoes), 1, 'e as propostas');
select throws_ok($$ select conteudo from public.assistente_mensagens $$, '42501', null, 'mas não o conteúdo interno');
select throws_ok($$ select * from public.assistente_credenciais $$, '42501', null, 'nem a chave');
select throws_ok($$ update public.assistente_acoes set status = 'pendente' $$, '42501', null, 'nem mexe na proposta');
select throws_ok($$ select public.assistente_gravar(pg_temp.v('ta'), auth.uid(), pg_temp.v('conv'), 'X', '[]', '[]', '{}') $$, '42501', null, 'só o servidor grava');
select is(public.assistente_consumo() ->> 'perguntas_hoje', '2', 'conta as perguntas');
select is(public.assistente_consumo() ->> 'saida', '5', 'e os tokens');
select pg_temp.como('a2');
select is((select count(*)::int from public.assistente_conversas) + (select count(*)::int from public.assistente_mensagens)
  + (select count(*)::int from public.assistente_acoes), 0, 'administrador não vê a conversa da dona');
select pg_temp.como('b1');
select is((select count(*)::int from public.assistente_conversas) + (select count(*)::int from public.assistente_mensagens)
  + (select count(*)::int from public.assistente_acoes), 0, 'outra empresa não vê nada');
select is(public.assistente_consumo() ->> 'perguntas_mes', '0', 'nem o consumo');

-- ---------------------------------------------------------------- resumo diário
select throws_ok($$ select public.salvar_resumo_diario(true, 24) $$, '22023', null, 'hora inválida');
select throws_ok($$ select * from public.assistente_reservar_resumos(10) $$, '42501', null, 'reserva só pelo servidor');
select pg_temp.como('a2');
select lives_ok($$ select public.salvar_resumo_diario(true, 0) $$, 'administrador liga o resumo');
select pg_temp.como('b1');
select is((select count(*)::int from public.assistente_config), 0, 'B não vê a configuração de A');
select pg_temp.servidor();
select results_eq($$ select tenant_id, empresa, emails from public.assistente_reservar_resumos(10) $$,
  $$ select pg_temp.v('ta'), 'Retífica A'::text, array['ana@a.com'] $$, 'vai só para a dona da empresa que ligou');
select is((select count(*)::int from public.assistente_reservar_resumos(10)), 0, 'uma vez por dia');

select * from finish();
rollback;
