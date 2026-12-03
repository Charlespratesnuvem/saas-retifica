-- =============================================================================
-- Fase 1c — Análise Dimensional e Diagnóstico
-- Tabelas: tolerancias (ficha técnica por modelo de motor), analises_dimensionais
-- (uma por OS) e analise_medicoes (leituras brutas por posição).
-- O banco calcula diâmetro, ovalização, conicidade e o resultado de cada
-- medição. Os limites são copiados para a medição no momento da leitura, para
-- que mudar a ficha depois não altere análises já feitas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- tolerancias
--   tipo 'diametro': 4 leituras por posição (topo X, topo Y, base X, base Y)
--                    → diâmetro, ovalização e conicidade
--   tipo 'simples' : 1 leitura por posição (folga, empenamento, altura…)
-- -----------------------------------------------------------------------------
create table public.tolerancias (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  modelo_motor_id uuid not null,
  ordem smallint not null default 0,
  componente text not null check (length(trim(componente)) between 1 and 80),
  medida text not null check (length(trim(medida)) between 1 and 80),
  tipo text not null default 'simples' check (tipo in ('diametro', 'simples')),
  unidade text not null default 'mm' check (unidade in ('mm', 'pol', 'kgf.m', 'N.m', 'bar', 'psi')),
  posicoes smallint not null default 1 check (posicoes between 1 and 16),
  valor_nominal numeric(10, 4),
  minimo numeric(10, 4),
  maximo numeric(10, 4),
  max_ovalizacao numeric(10, 4) check (max_ovalizacao is null or max_ovalizacao >= 0),
  max_conicidade numeric(10, 4) check (max_conicidade is null or max_conicidade >= 0),
  observacao text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, modelo_motor_id) references public.modelos_motor (tenant_id, id) on delete cascade,
  unique (tenant_id, id),
  constraint tolerancias_faixa check (minimo is null or maximo is null or minimo <= maximo),
  constraint tolerancias_ovalizacao_so_diametro check (
    tipo = 'diametro' or (max_ovalizacao is null and max_conicidade is null)
  )
);

create index tolerancias_modelo_idx on public.tolerancias (tenant_id, modelo_motor_id, ordem);

create trigger tolerancias_updated_at before update on public.tolerancias
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- analises_dimensionais (uma por OS)
-- -----------------------------------------------------------------------------
create table public.analises_dimensionais (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  os_id uuid not null,
  modelo_motor_id uuid,
  status text not null default 'em_andamento' check (status in ('em_andamento', 'concluida')),
  diagnostico text,
  recomendacoes text,
  executada_por uuid references auth.users (id),
  iniciada_em timestamptz not null default now(),
  concluida_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade,
  foreign key (tenant_id, modelo_motor_id) references public.modelos_motor (tenant_id, id) on delete restrict,
  unique (tenant_id, os_id),
  unique (tenant_id, id),
  constraint analise_concluida_tem_data check ((status = 'concluida') = (concluida_em is not null))
);

create trigger analises_dimensionais_updated_at before update on public.analises_dimensionais
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- analise_medicoes
-- -----------------------------------------------------------------------------
create table public.analise_medicoes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  analise_id uuid not null,
  tolerancia_id uuid not null,
  posicao smallint not null check (posicao between 1 and 16),
  leituras numeric(10, 4)[] not null,
  -- Cópia da ficha no momento da leitura (preenchida pelo gatilho).
  componente text not null default '',
  medida text not null default '',
  tipo text not null default 'simples',
  unidade text not null default 'mm',
  valor_nominal numeric(10, 4),
  minimo numeric(10, 4),
  maximo numeric(10, 4),
  max_ovalizacao numeric(10, 4),
  max_conicidade numeric(10, 4),
  -- Calculados pelo gatilho.
  valor numeric(10, 4),
  ovalizacao numeric(10, 4),
  conicidade numeric(10, 4),
  resultado text check (resultado in ('dentro', 'fora')),
  medido_por uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, analise_id) references public.analises_dimensionais (tenant_id, id) on delete cascade,
  foreign key (tenant_id, tolerancia_id) references public.tolerancias (tenant_id, id) on delete restrict,
  unique (analise_id, tolerancia_id, posicao),
  unique (tenant_id, id)
);

