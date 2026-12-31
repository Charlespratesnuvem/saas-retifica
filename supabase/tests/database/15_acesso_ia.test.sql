-- Acesso da IA: autorização, código de uso único, renovação, empresa fixa,
-- corte do acesso, limites, só leitura e as consultas de lucro e de clientes.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(60);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'bia@a.com', '{"nome":"Bia"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_id text, p_empresa uuid default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', '00000000-0000-0000-0000-0000000000' || p_id, 'role', 'authenticated', 'empresa_fixa', p_empresa,
    'email', (select email from (values ('a1', 'ana@a.com'), ('a2', 'bia@a.com'), ('b1', 'bruno@b.com')) e(id, email) where e.id = p_id)))::text, true);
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
grant all on t to authenticated, anon, service_role;
create or replace function pg_temp.v(p text) returns uuid language sql as $$ select valor::uuid from t where chave = p $$;
create or replace function pg_temp.a1() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000a1'::uuid $$;
create or replace function pg_temp.codigo(p_hash text) returns void language sql as $$
  select public.ia_autorizar(pg_temp.v('ta'), pg_temp.a1(), p_hash, 'Claude', 'cli', 'https://claude.ai/cb', repeat('d', 43)) $$;
create or replace function pg_temp.trocar(p_hash text, p_n text, p_cli text default 'cli', p_uri text default 'https://claude.ai/cb', p_des text default repeat('d', 43))
returns boolean language sql as $$ select public.ia_trocar_codigo(p_hash, p_cli, p_uri, p_des, 'ac' || p_n, 're' || p_n) $$;
create or replace function pg_temp.vale(p_acesso text) returns boolean language sql as $$ select exists (select 1 from public.ia_autenticar(p_acesso)) $$;
create or replace function pg_temp.os_entregue(p_cli uuid, p_valor numeric) returns uuid
language plpgsql as $$
declare v_mot uuid; v_os uuid;
begin
  insert into public.motores (cliente_id, modelo_motor_id) select p_cli, id from public.modelos_motor where modelo = 'OM 366' returning id into v_mot;
  v_os := public.abrir_os(p_cli, v_mot, p_entrada => 'autorizada',
    p_itens => jsonb_build_array(jsonb_build_object('descricao', 'Plaina de cabeçote', 'valor_unitario', p_valor)), p_autorizado_por => 'Zé Dono', p_canal => 'balcao');
  insert into public.os_fotos (os_id, etapa, storage_path) values (v_os, 'recepcao', public.current_tenant_id() || '/os/' || v_os || '/a.jpg');
  perform public.avancar_os(v_os, 'aprovada');
  perform public.avancar_os(v_os, 'em_execucao');
  perform public.avancar_os(v_os, 'pronta');
  perform public.avancar_os(v_os, 'entregue');
  return v_os;
end;
$$;
create or replace function pg_temp.conta(p_tipo text, p_cat text, p_valor numeric, p_venc date, p_cli uuid default null) returns uuid language sql as $$
  select public.criar_lancamento(jsonb_strip_nulls(jsonb_build_object('tipo', p_tipo, 'descricao', 'Conta ' || p_cat, 'categoria', p_cat, 'valor', p_valor, 'vencimento', p_venc, 'cliente_id', p_cli))) $$;

-- Ana é dona de duas empresas; Bia é financeiro na A; Bruno é dono da B.
select pg_temp.login('a1');
select public.criar_empresa('Retífica A');
insert into t select 'ta', public.current_tenant_id();
update public.checklist_modelos set fotos_minimas = 0;
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Carlos', '52998224725'), ('oficina_parceira', 'Oficina do Zé', '11222333000181');
insert into t select 'c1', id from public.clientes where nome = 'Carlos';
insert into t select 'c2', id from public.clientes where nome = 'Oficina do Zé';
insert into t select 'conv', public.criar_convite('bia@a.com', 'financeiro');
insert into t select 'o1', pg_temp.os_entregue(pg_temp.v('c1'), 1000);
insert into t select 'o2', pg_temp.os_entregue(pg_temp.v('c2'), 300);
select public.lancar_custo_os(pg_temp.v('o2'), 'Solda fora', 'servicos_terceiros', 350, public.hoje_sp());
select pg_temp.conta('pagar', 'aluguel', 400, public.hoje_sp());
select pg_temp.conta('pagar', 'compra_pecas', 5000, public.hoje_sp());
select pg_temp.conta('receber', 'venda_avulsa', 50, public.hoje_sp());
insert into t select 'luz', pg_temp.conta('pagar', 'contas_consumo', 100, public.hoje_sp());
select public.baixar_lancamento(pg_temp.v('luz'), 100, public.hoje_sp(), 'pix');
select public.baixar_lancamento((select id from public.lancamentos where os_id = pg_temp.v('o1')), 1000, public.hoje_sp(), 'pix');
select pg_temp.conta('receber', 'outras_receitas', 70, public.hoje_sp() - 40, pg_temp.v('c2'));
select pg_temp.login('a2');
select public.aceitar_convite((select valor from t where chave = 'conv'));
select pg_temp.login('b1');
select public.criar_empresa('Retífica B');
insert into t select 'tb', public.current_tenant_id();
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Cliente da B', '52998224725');

