-- =============================================================================
-- Conciliação bancária
-- Tabelas: contas_bancarias, extrato_linhas, extrato_vinculos.
-- O extrato chega pelo arquivo OFX do banco ou é lido do serviço de cobrança.
-- Linha com par certo é conciliada sozinha; o resto espera conferência.
-- Spec: docs/modulo-conciliacao.md
-- =============================================================================

create table public.contas_bancarias (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  origem text not null check (origem in ('ofx', 'cobranca')),
  integracao_id uuid,
  -- Banco e número da conta no OFX, ou o id da conexão de cobrança.
  identificacao text not null check (length(identificacao) between 1 and 120),
  nome text not null check (length(trim(nome)) between 1 and 120),
  saldo numeric(14, 2),
  saldo_em date,
  extrato_ate date,
  sincronizado_em timestamptz,
  erro text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, origem, identificacao),
  foreign key (tenant_id, integracao_id) references public.integracoes_cobranca (tenant_id, id) on delete restrict,
  constraint contas_bancarias_integracao check ((origem = 'cobranca') = (integracao_id is not null))
);
create trigger contas_bancarias_updated_at before update on public.contas_bancarias
  for each row execute function public.set_updated_at();

create table public.extrato_linhas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  conta_id uuid not null,
  externo_id text not null check (length(externo_id) between 1 and 300),
  data date not null,
  -- Positivo entrou, negativo saiu.
  valor numeric(14, 2) not null check (valor <> 0),
  descricao text not null,
  natureza text not null default 'movimento' check (natureza in (
    'movimento', 'cobranca', 'taxa_cobranca', 'taxa', 'estorno', 'interna'
  )),
  cobranca_externa_id text,
  situacao text not null default 'pendente' check (situacao in ('pendente', 'conciliada', 'ignorada')),
  motivo text check (motivo in ('taxa_cobranca', 'estorno', 'interna', 'transferencia', 'outro')),
  observacao text check (observacao is null or length(observacao) <= 500),
  automatica boolean not null default false,
  -- Alguém desfez a conciliação: a rotina não mexe mais nesta linha.
  travada boolean not null default false,
  conciliada_em timestamptz,
  conciliada_por uuid references auth.users (id),
  busca text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (conta_id, externo_id),
  foreign key (tenant_id, conta_id) references public.contas_bancarias (tenant_id, id) on delete restrict
);
create index extrato_linhas_lista_idx on public.extrato_linhas (tenant_id, situacao, data desc);
create index extrato_linhas_cobranca_idx on public.extrato_linhas (conta_id, cobranca_externa_id)
  where cobranca_externa_id is not null;
create index extrato_linhas_valor_idx on public.extrato_linhas (tenant_id, valor);
create trigger extrato_linhas_updated_at before update on public.extrato_linhas
  for each row execute function public.set_updated_at();

-- Uma linha pode quitar várias contas; uma conta pertence a uma linha só.
create table public.extrato_vinculos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  linha_id uuid not null,
  lancamento_id uuid not null unique,
  -- A conciliação deu a baixa (desfazer reabre a conta).
  deu_baixa boolean not null default false,
  -- A conciliação criou a conta (desfazer cancela a conta).
  criou boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, linha_id) references public.extrato_linhas (tenant_id, id) on delete cascade,
  foreign key (tenant_id, lancamento_id) references public.lancamentos (tenant_id, id) on delete restrict
);
create index extrato_vinculos_linha_idx on public.extrato_vinculos (tenant_id, linha_id);

create index lancamentos_valor_idx on public.lancamentos (tenant_id, tipo, (coalesce(valor_pago, valor)))
  where status <> 'cancelado';

create trigger contas_bancarias_audit after insert or delete on public.contas_bancarias
  for each row execute function public.audit_trigger();
create trigger extrato_linhas_audit after update of situacao on public.extrato_linhas
  for each row when (old.situacao is distinct from new.situacao) execute function public.audit_trigger();
create trigger extrato_vinculos_audit after insert or delete on public.extrato_vinculos
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS: leitura para quem vê o financeiro inteiro. Atendente e técnico não veem.
-- -----------------------------------------------------------------------------
alter table public.contas_bancarias enable row level security;
alter table public.extrato_linhas enable row level security;
alter table public.extrato_vinculos enable row level security;

create policy contas_bancarias_select on public.contas_bancarias for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador'])));
create policy extrato_linhas_select on public.extrato_linhas for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador'])));
create policy extrato_vinculos_select on public.extrato_vinculos for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador'])));

revoke insert, update, delete, truncate on public.contas_bancarias, public.extrato_linhas, public.extrato_vinculos
  from authenticated;
