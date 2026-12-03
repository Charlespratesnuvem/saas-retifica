-- =============================================================================
-- Fase 1b — Ordem de Serviço e recepção
-- Tabelas: checklist_modelos, ordens_servico, os_checklist_itens, os_fotos,
-- os_historico. Bucket privado os-fotos.
-- A situação da OS só muda pela função avancar_os(), que aplica as regras
-- (fotos mínimas, conferência da recepção, papéis) e grava o histórico.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- checklist_modelos: o que conferir na recepção e quantas fotos exigir
-- -----------------------------------------------------------------------------
create table public.checklist_modelos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  nome text not null check (length(trim(nome)) between 2 and 80),
  itens text[] not null check (cardinality(itens) between 1 and 100),
  fotos_minimas smallint not null default 4 check (fotos_minimas between 0 and 30),
  padrao boolean not null default false,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

-- Uma empresa tem no máximo um modelo padrão.
create unique index checklist_modelos_padrao_key on public.checklist_modelos (tenant_id) where padrao;

create trigger checklist_modelos_updated_at before update on public.checklist_modelos
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- ordens_servico
-- -----------------------------------------------------------------------------
create table public.ordens_servico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  numero bigint not null,
  tipo text not null default 'normal' check (tipo in ('normal', 'garantia')),
  os_origem_id uuid,
  cliente_id uuid not null,
  motor_id uuid not null,
  status text not null default 'recebida' check (status in (
    'recebida', 'em_analise', 'aguardando_aprovacao', 'aprovada',
    'em_execucao', 'pronta', 'entregue', 'cancelada'
  )),
  etapa_atual text check (etapa_atual in (
    'desmontagem', 'lavagem_quimica', 'analise_dimensional', 'usinagem',
    'montagem', 'controle_qualidade', 'expedicao'
  )),
  relato_cliente text,
  km_motor integer check (km_motor is null or km_motor >= 0),
  fotos_minimas smallint not null default 4,
  data_entrada timestamptz not null default now(),
  previsao_entrega date,
  data_entrega timestamptz,
  motivo_cancelamento text,
  responsavel_id uuid references auth.users (id),
  public_token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  unique (tenant_id, numero),
  unique (tenant_id, id),
  foreign key (tenant_id, cliente_id) references public.clientes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, motor_id) references public.motores (tenant_id, id) on delete restrict,
  foreign key (tenant_id, os_origem_id) references public.ordens_servico (tenant_id, id) on delete restrict,
  constraint os_garantia_tem_origem check ((tipo = 'garantia') = (os_origem_id is not null)),
  constraint os_cancelada_tem_motivo check (status <> 'cancelada' or motivo_cancelamento is not null)
);

create index ordens_servico_status_idx on public.ordens_servico (tenant_id, status, data_entrada desc);
create index ordens_servico_cliente_idx on public.ordens_servico (tenant_id, cliente_id);
create index ordens_servico_motor_idx on public.ordens_servico (tenant_id, motor_id);

create trigger ordens_servico_updated_at before update on public.ordens_servico
  for each row execute function public.set_updated_at();

-- O motor precisa ser do mesmo cliente da OS.
create or replace function public.os_valida_motor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.motores m
    where m.id = new.motor_id and m.tenant_id = new.tenant_id and m.cliente_id = new.cliente_id
  ) then
    raise exception 'O motor não pertence a este cliente' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger ordens_servico_valida_motor before insert or update of cliente_id, motor_id
  on public.ordens_servico for each row execute function public.os_valida_motor();

-- -----------------------------------------------------------------------------
-- os_checklist_itens: conferência do que o cliente entregou junto com o motor.
-- Tudo aqui é do cliente; não entra em estoque nem em faturamento.
-- -----------------------------------------------------------------------------
create table public.os_checklist_itens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  os_id uuid not null,
  ordem smallint not null default 0,
  item text not null check (length(trim(item)) between 1 and 120),
  -- null = ainda não conferido; true = veio; false = não veio
  recebido boolean,
  estado text check (estado in ('bom', 'regular', 'ruim')),
  observacao text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade,
  unique (tenant_id, id),
  constraint os_checklist_estado_so_se_recebido check (estado is null or recebido)
);

create index os_checklist_itens_os_idx on public.os_checklist_itens (tenant_id, os_id, ordem);