-- ---------------------------------------------------------------- autorizar
select throws_ok($$ select pg_temp.codigo('x') $$, '42501', null, 'usuário não chama a autorização direto');
select throws_ok($$ select * from public.ia_autenticar('x') $$, '42501', null, 'nem a autenticação');
select throws_ok($$ select * from public.ia_tokens $$, '42501', null, 'tokens não são legíveis');
select throws_ok($$ select * from public.ia_codigos $$, '42501', null, 'códigos não são legíveis');
select throws_ok($$ select cliente_hash from public.ia_conexoes $$, '42501', null, 'nem a identificação do aplicativo');
select throws_ok($$ insert into public.ia_conexoes (tenant_id, user_id, aplicativo, cliente_hash) values (pg_temp.v('tb'), auth.uid(), 'x', 'x') $$, '42501', null, 'conexão não se grava direto');
select pg_temp.servidor();
select throws_ok($$ select public.ia_autorizar(pg_temp.v('tb'), pg_temp.a1(), 'x', 'Claude', 'cli', 'u', repeat('d', 43)) $$, '42501', null, 'quem não é da empresa não autoriza');
select throws_ok($$ select public.ia_autorizar(pg_temp.v('ta'), '00000000-0000-0000-0000-0000000000a2', 'x', 'Claude', 'cli', 'u', repeat('d', 43)) $$, '42501', null, 'papel financeiro não autoriza');

-- ---------------------------------------------------------------- código
select pg_temp.codigo('k1');
select is(pg_temp.trocar('k1', '0', p_cli => 'outro'), false, 'código de outro aplicativo não vale');
select is(pg_temp.trocar('k1', '0', p_uri => 'https://claude.ai/outro'), false, 'endereço de retorno diferente não vale');
select is(pg_temp.trocar('k1', '0', p_des => repeat('e', 43)), false, 'verificador errado não vale');
select is(pg_temp.trocar('nao-existe', '0'), false, 'código inexistente não vale');
select is(pg_temp.trocar('k1', '1'), true, 'troca certa');
select results_eq($$ select tenant_id, user_id from public.ia_autenticar('ac1') $$, $$ select pg_temp.v('ta'), pg_temp.a1() $$, 'o token diz a empresa e quem autorizou');
select is(pg_temp.vale('re1'), false, 'token de renovação não abre consulta');
select is(pg_temp.trocar('k1', '9'), false, 'código não vale duas vezes');
select is(pg_temp.vale('ac1'), false, 'e a repetição derruba a conexão');
select pg_temp.codigo('k2');
update public.ia_codigos set expira_em = now() - interval '1 second' where hash = 'k2';
select is(pg_temp.trocar('k2', '0'), false, 'código vencido não vale');

-- ---------------------------------------------------------------- renovação
select pg_temp.codigo('k3');
select is(pg_temp.trocar('k3', '3'), true, 'nova conexão');
select is(public.ia_renovar('re3', 'outro', 'x1', 'x2'), false, 'outro aplicativo não renova');
select is(public.ia_renovar('ac3', 'cli', 'x1', 'x2'), false, 'token de acesso não renova');
select is(public.ia_renovar('re3', 'cli', 'ac4', 're4'), true, 'renova');
select is(public.ia_renovar('re3', 'cli', 'ac5', 're5'), true, 'repetir logo em seguida é tolerado');
select is(pg_temp.vale('ac4') and pg_temp.vale('ac5'), true, 'os novos valem');
update public.ia_tokens set expira_em = now() - interval '1 second' where hash = 'ac4';
select is(pg_temp.vale('ac4'), false, 'acesso vencido não vale');
update public.ia_tokens set usado_em = now() - interval '2 minutes' where hash = 're3';
select is(public.ia_renovar('re3', 'cli', 'x1', 'x2'), false, 'reutilizar uma renovação antiga não vale');
select is(pg_temp.vale('ac5'), false, 'e derruba a conexão');
select is(public.ia_renovar('re5', 'cli', 'x1', 'x2'), false, 'que também não renova mais');

-- ---------------------------------------------------------------- empresa fixa
select pg_temp.login('a1');
select public.criar_empresa('Retífica A2');
select isnt(public.current_tenant_id(), pg_temp.v('ta'), 'a empresa ativa mudou');
select is((select count(*)::int from public.clientes), 0, 'na sessão comum vale a ativa');
select pg_temp.login('a1', pg_temp.v('ta'));
select is(public.current_tenant_id(), pg_temp.v('ta'), 'na conexão vale a empresa autorizada');
select results_eq($$ select nome from public.clientes order by nome $$, $$ values ('Carlos'), ('Oficina do Zé') $$, 'e só os dados dela');
select is(public.has_role(array['owner']), true, 'com o papel dela');
select is(public.empresa_da_consulta() ->> 'nome_fantasia', 'Retífica A', 'dados da empresa certa');
select pg_temp.login('a1', pg_temp.v('tb'));
select is(public.current_tenant_id(), null, 'empresa sem vínculo não abre');
select is((select count(*)::int from public.clientes), 0, 'nem mostra dados');
select throws_ok($$ select public.resultado_empresa(public.hoje_sp(), public.hoje_sp()) $$, '42501', null, 'nem relatório');

