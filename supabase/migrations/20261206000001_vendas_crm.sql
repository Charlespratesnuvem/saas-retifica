-- =============================================================================
-- Fase 2 — Vendas e CRM
-- Tabelas: motivos_perda, servicos, leads, lead_historico, os_itens,
-- integracoes_vendas. Colunas de orçamento em ordens_servico.
-- O funil acompanha a OS por gatilho; o orçamento é aprovado pelo cliente num
-- link público (data, hora, IP e navegador gravados pelo servidor).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- motivos_perda
-- -----------------------------------------------------------------------------
create table public.motivos_perda (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  nome text not null check (length(trim(nome)) between 2 and 80),
  ordem smallint not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create unique index motivos_perda_nome_key on public.motivos_perda (tenant_id, lower(nome));

create trigger motivos_perda_updated_at before update on public.motivos_perda
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- servicos: catálogo com tabela de preço por perfil de cliente
-- -----------------------------------------------------------------------------
create table public.servicos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  codigo text check (codigo is null or length(trim(codigo)) between 1 and 30),
  descricao text not null check (length(trim(descricao)) between 2 and 160),
  unidade text not null default 'un' check (length(trim(unidade)) between 1 and 10),
  -- Preço do cliente final (PF). Vazio = definir no orçamento.
  preco numeric(12, 2) check (preco is null or preco >= 0),
  -- Vazio = usa o preço do cliente final.
  preco_oficina numeric(12, 2) check (preco_oficina is null or preco_oficina >= 0),
  preco_frotista numeric(12, 2) check (preco_frotista is null or preco_frotista >= 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create unique index servicos_descricao_key on public.servicos (tenant_id, lower(descricao));
create unique index servicos_codigo_key on public.servicos (tenant_id, lower(codigo)) where codigo is not null;

create trigger servicos_updated_at before update on public.servicos
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- leads
-- -----------------------------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  nome text not null check (length(trim(nome)) between 2 and 160),
  telefone text check (telefone is null or telefone ~ '^[0-9]{10,13}$'),
  email text check (email is null or (email = lower(trim(email)) and email like '%@%')),
  empresa text check (empresa is null or length(empresa) <= 160),
  motor text check (motor is null or length(motor) <= 200),
  mensagem text check (mensagem is null or length(mensagem) <= 2000),
  canal text not null default 'outro' check (canal in (
    'whatsapp', 'site', 'formulario', 'telefone', 'indicacao', 'instagram', 'facebook',
    'meta_ads', 'google_ads', 'balcao', 'outro'
  )),
  utm_source text check (utm_source is null or length(utm_source) <= 120),
  utm_medium text check (utm_medium is null or length(utm_medium) <= 120),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) <= 120),
  utm_content text check (utm_content is null or length(utm_content) <= 120),
  utm_term text check (utm_term is null or length(utm_term) <= 120),
  pagina_origem text check (pagina_origem is null or length(pagina_origem) <= 500),
  ip_origem inet,
  etapa text not null default 'novo' check (etapa in (
    'novo', 'motor_recebido', 'em_orcamento', 'aguardando_aprovacao', 'aprovado', 'perdido'
  )),
  etapa_desde timestamptz not null default now(),
  cliente_id uuid,
  os_id uuid,
  motivo_perda_id uuid,
  perda_observacao text check (perda_observacao is null or length(perda_observacao) <= 500),
  perdido_em timestamptz,
  aprovado_em timestamptz,
  responsavel_id uuid references auth.users (id),
  busca text generated always as (
    public.texto_busca(nome || ' ' || coalesce(empresa, '') || ' ' || coalesce(motor, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  unique (tenant_id, id),
  foreign key (tenant_id, cliente_id) references public.clientes (tenant_id, id) on delete set null (cliente_id),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete set null (os_id),
  foreign key (tenant_id, motivo_perda_id) references public.motivos_perda (tenant_id, id) on delete restrict,
  constraint leads_perdido_tem_motivo check (
    etapa <> 'perdido' or motivo_perda_id is not null or length(trim(coalesce(perda_observacao, ''))) >= 3
  ),
  constraint leads_os_tem_cliente check (os_id is null or cliente_id is not null)
);

create unique index leads_os_key on public.leads (os_id) where os_id is not null;
create index leads_etapa_idx on public.leads (tenant_id, etapa, etapa_desde desc);
create index leads_telefone_idx on public.leads (tenant_id, telefone) where telefone is not null;
create index leads_cliente_idx on public.leads (tenant_id, cliente_id) where cliente_id is not null;
create index leads_criado_idx on public.leads (tenant_id, created_at);

create trigger leads_updated_at before update on public.leads
  for each row execute function public.set_updated_at();

create table public.lead_historico (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  lead_id uuid not null,
  de text,
  para text,
  observacao text,
  user_id uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, lead_id) references public.leads (tenant_id, id) on delete cascade
);

create index lead_historico_lead_idx on public.lead_historico (tenant_id, lead_id, created_at);

-- Cada mudança de etapa vai para o histórico, venha de onde vier.
create or replace function public.leads_registrar_etapa()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.lead_historico (tenant_id, lead_id, de, para, observacao)
    values (new.tenant_id, new.id, null, new.etapa, null);
  elsif new.etapa is distinct from old.etapa then
    insert into public.lead_historico (tenant_id, lead_id, de, para, observacao)
    values (
      new.tenant_id, new.id, old.etapa, new.etapa,
      case when new.etapa = 'perdido' then
        concat_ws(' · ', (select m.nome from public.motivos_perda m where m.id = new.motivo_perda_id), new.perda_observacao)
      end
    );
  end if;
  return null;
end;
$$;

create trigger leads_historico after insert or update of etapa on public.leads
  for each row execute function public.leads_registrar_etapa();

-- Etapa, datas e vínculos são definidos pelo banco.
create or replace function public.leads_preparar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.etapa := coalesce(new.etapa, 'novo');
    new.etapa_desde := now();
  elsif new.etapa is distinct from old.etapa then
    new.etapa_desde := now();
    new.perdido_em := case when new.etapa = 'perdido' then now() end;
    if new.etapa <> 'perdido' then
      new.motivo_perda_id := null;
      new.perda_observacao := null;
    end if;
    new.aprovado_em := case when new.etapa = 'aprovado' then coalesce(old.aprovado_em, now()) else null end;
  end if;
  return new;
end;
$$;

create trigger leads_preparar before insert or update on public.leads
  for each row execute function public.leads_preparar();

-- -----------------------------------------------------------------------------
-- Orçamento na OS
-- -----------------------------------------------------------------------------
alter table public.ordens_servico
  add column orcamento_desconto numeric(12, 2) not null default 0 check (orcamento_desconto >= 0),
  add column orcamento_prazo_dias smallint check (orcamento_prazo_dias is null or orcamento_prazo_dias between 1 and 365),
  add column orcamento_validade date,
  add column orcamento_condicoes text check (orcamento_condicoes is null or length(orcamento_condicoes) <= 1000),
  add column orcamento_token text unique,
  add column orcamento_enviado_em timestamptz,
  add column orcamento_aprovado_em timestamptz,
  add column orcamento_aprovacao jsonb,
  add column orcamento_snapshot jsonb,
  add column orcamento_recusado_em timestamptz,
  add column orcamento_recusa_motivo text;

create table public.os_itens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  os_id uuid not null,
  ordem integer not null default 0,
  tipo text not null check (tipo in ('servico', 'peca')),
  servico_id uuid,
  descricao text not null check (length(trim(descricao)) between 2 and 200),
  quantidade numeric(10, 3) not null default 1 check (quantidade > 0 and quantidade <= 99999),
  unidade text not null default 'un' check (length(trim(unidade)) between 1 and 10),
  valor_unitario numeric(12, 2) not null default 0 check (valor_unitario >= 0),
  -- Só para peças: da retífica (baixa estoque e fatura) ou do cliente (só conferência).
  origem_peca text check (origem_peca in ('retifica', 'cliente')),
  valor_total numeric(14, 2) generated always as (round(quantidade * valor_unitario, 2)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade,
  foreign key (tenant_id, servico_id) references public.servicos (tenant_id, id) on delete set null (servico_id),
  unique (tenant_id, id),
  constraint os_itens_origem_so_em_peca check ((tipo = 'peca') = (origem_peca is not null)),
  constraint os_itens_servico_so_em_servico check (servico_id is null or tipo = 'servico'),
  constraint os_itens_peca_cliente_sem_valor check (origem_peca is distinct from 'cliente' or valor_unitario = 0)
);

create index os_itens_os_idx on public.os_itens (tenant_id, os_id, ordem);

create trigger os_itens_updated_at before update on public.os_itens
  for each row execute function public.set_updated_at();

-- Campos do orçamento só mudam enquanto a OS está na recepção ou em análise.
create or replace function public.os_orcamento_editavel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.orcamento_desconto, new.orcamento_prazo_dias, new.orcamento_validade, new.orcamento_condicoes)
     is distinct from
     (old.orcamento_desconto, old.orcamento_prazo_dias, old.orcamento_validade, old.orcamento_condicoes)
     and old.status not in ('recebida', 'em_analise') then
    raise exception 'O orçamento só pode ser alterado com a OS em análise. Volte a OS para análise para revisar.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger ordens_servico_orcamento_editavel before update on public.ordens_servico
  for each row execute function public.os_orcamento_editavel();

