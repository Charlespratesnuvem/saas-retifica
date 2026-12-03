-- Ordem de Serviço: abertura, recepção (fotos e checklist), fluxo de situação,
-- papéis e isolamento entre empresas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(26);

insert into auth.users (id, email, raw_user_meta_data, aud, role)
values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@a.com', '{"nome":"Ana"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a3', 'cida@a.com', '{"nome":"Cida"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com', '{"nome":"Bruno"}', 'authenticated', 'authenticated');

create or replace function pg_temp.login(p_id uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'email', p_email, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create or replace function pg_temp.logout() returns void
language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

create temporary table t (chave text primary key, valor text);
grant all on t to authenticated;

-- Retífica A com cliente, motor e contadora ----------------------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select public.criar_empresa('Retífica A');
select is((select count(*)::int from public.checklist_modelos where padrao), 1, 'empresa recebe checklist padrão');

insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'João', '52998224725');
insert into public.clientes (tipo, nome, cpf_cnpj) values ('pf', 'Maria', '11144477735');
insert into public.motores (cliente_id, descricao)
  select id, 'AP 1.8' from public.clientes where nome = 'João';
insert into t select 'cliente', id::text from public.clientes where nome = 'João';
insert into t select 'maria', id::text from public.clientes where nome = 'Maria';
insert into t select 'motor', id::text from public.motores;

select throws_ok($$
  select public.criar_os((select valor::uuid from t where chave = 'maria'), (select valor::uuid from t where chave = 'motor'))
$$, 'P0002', 'Motor não encontrado para este cliente', 'OS recusa motor de outro cliente');

insert into t select 'os', public.criar_os(
  (select valor::uuid from t where chave = 'cliente'),
  (select valor::uuid from t where chave = 'motor'),
  'Batendo biela', 182000, current_date + 10
)::text;

select is((select numero from public.ordens_servico), 1::bigint, 'primeira OS recebe número 1');
select is((select status from public.ordens_servico), 'recebida', 'OS nasce como recebida');
select is((select count(*)::int from public.os_checklist_itens), 20, 'checklist copiado do modelo padrão');
select is((select km_atual from public.motores), 182000, 'km do motor atualizado pela OS');
select is((select count(*)::int from public.os_historico), 1, 'abertura registrada no histórico');
select ok((select length(public_token) = 48 from public.ordens_servico), 'OS tem token público');

select throws_ok($$
  insert into public.ordens_servico (numero, cliente_id, motor_id) values (99, gen_random_uuid(), gen_random_uuid())
$$, '42501', null, 'OS só é criada pela função');

select throws_ok($$
  update public.ordens_servico set status = 'entregue'
$$, '42501', null, 'situação não muda por update direto');

-- Recepção: sem fotos e sem conferência não avança ---------------------------
select throws_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'em_analise')
$$, '22023', 'A recepção exige pelo menos 4 fotos (há 0)', 'sem fotos mínimas a OS não avança');

insert into public.os_fotos (os_id, storage_path)
select o.id, o.tenant_id || '/os/' || o.id || '/' || g || '.jpg'
from public.ordens_servico o, generate_series(1, 4) g;

select throws_ok($$
  insert into public.os_fotos (os_id, storage_path)
  select id, gen_random_uuid() || '/os/' || id || '/x.jpg' from public.ordens_servico
$$, '23514', null, 'foto fora da pasta da empresa é recusada');

select throws_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'em_analise')
$$, '22023', 'Confira todos os itens do checklist (faltam 20)', 'sem conferência do checklist a OS não avança');

update public.os_checklist_itens set recebido = (ordem <= 10);
update public.os_checklist_itens set estado = 'bom' where recebido;

select throws_ok($$
  update public.os_checklist_itens set estado = 'ruim' where not recebido
$$, '23514', null, 'item não recebido não tem estado');

select throws_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'entregue')
$$, '22023', 'Não é possível passar a OS de recebida para entregue', 'não pula etapas');

select lives_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'em_analise')
$$, 'com fotos e conferência a OS vai para análise');

select is_empty($$
  update public.os_checklist_itens set observacao = 'x' returning id
$$, 'checklist fica travado depois da recepção');

select is_empty($$
  delete from public.os_fotos where etapa = 'recepcao' returning id
$$, 'fotos da recepção não podem ser apagadas depois de concluída');

-- Contadora (somente leitura) ------------------------------------------------
insert into t select 'conv', public.criar_convite('cida@a.com', 'contador');
select pg_temp.login('00000000-0000-0000-0000-0000000000a3', 'cida@a.com');
select public.aceitar_convite((select valor from t where chave = 'conv'));

select is((select count(*)::int from public.ordens_servico), 1, 'contador vê a OS');
select throws_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'aguardando_aprovacao')
$$, '42501', 'Seu papel não permite esta ação', 'contador não muda a situação');
select throws_ok($$
  select public.criar_os((select valor::uuid from t where chave = 'cliente'), (select valor::uuid from t where chave = 'motor'))
$$, '42501', 'Seu papel não permite abrir OS', 'contador não abre OS');

-- Cancelamento exige motivo ---------------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000a1', 'ana@a.com');
select throws_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'cancelada')
$$, '22023', 'Informe o motivo do cancelamento', 'cancelar exige motivo');
select lives_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'cancelada', 'Cliente desistiu')
$$, 'OS cancelada com motivo');
select is_empty($$
  update public.ordens_servico set relato_cliente = 'x' returning id
$$, 'OS cancelada não é mais editada');

-- Outra empresa ---------------------------------------------------------------
select pg_temp.login('00000000-0000-0000-0000-0000000000b1', 'bruno@b.com');
select public.criar_empresa('Retífica B');
select is((select count(*)::int from public.ordens_servico) + (select count(*)::int from public.os_fotos)
  + (select count(*)::int from public.os_checklist_itens) + (select count(*)::int from public.os_historico),
  0, 'outra empresa não vê OS, fotos, checklist nem histórico');
select throws_ok($$
  select public.avancar_os((select valor::uuid from t where chave = 'os'), 'em_analise')
$$, 'P0002', 'OS não encontrada', 'outra empresa não mexe na OS');

select * from finish();
rollback;
