-- =============================================================================
-- Fase 1a — Clientes e motores
-- Tabelas: clientes, cliente_contatos, modelos_motor, motores
-- Todas com tenant_id, RLS e chaves estrangeiras compostas (tenant_id, id), o
-- que impede ligar um registro a outro de empresa diferente mesmo por engano.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Validação de CPF/CNPJ no banco (defesa em profundidade; a tela valida antes)
-- -----------------------------------------------------------------------------
create or replace function public.documento_valido(p_doc text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := p_doc;
  n int;
  soma int;
  resto int;
  d1 int;
  d2 int;
  pesos1 int[] := array[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  pesos2 int[] := array[6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
begin
  if v is null or v !~ '^[0-9]+$' then
    return false;
  end if;
  n := length(v);

  if n = 11 then
    if v ~ '^(.)\1{10}$' then return false; end if;
    soma := 0;
    for i in 1..9 loop soma := soma + substr(v, i, 1)::int * (11 - i); end loop;
    resto := (soma * 10) % 11; d1 := case when resto = 10 then 0 else resto end;
    soma := 0;
    for i in 1..10 loop soma := soma + substr(v, i, 1)::int * (12 - i); end loop;
    resto := (soma * 10) % 11; d2 := case when resto = 10 then 0 else resto end;
    return d1 = substr(v, 10, 1)::int and d2 = substr(v, 11, 1)::int;
  elsif n = 14 then
    if v ~ '^(.)\1{13}$' then return false; end if;
    soma := 0;
    for i in 1..12 loop soma := soma + substr(v, i, 1)::int * pesos1[i]; end loop;
    resto := soma % 11; d1 := case when resto < 2 then 0 else 11 - resto end;
    soma := 0;
    for i in 1..13 loop soma := soma + substr(v, i, 1)::int * pesos2[i]; end loop;
    resto := soma % 11; d2 := case when resto < 2 then 0 else 11 - resto end;
    return d1 = substr(v, 13, 1)::int and d2 = substr(v, 14, 1)::int;
  end if;
  return false;
end;
$$;

grant execute on function public.documento_valido(text) to authenticated;

-- Texto normalizado para busca: minúsculas e sem acento ("João" acha "joao").
-- unaccent não é imutável por padrão; fixar o dicionário torna o resultado
-- estável e permite usar em coluna gerada.
create or replace function public.texto_busca(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, '')))
$$;

-- -----------------------------------------------------------------------------
-- clientes
-- -----------------------------------------------------------------------------
create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  tipo text not null check (tipo in ('pf', 'oficina_parceira', 'frotista_pj')),
  nome text not null check (length(trim(nome)) between 2 and 160),
  razao_social text,
  cpf_cnpj text not null check (public.documento_valido(cpf_cnpj)),
  ie text,
  email text,
  telefone text,
  whatsapp text,
  cep text check (cep is null or cep ~ '^[0-9]{8}$'),
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  cidade text,
  uf char(2),
  codigo_ibge text check (codigo_ibge is null or codigo_ibge ~ '^[0-9]{7}$'),
  observacoes text,
  ativo boolean not null default true,
  busca text generated always as (public.texto_busca(nome || ' ' || coalesce(razao_social, ''))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  -- PF usa CPF; oficina parceira e frotista usam CNPJ.
  constraint clientes_documento_por_tipo check (
    (tipo = 'pf' and length(cpf_cnpj) = 11) or (tipo <> 'pf' and length(cpf_cnpj) = 14)
  ),
  unique (tenant_id, cpf_cnpj),
  unique (tenant_id, id)
);

create index clientes_tenant_nome_idx on public.clientes (tenant_id, nome);

create trigger clientes_updated_at before update on public.clientes
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- cliente_contatos (pessoas de contato em oficinas e frotistas)
-- -----------------------------------------------------------------------------
create table public.cliente_contatos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  cliente_id uuid not null,
  nome text not null check (length(trim(nome)) between 2 and 120),
  cargo text,
  telefone text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, cliente_id) references public.clientes (tenant_id, id) on delete cascade,
  unique (tenant_id, id)
);

create index cliente_contatos_cliente_idx on public.cliente_contatos (tenant_id, cliente_id);