-- -----------------------------------------------------------------------------
-- integracoes_vendas: tokens do webhook (secreto) e do formulário (público)
-- -----------------------------------------------------------------------------
create table public.integracoes_vendas (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  webhook_token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  formulario_token text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger integracoes_vendas_updated_at before update on public.integracoes_vendas
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Auditoria
-- -----------------------------------------------------------------------------
create trigger leads_audit after insert or update or delete on public.leads
  for each row execute function public.audit_trigger();
create trigger os_itens_audit after insert or update or delete on public.os_itens
  for each row execute function public.audit_trigger();
create trigger servicos_audit after insert or update or delete on public.servicos
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.motivos_perda enable row level security;
alter table public.servicos enable row level security;
alter table public.leads enable row level security;
alter table public.lead_historico enable row level security;
alter table public.os_itens enable row level security;
alter table public.integracoes_vendas enable row level security;

create policy motivos_perda_select on public.motivos_perda for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy motivos_perda_insert on public.motivos_perda for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])));
create policy motivos_perda_update on public.motivos_perda for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])))
  with check (tenant_id = (select public.current_tenant_id()));

create policy servicos_select on public.servicos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy servicos_insert on public.servicos for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])));
create policy servicos_update on public.servicos for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])))
  with check (tenant_id = (select public.current_tenant_id()));

create policy leads_select on public.leads for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy leads_insert on public.leads for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  );
create policy leads_update on public.leads for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  )
  with check (tenant_id = (select public.current_tenant_id()));
create policy leads_delete on public.leads for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin']))
    and os_id is null
  );

create policy lead_historico_select on public.lead_historico for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));

create policy os_itens_select on public.os_itens for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy os_itens_insert on public.os_itens for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
    and exists (
      select 1 from public.ordens_servico o
      where o.id = os_itens.os_id and o.status in ('recebida', 'em_analise')
    )
  );
create policy os_itens_update on public.os_itens for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
    and exists (
      select 1 from public.ordens_servico o
      where o.id = os_itens.os_id and o.status in ('recebida', 'em_analise')
    )
  )
  with check (tenant_id = (select public.current_tenant_id()));
create policy os_itens_delete on public.os_itens for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
    and exists (
      select 1 from public.ordens_servico o
      where o.id = os_itens.os_id and o.status in ('recebida', 'em_analise')
    )
  );

create policy integracoes_vendas_select on public.integracoes_vendas for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])));

revoke insert, update, delete on public.motivos_perda from authenticated;
grant insert (nome, ordem) on public.motivos_perda to authenticated;
grant update (nome, ordem, ativo) on public.motivos_perda to authenticated;

revoke insert, update, delete on public.servicos from authenticated;
grant insert (codigo, descricao, unidade, preco, preco_oficina, preco_frotista) on public.servicos to authenticated;
grant update (codigo, descricao, unidade, preco, preco_oficina, preco_frotista, ativo) on public.servicos to authenticated;