create trigger os_checklist_itens_updated_at before update on public.os_checklist_itens
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- os_fotos: registro fotográfico (arquivo no bucket privado os-fotos)
-- -----------------------------------------------------------------------------
create table public.os_fotos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  os_id uuid not null,
  etapa text not null default 'recepcao' check (etapa in (
    'recepcao', 'desmontagem', 'lavagem_quimica', 'analise_dimensional', 'usinagem',
    'montagem', 'controle_qualidade', 'expedicao'
  )),
  storage_path text not null unique,
  legenda text check (legenda is null or length(legenda) <= 200),
  visivel_portal boolean not null default false,
  enviada_por uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade,
  unique (tenant_id, id),
  -- O arquivo fica sempre na pasta da própria empresa e da própria OS.
  constraint os_fotos_caminho check (
    storage_path like tenant_id::text || '/os/' || os_id::text || '/%'
  )
);

create index os_fotos_os_idx on public.os_fotos (tenant_id, os_id, created_at);

-- -----------------------------------------------------------------------------
-- os_historico: linha do tempo da OS (mudanças de situação)
-- -----------------------------------------------------------------------------
create table public.os_historico (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  os_id uuid not null,
  de text,
  para text not null,
  observacao text,
  user_id uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade
);

create index os_historico_os_idx on public.os_historico (tenant_id, os_id, created_at);

-- -----------------------------------------------------------------------------
-- Auditoria
-- -----------------------------------------------------------------------------
create trigger ordens_servico_audit after insert or update or delete on public.ordens_servico
  for each row execute function public.audit_trigger();
create trigger os_fotos_audit after insert or update or delete on public.os_fotos
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS
-- Leitura: todos os membros da empresa.
-- OS e recepção: dono, administrador, atendente e técnico (o técnico recebe
-- motores no balcão em muitas retíficas). Situação só por avancar_os().
-- -----------------------------------------------------------------------------
alter table public.checklist_modelos enable row level security;
alter table public.ordens_servico enable row level security;
alter table public.os_checklist_itens enable row level security;
alter table public.os_fotos enable row level security;
alter table public.os_historico enable row level security;

create policy checklist_modelos_select on public.checklist_modelos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy checklist_modelos_insert on public.checklist_modelos for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin']))
  );
create policy checklist_modelos_update on public.checklist_modelos for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy ordens_servico_select on public.ordens_servico for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy ordens_servico_update on public.ordens_servico for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
    and status not in ('entregue', 'cancelada')
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy os_checklist_itens_select on public.os_checklist_itens for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
-- Conferência só enquanto a OS está na recepção.
create policy os_checklist_itens_update on public.os_checklist_itens for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
    and exists (
      select 1 from public.ordens_servico o
      where o.id = os_checklist_itens.os_id and o.status = 'recebida'
    )
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy os_fotos_select on public.os_fotos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy os_fotos_insert on public.os_fotos for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
    and exists (
      select 1 from public.ordens_servico o
      where o.id = os_fotos.os_id and o.status not in ('entregue', 'cancelada')
    )
  );
create policy os_fotos_update on public.os_fotos for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
  )
  with check (tenant_id = (select public.current_tenant_id()));
-- Fotos da recepção são prova do estado do motor: não podem ser apagadas
-- depois que a recepção foi concluída.
create policy os_fotos_delete on public.os_fotos for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
    and exists (
      select 1 from public.ordens_servico o
      where o.id = os_fotos.os_id
        and (o.status = 'recebida' or os_fotos.etapa <> 'recepcao')
        and o.status not in ('entregue', 'cancelada')
    )
  );

create policy os_historico_select on public.os_historico for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));

revoke insert, update, delete on public.checklist_modelos from authenticated;
grant insert (nome, itens, fotos_minimas) on public.checklist_modelos to authenticated;
grant update (nome, itens, fotos_minimas, ativo) on public.checklist_modelos to authenticated;

revoke insert, update, delete on public.ordens_servico from authenticated;
grant update (relato_cliente, km_motor, previsao_entrega, responsavel_id) on public.ordens_servico to authenticated;

revoke insert, update, delete on public.os_checklist_itens from authenticated;
grant update (recebido, estado, observacao) on public.os_checklist_itens to authenticated;

revoke insert, update, delete on public.os_fotos from authenticated;
grant insert (os_id, etapa, storage_path, legenda, visivel_portal) on public.os_fotos to authenticated;
grant update (legenda, visivel_portal) on public.os_fotos to authenticated;
grant delete on public.os_fotos to authenticated;

revoke insert, update, delete on public.os_historico from authenticated;