-- ---------------------------------------------------------------- lucro
select pg_temp.login('a1', pg_temp.v('ta'));
insert into t select 'r', public.resultado_empresa(public.hoje_sp(), public.hoje_sp());
create or replace function pg_temp.r(p text) returns numeric language sql as $$ select (valor::jsonb #>> string_to_array(p, '.'))::numeric from t where chave = 'r' $$;
select is(pg_temp.r('resultado.os_entregues.receita'), 1300.00, 'receita das OS entregues');
select is(pg_temp.r('resultado.lucro_das_os_antes_do_imposto'), 950.00, 'menos o custo lançado na OS');
select is(pg_temp.r('resultado.outras_receitas.total'), 50.00, 'venda avulsa entra uma vez, conta de OS não');
select is(pg_temp.r('resultado.despesas_da_empresa.total'), 500.00, 'despesas sem a compra de peças nem o custo da OS');
select is(pg_temp.r('resultado.lucro_ou_prejuizo'), 500.00, 'lucro do período');
select is(pg_temp.r('caixa.recebido'), 1000.00, 'caixa: recebido');
select is(pg_temp.r('caixa.saldo'), 900.00, 'caixa: saldo');
select pg_temp.conta('pagar', 'impostos', 600, public.hoje_sp());
select is((public.resultado_empresa(public.hoje_sp(), public.hoje_sp()) #>> '{resultado,lucro_ou_prejuizo}')::numeric, -100.00, 'imposto lançado vira prejuízo');
select is(public.resultado_empresa(public.hoje_sp() - 10, public.hoje_sp() - 5) #>> '{caixa,saldo}', '0', 'período sem movimento é zero');
select results_eq($$ select cliente, lucro from public.lucro_das_os(public.hoje_sp(), public.hoje_sp()) order by lucro $$,
  $$ values ('Oficina do Zé', -50.00), ('Carlos', 1000.00) $$, 'lucro por OS');
select throws_ok($$ select public.resultado_empresa('2026-02-01', '2026-01-01') $$, '22023', null, 'período invertido');

-- ---------------------------------------------------------------- clientes
select is(public.analise_clientes(public.hoje_sp(), public.hoje_sp()) #>> '{clientes,0,nome}', 'Carlos', 'maior comprador primeiro');
select is(public.analise_clientes(public.hoje_sp(), public.hoje_sp()) #>> '{resumo,novos_no_periodo}', '2', 'clientes novos');
select is(public.analise_clientes(public.hoje_sp(), public.hoje_sp(), 'atraso') #>> '{clientes,0,em_atraso}', '70.00', 'quem deve');
select is(public.analise_clientes(public.hoje_sp(), public.hoje_sp(), 'sumidos') ->> 'total', '0', 'ninguém sumiu ainda');
reset role;
update public.ordens_servico set data_entrada = now() - interval '120 days' where id = pg_temp.v('o1');
select pg_temp.login('a1', pg_temp.v('ta'));
select is(public.analise_clientes(public.hoje_sp(), public.hoje_sp(), 'sumidos') #>> '{clientes,0,dias_sem_voltar}', '120', 'e agora sumiu');
select pg_temp.login('a2', pg_temp.v('ta'));
select throws_ok($$ select public.analise_clientes(public.hoje_sp(), public.hoje_sp()) $$, '42501', null, 'financeiro não vê a análise');

-- ---------------------------------------------------------------- registro, limite e corte
select pg_temp.servidor();
select pg_temp.codigo('k6');
select pg_temp.trocar('k6', '6');
insert into t select 'cx', conexao_id from public.ia_autenticar('ac6');
select is((select count(*)::int from generate_series(1, 61) where public.ia_registrar_consulta(pg_temp.v('cx'), 'relatorio')), 60, 'para em 60 consultas por minuto');
select pg_temp.login('b1');
select is((select count(*)::int from public.ia_conexoes) + (select count(*)::int from public.ia_consultas), 0, 'outra empresa não vê conexões nem registro');
select throws_ok($$ select public.ia_desconectar(pg_temp.v('cx')) $$, 'P0002', null, 'nem desconecta');
select pg_temp.login('a1', pg_temp.v('ta'));
select lives_ok($$ select public.ia_desconectar(pg_temp.v('cx')) $$, 'a dona desconecta');
select pg_temp.servidor();
select is(pg_temp.vale('ac6'), false, 'e o acesso acaba na hora');
select pg_temp.codigo('k7');
select pg_temp.trocar('k7', '7');
reset role;
update public.memberships set ativo = false where tenant_id = pg_temp.v('ta') and user_id = pg_temp.a1();
select pg_temp.servidor();
select is(pg_temp.vale('ac7'), false, 'perder o vínculo corta o acesso');

select * from finish();
rollback;
