-- =============================================================================
-- Acesso da IA (MCP), somente leitura.
-- Conexões autorizadas por dono ou administrador, uma empresa por conexão, e as
-- consultas de lucro e de clientes. No banco ficam só os hashes dos tokens.
-- Ver docs/modulo-acesso-ia.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Empresa fixa
-- O servidor assina um JWT curto com a claim empresa_fixa para consultar em nome
-- da conexão. Sem a claim (toda sessão comum), vale a empresa ativa do perfil.
-- O vínculo ativo continua sendo exigido nos dois casos.
-- -----------------------------------------------------------------------------
create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.tenant_id
  from public.profiles p
  join public.memberships m
    on m.tenant_id = coalesce((auth.jwt() ->> 'empresa_fixa')::uuid, p.active_tenant_id)
   and m.user_id = p.id
   and m.ativo
  join public.tenants t
    on t.id = m.tenant_id
   and t.status <> 'cancelado'
  where p.id = auth.uid()
$$;

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------
create table public.ia_conexoes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete cascade,
  aplicativo text not null check (length(aplicativo) between 1 and 80),
  cliente_hash text not null,
  revogada_em timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create index ia_conexoes_tenant_idx on public.ia_conexoes (tenant_id, created_at desc);

create table public.ia_codigos (
  hash text primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete cascade,
  aplicativo text not null check (length(aplicativo) between 1 and 80),
  cliente_hash text not null,
  redirect_uri text not null check (length(redirect_uri) <= 2000),
  -- code_challenge do PKCE (S256).
  desafio text not null check (desafio ~ '^[A-Za-z0-9_-]{43}$'),
  expira_em timestamptz not null default now() + interval '5 minutes',
  -- Preenchida no uso; o código vale uma vez.
  conexao_id uuid,
  foreign key (tenant_id, conexao_id) references public.ia_conexoes (tenant_id, id) on delete cascade
);

create table public.ia_tokens (
  hash text primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  conexao_id uuid not null,
  tipo text not null check (tipo in ('acesso', 'renovacao')),
  expira_em timestamptz not null,
  -- Só na renovação: quando foi trocada por outra.
  usado_em timestamptz,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, conexao_id) references public.ia_conexoes (tenant_id, id) on delete cascade
);
create index ia_tokens_conexao_idx on public.ia_tokens (conexao_id);

-- O que a IA consultou: só o nome da consulta e a hora.
create table public.ia_consultas (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  conexao_id uuid not null,
  consulta text not null check (length(consulta) <= 60),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, conexao_id) references public.ia_conexoes (tenant_id, id) on delete cascade
);
create index ia_consultas_tenant_idx on public.ia_consultas (tenant_id, created_at desc);
create index ia_consultas_conexao_idx on public.ia_consultas (conexao_id, created_at desc);

create trigger ia_conexoes_audit after insert or update or delete on public.ia_conexoes
  for each row execute function public.audit_trigger();

alter table public.ia_conexoes enable row level security;
alter table public.ia_codigos enable row level security;
alter table public.ia_tokens enable row level security;
alter table public.ia_consultas enable row level security;

create policy ia_conexoes_select on public.ia_conexoes for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])));
create policy ia_consultas_select on public.ia_consultas for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])));

revoke all on public.ia_conexoes, public.ia_codigos, public.ia_tokens, public.ia_consultas from anon, authenticated;
grant select (id, tenant_id, user_id, aplicativo, revogada_em, created_at) on public.ia_conexoes to authenticated;
grant select on public.ia_consultas to authenticated;

-- -----------------------------------------------------------------------------
-- Autorização
-- -----------------------------------------------------------------------------

-- Dono ou administrador com vínculo ativo numa empresa que não foi cancelada.
create or replace function public.ia_pode(p_tenant uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    join public.tenants t on t.id = m.tenant_id and t.status <> 'cancelado'
    where m.tenant_id = p_tenant and m.user_id = p_user and m.ativo and m.role in ('owner', 'admin')
  )
$$;