revoke all on public.contas_bancarias, public.extrato_linhas, public.extrato_vinculos from anon;

-- -----------------------------------------------------------------------------
-- Reconhecimento
-- -----------------------------------------------------------------------------

-- Só letras sem acento e números, com espaço em volta, para comparar palavras.
create or replace function public.extrato_texto(p text)
returns text
language sql immutable set search_path = ''
as $$ select ' ' || trim(regexp_replace(public.texto_busca(p), '[^a-z0-9]+', ' ', 'g')) || ' ' $$;

-- O texto do banco cita esta pessoa? Vale o nome inteiro (duas palavras ou
-- mais), três palavras do nome (o banco costuma cortar) ou o CPF/CNPJ.
create or replace function public.extrato_cita(p_texto text, p_nome text, p_documento text)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  v_palavra text;
  v_total int := 0;
  v_achou int := 0;
begin
  if length(p_documento) >= 11 and position(p_documento in replace(p_texto, ' ', '')) > 0 then
    return true;
  end if;
  if p_nome is null then
    return false;
  end if;
  foreach v_palavra in array string_to_array(trim(public.extrato_texto(p_nome)), ' ') loop
    continue when length(v_palavra) < 3 or v_palavra in ('ltda', 'eireli', 'epp', 'dos', 'das');
    v_total := v_total + 1;
    if position(' ' || v_palavra || ' ' in p_texto) > 0 then
      v_achou := v_achou + 1;
    end if;
  end loop;
  return v_achou >= 3 or (v_achou = 2 and v_total = 2);
end;
$$;

create or replace function public.extrato_forma(p_texto text)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_texto like '% pix %' then 'pix'
    when p_texto ~ ' (boleto|titulo|cobranca) ' then 'boleto'
    when p_texto ~ ' (cartao|credito visa|credito master|maquininha) ' then 'cartao_credito'
    when p_texto ~ ' (ted|doc|transf|transferencia) ' then 'transferencia'
    when p_texto like '% cheque %' then 'cheque'
    else 'outro' end
$$;

-- Contas que podem ser o par da linha: mesmo valor ou cliente/fornecedor citado.
-- Conta paga em dinheiro não passa pelo banco. Conta paga pela cobrança online
-- tem par certo pelo número da cobrança, então não entra aqui.
create or replace function public.extrato_candidatos(p_linha public.extrato_linhas, p_so_exato boolean)
returns table (
  lancamento_id uuid, status text, exato boolean, identificado boolean, cobranca_aberta boolean,
  vencimento date, pago_em date, grupo_id uuid, criado_em date
)
language sql stable security definer set search_path = ''
as $$
  with contas as materialized (
    select x.*, coalesce(x.valor_pago, x.valor) = abs(p_linha.valor) as exato
    from public.lancamentos x
    where x.tenant_id = p_linha.tenant_id
      and x.tipo = case when p_linha.valor > 0 then 'receber' else 'pagar' end
      and x.status <> 'cancelado'
      and (not p_so_exato or coalesce(x.valor_pago, x.valor) = abs(p_linha.valor))
      and (x.status = 'aberto' or (x.forma_pagamento <> 'dinheiro' and x.cobranca_id is null
        and x.pago_em between p_linha.data - 7 and p_linha.data + 7))
      and not exists (select 1 from public.extrato_vinculos v where v.lancamento_id = x.id)
  ), partes as materialized ( -- cada cliente ou fornecedor é comparado uma vez só
    select c.id from public.clientes c
    where c.id in (select cliente_id from contas)
      and (public.extrato_cita(p_linha.busca, c.nome, c.cpf_cnpj) or public.extrato_cita(p_linha.busca, c.razao_social, null))
    union all
    select f.id from public.fornecedores f
    where f.id in (select fornecedor_id from contas)
      and (public.extrato_cita(p_linha.busca, f.nome, f.cpf_cnpj) or public.extrato_cita(p_linha.busca, f.nome_fantasia, null))
  )
  select l.id, l.status, l.exato, i.sim, l.status = 'aberto' and exists (
      select 1 from public.cobrancas c where c.lancamento_id = l.id and c.status in ('criando', 'pendente', 'vencida')
    ), l.vencimento, l.pago_em, l.grupo_id, (l.created_at at time zone 'America/Sao_Paulo')::date
  from contas l
  left join public.ordens_servico o on o.id = l.os_id
  cross join lateral (select
    coalesce(l.cliente_id in (select id from partes) or l.fornecedor_id in (select id from partes), false)
    or coalesce(p_linha.busca ~ (' os ?0*' || o.numero || ' '), false) as sim) i
  where l.exato or i.sim