create trigger cliente_contatos_updated_at before update on public.cliente_contatos
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- modelos_motor (catálogo da empresa; tolerâncias entram na Fase 1b)
-- -----------------------------------------------------------------------------
create table public.modelos_motor (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  fabricante text not null check (length(trim(fabricante)) between 1 and 80),
  modelo text not null check (length(trim(modelo)) between 1 and 120),
  cilindros smallint check (cilindros between 1 and 16),
  combustivel text check (combustivel in ('gasolina', 'etanol', 'flex', 'diesel', 'gnv', 'outro')),
  cilindrada_cc integer check (cilindrada_cc between 50 and 30000),
  observacoes text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create unique index modelos_motor_nome_key
  on public.modelos_motor (tenant_id, lower(fabricante), lower(modelo));

create trigger modelos_motor_updated_at before update on public.modelos_motor
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- motores (o motor físico do cliente; OS e garantias se ligam aqui)
-- -----------------------------------------------------------------------------
create table public.motores (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  cliente_id uuid not null,
  modelo_motor_id uuid,
  descricao text,
  numero_serie text,
  numero_motor text,
  aplicacao text,
  placa text check (placa is null or placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  km_atual integer check (km_atual is null or km_atual >= 0),
  observacoes text,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  foreign key (tenant_id, cliente_id) references public.clientes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, modelo_motor_id) references public.modelos_motor (tenant_id, id) on delete restrict,
  -- Sem modelo do catálogo, ao menos uma descrição livre.
  constraint motores_identificacao check (
    modelo_motor_id is not null or length(trim(coalesce(descricao, ''))) > 0
  ),
  unique (tenant_id, id)
);

create index motores_cliente_idx on public.motores (tenant_id, cliente_id);

create trigger motores_updated_at before update on public.motores
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Auditoria
-- -----------------------------------------------------------------------------
create trigger clientes_audit after insert or update or delete on public.clientes
  for each row execute function public.audit_trigger();
create trigger motores_audit after insert or update or delete on public.motores
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS
-- Leitura: qualquer membro ativo da empresa (inclusive técnico e contador).
-- Escrita de clientes e motores: dono, administrador e atendente.
-- Catálogo de modelos: dono, administrador e técnico.
-- Exclusão de clientes, motores e modelos não existe: desativa-se (ativo=false),
-- para não perder histórico de OS e garantia.
-- -----------------------------------------------------------------------------
alter table public.clientes enable row level security;
alter table public.cliente_contatos enable row level security;
alter table public.modelos_motor enable row level security;
alter table public.motores enable row level security;

create policy clientes_select on public.clientes for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy clientes_insert on public.clientes for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  );
create policy clientes_update on public.clientes for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy cliente_contatos_select on public.cliente_contatos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy cliente_contatos_insert on public.cliente_contatos for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  );
create policy cliente_contatos_update on public.cliente_contatos for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  )
  with check (tenant_id = (select public.current_tenant_id()));
create policy cliente_contatos_delete on public.cliente_contatos for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  );

create policy modelos_motor_select on public.modelos_motor for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy modelos_motor_insert on public.modelos_motor for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
  );
create policy modelos_motor_update on public.modelos_motor for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'tecnico']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy motores_select on public.motores for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy motores_insert on public.motores for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  );
create policy motores_update on public.motores for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

-- Privilégios por coluna: tenant_id, created_by e datas não são editáveis.
revoke insert, update, delete on public.clientes, public.motores, public.modelos_motor from authenticated;
grant insert (
  tipo, nome, razao_social, cpf_cnpj, ie, email, telefone, whatsapp, cep, logradouro, numero,
  complemento, bairro, cidade, uf, codigo_ibge, observacoes
) on public.clientes to authenticated;
grant update (
  tipo, nome, razao_social, cpf_cnpj, ie, email, telefone, whatsapp, cep, logradouro, numero,
  complemento, bairro, cidade, uf, codigo_ibge, observacoes, ativo
) on public.clientes to authenticated;

grant insert (
  cliente_id, modelo_motor_id, descricao, numero_serie, numero_motor, aplicacao, placa, km_atual, observacoes
) on public.motores to authenticated;
grant update (
  modelo_motor_id, descricao, numero_serie, numero_motor, aplicacao, placa, km_atual, observacoes, ativo
) on public.motores to authenticated;

grant insert (fabricante, modelo, cilindros, combustivel, cilindrada_cc, observacoes)
  on public.modelos_motor to authenticated;
grant update (fabricante, modelo, cilindros, combustivel, cilindrada_cc, observacoes, ativo)
  on public.modelos_motor to authenticated;

revoke insert, update on public.cliente_contatos from authenticated;
grant insert (cliente_id, nome, cargo, telefone, email) on public.cliente_contatos to authenticated;
grant update (nome, cargo, telefone, email) on public.cliente_contatos to authenticated;

-- -----------------------------------------------------------------------------
-- Pacote padrão de modelos de motor, copiado para cada nova empresa.
-- Só dados de identificação; a empresa ajusta e completa depois.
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
end;
$$;

revoke execute on function public.semear_padroes_empresa(uuid) from authenticated;

-- Empresas que já existem recebem o pacote agora.
do $$
begin
  perform public.semear_padroes_empresa(id) from public.tenants;
end;
$$;

-- criar_empresa passa a semear o pacote padrão.
create or replace function public.criar_empresa(
  p_nome_fantasia text,
  p_razao_social text default null,
  p_cnpj text default null,
  p_telefone text default null,
  p_email text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_tenant uuid;
  v_base text;
  v_slug text;
begin
  if v_user is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;

  v_base := trim(both '-' from regexp_replace(
    lower(extensions.unaccent(coalesce(p_nome_fantasia, ''))), '[^a-z0-9]+', '-', 'g'));
  if length(v_base) < 3 then
    v_base := 'empresa';
  end if;
  v_slug := left(v_base, 60) || '-' || substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6);

  insert into public.tenants (nome_fantasia, razao_social, cnpj, slug, telefone, email)
  values (
    trim(p_nome_fantasia),
    nullif(trim(p_razao_social), ''),
    nullif(regexp_replace(coalesce(p_cnpj, ''), '[^0-9]', '', 'g'), ''),
    v_slug,
    nullif(trim(p_telefone), ''),
    nullif(lower(trim(p_email)), '')
  )
  returning id into v_tenant;

  insert into public.memberships (tenant_id, user_id, role, created_by)
  values (v_tenant, v_user, 'owner', v_user);

  update public.profiles set active_tenant_id = v_tenant where id = v_user;

  perform public.semear_padroes_empresa(v_tenant);

  return v_tenant;
end;
$$;