revoke insert, update, delete on public.leads from authenticated;
grant insert (nome, telefone, email, empresa, motor, mensagem, canal, utm_source, utm_medium, utm_campaign,
  utm_content, utm_term, responsavel_id) on public.leads to authenticated;
grant update (nome, telefone, email, empresa, motor, mensagem, canal, utm_source, utm_medium, utm_campaign,
  utm_content, utm_term, responsavel_id) on public.leads to authenticated;
grant delete on public.leads to authenticated;

revoke insert, update, delete on public.lead_historico from authenticated;

revoke insert, update, delete on public.os_itens from authenticated;
grant insert (os_id, ordem, tipo, servico_id, descricao, quantidade, unidade, valor_unitario, origem_peca)
  on public.os_itens to authenticated;
grant update (ordem, descricao, quantidade, unidade, valor_unitario, origem_peca) on public.os_itens to authenticated;
grant delete on public.os_itens to authenticated;

grant update (orcamento_desconto, orcamento_prazo_dias, orcamento_validade, orcamento_condicoes)
  on public.ordens_servico to authenticated;

revoke insert, update, delete on public.integracoes_vendas from authenticated;

-- Nada disso é acessível ao papel anônimo; as páginas públicas usam funções.
revoke all on public.motivos_perda, public.servicos, public.leads, public.lead_historico,
  public.os_itens, public.integracoes_vendas from anon;

-- -----------------------------------------------------------------------------
-- Funções do orçamento
-- -----------------------------------------------------------------------------

-- Itens e totais de uma OS em JSON (usado no snapshot e no link público).
create or replace function public.orcamento_json(p_os_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with i as (
    select * from public.os_itens where os_id = p_os_id
  ),
  t as (
    select
      coalesce(sum(valor_total) filter (where tipo = 'servico'), 0) as servicos,
      coalesce(sum(valor_total) filter (where tipo = 'peca' and origem_peca = 'retifica'), 0) as pecas
    from i
  )
  select jsonb_build_object(
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tipo', i.tipo, 'descricao', i.descricao, 'quantidade', i.quantidade, 'unidade', i.unidade,
        'valor_unitario', i.valor_unitario, 'valor_total', i.valor_total, 'origem_peca', i.origem_peca
      ) order by i.tipo desc, i.ordem, i.created_at) from i
    ), '[]'::jsonb),
    'servicos', t.servicos,
    'pecas', t.pecas,
    'subtotal', t.servicos + t.pecas,
    'desconto', o.orcamento_desconto,
    'total', t.servicos + t.pecas - o.orcamento_desconto,
    'prazo_dias', o.orcamento_prazo_dias,
    'validade', o.orcamento_validade,
    'condicoes', o.orcamento_condicoes
  )
  from public.ordens_servico o, t
  where o.id = p_os_id
$$;