$$;

-- -----------------------------------------------------------------------------
-- Gravação do extrato
-- -----------------------------------------------------------------------------

-- Grava só o que ainda não existe. Alguns bancos trocam o código das linhas a
-- cada arquivo: por isso o OFX também compara data, valor e descrição.
create or replace function public.extrato_gravar(p_conta public.contas_bancarias, p_linhas jsonb)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_novas int;
begin
  if jsonb_typeof(p_linhas) is distinct from 'array' or jsonb_array_length(p_linhas) > 5000 then
    raise exception 'O extrato passa de 5.000 linhas. Envie um período menor.' using errcode = '22023';
  end if;
  with arquivo as (
    select e.ordem, r.externo_id, r.data, round(r.valor, 2) as valor,
      left(coalesce(nullif(trim(r.descricao), ''), 'Sem descrição'), 500) as descricao,
      coalesce(r.natureza, 'movimento') as natureza, r.cobranca_externa_id
    from jsonb_array_elements(p_linhas) with ordinality e(item, ordem)
    cross join lateral jsonb_to_record(e.item) as r(
      externo_id text, data date, valor numeric, descricao text, natureza text, cobranca_externa_id text)
    where round(r.valor, 2) <> 0 and r.data <= public.hoje_sp()
  ), novas as (
    select a.*, row_number() over (partition by a.data, a.valor, a.descricao order by a.ordem) as n
    from arquivo a
    where not exists (
      select 1 from public.extrato_linhas x where x.conta_id = p_conta.id and x.externo_id = a.externo_id)
  )
  insert into public.extrato_linhas (
    tenant_id, conta_id, externo_id, data, valor, descricao, natureza, cobranca_externa_id, busca)
  select p_conta.tenant_id, p_conta.id, n.externo_id, n.data, n.valor, n.descricao, n.natureza, n.cobranca_externa_id,
    public.extrato_texto(n.descricao)
  from novas n
  where p_conta.origem <> 'ofx' or n.n > (
    select count(*) from public.extrato_linhas x
    where x.conta_id = p_conta.id and x.data = n.data and x.valor = n.valor and x.descricao = n.descricao
      and not exists (select 1 from arquivo a where a.externo_id = x.externo_id))
  order by n.ordem
  on conflict (conta_id, externo_id) do nothing;
  get diagnostics v_novas = row_count;

  update public.contas_bancarias c set extrato_ate = greatest(c.extrato_ate,
    (select max(data) from public.extrato_linhas where conta_id = c.id))
  where c.id = p_conta.id;
  return v_novas;
end;
$$;

-- -----------------------------------------------------------------------------
-- Conciliação
-- -----------------------------------------------------------------------------
create or replace function public.extrato_travar(p_tenant uuid)
returns void
language sql security definer set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended('extrato:' || p_tenant, 0)) $$;

create or replace function public.extrato_marcar(p_linha uuid, p_automatica boolean, p_motivo text default null)
returns void
language sql security definer set search_path = ''
as $$
  update public.extrato_linhas set
    situacao = case when p_motivo in ('interna', 'transferencia', 'outro') then 'ignorada' else 'conciliada' end,
    motivo = p_motivo, automatica = p_automatica, conciliada_em = now(), conciliada_por = auth.uid()
  where id = p_linha
$$;