create index analise_medicoes_analise_idx on public.analise_medicoes (tenant_id, analise_id);

-- Copia a ficha e calcula o resultado da medição.
create or replace function public.calcular_medicao()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  t public.tolerancias%rowtype;
  l numeric[] := new.leituras;
  dentro boolean := true;
  avaliou boolean := false;
begin
  select * into t from public.tolerancias where id = new.tolerancia_id and tenant_id = new.tenant_id;
  if t.id is null then
    raise exception 'Tolerância não encontrada' using errcode = 'P0002';
  end if;
  if new.posicao > t.posicoes then
    raise exception 'Posição % não existe nesta medida (máximo %)', new.posicao, t.posicoes using errcode = '22023';
  end if;
  if exists (select 1 from unnest(l) v where v is null or v < 0) then
    raise exception 'Leituras devem ser números positivos' using errcode = '22023';
  end if;

  if tg_op = 'INSERT' or new.tolerancia_id is distinct from old.tolerancia_id then
    new.componente := t.componente;
    new.medida := t.medida;
    new.tipo := t.tipo;
    new.unidade := t.unidade;
    new.valor_nominal := t.valor_nominal;
    new.minimo := t.minimo;
    new.maximo := t.maximo;
    new.max_ovalizacao := t.max_ovalizacao;
    new.max_conicidade := t.max_conicidade;
  end if;

  if new.tipo = 'diametro' then
    if cardinality(l) <> 4 then
      raise exception 'Diâmetro exige 4 leituras (topo X, topo Y, base X, base Y)' using errcode = '22023';
    end if;
    new.valor := greatest(l[1], l[2], l[3], l[4]);
    new.ovalizacao := greatest(abs(l[1] - l[2]), abs(l[3] - l[4]));
    new.conicidade := greatest(abs(l[1] - l[3]), abs(l[2] - l[4]));
  else
    if cardinality(l) <> 1 then
      raise exception 'Esta medida exige 1 leitura' using errcode = '22023';
    end if;
    new.valor := l[1];
    new.ovalizacao := null;
    new.conicidade := null;
  end if;

  if new.minimo is not null then
    avaliou := true;
    dentro := dentro and (case when new.tipo = 'diametro' then least(l[1], l[2], l[3], l[4]) else new.valor end) >= new.minimo;
  end if;
  if new.maximo is not null then
    avaliou := true;
    dentro := dentro and new.valor <= new.maximo;
  end if;
  if new.max_ovalizacao is not null then
    avaliou := true;
    dentro := dentro and new.ovalizacao <= new.max_ovalizacao;
  end if;
  if new.max_conicidade is not null then
    avaliou := true;
    dentro := dentro and new.conicidade <= new.max_conicidade;
  end if;

  -- Sem limite cadastrado não há como julgar: fica sem resultado.
  new.resultado := case when not avaliou then null when dentro then 'dentro' else 'fora' end;
  return new;
end;
$$;

create trigger analise_medicoes_calcular before insert or update on public.analise_medicoes
  for each row execute function public.calcular_medicao();

create trigger analise_medicoes_updated_at before update on public.analise_medicoes
  for each row execute function public.set_updated_at();

create trigger analises_dimensionais_audit after insert or update or delete on public.analises_dimensionais
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS
-- Fichas de tolerância: dono, administrador e técnico.
-- Análise: dono, administrador e técnico, só com a análise em andamento e a OS
-- em análise. Todos os membros leem.
-- -----------------------------------------------------------------------------
alter table public.tolerancias enable row level security;
alter table public.analises_dimensionais enable row level security;
alter table public.analise_medicoes enable row level security;

create policy tolerancias_select on public.tolerancias for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy tolerancias_insert on public.tolerancias for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
  );
create policy tolerancias_update on public.tolerancias for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy analises_select on public.analises_dimensionais for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy analises_update on public.analises_dimensionais for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
    and status = 'em_andamento'
  )
  with check (tenant_id = (select public.current_tenant_id()));