-- Etapa do funil que corresponde à situação da OS.
create or replace function public.etapa_lead_da_os(p_status text, p_recusado boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_status = 'recebida' then 'motor_recebido'
    when p_status = 'em_analise' then 'em_orcamento'
    when p_status = 'aguardando_aprovacao' and p_recusado then 'perdido'
    when p_status = 'aguardando_aprovacao' then 'aguardando_aprovacao'
    when p_status in ('aprovada', 'em_execucao', 'pronta', 'entregue') then 'aprovado'
    when p_status = 'cancelada' then 'perdido'
  end
$$;

-- O lead acompanha a OS.
create or replace function public.os_sincronizar_lead()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_etapa text;
begin
  select * into v_lead from public.leads where os_id = new.id and tenant_id = new.tenant_id;
  if v_lead.id is null then
    return null;
  end if;
  v_etapa := public.etapa_lead_da_os(new.status, new.orcamento_recusado_em is not null);
  if v_etapa is null or v_etapa = v_lead.etapa then
    return null;
  end if;

  update public.leads set
    etapa = v_etapa,
    perda_observacao = case
      when v_etapa <> 'perdido' then null
      when v_lead.motivo_perda_id is not null or v_lead.perda_observacao is not null then v_lead.perda_observacao
      when new.status = 'cancelada' then left('OS cancelada: ' || new.motivo_cancelamento, 500)
      else left('Orçamento recusado pelo cliente: ' || coalesce(new.orcamento_recusa_motivo, 'sem motivo'), 500)
    end,
    motivo_perda_id = case when v_etapa = 'perdido' then v_lead.motivo_perda_id end
  where id = v_lead.id;
  return null;
end;
$$;

create trigger ordens_servico_sincronizar_lead
  after update of status, orcamento_recusado_em on public.ordens_servico
  for each row execute function public.os_sincronizar_lead();

-- Abre a OS e liga ao lead (o indicado, o lead novo do cliente, ou um lead de
-- balcão criado agora para o funil ficar completo).
drop function public.criar_os(uuid, uuid, text, integer, date, uuid);

create or replace function public.criar_os(
  p_cliente_id uuid,
  p_motor_id uuid,
  p_relato text default null,
  p_km integer default null,
  p_previsao date default null,
  p_checklist_modelo_id uuid default null,
  p_lead_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_modelo public.checklist_modelos%rowtype;
  v_cliente public.clientes%rowtype;
  v_lead public.leads%rowtype;
  v_os uuid;
begin
  if v_tenant is null then
    raise exception 'Nenhuma empresa ativa' using errcode = '42501';
  end if;
  if not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite abrir OS' using errcode = '42501';
  end if;
  if p_km is not null and p_km < 0 then
    raise exception 'Quilometragem inválida' using errcode = '22023';
  end if;
  select * into v_cliente from public.clientes c where c.id = p_cliente_id and c.tenant_id = v_tenant and c.ativo;
  if v_cliente.id is null then
    raise exception 'Cliente não encontrado ou inativo' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.motores m
    where m.id = p_motor_id and m.tenant_id = v_tenant and m.cliente_id = p_cliente_id and m.ativo
  ) then
    raise exception 'Motor não encontrado para este cliente' using errcode = 'P0002';
  end if;

  if p_lead_id is not null then
    select * into v_lead from public.leads l
    where l.id = p_lead_id and l.tenant_id = v_tenant
    for update;
    if v_lead.id is null then
      raise exception 'Lead não encontrado' using errcode = 'P0002';
    end if;
    if v_lead.os_id is not null or v_lead.etapa <> 'novo' then
      raise exception 'Este lead já tem OS ou não está aberto' using errcode = '22023';
    end if;
    if v_lead.cliente_id is not null and v_lead.cliente_id <> p_cliente_id then
      raise exception 'Este lead está ligado a outro cliente' using errcode = '22023';
    end if;
  else
    select * into v_lead from public.leads l
    where l.tenant_id = v_tenant and l.cliente_id = p_cliente_id and l.os_id is null and l.etapa = 'novo'
    order by l.created_at desc
    limit 1
    for update;
  end if;

  select * into v_modelo from public.checklist_modelos cm
  where cm.tenant_id = v_tenant and cm.ativo
    and (cm.id = p_checklist_modelo_id or (p_checklist_modelo_id is null and cm.padrao))
  limit 1;
  if p_checklist_modelo_id is not null and v_modelo.id is null then
    raise exception 'Modelo de checklist não encontrado' using errcode = 'P0002';
  end if;

  insert into public.ordens_servico (
    tenant_id, numero, cliente_id, motor_id, relato_cliente, km_motor, previsao_entrega,
    fotos_minimas, responsavel_id
  )
  values (
    v_tenant, public.next_number('os'), p_cliente_id, p_motor_id,
    nullif(trim(coalesce(p_relato, v_lead.mensagem)), ''),
    p_km, p_previsao, coalesce(v_modelo.fotos_minimas, 4), auth.uid()
  )
  returning id into v_os;

  if v_modelo.id is not null then
    insert into public.os_checklist_itens (tenant_id, os_id, ordem, item)
    select v_tenant, v_os, i.ordem, i.item
    from unnest(v_modelo.itens) with ordinality as i (item, ordem);
  end if;

  if p_km is not null then
    update public.motores set km_atual = p_km
    where id = p_motor_id and (km_atual is null or km_atual < p_km);
  end if;

  insert into public.os_historico (tenant_id, os_id, de, para)
  values (v_tenant, v_os, null, 'recebida');

  if v_lead.id is not null then
    update public.leads set cliente_id = p_cliente_id, os_id = v_os, etapa = 'motor_recebido'
    where id = v_lead.id;
  else
    insert into public.leads (tenant_id, nome, telefone, email, canal, cliente_id, os_id, etapa)
    values (
      v_tenant, v_cliente.nome,
      nullif(regexp_replace(coalesce(v_cliente.whatsapp, v_cliente.telefone, ''), '[^0-9]', '', 'g'), ''),
      nullif(lower(trim(v_cliente.email)), ''),
      'balcao', p_cliente_id, v_os, 'motor_recebido'
    );
  end if;

  return v_os;
end;
$$;

-- Fluxo da OS com o orçamento:
--   enviar para aprovação exige itens (OS normal) e gera o link;
--   aprovação pelo balcão grava quem registrou e o snapshot.
create or replace function public.avancar_os(
  p_os_id uuid,
  p_para text,
  p_observacao text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_fotos int;
  v_pendentes int;
  v_permitido boolean;
  v_orc jsonb;
begin
  if v_tenant is null then
    raise exception 'Nenhuma empresa ativa' using errcode = '42501';
  end if;

  select * into v_os from public.ordens_servico
  where id = p_os_id and tenant_id = v_tenant
  for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;

  v_permitido := case
    when v_os.status = 'recebida' and p_para in ('em_analise', 'cancelada') then true
    when v_os.status = 'em_analise' and p_para in ('aguardando_aprovacao', 'cancelada') then true
    when v_os.status = 'aguardando_aprovacao' and p_para in ('aprovada', 'em_analise', 'cancelada') then true
    when v_os.status = 'aprovada' and p_para = 'em_execucao' then true
    when v_os.status = 'em_execucao' and p_para = 'pronta' then true
    when v_os.status = 'pronta' and p_para = 'entregue' then true
    else false
  end;
  if not v_permitido then
    raise exception 'Não é possível passar a OS de % para %', v_os.status, p_para using errcode = '22023';
  end if;

  if p_para in ('aprovada', 'cancelada', 'entregue') then
    if not public.has_role(array['owner', 'admin', 'atendente']) then
      raise exception 'Seu papel não permite esta ação' using errcode = '42501';
    end if;
  elsif not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;

  if p_para = 'em_analise' and v_os.status = 'recebida' then
    select count(*) into v_fotos from public.os_fotos
    where os_id = v_os.id and tenant_id = v_tenant and etapa = 'recepcao';
    if v_fotos < v_os.fotos_minimas then
      raise exception 'A recepção exige pelo menos % fotos (há %)', v_os.fotos_minimas, v_fotos
        using errcode = '22023';
    end if;
    select count(*) into v_pendentes from public.os_checklist_itens
    where os_id = v_os.id and tenant_id = v_tenant and recebido is null;
    if v_pendentes > 0 then
      raise exception 'Confira todos os itens do checklist (faltam %)', v_pendentes using errcode = '22023';
    end if;
  end if;

  if p_para = 'aguardando_aprovacao' and v_os.tipo = 'normal' then
    if not exists (
      select 1 from public.analises_dimensionais
      where os_id = v_os.id and tenant_id = v_tenant and status = 'concluida'
    ) then
      raise exception 'Conclua a Análise Dimensional e Diagnóstico antes de enviar para aprovação'
        using errcode = '22023';
    end if;
    if not exists (select 1 from public.os_itens where os_id = v_os.id and tenant_id = v_tenant) then
      raise exception 'Inclua os serviços e peças do orçamento antes de enviar para aprovação'
        using errcode = '22023';
    end if;
    v_orc := public.orcamento_json(v_os.id);
    if (v_orc ->> 'total')::numeric < 0 then
      raise exception 'O desconto é maior que o valor do orçamento' using errcode = '22023';
    end if;
  end if;

  if p_para = 'cancelada' and length(trim(coalesce(p_observacao, ''))) < 3 then
    raise exception 'Informe o motivo do cancelamento' using errcode = '22023';
  end if;

  update public.ordens_servico set
    status = p_para,
    etapa_atual = case
      when p_para = 'em_analise' and v_os.status = 'recebida' then 'desmontagem'
      when p_para = 'aguardando_aprovacao' then 'analise_dimensional'
      when p_para = 'em_execucao' then 'usinagem'
      when p_para in ('pronta', 'entregue') then 'expedicao'
      else etapa_atual
    end,
    data_entrega = case when p_para = 'entregue' then now() else data_entrega end,
    motivo_cancelamento = case when p_para = 'cancelada' then trim(p_observacao) else motivo_cancelamento end,
    orcamento_token = case
      when p_para = 'aguardando_aprovacao' then encode(extensions.gen_random_bytes(24), 'hex')
      else orcamento_token
    end,
    orcamento_enviado_em = case when p_para = 'aguardando_aprovacao' then now() else orcamento_enviado_em end,
    orcamento_recusado_em = case when p_para in ('aguardando_aprovacao', 'aprovada') then null else orcamento_recusado_em end,
    orcamento_recusa_motivo = case when p_para in ('aguardando_aprovacao', 'aprovada') then null else orcamento_recusa_motivo end,
    orcamento_aprovado_em = case when p_para = 'aprovada' then now() else orcamento_aprovado_em end,
    orcamento_aprovacao = case
      when p_para = 'aprovada' then jsonb_build_object(
        'canal', 'balcao',
        'user_id', auth.uid(),
        'nome', (select coalesce(nullif(p.nome, ''), u.email::text)
                 from auth.users u left join public.profiles p on p.id = u.id where u.id = auth.uid()),
        'observacao', nullif(trim(p_observacao), '')
      )
      else orcamento_aprovacao
    end,
    orcamento_snapshot = case when p_para = 'aprovada' then public.orcamento_json(v_os.id) else orcamento_snapshot end
  where id = v_os.id;

  insert into public.os_historico (tenant_id, os_id, de, para, observacao)
  values (v_tenant, v_os.id, v_os.status, p_para, nullif(trim(p_observacao), ''));
end;
$$;

-- -----------------------------------------------------------------------------
-- Link público do orçamento
-- -----------------------------------------------------------------------------
create or replace function public.orcamento_publico(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'numero', o.numero,
    'situacao', case
      when o.orcamento_aprovado_em is not null and o.status in ('aprovada', 'em_execucao', 'pronta', 'entregue') then 'aprovado'
      when o.status <> 'aguardando_aprovacao' then 'em_revisao'
      when o.orcamento_recusado_em is not null then 'recusado'
      when o.orcamento_validade is not null
           and o.orcamento_validade < (now() at time zone 'America/Sao_Paulo')::date then 'vencido'
      else 'aguardando'
    end,
    'enviado_em', o.orcamento_enviado_em,
    'aprovado_em', o.orcamento_aprovado_em,
    'aprovado_por', o.orcamento_aprovacao ->> 'nome',
    'recusado_em', o.orcamento_recusado_em,
    'empresa', jsonb_build_object('nome', t.nome_fantasia, 'telefone', t.telefone, 'email', t.email),
    'cliente', split_part(c.nome, ' ', 1),
    'motor', coalesce(mm.fabricante || ' ' || mm.modelo, m.descricao, 'Motor'),
    'portal_token', o.public_token,
    'orcamento', coalesce(o.orcamento_snapshot, public.orcamento_json(o.id)),
    'analise', (
      select jsonb_build_object('diagnostico', a.diagnostico, 'recomendacoes', a.recomendacoes)
      from public.analises_dimensionais a
      where a.os_id = o.id and a.status = 'concluida'
    )
  )
  from public.ordens_servico o
  join public.tenants t on t.id = o.tenant_id
  join public.clientes c on c.id = o.cliente_id
  join public.motores m on m.id = o.motor_id
  left join public.modelos_motor mm on mm.id = m.modelo_motor_id
  where p_token ~ '^[0-9a-f]{48}$'
    and o.orcamento_token = p_token
    and o.status <> 'cancelada'
$$;

-- Chamada só pelo servidor do app (service_role), que informa o IP real.
create or replace function public.aprovar_orcamento_publico(
  p_token text,
  p_nome text,
  p_ip text default null,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_os public.ordens_servico%rowtype;
  v_ip inet;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then
    raise exception 'Orçamento não encontrado' using errcode = 'P0002';
  end if;
  select * into v_os from public.ordens_servico where orcamento_token = p_token for update;
  if v_os.id is null or v_os.status = 'cancelada' then
    raise exception 'Orçamento não encontrado' using errcode = 'P0002';
  end if;
  if v_os.status <> 'aguardando_aprovacao' then
    raise exception 'Este orçamento não está mais aguardando aprovação' using errcode = '22023';
  end if;
  if v_os.orcamento_validade is not null
     and v_os.orcamento_validade < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Este orçamento venceu. Fale com a retífica para receber um novo.' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_nome, ''))) < 3 then
    raise exception 'Informe o seu nome para aprovar' using errcode = '22023';
  end if;
  begin
    v_ip := nullif(trim(p_ip), '')::inet;
  exception when others then
    v_ip := null;
  end;

  update public.ordens_servico set
    status = 'aprovada',
    orcamento_aprovado_em = now(),
    orcamento_recusado_em = null,
    orcamento_recusa_motivo = null,
    orcamento_aprovacao = jsonb_build_object(
      'canal', 'link',
      'nome', left(trim(p_nome), 120),
      'ip', host(v_ip),
      'user_agent', left(p_user_agent, 300)
    ),
    orcamento_snapshot = public.orcamento_json(v_os.id)
  where id = v_os.id;

  insert into public.os_historico (tenant_id, os_id, de, para, observacao, user_id)
  values (
    v_os.tenant_id, v_os.id, v_os.status, 'aprovada',
    left(format('Aprovado pelo cliente no link por %s%s', trim(p_nome),
      case when v_ip is not null then ' (IP ' || host(v_ip) || ')' else '' end), 500),
    null
  );
end;
$$;

create or replace function public.recusar_orcamento_publico(
  p_token text,
  p_motivo text,
  p_ip text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_os public.ordens_servico%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then
    raise exception 'Orçamento não encontrado' using errcode = 'P0002';
  end if;
  select * into v_os from public.ordens_servico where orcamento_token = p_token for update;
  if v_os.id is null or v_os.status = 'cancelada' then
    raise exception 'Orçamento não encontrado' using errcode = 'P0002';
  end if;
  if v_os.status <> 'aguardando_aprovacao' then
    raise exception 'Este orçamento não está mais aguardando resposta' using errcode = '22023';
  end if;
  if v_os.orcamento_recusado_em is not null then
    raise exception 'A recusa deste orçamento já foi registrada' using errcode = '22023';
  end if;

  update public.ordens_servico set
    orcamento_recusado_em = now(),
    orcamento_recusa_motivo = coalesce(nullif(left(trim(p_motivo), 500), ''), 'Sem motivo informado')
  where id = v_os.id;

  insert into public.os_historico (tenant_id, os_id, de, para, observacao, user_id)
  values (
    v_os.tenant_id, v_os.id, v_os.status, v_os.status,
    left('Cliente recusou o orçamento no link: ' || coalesce(nullif(trim(p_motivo), ''), 'sem motivo')
      || coalesce(' (IP ' || nullif(trim(p_ip), '') || ')', ''), 500),
    null
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Funções do funil
-- -----------------------------------------------------------------------------

-- Perde o lead. Se houver OS ainda não aprovada, ela é cancelada com o motivo.
create or replace function public.marcar_lead_perdido(
  p_lead_id uuid,
  p_motivo_id uuid,
  p_observacao text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_lead public.leads%rowtype;
  v_motivo text;
  v_status text;
begin
  if not public.has_role(array['owner', 'admin', 'atendente']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  select * into v_lead from public.leads where id = p_lead_id and tenant_id = v_tenant for update;
  if v_lead.id is null then
    raise exception 'Lead não encontrado' using errcode = 'P0002';
  end if;
  if v_lead.etapa in ('perdido', 'aprovado') then
    raise exception 'Este lead já foi encerrado' using errcode = '22023';
  end if;
  select nome into v_motivo from public.motivos_perda where id = p_motivo_id and tenant_id = v_tenant;
  if v_motivo is null then
    raise exception 'Escolha o motivo da perda' using errcode = '22023';
  end if;

  update public.leads set
    etapa = 'perdido',
    motivo_perda_id = p_motivo_id,
    perda_observacao = nullif(left(trim(p_observacao), 500), '')
  where id = v_lead.id;

  if v_lead.os_id is not null then
    select status into v_status from public.ordens_servico where id = v_lead.os_id;
    if v_status in ('recebida', 'em_analise', 'aguardando_aprovacao') then
      perform public.avancar_os(
        v_lead.os_id, 'cancelada',
        left('Lead perdido: ' || concat_ws(' · ', v_motivo, nullif(trim(p_observacao), '')), 500)
      );
    end if;
  end if;
end;
$$;

-- Volta o lead para "Novo". Lead com OS cancelada se desliga dela.
create or replace function public.reabrir_lead(p_lead_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_lead public.leads%rowtype;
  v_status text;
begin
  if not public.has_role(array['owner', 'admin', 'atendente']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  select * into v_lead from public.leads where id = p_lead_id and tenant_id = v_tenant for update;
  if v_lead.id is null then
    raise exception 'Lead não encontrado' using errcode = 'P0002';
  end if;
  if v_lead.etapa <> 'perdido' then
    raise exception 'Só um lead perdido pode ser reaberto' using errcode = '22023';
  end if;
  if v_lead.os_id is not null then
    select status into v_status from public.ordens_servico where id = v_lead.os_id;
    if v_status <> 'cancelada' then
      raise exception 'O orçamento deste lead ainda está aberto. Revise o orçamento na OS.' using errcode = '22023';
    end if;
  end if;
  update public.leads set etapa = 'novo', os_id = null where id = v_lead.id;
end;
$$;

-- Liga o lead a um cliente cadastrado (antes de abrir a OS).
create or replace function public.vincular_lead_cliente(p_lead_id uuid, p_cliente_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if not public.has_role(array['owner', 'admin', 'atendente']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clientes where id = p_cliente_id and tenant_id = v_tenant) then
    raise exception 'Cliente não encontrado' using errcode = 'P0002';
  end if;
  update public.leads set cliente_id = p_cliente_id
  where id = p_lead_id and tenant_id = v_tenant and os_id is null;
  if not found then
    raise exception 'Lead não encontrado ou já com OS' using errcode = 'P0002';
  end if;
end;
$$;

-- Entrada de lead de fora (formulário público e webhook). Mesmo telefone com
-- lead aberto vira "novo contato" no histórico em vez de duplicar.
create or replace function public.inserir_lead_externo(p_tenant uuid, p_dados jsonb, p_ip text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tel text := nullif(regexp_replace(coalesce(p_dados ->> 'telefone', ''), '[^0-9]', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p_dados ->> 'email', ''))), '');
  v_canal text := coalesce(nullif(p_dados ->> 'canal', ''), 'formulario');
  v_id uuid;
  v_ip inet;
begin
  begin
    v_ip := nullif(trim(p_ip), '')::inet;
  exception when others then
    v_ip := null;
  end;
  if v_tel is not null and left(v_tel, 2) = '55' and length(v_tel) in (12, 13) then
    v_tel := substr(v_tel, 3);
  end if;
  if v_tel is not null and length(v_tel) not between 10 and 13 then
    v_tel := null;
  end if;
  if v_canal not in ('whatsapp', 'site', 'formulario', 'telefone', 'indicacao', 'instagram', 'facebook',
                     'meta_ads', 'google_ads', 'balcao', 'outro') then
    v_canal := 'outro';
  end if;

  if v_tel is not null then
    select id into v_id from public.leads
    where tenant_id = p_tenant and telefone = v_tel
      and etapa in ('novo', 'motor_recebido', 'em_orcamento', 'aguardando_aprovacao')
    order by created_at desc limit 1;
    if v_id is not null then
      insert into public.lead_historico (tenant_id, lead_id, de, para, observacao, user_id)
      values (p_tenant, v_id, null, null,
        left('Novo contato (' || v_canal || coalesce(', ' || nullif(p_dados ->> 'utm_campaign', ''), '') || '): '
          || coalesce(nullif(trim(p_dados ->> 'mensagem'), ''), 'sem mensagem'), 1000), null);
      return v_id;
    end if;
  end if;

  insert into public.leads (
    tenant_id, nome, telefone, email, empresa, motor, mensagem, canal,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term, pagina_origem, ip_origem, created_by
  )
  values (
    p_tenant,
    left(trim(p_dados ->> 'nome'), 160),
    v_tel,
    case when v_email like '%@%' then left(v_email, 200) end,
    nullif(left(trim(p_dados ->> 'empresa'), 160), ''),
    nullif(left(trim(p_dados ->> 'motor'), 200), ''),
    nullif(left(trim(p_dados ->> 'mensagem'), 2000), ''),
    v_canal,
    nullif(left(trim(p_dados ->> 'utm_source'), 120), ''),
    nullif(left(trim(p_dados ->> 'utm_medium'), 120), ''),
    nullif(left(trim(p_dados ->> 'utm_campaign'), 120), ''),
    nullif(left(trim(p_dados ->> 'utm_content'), 120), ''),
    nullif(left(trim(p_dados ->> 'utm_term'), 120), ''),
    nullif(left(trim(p_dados ->> 'pagina_origem'), 500), ''),
    v_ip,
    null
  )
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.receber_lead_webhook(p_token text, p_dados jsonb, p_ip text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  select i.tenant_id into v_tenant
  from public.integracoes_vendas i
  join public.tenants t on t.id = i.tenant_id and t.status <> 'cancelado'
  where p_token ~ '^[0-9a-f]{48}$' and i.webhook_token = p_token;
  if v_tenant is null then
    raise exception 'Token inválido' using errcode = '42501';
  end if;
  return public.inserir_lead_externo(v_tenant, p_dados, p_ip);
end;
$$;

create or replace function public.receber_lead_formulario(p_token text, p_dados jsonb, p_ip text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_recentes int;
begin
  select i.tenant_id into v_tenant
  from public.integracoes_vendas i
  join public.tenants t on t.id = i.tenant_id and t.status <> 'cancelado'
  where p_token ~ '^[0-9a-f]{24}$' and i.formulario_token = p_token;
  if v_tenant is null then
    raise exception 'Formulário não encontrado' using errcode = 'P0002';
  end if;
  if nullif(trim(p_ip), '') is not null then
    select count(*) into v_recentes from public.leads
    where tenant_id = v_tenant and ip_origem = nullif(trim(p_ip), '')::inet
      and created_at > now() - interval '1 hour';
    if v_recentes >= 5 then
      raise exception 'Muitos envios seguidos. Tente de novo mais tarde ou fale pelo telefone.' using errcode = '22023';
    end if;
  end if;
  return public.inserir_lead_externo(v_tenant, p_dados || jsonb_build_object('canal', coalesce(nullif(p_dados ->> 'canal', ''), 'formulario')), p_ip);
end;
$$;

-- Nome e contato da empresa para o formulário público (sem dado sensível).
create or replace function public.formulario_publico(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('empresa', t.nome_fantasia, 'telefone', t.telefone)
  from public.integracoes_vendas i
  join public.tenants t on t.id = i.tenant_id and t.status <> 'cancelado'
  where p_token ~ '^[0-9a-f]{24}$' and i.formulario_token = p_token
$$;

create or replace function public.regenerar_token_webhook()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  update public.integracoes_vendas set webhook_token = v_token where tenant_id = public.current_tenant_id();
  return v_token;
end;
$$;

-- Indicadores do funil por período de criação do lead.
create or replace function public.indicadores_vendas(p_inicio date, p_fim date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with l as (
    select l.*,
      o.orcamento_enviado_em,
      (o.orcamento_snapshot ->> 'total')::numeric as valor_aprovado
    from public.leads l
    left join public.ordens_servico o on o.id = l.os_id
    where l.tenant_id = public.current_tenant_id()
      and l.created_at >= (p_inicio::timestamp at time zone 'America/Sao_Paulo')
      and l.created_at < ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo')
  ),
  resumo as (
    select
      count(*) as leads,
      count(*) filter (where os_id is not null or etapa = 'aprovado') as com_motor,
      count(*) filter (where orcamento_enviado_em is not null) as orcamentos,
      count(*) filter (where etapa = 'aprovado') as aprovados,
      count(*) filter (where etapa = 'perdido') as perdidos,
      coalesce(sum(valor_aprovado) filter (where etapa = 'aprovado'), 0) as valor_aprovado
    from l
  )
  select jsonb_build_object(
    'resumo', (select to_jsonb(resumo) from resumo),
    'por_canal', coalesce((
      select jsonb_agg(x order by x.leads desc) from (
        select canal, count(*) as leads,
          count(*) filter (where orcamento_enviado_em is not null) as orcamentos,
          count(*) filter (where etapa = 'aprovado') as aprovados,
          coalesce(sum(valor_aprovado) filter (where etapa = 'aprovado'), 0) as valor_aprovado
        from l group by canal
      ) x
    ), '[]'::jsonb),
    'por_campanha', coalesce((
      select jsonb_agg(x order by x.leads desc) from (
        select utm_campaign as campanha, utm_source as origem, count(*) as leads,
          count(*) filter (where etapa = 'aprovado') as aprovados
        from l where utm_campaign is not null group by utm_campaign, utm_source
      ) x
    ), '[]'::jsonb),
    'perdas', coalesce((
      select jsonb_agg(x order by x.quantidade desc) from (
        select coalesce(m.nome, 'Outro') as motivo, count(*) as quantidade
        from l left join public.motivos_perda m on m.id = l.motivo_perda_id
        where l.etapa = 'perdido' group by m.nome
      ) x
    ), '[]'::jsonb)
  )
$$;

-- -----------------------------------------------------------------------------
-- Padrões de vendas para cada empresa (motivos de perda, serviços, tokens)
-- -----------------------------------------------------------------------------
create or replace function public.semear_padroes_vendas(p_tenant uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.integracoes_vendas (tenant_id) values (p_tenant) on conflict do nothing;

  if not exists (select 1 from public.motivos_perda where tenant_id = p_tenant) then
    insert into public.motivos_perda (tenant_id, nome, ordem)
    select p_tenant, m.nome, m.ordem
    from unnest(array[
      'Preço alto', 'Prazo longo', 'Fechou com concorrente', 'Desistiu do serviço',
      'Sem retorno do cliente', 'Motor sem condição de recuperação', 'Outro'
    ]) with ordinality as m (nome, ordem);
  end if;

  if not exists (select 1 from public.servicos where tenant_id = p_tenant) then
    insert into public.servicos (tenant_id, descricao, unidade)
    select p_tenant, s.descricao, s.unidade
    from (values
      ('Desmontagem do motor', 'un'),
      ('Lavagem química', 'un'),
      ('Teste de trinca (magnaflux)', 'un'),
      ('Plaina de cabeçote', 'un'),
      ('Retífica de assentos de válvula', 'un'),
      ('Troca de guias de válvula', 'un'),
      ('Esmerilhamento de válvulas', 'un'),
      ('Teste de estanqueidade do cabeçote', 'un'),
      ('Retífica de cilindros (brunimento)', 'cil'),
      ('Encamisamento de cilindro', 'cil'),
      ('Plaina de bloco', 'un'),
      ('Retífica de virabrequim', 'un'),
      ('Retífica de bielas', 'un'),
      ('Montagem completa do motor', 'un')
    ) as s (descricao, unidade);
  end if;
end;
$$;

create or replace function public.tenants_semear_vendas()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.semear_padroes_vendas(new.id);
  return null;
end;
$$;

create trigger tenants_semear_vendas after insert on public.tenants
  for each row execute function public.tenants_semear_vendas();

do $$
begin
  perform public.semear_padroes_vendas(id) from public.tenants;
end;
$$;

-- OS abertas antes desta fase entram no funil como balcão.
insert into public.leads (tenant_id, nome, telefone, email, canal, cliente_id, os_id, etapa, perda_observacao,
  created_at, created_by)
select o.tenant_id, c.nome,
  case when tel ~ '^[0-9]{10,13}$' then tel end,
  case when lower(trim(c.email)) like '%@%' then lower(trim(c.email)) end,
  'balcao', o.cliente_id, o.id,
  coalesce(public.etapa_lead_da_os(o.status, false), 'novo'),
  case when o.status = 'cancelada' then left('OS cancelada: ' || o.motivo_cancelamento, 500) end,
  o.data_entrada, o.created_by
from public.ordens_servico o
join public.clientes c on c.id = o.cliente_id
cross join lateral (select regexp_replace(coalesce(c.whatsapp, c.telefone, ''), '[^0-9]', '', 'g') as tel) x
where o.tipo = 'normal'
  and not exists (select 1 from public.leads l where l.os_id = o.id);
-- -----------------------------------------------------------------------------
-- Permissões das funções
-- -----------------------------------------------------------------------------
revoke execute on function public.leads_registrar_etapa() from public, authenticated, anon;
revoke execute on function public.leads_preparar() from public, authenticated, anon;
revoke execute on function public.os_orcamento_editavel() from public, authenticated, anon;
revoke execute on function public.os_sincronizar_lead() from public, authenticated, anon;
revoke execute on function public.tenants_semear_vendas() from public, authenticated, anon;
revoke execute on function public.semear_padroes_vendas(uuid) from public, authenticated, anon;
revoke execute on function public.inserir_lead_externo(uuid, jsonb, text) from public, authenticated, anon;
revoke execute on function public.orcamento_json(uuid) from public, authenticated, anon;

revoke execute on function public.aprovar_orcamento_publico(text, text, text, text) from public, authenticated, anon;
revoke execute on function public.recusar_orcamento_publico(text, text, text) from public, authenticated, anon;
revoke execute on function public.receber_lead_webhook(text, jsonb, text) from public, authenticated, anon;
revoke execute on function public.receber_lead_formulario(text, jsonb, text) from public, authenticated, anon;
grant execute on function public.aprovar_orcamento_publico(text, text, text, text) to service_role;
grant execute on function public.recusar_orcamento_publico(text, text, text) to service_role;
grant execute on function public.receber_lead_webhook(text, jsonb, text) to service_role;
grant execute on function public.receber_lead_formulario(text, jsonb, text) to service_role;

grant execute on function public.orcamento_publico(text) to anon, authenticated;
grant execute on function public.formulario_publico(text) to anon, authenticated;
grant execute on function public.etapa_lead_da_os(text, boolean) to authenticated;
grant execute on function public.criar_os(uuid, uuid, text, integer, date, uuid, uuid) to authenticated;
grant execute on function public.marcar_lead_perdido(uuid, uuid, text) to authenticated;
grant execute on function public.reabrir_lead(uuid) to authenticated;
grant execute on function public.vincular_lead_cliente(uuid, uuid) to authenticated;
grant execute on function public.regenerar_token_webhook() to authenticated;
grant execute on function public.indicadores_vendas(date, date) to authenticated;

-- Endurecimento: funções internas das fases anteriores tinham o EXECUTE
-- padrão do PUBLIC (o "revoke ... from authenticated" não tira o do PUBLIC).
revoke execute on function public.semear_padroes_empresa(uuid) from public, anon;
revoke execute on function public.assert_ha_outro_owner(uuid, uuid) from public, anon;
revoke execute on function public.audit_trigger() from public, anon;
revoke execute on function public.handle_new_user() from public, anon;
revoke execute on function public.os_valida_motor() from public, anon;
revoke execute on function public.calcular_medicao() from public, anon;
revoke execute on function public.os_registrar_etapa() from public, anon;