-- Conta que nasce paga a partir do extrato (tarifa, recebimento avulso).
create or replace function public.extrato_criar_conta(
  p_linha public.extrato_linhas, p_tipo text, p_descricao text, p_categoria text, p_valor numeric
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.lancamentos (
    tenant_id, tipo, descricao, categoria, valor, vencimento, status, pago_em, valor_pago, forma_pagamento, baixado_por)
  values (p_linha.tenant_id, p_tipo, left(trim(p_descricao), 200), p_categoria, p_valor, p_linha.data, 'pago',
    p_linha.data, p_valor, public.extrato_forma(p_linha.busca), auth.uid())
  returning id into v_id;
  insert into public.extrato_vinculos (tenant_id, linha_id, lancamento_id, criou)
  values (p_linha.tenant_id, p_linha.id, v_id, true);
end;
$$;

-- Concilia o que tem par certo. Dá baixa sozinha só quando o valor é igual, o
-- banco cita o cliente, o fornecedor ou a OS, e não há outra conta possível.
create or replace function public.extrato_conciliar(p_tenant uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v public.extrato_linhas%rowtype;
  v_escolhida uuid;
  v_total int := 0;
begin
  perform public.extrato_travar(p_tenant);

  -- Cobrança estornada depois: a taxa deixou de estar descontada no recebimento.
  update public.extrato_linhas l set situacao = 'pendente', motivo = null, automatica = false, conciliada_em = null
  from public.contas_bancarias b, public.cobrancas c
  where l.tenant_id = p_tenant and l.motivo = 'taxa_cobranca' and b.id = l.conta_id
    and c.integracao_id = b.integracao_id and c.externo_id = l.cobranca_externa_id and c.status = 'estornada';

  -- Linhas do serviço de cobrança: o par vem do número da cobrança.
  for r in
    select l.id, l.natureza, l.travada, c.id as cobranca_id, c.status as cob_status,
      coalesce(c.valor > c.valor_liquido, false) as taxa_no_liquido, x.id as lancamento_id
    from public.extrato_linhas l
    join public.contas_bancarias b on b.id = l.conta_id and b.origem = 'cobranca'
    left join public.cobrancas c on c.integracao_id = b.integracao_id and c.externo_id = l.cobranca_externa_id
    left join public.lancamentos x on x.cobranca_id = c.id and x.status = 'pago'
    where l.tenant_id = p_tenant and l.situacao = 'pendente' and l.natureza <> 'movimento'
    order by l.data, l.id
  loop
    select * into v from public.extrato_linhas where id = r.id;
    if r.natureza in ('cobranca', 'estorno') and r.cob_status = 'estornada' then
      perform public.extrato_marcar(r.id, true, 'estorno');
    elsif r.natureza = 'cobranca' and r.lancamento_id is not null
      and not exists (select 1 from public.extrato_vinculos where lancamento_id = r.lancamento_id) then
      insert into public.extrato_vinculos (tenant_id, linha_id, lancamento_id) values (p_tenant, r.id, r.lancamento_id);
      perform public.extrato_marcar(r.id, true);
    elsif r.natureza = 'interna' and not r.travada then
      perform public.extrato_marcar(r.id, true, 'interna');
    elsif r.natureza = 'taxa_cobranca' and r.lancamento_id is not null and r.taxa_no_liquido then
      perform public.extrato_marcar(r.id, true, 'taxa_cobranca');
    elsif r.natureza in ('taxa', 'taxa_cobranca') and v.valor < 0 and not r.travada
      and (r.natureza = 'taxa' or r.cobranca_id is null
        or r.cob_status in ('confirmada', 'recebida', 'contestada', 'estornada')) then
      perform public.extrato_criar_conta(v, 'pagar', v.descricao, 'taxas_bancarias', -v.valor);
      perform public.extrato_marcar(r.id, true);
    else
      continue;
    end if;
    v_total := v_total + 1;
  end loop;

  -- 1: já paga e identificada. 2: aberta e identificada (dá baixa).
  -- 3: já paga e única com esse valor.
  for passo in 1..3 loop
    for v in
      select l.* from public.extrato_linhas l
      where l.tenant_id = p_tenant and l.situacao = 'pendente' and not l.travada and l.natureza in ('movimento', 'cobranca')
        and exists (
          select 1 from public.lancamentos x
          where x.tenant_id = p_tenant and x.tipo = case when l.valor > 0 then 'receber' else 'pagar' end
            and x.status <> 'cancelado' and coalesce(x.valor_pago, x.valor) = abs(l.valor)
            and x.status = case when passo = 2 then 'aberto' else 'pago' end
            and (passo = 2 or x.pago_em between l.data - 7 and l.data + 7))
        and not exists (
          select 1 from public.contas_bancarias b join public.cobrancas c on c.integracao_id = b.integracao_id
          where b.id = l.conta_id and c.externo_id = l.cobranca_externa_id)
      order by l.data, l.id
    loop
      v_escolhida := null;
      if passo = 1 then
        select (array_agg(c.lancamento_id order by abs(c.pago_em - v.data), c.vencimento, c.lancamento_id))[1] into v_escolhida
        from public.extrato_candidatos(v, true) c where c.status = 'pago' and c.identificado
        having count(distinct c.grupo_id) = 1;
      elsif passo = 2 then
        select (array_agg(c.lancamento_id order by c.vencimento, c.lancamento_id))[1] into v_escolhida
        from public.extrato_candidatos(v, true) c where c.identificado
        having count(distinct c.grupo_id) = 1
          and bool_and(c.status = 'aberto' and not c.cobranca_aberta and c.criado_em <= v.data)
          and min(c.vencimento) <= v.data + 45;
      else
        select (array_agg(c.lancamento_id))[1] into v_escolhida
        from public.extrato_candidatos(v, true) c
        having count(*) filter (where c.status = 'pago') = 1 and count(*) filter (where c.identificado) = 0
          and count(*) filter (where c.status = 'aberto') = 0 and min(abs(c.pago_em - v.data)) <= 3
          and not exists (
            select 1 from public.extrato_linhas o
            where o.tenant_id = p_tenant and o.valor = v.valor and o.id <> v.id and o.situacao = 'pendente'
              and o.data between v.data - 7 and v.data + 7);
      end if;
      continue when v_escolhida is null;

      if passo = 2 then
        update public.lancamentos set status = 'pago', pago_em = v.data, valor_pago = valor,
          forma_pagamento = public.extrato_forma(v.busca), baixado_por = auth.uid()
        where id = v_escolhida and status = 'aberto' and valor = abs(v.valor);
        continue when not found;
      end if;
      insert into public.extrato_vinculos (tenant_id, linha_id, lancamento_id, deu_baixa)
      values (p_tenant, v.id, v_escolhida, passo = 2);
      perform public.extrato_marcar(v.id, true);
      v_total := v_total + 1;
    end loop;
  end loop;
  return v_total;
end;
$$;

-- Solta a linha das contas. Conta criada pela conciliação é cancelada; conta
-- baixada por ela só reabre quando a pessoa desfaz pela conciliação.
create or replace function public.extrato_soltar(p_linha uuid, p_reabrir boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_criadas uuid[];
  v_baixadas uuid[];
begin
  with d as (delete from public.extrato_vinculos where linha_id = p_linha returning *)
  select array_agg(lancamento_id) filter (where criou), array_agg(lancamento_id) filter (where deu_baixa)
  into v_criadas, v_baixadas from d;
  update public.extrato_linhas set situacao = 'pendente', motivo = null, observacao = null, automatica = false,
    travada = true, conciliada_em = null, conciliada_por = null
  where id = p_linha;
  update public.lancamentos set status = 'cancelado', pago_em = null, valor_pago = null, forma_pagamento = null,
    baixado_por = null, motivo_cancelamento = 'Conciliação desfeita'
  where id = any (v_criadas) and status <> 'cancelado';
  if p_reabrir then
    update public.lancamentos set status = 'aberto', pago_em = null, valor_pago = null, forma_pagamento = null,
      baixado_por = null
    where id = any (v_baixadas) and status = 'pago';
  end if;
end;
$$;

-- Pagamento desfeito no Financeiro ou estornado na cobrança solta o extrato.
create or replace function public.lancamento_soltar_extrato()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_linha uuid;
begin
  select linha_id into v_linha from public.extrato_vinculos where lancamento_id = new.id;
  if v_linha is not null then
    perform public.extrato_soltar(v_linha, false);
  end if;
  return null;
end;
$$;
create trigger lancamentos_soltar_extrato after update of status on public.lancamentos
  for each row when (old.status = 'pago' and new.status <> 'pago')
  execute function public.lancamento_soltar_extrato();

-- -----------------------------------------------------------------------------
-- O que a pessoa faz na tela
-- -----------------------------------------------------------------------------
create or replace function public.importar_extrato(p_conta jsonb, p_linhas jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v public.contas_bancarias%rowtype;
  v_novas int;
  v_conciliadas int;
begin
  if not public.has_role(array['owner', 'admin', 'financeiro']) then
    raise exception 'Seu papel não permite enviar extrato' using errcode = '42501';
  end if;
  perform public.extrato_travar(v_tenant);
  insert into public.contas_bancarias as c (tenant_id, origem, identificacao, nome)
  values (v_tenant, 'ofx', p_conta ->> 'identificacao', p_conta ->> 'nome')
  on conflict (tenant_id, origem, identificacao) do update set nome = c.nome
  returning * into v;
  v_novas := public.extrato_gravar(v, p_linhas);
  update public.contas_bancarias set sincronizado_em = now(),
    saldo = case when (p_conta ->> 'saldo_em')::date >= coalesce(saldo_em, '-infinity') then (p_conta ->> 'saldo')::numeric else saldo end,
    saldo_em = greatest(saldo_em, (p_conta ->> 'saldo_em')::date)
  where id = v.id;
  v_conciliadas := public.extrato_conciliar(v_tenant);
  return jsonb_build_object('conta_id', v.id, 'novas', v_novas, 'repetidas', jsonb_array_length(p_linhas) - v_novas,
    'conciliadas', v_conciliadas, 'pendentes',
    (select count(*) from public.extrato_linhas where tenant_id = v_tenant and situacao = 'pendente'));
end;
$$;

create or replace function public.extrato_linha_para_mexer(p_linha uuid)
returns public.extrato_linhas
language plpgsql security definer set search_path = ''
as $$
declare
  v public.extrato_linhas%rowtype;
begin
  if not public.has_role(array['owner', 'admin', 'financeiro']) then
    raise exception 'Seu papel não permite conferir o extrato' using errcode = '42501';
  end if;
  perform public.extrato_travar(public.current_tenant_id());
  select * into v from public.extrato_linhas
  where id = p_linha and tenant_id = public.current_tenant_id() for update;
  if v.id is null then
    raise exception 'Movimento não encontrado' using errcode = 'P0002';
  end if;
  if v.situacao <> 'pendente' then
    raise exception 'Este movimento já foi conferido' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- p_diferenca, quando a soma não bate: desconto ou aberto (o banco tem menos,
-- uma conta só), taxa (o banco tem menos por causa de tarifa ou da maquininha)
-- ou juros (o banco tem mais, uma conta só).
create or replace function public.conciliar_linha(p_linha uuid, p_lancamentos uuid[], p_diferenca text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.extrato_linhas%rowtype := public.extrato_linha_para_mexer(p_linha);
  v_tipo text := case when v.valor > 0 then 'receber' else 'pagar' end;
  v_total numeric := abs(v.valor);
  v_ids uuid[] := array(select distinct unnest(p_lancamentos));
  v_n int := cardinality(v_ids);
  v_achadas int;
  v_soma numeric;
  v_dif numeric;
  v_forma text := public.extrato_forma(v.busca);
  x record;
begin
  if v_n not between 1 and 50 then
    raise exception 'Escolha de 1 a 50 contas' using errcode = '22023';
  end if;
  perform 1 from public.lancamentos where id = any (v_ids) and tenant_id = v.tenant_id order by id for update;
  select count(*), sum(coalesce(valor_pago, valor)) into v_achadas, v_soma from public.lancamentos
  where id = any (v_ids) and tenant_id = v.tenant_id and tipo = v_tipo and status <> 'cancelado';
  if v_achadas <> v_n then
    raise exception 'Conta não encontrada, cancelada ou do tipo errado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.extrato_vinculos where lancamento_id = any (v_ids)) then
    raise exception 'Uma das contas já está ligada a outro movimento do extrato' using errcode = '22023';
  end if;

  v_dif := v_soma - v_total;
  if v_dif <> 0 and not coalesce(case
    when p_diferenca = 'taxa' then v_dif > 0 and v_tipo = 'receber'
    when p_diferenca in ('desconto', 'aberto', 'juros') then v_n = 1 and (p_diferenca = 'juros') = (v_dif < 0)
      and exists (select 1 from public.lancamentos where id = v_ids[1] and status = 'aberto')
    else false end, false) then
    raise exception 'A soma das contas não bate com o valor do extrato. Escolha outras contas ou diga o que é a diferença.'
      using errcode = '22023';
  end if;

  for x in select id, status, valor from public.lancamentos where id = any (v_ids) loop
    if x.status = 'aberto' then
      perform public.baixar_lancamento(x.id,
        case when v_dif <> 0 and p_diferenca <> 'taxa' then v_total else x.valor end, v.data, v_forma,
        case when p_diferenca in ('desconto', 'aberto') then p_diferenca end);
    end if;
    insert into public.extrato_vinculos (tenant_id, linha_id, lancamento_id, deu_baixa)
    values (v.tenant_id, v.id, x.id, x.status = 'aberto');
  end loop;
  if v_dif > 0 and p_diferenca = 'taxa' then
    perform public.extrato_criar_conta(v, 'pagar', 'Taxa: ' || v.descricao, 'taxas_bancarias', v_dif);
  end if;
  perform public.extrato_marcar(v.id, false);
end;
$$;

create or replace function public.lancar_da_linha(p_linha uuid, p_descricao text, p_categoria text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.extrato_linhas%rowtype := public.extrato_linha_para_mexer(p_linha);
begin
  if length(trim(coalesce(p_descricao, ''))) < 2 then
    raise exception 'Informe a descrição' using errcode = '22023';
  end if;
  if p_categoria is null
     or (v.valor > 0) <> (p_categoria in ('servicos_pecas', 'venda_avulsa', 'outras_receitas')) then
    raise exception 'Escolha a categoria' using errcode = '22023';
  end if;
  perform public.extrato_criar_conta(v, case when v.valor > 0 then 'receber' else 'pagar' end,
    p_descricao, p_categoria, abs(v.valor));
  perform public.extrato_marcar(v.id, false);
end;
$$;

-- Transferência entre contas próprias: a outra ponta, se única, sai junto.
create or replace function public.ignorar_linha(p_linha uuid, p_motivo text, p_observacao text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.extrato_linhas%rowtype := public.extrato_linha_para_mexer(p_linha);
  v_par uuid[];
begin
  if p_motivo is null or p_motivo not in ('transferencia', 'outro') then
    raise exception 'Informe o motivo' using errcode = '22023';
  end if;
  if p_motivo = 'outro' and length(trim(coalesce(p_observacao, ''))) < 3 then
    raise exception 'Informe o motivo' using errcode = '22023';
  end if;
  perform public.extrato_marcar(v.id, false, p_motivo);
  update public.extrato_linhas set observacao = left(nullif(trim(p_observacao), ''), 500) where id = v.id;
  if p_motivo = 'transferencia' then
    select array_agg(id) into v_par from public.extrato_linhas
    where tenant_id = v.tenant_id and conta_id <> v.conta_id and situacao = 'pendente' and valor = -v.valor
      and data between v.data - 3 and v.data + 3;
    if cardinality(v_par) = 1 then
      perform public.extrato_marcar(v_par[1], false, p_motivo);
    end if;
  end if;
end;
$$;

create or replace function public.desfazer_conciliacao(p_linha uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.extrato_linhas%rowtype;
begin
  if not public.has_role(array['owner', 'admin', 'financeiro']) then
    raise exception 'Seu papel não permite conferir o extrato' using errcode = '42501';
  end if;
  perform public.extrato_travar(public.current_tenant_id());
  select * into v from public.extrato_linhas
  where id = p_linha and tenant_id = public.current_tenant_id() for update;
  if v.id is null then
    raise exception 'Movimento não encontrado' using errcode = 'P0002';
  end if;
  if v.situacao = 'pendente' then
    raise exception 'Este movimento ainda não foi conferido' using errcode = '22023';
  end if;
  if v.motivo in ('taxa_cobranca', 'estorno') or exists (
    select 1 from public.extrato_vinculos e join public.lancamentos l on l.id = e.lancamento_id
    where e.linha_id = v.id and l.cobranca_id is not null and not e.deu_baixa
  ) then
    raise exception 'Este movimento veio da cobrança online e segue a situação dela' using errcode = '22023';
  end if;
  perform public.extrato_soltar(v.id, true);
end;
$$;

-- Até 3 contas parecidas por movimento, e avisos de transferência e repetição.
create or replace function public.extrato_sugestoes(p_linhas uuid[])
returns table (linha_id uuid, sugestoes jsonb, transferencia boolean, repetida boolean)
language sql stable security definer set search_path = ''
as $$
  select l.id,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.lancamento_id, 'descricao', x.descricao, 'parcela', x.parcela, 'parcelas', x.parcelas,
        'quem', coalesce(c.nome, f.nome_fantasia, f.nome), 'valor', coalesce(x.valor_pago, x.valor),
        'vencimento', x.vencimento, 'pago_em', x.pago_em, 'exato', s.exato, 'identificado', s.identificado,
        'cobranca_aberta', s.cobranca_aberta) order by s.ordem)
      from (
        select k.*, row_number() over (order by k.exato and k.identificado desc, k.exato desc,
          abs(coalesce(k.pago_em, k.vencimento) - l.data), k.lancamento_id) as ordem
        from public.extrato_candidatos(l, false) k
      ) s
      join public.lancamentos x on x.id = s.lancamento_id
      left join public.clientes c on c.id = x.cliente_id
      left join public.fornecedores f on f.id = x.fornecedor_id
      where s.ordem <= 3
    ), '[]'::jsonb),
    exists (select 1 from public.extrato_linhas o where o.tenant_id = l.tenant_id and o.conta_id <> l.conta_id
      and o.valor = -l.valor and o.situacao = 'pendente' and o.data between l.data - 3 and l.data + 3),
    exists (select 1 from public.extrato_linhas o where o.tenant_id = l.tenant_id and o.conta_id = l.conta_id and o.id <> l.id
      and o.valor = l.valor and o.busca = l.busca and o.situacao = 'conciliada' and o.data between l.data - 7 and l.data + 7)
  from public.extrato_linhas l
  where l.id = any (p_linhas[1:100]) and l.tenant_id = (select public.current_tenant_id()) and l.situacao = 'pendente'
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador']))
$$;

-- -----------------------------------------------------------------------------
-- Servidor: leitura do extrato no serviço de cobrança
-- -----------------------------------------------------------------------------

-- Separa as contas a atualizar agora e marca antes, para não repetir. Lê a
-- partir do dia da conexão, com 5 dias de folga sobre a última leitura.
create or replace function public.extrato_reservar_sincronizacao(p_intervalo interval, p_limite integer, p_tenant uuid default null)
returns table (tenant_id uuid, conta_id uuid, integracao_id uuid, desde date)
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.contas_bancarias (tenant_id, origem, integracao_id, identificacao, nome)
  select i.tenant_id, 'cobranca', i.id, i.id::text,
    initcap(i.provedor) || case when i.ambiente = 'teste' then ' (teste)' else '' end
  from public.integracoes_cobranca i
  where i.ativo and (p_tenant is null or i.tenant_id = p_tenant)
  on conflict on constraint contas_bancarias_tenant_id_origem_identificacao_key do nothing;

  return query
  with vez as (
    select b.id, (i.created_at at time zone 'America/Sao_Paulo')::date as inicio
    from public.contas_bancarias b
    join public.integracoes_cobranca i on i.id = b.integracao_id and i.ativo
    join public.integracoes_cobranca_credenciais k on k.integracao_id = i.id and k.chave_cifrada is not null
    where (p_tenant is null or b.tenant_id = p_tenant)
      and (b.sincronizado_em is null or b.sincronizado_em < now() - p_intervalo)
    order by b.sincronizado_em nulls first limit p_limite for update of b skip locked
  )
  update public.contas_bancarias b set sincronizado_em = now() from vez
  where b.id = vez.id
  returning b.tenant_id, b.id, b.integracao_id, greatest(vez.inicio, b.extrato_ate - 5);
end;
$$;

create or replace function public.extrato_receber(p_tenant uuid, p_conta uuid, p_linhas jsonb, p_saldo numeric)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v public.contas_bancarias%rowtype;
  v_novas int;
begin
  perform public.extrato_travar(p_tenant);
  select * into v from public.contas_bancarias where id = p_conta and tenant_id = p_tenant;
  if v.id is null then
    raise exception 'Conta não encontrada' using errcode = 'P0002';
  end if;
  v_novas := public.extrato_gravar(v, p_linhas);
  update public.contas_bancarias set erro = null, saldo = coalesce(p_saldo, saldo),
    saldo_em = case when p_saldo is null then saldo_em else public.hoje_sp() end
  where id = v.id;
  return v_novas;
end;
$$;

-- O extrato mostra dinheiro que o aviso do serviço ainda não contou.
create or replace function public.extrato_cobrancas_desatualizadas(p_tenant uuid, p_conta uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct c.id
  from public.extrato_linhas l
  join public.contas_bancarias b on b.id = l.conta_id
  join public.cobrancas c on c.integracao_id = b.integracao_id and c.externo_id = l.cobranca_externa_id
  where l.tenant_id = p_tenant and l.conta_id = p_conta and l.situacao = 'pendente' and l.data > public.hoje_sp() - 7
    and ((l.natureza = 'cobranca' and c.status in ('criando', 'pendente', 'vencida', 'cancelada', 'erro'))
      or (l.natureza = 'estorno' and c.status in ('confirmada', 'recebida')))
  limit 50
$$;

-- Conta lançada depois do extrato também acha o par.
create or replace function public.extrato_conciliar_pendentes()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid;
  v_total int := 0;
begin
  for v_tenant in
    select distinct tenant_id from public.extrato_linhas
    where situacao = 'pendente' and not travada and data > public.hoje_sp() - 90
  loop
    begin
      v_total := v_total + public.extrato_conciliar(v_tenant);
    exception when others then
      raise warning 'conciliação da empresa %: %', v_tenant, sqlerrm;
    end;
  end loop;
  return v_total;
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
    'extrato_texto(text)', 'extrato_cita(text, text, text)', 'extrato_forma(text)',
    'extrato_candidatos(public.extrato_linhas, boolean)', 'extrato_gravar(public.contas_bancarias, jsonb)',
    'extrato_travar(uuid)', 'extrato_marcar(uuid, boolean, text)',
    'extrato_criar_conta(public.extrato_linhas, text, text, text, numeric)', 'extrato_conciliar(uuid)',
    'extrato_soltar(uuid, boolean)', 'lancamento_soltar_extrato()', 'extrato_linha_para_mexer(uuid)',
    'extrato_reservar_sincronizacao(interval, integer, uuid)', 'extrato_receber(uuid, uuid, jsonb, numeric)',
    'extrato_cobrancas_desatualizadas(uuid, uuid)', 'extrato_conciliar_pendentes()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'importar_extrato(jsonb, jsonb)', 'conciliar_linha(uuid, uuid[], text)', 'lancar_da_linha(uuid, text, text)',
    'ignorar_linha(uuid, text, text)', 'desfazer_conciliacao(uuid)', 'extrato_sugestoes(uuid[])'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