create or replace function public.ia_autorizar(
  p_tenant uuid, p_user uuid, p_hash text, p_aplicativo text, p_cliente_hash text, p_redirect_uri text, p_desafio text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ia_pode(p_tenant, p_user) then
    raise exception 'Só o dono ou um administrador pode autorizar o acesso da IA' using errcode = '42501';
  end if;
  delete from public.ia_codigos where expira_em < now() - interval '1 day';
  insert into public.ia_codigos (hash, tenant_id, user_id, aplicativo, cliente_hash, redirect_uri, desafio)
  values (p_hash, p_tenant, p_user, p_aplicativo, p_cliente_hash, p_redirect_uri, p_desafio);
end;
$$;

create or replace function public.ia_gravar_tokens(p_tenant uuid, p_conexao uuid, p_acesso text, p_renovacao text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.ia_tokens (hash, tenant_id, conexao_id, tipo, expira_em) values
    (p_acesso, p_tenant, p_conexao, 'acesso', now() + interval '1 hour'),
    (p_renovacao, p_tenant, p_conexao, 'renovacao', now() + interval '90 days')
$$;

-- Troca o código pelos tokens. false = invalid_grant. Não usa exceção na
-- repetição porque isso desfaria a revogação.
create or replace function public.ia_trocar_codigo(
  p_hash text, p_cliente_hash text, p_redirect_uri text, p_desafio text, p_acesso text, p_renovacao text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.ia_codigos%rowtype;
  v_conexao uuid;
begin
  select * into v from public.ia_codigos where hash = p_hash for update;
  if not found or v.cliente_hash <> p_cliente_hash then
    return false;
  end if;
  if v.conexao_id is not null then
    update public.ia_conexoes set revogada_em = now() where id = v.conexao_id and revogada_em is null;
    return false;
  end if;
  if v.expira_em < now() or v.redirect_uri <> p_redirect_uri or v.desafio <> p_desafio
    or not public.ia_pode(v.tenant_id, v.user_id) then
    return false;
  end if;
  insert into public.ia_conexoes (tenant_id, user_id, aplicativo, cliente_hash)
  values (v.tenant_id, v.user_id, v.aplicativo, v.cliente_hash)
  returning id into v_conexao;
  update public.ia_codigos set conexao_id = v_conexao where hash = p_hash;
  perform public.ia_gravar_tokens(v.tenant_id, v_conexao, p_acesso, p_renovacao);
  return true;
end;
$$;

create or replace function public.ia_renovar(p_hash text, p_cliente_hash text, p_acesso text, p_renovacao text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.ia_tokens%rowtype;
  c public.ia_conexoes%rowtype;
begin
  select * into v from public.ia_tokens where hash = p_hash and tipo = 'renovacao' for update;
  if not found then
    return false;
  end if;
  select * into c from public.ia_conexoes where id = v.conexao_id;
  if c.cliente_hash <> p_cliente_hash or c.revogada_em is not null or v.expira_em < now()
    or not public.ia_pode(c.tenant_id, c.user_id) then
    return false;
  end if;
  -- Token já trocado: tolera 1 minuto (resposta perdida na rede); depois disso
  -- alguém está usando uma cópia, e a conexão cai.
  if v.usado_em < now() - interval '1 minute' then
    update public.ia_conexoes set revogada_em = now() where id = c.id;
    return false;
  end if;
  update public.ia_tokens set usado_em = coalesce(usado_em, now()) where hash = p_hash;
  delete from public.ia_tokens where conexao_id = c.id and expira_em < now();
  perform public.ia_gravar_tokens(c.tenant_id, c.id, p_acesso, p_renovacao);
  return true;
end;
$$;

-- Quem é o dono do token de acesso. Nenhuma linha = token inválido.
create or replace function public.ia_autenticar(p_hash text)
returns table (conexao_id uuid, tenant_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.tenant_id, c.user_id
  from public.ia_tokens k
  join public.ia_conexoes c on c.id = k.conexao_id
  where k.hash = p_hash and k.tipo = 'acesso' and k.expira_em > now() and c.revogada_em is null
    and public.ia_pode(c.tenant_id, c.user_id)
$$;

-- Anota a consulta e aplica os limites da empresa. false = passou do limite.
create or replace function public.ia_registrar_consulta(p_conexao uuid, p_consulta text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_minuto bigint;
  v_dia bigint;
begin
  select tenant_id into strict v_tenant from public.ia_conexoes where id = p_conexao;
  select count(*) filter (where created_at > now() - interval '1 minute'), count(*) into v_minuto, v_dia
  from public.ia_consultas where tenant_id = v_tenant and created_at > now() - interval '1 day';
  if v_minuto >= 60 or v_dia >= 2000 then
    return false;
  end if;
  delete from public.ia_consultas where tenant_id = v_tenant and created_at < now() - interval '90 days';
  insert into public.ia_consultas (tenant_id, conexao_id, consulta) values (v_tenant, p_conexao, p_consulta);
  return true;
end;
$$;

create or replace function public.ia_desconectar(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  update public.ia_conexoes set revogada_em = coalesce(revogada_em, now())
  where id = p_id and tenant_id = public.current_tenant_id();
  if not found then
    raise exception 'Conexão não encontrada' using errcode = 'P0002';
  end if;
  delete from public.ia_tokens where conexao_id = p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Consultas novas (IA de fora e assistente)
-- -----------------------------------------------------------------------------
create or replace function public.conferir_consulta_gerencial(p_inicio date, p_fim date)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Seu papel não permite ver os relatórios' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 1100 then
    raise exception 'Período inválido' using errcode = '22023';
  end if;
end;
$$;

-- Dados gerais da empresa da consulta, sem CNPJ, telefone e e-mail.
create or replace function public.empresa_da_consulta()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('nome_fantasia', nome_fantasia, 'razao_social', razao_social, 'cidade', cidade, 'uf', uf,
    'no_sistema_desde', (created_at at time zone 'America/Sao_Paulo')::date, 'hoje', public.hoje_sp())
  from public.tenants where id = public.current_tenant_id()
$$;

-- Lucro das OS entregues no período. A conta de cada OS é a de resultado_os.
create or replace function public.lucro_das_os(p_inicio date, p_fim date)
returns table (
  numero bigint, tipo text, cliente text, entregue_em date,
  receita numeric, pecas numeric, outros numeric, taxas numeric, imposto numeric, lucro numeric, margem_pct numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.conferir_consulta_gerencial(p_inicio, p_fim);
  return query
  select o.numero, o.tipo, c.nome, (o.data_entrega at time zone 'America/Sao_Paulo')::date,
    r.receita, r.pecas, r.outros, r.taxas, r.imposto, r.lucro,
    case when r.receita > 0 then round(r.lucro / r.receita * 100, 1) end
  from public.ordens_servico o
  join public.clientes c on c.id = o.cliente_id
  cross join lateral jsonb_to_record(public.resultado_os(o.id))
    as r(receita numeric, pecas numeric, outros numeric, taxas numeric, imposto numeric, lucro numeric)
  where o.tenant_id = public.current_tenant_id() and o.status = 'entregue'
    and o.data_entrega >= (p_inicio::timestamp at time zone 'America/Sao_Paulo')
    and o.data_entrega < ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo');
end;
$$;

create or replace function public.resultado_empresa(p_inicio date, p_fim date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os jsonb;
  v_antes numeric;
  v_imposto_os numeric;
  v_receitas jsonb;
  v_despesas jsonb;
  v_outras numeric;
  v_gerais numeric;
  v_imposto numeric;
  v_impostos_lancados numeric;
  v_caixa jsonb;
begin
  perform public.conferir_consulta_gerencial(p_inicio, p_fim);

  select jsonb_build_object('quantidade', count(*), 'garantias', count(*) filter (where l.tipo = 'garantia'),
      'receita', coalesce(sum(l.receita), 0), 'pecas', coalesce(sum(l.pecas), 0),
      'outros_custos', coalesce(sum(l.outros), 0), 'taxas_cobranca', coalesce(sum(l.taxas), 0)),
    coalesce(sum(l.receita - l.pecas - l.outros - l.taxas), 0), coalesce(sum(l.imposto), 0)
  into v_os, v_antes, v_imposto_os
  from public.lucro_das_os(p_inicio, p_fim) l;

  -- Pelo vencimento. Fora: contas de OS (já contadas acima) e compra de peças
  -- (o custo entra quando a peça é usada numa OS).
  with x as (
    select l.tipo, l.categoria, sum(coalesce(l.valor_pago, l.valor)) as valor
    from public.lancamentos l
    where l.tenant_id = v_tenant and l.status <> 'cancelado' and l.vencimento between p_inicio and p_fim
      and l.os_id is null and l.custo_os_id is null and l.categoria <> 'compra_pecas'
    group by l.tipo, l.categoria
  )
  select
    coalesce(jsonb_object_agg(categoria, valor) filter (where tipo = 'receber'), '{}'::jsonb),
    coalesce(jsonb_object_agg(categoria, valor) filter (where tipo = 'pagar' and categoria <> 'impostos'), '{}'::jsonb),
    coalesce(sum(valor) filter (where tipo = 'receber'), 0),
    coalesce(sum(valor) filter (where tipo = 'pagar' and categoria <> 'impostos'), 0),
    coalesce(sum(valor) filter (where tipo = 'pagar' and categoria = 'impostos'), 0)
  into v_receitas, v_despesas, v_outras, v_gerais, v_impostos_lancados
  from x;

  v_imposto := case when v_impostos_lancados > 0 then v_impostos_lancados else v_imposto_os end;

  with pagos as (
    select l.tipo, l.categoria, l.valor_pago, l.pago_em,
      case when l.tipo = 'receber' then greatest(c.valor - c.valor_liquido, 0) else 0 end as taxa
    from public.lancamentos l
    left join public.cobrancas c on c.id = l.cobranca_id
    where l.tenant_id = v_tenant and l.status = 'pago' and l.pago_em between p_inicio and p_fim
  ),
  meses as (
    select to_char(pago_em, 'YYYY-MM') as mes, coalesce(sum(valor_pago) filter (where tipo = 'receber'), 0) as recebido,
      coalesce(sum(taxa), 0) as taxas, coalesce(sum(valor_pago) filter (where tipo = 'pagar'), 0) as pago
    from pagos group by 1
  ),
  categorias as (
    select tipo, categoria, sum(valor_pago) as valor from pagos group by tipo, categoria
  )
  select jsonb_build_object(
    'recebido', coalesce(sum(m.recebido), 0), 'taxas', coalesce(sum(m.taxas), 0), 'pago', coalesce(sum(m.pago), 0),
    'saldo', coalesce(sum(m.recebido - m.taxas - m.pago), 0),
    'por_mes', coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('saldo', m.recebido - m.taxas - m.pago) order by m.mes), '[]'::jsonb),
    'recebido_por_categoria', (select coalesce(jsonb_object_agg(categoria, valor), '{}'::jsonb) from categorias where tipo = 'receber'),
    'pago_por_categoria', (select coalesce(jsonb_object_agg(categoria, valor), '{}'::jsonb) from categorias where tipo = 'pagar')
  ) into v_caixa from meses m;

  return jsonb_build_object(
    'inicio', p_inicio, 'fim', p_fim,
    'resultado', jsonb_build_object(
      'os_entregues', v_os,
      'lucro_das_os_antes_do_imposto', v_antes,
      'outras_receitas', jsonb_build_object('total', v_outras, 'por_categoria', v_receitas),
      'despesas_da_empresa', jsonb_build_object('total', v_gerais, 'por_categoria', v_despesas),
      'imposto', jsonb_build_object('valor', v_imposto,
        'fonte', case when v_impostos_lancados > 0 then 'lancado_em_contas_a_pagar' else 'estimado_pelas_notas' end),
      'lucro_ou_prejuizo', v_antes + v_outras - v_gerais - v_imposto
    ),
    'caixa', v_caixa
  );
end;
$$;

create or replace function public.analise_clientes(p_inicio date, p_fim date, p_ordem text default 'valor', p_limite integer default 40)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_hoje date := public.hoje_sp();
  v_dias integer := p_fim - p_inicio + 1;
  v_saida jsonb;
begin
  perform public.conferir_consulta_gerencial(p_inicio, p_fim);
  if p_ordem not in ('valor', 'sumidos', 'atraso') or p_limite not between 1 and 100 then
    raise exception 'Ordem ou limite inválido' using errcode = '22023';
  end if;
  with os as (
    select o.cliente_id, o.tipo, (o.data_entrada at time zone 'America/Sao_Paulo')::date as entrada,
      (o.orcamento_aprovado_em at time zone 'America/Sao_Paulo')::date as aprovada,
      (o.orcamento_recusado_em at time zone 'America/Sao_Paulo')::date as recusada,
      coalesce((o.orcamento_snapshot ->> 'total')::numeric, 0) as valor
    from public.ordens_servico o where o.tenant_id = v_tenant and o.status <> 'cancelada'
  ),
  por_os as (
    select cliente_id,
      count(*) filter (where aprovada between p_inicio and p_fim) as os_aprovadas,
      coalesce(sum(valor) filter (where aprovada between p_inicio and p_fim), 0) as valor_periodo,
      coalesce(sum(valor) filter (where aprovada between p_inicio - v_dias and p_inicio - 1), 0) as valor_periodo_anterior,
      coalesce(sum(valor) filter (where aprovada is not null), 0) as valor_historico,
      count(*) filter (where recusada between p_inicio and p_fim) as orcamentos_recusados,
      count(*) filter (where tipo = 'garantia' and entrada between p_inicio and p_fim) as garantias,
      min(entrada) as primeira_os, max(entrada) as ultima_os
    from os group by cliente_id
  ),
  atraso as (
    select l.cliente_id, sum(l.valor) as em_atraso, min(l.vencimento) as atraso_desde
    from public.lancamentos l
    where l.tenant_id = v_tenant and l.tipo = 'receber' and l.status = 'aberto' and l.vencimento < v_hoje and l.cliente_id is not null
    group by l.cliente_id
  ),
  base as (
    select c.id, c.nome, c.tipo, c.cidade, coalesce(o.os_aprovadas, 0) as os_aprovadas,
      coalesce(o.valor_periodo, 0) as valor_periodo, coalesce(o.valor_periodo_anterior, 0) as valor_periodo_anterior,
      coalesce(o.valor_historico, 0) as valor_historico,
      case when o.os_aprovadas > 0 then round(o.valor_periodo / o.os_aprovadas, 2) end as valor_medio_por_os,
      coalesce(o.orcamentos_recusados, 0) as orcamentos_recusados, coalesce(o.garantias, 0) as garantias,
      o.primeira_os, o.ultima_os, v_hoje - o.ultima_os as dias_sem_voltar,
      coalesce(a.em_atraso, 0) as em_atraso, a.atraso_desde
    from public.clientes c
    left join por_os o on o.cliente_id = c.id
    left join atraso a on a.cliente_id = c.id
    where c.tenant_id = v_tenant
  ),
  escolhidos as (
    select b.*, row_number() over (order by
      case p_ordem when 'valor' then b.valor_periodo when 'atraso' then b.em_atraso else b.valor_historico end desc, b.nome, b.id) as posicao
    from base b
    where case p_ordem when 'valor' then b.valor_periodo > 0 when 'atraso' then b.em_atraso > 0
      else b.valor_historico > 0 and b.dias_sem_voltar > 90 end
  )
  select jsonb_build_object(
    'inicio', p_inicio, 'fim', p_fim, 'ordem', p_ordem,
    'resumo', (select jsonb_build_object(
      'clientes_cadastrados', count(*),
      'compraram_no_periodo', count(*) filter (where valor_periodo > 0),
      'novos_no_periodo', count(*) filter (where primeira_os between p_inicio and p_fim),
      'compraram_no_periodo_anterior_e_nao_neste', count(*) filter (where valor_periodo_anterior > 0 and valor_periodo = 0),
      'valor_periodo', coalesce(sum(valor_periodo), 0),
      'valor_periodo_anterior', coalesce(sum(valor_periodo_anterior), 0),
      'em_atraso', coalesce(sum(em_atraso), 0),
      'parte_dos_5_maiores_pct', case when sum(valor_periodo) > 0 then round((
        select sum(m.valor_periodo) from (select valor_periodo from base order by valor_periodo desc limit 5) m) / sum(valor_periodo) * 100, 1) end
    ) from base),
    'por_tipo', (select coalesce(jsonb_object_agg(x.tipo, jsonb_build_object('clientes', x.n, 'valor_periodo', x.v)), '{}'::jsonb)
      from (select tipo, count(*) as n, sum(valor_periodo) as v from base where valor_periodo > 0 group by tipo) x),
    'total', (select count(*) from escolhidos),
    'clientes', (select coalesce(jsonb_agg(to_jsonb(e) - 'id' order by e.posicao), '[]'::jsonb) from escolhidos e where e.posicao <= p_limite)
  ) into v_saida;
  return v_saida;
end;
$$;

-- -----------------------------------------------------------------------------
-- Permissões das funções
-- -----------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'ia_pode(uuid, uuid)', 'ia_autorizar(uuid, uuid, text, text, text, text, text)',
    'ia_gravar_tokens(uuid, uuid, text, text)', 'ia_trocar_codigo(text, text, text, text, text, text)',
    'ia_renovar(text, text, text, text)', 'ia_autenticar(text)', 'ia_registrar_consulta(uuid, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'ia_desconectar(uuid)', 'empresa_da_consulta()', 'conferir_consulta_gerencial(date, date)', 'lucro_das_os(date, date)',
    'resultado_empresa(date, date)', 'analise_clientes(date, date, text, integer)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