create or replace function public.analise_editavel(p_analise_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.analises_dimensionais a
    join public.ordens_servico o on o.id = a.os_id and o.tenant_id = a.tenant_id
    where a.id = p_analise_id
      and a.tenant_id = public.current_tenant_id()
      and a.status = 'em_andamento'
      and o.status = 'em_analise'
  )
$$;
grant execute on function public.analise_editavel(uuid) to authenticated;

create policy medicoes_select on public.analise_medicoes for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy medicoes_insert on public.analise_medicoes for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
    and public.analise_editavel(analise_id)
  );
create policy medicoes_update on public.analise_medicoes for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
    and public.analise_editavel(analise_id)
  )
  with check (tenant_id = (select public.current_tenant_id()));
create policy medicoes_delete on public.analise_medicoes for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
    and public.analise_editavel(analise_id)
  );

revoke insert, update, delete on public.tolerancias from authenticated;
grant insert (
  modelo_motor_id, ordem, componente, medida, tipo, unidade, posicoes, valor_nominal, minimo, maximo,
  max_ovalizacao, max_conicidade, observacao
) on public.tolerancias to authenticated;
grant update (
  ordem, componente, medida, tipo, unidade, posicoes, valor_nominal, minimo, maximo,
  max_ovalizacao, max_conicidade, observacao, ativo
) on public.tolerancias to authenticated;

revoke insert, update, delete on public.analises_dimensionais from authenticated;
grant update (diagnostico, recomendacoes) on public.analises_dimensionais to authenticated;

revoke insert, update, delete on public.analise_medicoes from authenticated;
grant insert (analise_id, tolerancia_id, posicao, leituras) on public.analise_medicoes to authenticated;
grant update (leituras) on public.analise_medicoes to authenticated;
grant delete on public.analise_medicoes to authenticated;

-- -----------------------------------------------------------------------------
-- Funções
-- -----------------------------------------------------------------------------

-- Estrutura padrão de ficha (sem valores: cada fabricante tem os seus, e a
-- retífica preenche a partir do manual do motor).
create or replace function public.criar_ficha_padrao(p_modelo_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_cil smallint;
  v_qtd int;
begin
  if not public.has_role(array['owner', 'admin', 'tecnico']) then
    raise exception 'Seu papel não permite alterar fichas técnicas' using errcode = '42501';
  end if;
  select coalesce(cilindros, 4) into v_cil from public.modelos_motor
  where id = p_modelo_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Modelo de motor não encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.tolerancias where modelo_motor_id = p_modelo_id and tenant_id = v_tenant) then
    raise exception 'Este modelo já tem ficha técnica' using errcode = '22023';
  end if;

  insert into public.tolerancias (tenant_id, modelo_motor_id, ordem, componente, medida, tipo, posicoes)
  values
    (v_tenant, p_modelo_id, 1, 'Cilindros', 'Diâmetro', 'diametro', v_cil),
    (v_tenant, p_modelo_id, 2, 'Bloco', 'Empenamento da face', 'simples', 1),
    (v_tenant, p_modelo_id, 3, 'Virabrequim', 'Diâmetro dos munhões', 'diametro', least(v_cil + 1, 16)),
    (v_tenant, p_modelo_id, 4, 'Virabrequim', 'Diâmetro dos moentes', 'diametro', v_cil),
    (v_tenant, p_modelo_id, 5, 'Mancais', 'Folga de mancal', 'simples', least(v_cil + 1, 16)),
    (v_tenant, p_modelo_id, 6, 'Bielas', 'Folga de biela', 'simples', v_cil),
    (v_tenant, p_modelo_id, 7, 'Cabeçote', 'Empenamento', 'simples', 1),
    (v_tenant, p_modelo_id, 8, 'Cabeçote', 'Altura', 'simples', 1);
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