-- -----------------------------------------------------------------------------
-- Bucket privado os-fotos. Caminho: {tenant_id}/os/{os_id}/{arquivo}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('os-fotos', 'os-fotos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy os_fotos_storage_select on storage.objects for select to authenticated
  using (
    bucket_id = 'os-fotos'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
  );
create policy os_fotos_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'os-fotos'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and (storage.foldername(name))[2] = 'os'
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
  );
create policy os_fotos_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'os-fotos'
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and (select public.has_role(array['owner', 'admin', 'atendente', 'tecnico']))
  );

-- -----------------------------------------------------------------------------
-- Funções
-- -----------------------------------------------------------------------------

-- Abre a OS na recepção, numera e copia o checklist do modelo escolhido
-- (ou do padrão da empresa).
create or replace function public.criar_os(
  p_cliente_id uuid,
  p_motor_id uuid,
  p_relato text default null,
  p_km integer default null,
  p_previsao date default null,
  p_checklist_modelo_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_modelo public.checklist_modelos%rowtype;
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
  if not exists (
    select 1 from public.clientes c where c.id = p_cliente_id and c.tenant_id = v_tenant and c.ativo
  ) then
    raise exception 'Cliente não encontrado ou inativo' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.motores m
    where m.id = p_motor_id and m.tenant_id = v_tenant and m.cliente_id = p_cliente_id and m.ativo
  ) then
    raise exception 'Motor não encontrado para este cliente' using errcode = 'P0002';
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
    v_tenant, public.next_number('os'), p_cliente_id, p_motor_id, nullif(trim(p_relato), ''),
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

  return v_os;
end;
$$;

-- Muda a situação da OS seguindo o fluxo:
-- recebida → em_analise → aguardando_aprovacao → aprovada → em_execucao → pronta → entregue
-- e cancelada até a aprovação.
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

  -- Papéis: aprovação, cancelamento e entrega são do balcão; o resto, também do técnico.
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

  if p_para = 'cancelada' and length(trim(coalesce(p_observacao, ''))) < 3 then
    raise exception 'Informe o motivo do cancelamento' using errcode = '22023';
  end if;

  update public.ordens_servico set
    status = p_para,
    etapa_atual = case
      when p_para = 'em_execucao' then 'desmontagem'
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

revoke execute on function public.os_valida_motor() from authenticated;
grant execute on function public.criar_os(uuid, uuid, text, integer, date, uuid) to authenticated;
grant execute on function public.avancar_os(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Checklist padrão de recepção, semeado em cada empresa
-- -----------------------------------------------------------------------------
create or replace function public.semear_padroes_empresa(p_tenant uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.modelos_motor (tenant_id, fabricante, modelo, cilindros, combustivel, cilindrada_cc)
  values
    (p_tenant, 'Fiat', 'Fire 1.0 8V', 4, 'flex', 999),
    (p_tenant, 'Volkswagen', 'EA111 1.6 8V', 4, 'flex', 1598),
    (p_tenant, 'Chevrolet', 'Família I 1.4 8V', 4, 'flex', null),
    (p_tenant, 'Ford', 'Zetec Rocam 1.6 8V', 4, 'flex', null),
    (p_tenant, 'MWM', '4.10', 4, 'diesel', null),
    (p_tenant, 'MWM', '6.10', 6, 'diesel', null),
    (p_tenant, 'Mercedes-Benz', 'OM 366', 6, 'diesel', 5958),
    (p_tenant, 'Cummins', '6BT 5.9', 6, 'diesel', 5883)
  on conflict do nothing;

  if not exists (select 1 from public.checklist_modelos where tenant_id = p_tenant) then
    insert into public.checklist_modelos (tenant_id, nome, itens, fotos_minimas, padrao)
    values (
      p_tenant,
      'Motor completo',
      array[
        'Bloco', 'Cabeçote', 'Virabrequim', 'Bielas', 'Pistões', 'Comando de válvulas',
        'Cárter', 'Tampa de válvulas', 'Volante', 'Bomba de óleo', 'Bomba d''água',
        'Coletor de admissão', 'Coletor de escape', 'Polias', 'Alternador', 'Motor de partida',
        'Bicos injetores', 'Bomba injetora', 'Turbina', 'Sensores e chicote'
      ],
      4,
      true
    );
  end if;
end;
$$;

do $$
begin
  perform public.semear_padroes_empresa(id) from public.tenants;
end;
$$;