-- Abre a análise da OS (uma por OS). Usa o modelo do motor, ou o informado.
create or replace function public.iniciar_analise(p_os_id uuid, p_modelo_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_modelo uuid;
  v_id uuid;
begin
  if not public.has_role(array['owner', 'admin', 'tecnico']) then
    raise exception 'Seu papel não permite fazer a análise' using errcode = '42501';
  end if;
  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_os.status <> 'em_analise' then
    raise exception 'A análise só pode ser feita com a OS em análise' using errcode = '22023';
  end if;

  select coalesce(p_modelo_id, m.modelo_motor_id) into v_modelo
  from public.motores m where m.id = v_os.motor_id and m.tenant_id = v_tenant;
  if v_modelo is null then
    raise exception 'Escolha o modelo de motor para usar a ficha de tolerâncias' using errcode = '22023';
  end if;
  if not exists (select 1 from public.modelos_motor where id = v_modelo and tenant_id = v_tenant) then
    raise exception 'Modelo de motor não encontrado' using errcode = 'P0002';
  end if;

  select id into v_id from public.analises_dimensionais where os_id = v_os.id and tenant_id = v_tenant;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.analises_dimensionais (tenant_id, os_id, modelo_motor_id, executada_por)
  values (v_tenant, v_os.id, v_modelo, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.concluir_analise(p_analise_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_a public.analises_dimensionais%rowtype;
begin
  if not public.has_role(array['owner', 'admin', 'tecnico']) then
    raise exception 'Seu papel não permite concluir a análise' using errcode = '42501';
  end if;
  select * into v_a from public.analises_dimensionais
  where id = p_analise_id and tenant_id = v_tenant for update;
  if v_a.id is null then
    raise exception 'Análise não encontrada' using errcode = 'P0002';
  end if;
  if v_a.status = 'concluida' then
    raise exception 'A análise já foi concluída' using errcode = '22023';
  end if;
  if not exists (select 1 from public.analise_medicoes where analise_id = v_a.id) then
    raise exception 'Registre ao menos uma medição' using errcode = '22023';
  end if;
  if length(trim(coalesce(v_a.diagnostico, ''))) < 10 then
    raise exception 'Escreva o diagnóstico antes de concluir' using errcode = '22023';
  end if;

  update public.analises_dimensionais
  set status = 'concluida', concluida_em = now(), executada_por = coalesce(executada_por, auth.uid())
  where id = v_a.id;
end;
$$;

-- Reabre uma análise concluída enquanto a OS ainda está em análise.
create or replace function public.reabrir_analise(p_analise_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Só dono ou administrador reabrem uma análise' using errcode = '42501';
  end if;
  update public.analises_dimensionais a
  set status = 'em_andamento', concluida_em = null
  from public.ordens_servico o
  where a.id = p_analise_id and a.tenant_id = v_tenant
    and o.id = a.os_id and o.status = 'em_analise' and a.status = 'concluida';
  if not found then
    raise exception 'Só dá para reabrir uma análise concluída com a OS em análise' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.calcular_medicao() from authenticated;
grant execute on function public.criar_ficha_padrao(uuid) to authenticated;
grant execute on function public.iniciar_analise(uuid, uuid) to authenticated;
grant execute on function public.concluir_analise(uuid) to authenticated;
grant execute on function public.reabrir_analise(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Fluxo da OS: a análise passa a ser exigida para enviar à aprovação, e as
-- etapas de chão de fábrica acompanham a situação:
--   em_analise           → desmontagem (depois lavagem e Análise Dimensional)
--   em_execucao          → usinagem (depois montagem e controle de qualidade)
--   pronta / entregue    → expedição
-- -----------------------------------------------------------------------------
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

  if p_para = 'aguardando_aprovacao' and v_os.tipo = 'normal' and not exists (
    select 1 from public.analises_dimensionais
    where os_id = v_os.id and tenant_id = v_tenant and status = 'concluida'
  ) then
    raise exception 'Conclua a Análise Dimensional e Diagnóstico antes de enviar para aprovação'
      using errcode = '22023';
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
    motivo_cancelamento = case when p_para = 'cancelada' then trim(p_observacao) else motivo_cancelamento end
  where id = v_os.id;

  insert into public.os_historico (tenant_id, os_id, de, para, observacao)
  values (v_tenant, v_os.id, v_os.status, p_para, nullif(trim(p_observacao), ''));
end;
$$;
