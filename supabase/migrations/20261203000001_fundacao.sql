-- =============================================================================
-- Fase 0 — Fundação multi-tenant
-- Tabelas: tenants, profiles, memberships, convites, tenant_counters, audit_log
-- Regra: toda tabela de negócio tem tenant_id e RLS ativo. O tenant ativo do
-- usuário é lido de profiles.active_tenant_id e só vale se houver vínculo ativo.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists unaccent with schema extensions;

-- Defesa em profundidade: o papel anônimo não acessa nada no schema public.
-- Páginas públicas (/p/...) resolvem tokens no servidor.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon, public;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon, public;

-- -----------------------------------------------------------------------------
-- Utilitários
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- tenants
-- -----------------------------------------------------------------------------
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  nome_fantasia text not null check (length(trim(nome_fantasia)) between 2 and 120),
  razao_social text,
  cnpj text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  telefone text,
  email text,
  cep text,
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  cidade text,
  uf char(2),
  codigo_ibge text,
  logo_path text,
  plano text not null default 'trial',
  status text not null default 'trial'
    check (status in ('trial', 'ativo', 'suspenso', 'cancelado')),
  trial_ate date default (current_date + 14),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index tenants_cnpj_key on public.tenants (cnpj) where cnpj is not null;

create trigger tenants_updated_at before update on public.tenants
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- profiles (dado da pessoa, não da empresa)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text not null default '',
  telefone text,
  avatar_path text,
  active_tenant_id uuid references public.tenants (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- memberships (vínculo usuário x empresa, com papel)
-- -----------------------------------------------------------------------------
create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null
    check (role in ('owner', 'admin', 'atendente', 'tecnico', 'financeiro', 'contador')),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  unique (tenant_id, user_id),
  unique (tenant_id, id)
);

create index memberships_user_idx on public.memberships (user_id) where ativo;

create trigger memberships_updated_at before update on public.memberships
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Funções de contexto usadas pelas políticas de RLS.
-- SECURITY DEFINER para ler memberships/profiles sem recursão de RLS.
-- Nas políticas, chamar sempre como (select public.current_tenant_id()) para
-- que o Postgres avalie uma única vez por comando.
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
    on m.tenant_id = p.active_tenant_id
   and m.user_id = p.id
   and m.ativo
  join public.tenants t
    on t.id = m.tenant_id
   and t.status <> 'cancelado'
  where p.id = auth.uid()
$$;

create or replace function public.current_role_in_tenant()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.memberships m
  where m.user_id = auth.uid()
    and m.tenant_id = public.current_tenant_id()
    and m.ativo
$$;

create or replace function public.has_role(roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_role_in_tenant() = any (roles), false)
$$;

grant execute on function public.current_tenant_id() to authenticated;
grant execute on function public.current_role_in_tenant() to authenticated;
grant execute on function public.has_role(text[]) to authenticated;

-- -----------------------------------------------------------------------------
-- convites
-- -----------------------------------------------------------------------------
create table public.convites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  email text not null check (email = lower(trim(email)) and email like '%@%'),
  role text not null
    check (role in ('admin', 'atendente', 'tecnico', 'financeiro', 'contador')),
  token text not null unique,
  expira_em timestamptz not null default (now() + interval '7 days'),
  aceito_em timestamptz,
  aceito_por uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);

create index convites_tenant_idx on public.convites (tenant_id);

create trigger convites_updated_at before update on public.convites
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- tenant_counters (numeração sequencial por empresa: OS, orçamentos, notas)
-- -----------------------------------------------------------------------------
create table public.tenant_counters (
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  chave text not null,
  valor bigint not null default 0,
  primary key (tenant_id, chave)
);

create or replace function public.next_number(p_chave text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_valor bigint;
begin
  if v_tenant is null then
    raise exception 'Nenhuma empresa ativa' using errcode = '42501';
  end if;

  insert into public.tenant_counters as c (tenant_id, chave, valor)
  values (v_tenant, p_chave, 1)
  on conflict (tenant_id, chave) do update set valor = c.valor + 1
  returning c.valor into v_valor;

  return v_valor;
end;
$$;

grant execute on function public.next_number(text) to authenticated;

-- -----------------------------------------------------------------------------
-- audit_log
-- -----------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  user_id uuid,
  tabela text not null,
  registro_id uuid,
  acao text not null check (acao in ('INSERT', 'UPDATE', 'DELETE')),
  antes jsonb,
  depois jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_tenant_idx on public.audit_log (tenant_id, created_at desc);

create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_tenant uuid;
begin
  -- Na tabela tenants, o próprio id é o tenant.
  if tg_table_name = 'tenants' then
    v_tenant := (v_row ->> 'id')::uuid;
  else
    v_tenant := (v_row ->> 'tenant_id')::uuid;
  end if;

  insert into public.audit_log (tenant_id, user_id, tabela, registro_id, acao, antes, depois)
  values (
    v_tenant,
    auth.uid(),
    tg_table_name,
    (v_row ->> 'id')::uuid,
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

create trigger tenants_audit after insert or update or delete on public.tenants
  for each row execute function public.audit_trigger();
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function public.audit_trigger();
create trigger convites_audit after insert or update or delete on public.convites
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.tenants enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.convites enable row level security;
alter table public.tenant_counters enable row level security;
alter table public.audit_log enable row level security;

-- tenants: o usuário vê as empresas em que tem vínculo ativo (para o seletor);
-- só owner/admin editam a empresa ativa. Criação apenas via criar_empresa().
create policy tenants_select on public.tenants for select to authenticated
  using (
    exists (
      select 1 from public.memberships m
      where m.tenant_id = tenants.id and m.user_id = (select auth.uid()) and m.ativo
    )
  );

create policy tenants_update on public.tenants for update to authenticated
  using (id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])))
  with check (id = (select public.current_tenant_id()));

revoke insert, delete on public.tenants from authenticated;
revoke update on public.tenants from authenticated;
grant update (
  nome_fantasia, razao_social, cnpj, telefone, email, cep, logradouro, numero,
  complemento, bairro, cidade, uf, codigo_ibge, logo_path
) on public.tenants to authenticated;

-- profiles: cada um vê o seu e os perfis dos colegas da empresa ativa.
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.memberships m
      where m.user_id = profiles.id and m.tenant_id = (select public.current_tenant_id())
    )
  );

create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke insert, delete, update on public.profiles from authenticated;
grant update (nome, telefone, avatar_path) on public.profiles to authenticated;

-- memberships: leitura dos vínculos da empresa ativa e dos próprios vínculos.
-- Escrita só pelas funções alterar_papel / definir_membro_ativo / aceitar_convite.
create policy memberships_select on public.memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or tenant_id = (select public.current_tenant_id())
  );

revoke insert, update, delete on public.memberships from authenticated;

-- convites: owner/admin da empresa ativa veem e revogam. Criação via criar_convite().
create policy convites_select on public.convites for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin']))
  );

create policy convites_delete on public.convites for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin']))
    and aceito_em is null
  );

revoke insert, update on public.convites from authenticated;

-- tenant_counters: sem acesso direto; só via next_number().
revoke all on public.tenant_counters from authenticated;

-- audit_log: owner/admin leem a auditoria da empresa ativa; ninguém escreve direto.
create policy audit_log_select on public.audit_log for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin']))
  );

revoke insert, update, delete on public.audit_log from authenticated;

-- -----------------------------------------------------------------------------
-- Perfil criado automaticamente no cadastro
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, nome)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nome', ''));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Operações (RPC). Todas validam o usuário e o papel dentro da função.
-- -----------------------------------------------------------------------------

-- Cria a empresa, o vínculo de dono e ativa a empresa para o usuário.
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

  -- Ponto de extensão: na Fase 1, copiar aqui o pacote padrão de modelos de
  -- motor, tolerâncias e checklist para o novo tenant.

  return v_tenant;
end;
$$;

-- Troca a empresa ativa do usuário.
create or replace function public.trocar_empresa(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.memberships m
    join public.tenants t on t.id = m.tenant_id and t.status <> 'cancelado'
    where m.tenant_id = p_tenant_id and m.user_id = auth.uid() and m.ativo
  ) then
    raise exception 'Você não tem acesso a esta empresa' using errcode = '42501';
  end if;

  update public.profiles set active_tenant_id = p_tenant_id where id = auth.uid();
end;
$$;

-- Cria um convite e devolve o token (enviado por e-mail pelo app).
create or replace function public.criar_convite(p_email text, p_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_email text := lower(trim(p_email));
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if v_tenant is null or not public.has_role(array['owner', 'admin']) then
    raise exception 'Apenas dono ou administrador podem convidar usuários' using errcode = '42501';
  end if;

  if p_role not in ('admin', 'atendente', 'tecnico', 'financeiro', 'contador') then
    raise exception 'Papel inválido' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.memberships m
    join auth.users u on u.id = m.user_id
    where m.tenant_id = v_tenant and lower(u.email) = v_email and m.ativo
  ) then
    raise exception 'Este e-mail já faz parte da empresa' using errcode = '23505';
  end if;

  -- Um convite pendente por e-mail: o novo substitui o anterior.
  delete from public.convites
  where tenant_id = v_tenant and email = v_email and aceito_em is null;

  insert into public.convites (tenant_id, email, role, token, created_by)
  values (v_tenant, v_email, p_role, v_token, auth.uid());

  return v_token;
end;
$$;

-- Dados mínimos de um convite para a página pública /convite/[token].
create or replace function public.obter_convite(p_token text)
returns table (empresa text, email text, role text, expirado boolean, aceito boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.nome_fantasia, c.email, c.role, c.expira_em < now(), c.aceito_em is not null
  from public.convites c
  join public.tenants t on t.id = c.tenant_id
  where c.token = p_token
$$;

-- Aceita o convite com o usuário logado (o e-mail precisa ser o convidado).
create or replace function public.aceitar_convite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_convite public.convites%rowtype;
begin
  if v_user is null then
    raise exception 'Usuário não autenticado' using errcode = '42501';
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = v_user;

  select * into v_convite from public.convites c where c.token = p_token for update;

  if not found then
    raise exception 'Convite não encontrado' using errcode = 'P0002';
  end if;
  if v_convite.aceito_em is not null then
    raise exception 'Este convite já foi usado' using errcode = '22023';
  end if;
  if v_convite.expira_em < now() then
    raise exception 'Este convite expirou' using errcode = '22023';
  end if;
  if v_convite.email <> v_email then
    raise exception 'Este convite foi enviado para outro e-mail' using errcode = '42501';
  end if;

  insert into public.memberships (tenant_id, user_id, role, created_by)
  values (v_convite.tenant_id, v_user, v_convite.role, v_convite.created_by)
  on conflict (tenant_id, user_id)
  do update set role = excluded.role, ativo = true;

  update public.convites
  set aceito_em = now(), aceito_por = v_user
  where id = v_convite.id;

  update public.profiles set active_tenant_id = v_convite.tenant_id where id = v_user;

  return v_convite.tenant_id;
end;
$$;

-- Garante que a empresa continue com pelo menos um dono ativo.
create or replace function public.assert_ha_outro_owner(p_tenant uuid, p_membership uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant and m.role = 'owner' and m.ativo and m.id <> p_membership
  ) then
    raise exception 'A empresa precisa de pelo menos um dono ativo' using errcode = '22023';
  end if;
end;
$$;

-- Altera o papel de um membro da empresa ativa.
create or replace function public.alterar_papel(p_membership_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_caller_role text := public.current_role_in_tenant();
  v_alvo public.memberships%rowtype;
begin
  if v_tenant is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Apenas dono ou administrador podem alterar papéis' using errcode = '42501';
  end if;

  if p_role not in ('owner', 'admin', 'atendente', 'tecnico', 'financeiro', 'contador') then
    raise exception 'Papel inválido' using errcode = '22023';
  end if;

  select * into v_alvo from public.memberships m
  where m.id = p_membership_id and m.tenant_id = v_tenant
  for update;

  if not found then
    raise exception 'Usuário não encontrado nesta empresa' using errcode = 'P0002';
  end if;

  if v_caller_role <> 'owner' and (v_alvo.role = 'owner' or p_role = 'owner') then
    raise exception 'Só o dono pode mexer no papel de dono' using errcode = '42501';
  end if;

  if v_alvo.role = 'owner' and p_role <> 'owner' then
    perform public.assert_ha_outro_owner(v_tenant, v_alvo.id);
  end if;

  update public.memberships set role = p_role where id = v_alvo.id;
end;
$$;

-- Desativa ou reativa um membro da empresa ativa.
create or replace function public.definir_membro_ativo(p_membership_id uuid, p_ativo boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_caller_role text := public.current_role_in_tenant();
  v_alvo public.memberships%rowtype;
begin
  if v_tenant is null or v_caller_role not in ('owner', 'admin') then
    raise exception 'Apenas dono ou administrador podem desativar usuários' using errcode = '42501';
  end if;

  select * into v_alvo from public.memberships m
  where m.id = p_membership_id and m.tenant_id = v_tenant
  for update;

  if not found then
    raise exception 'Usuário não encontrado nesta empresa' using errcode = 'P0002';
  end if;

  if v_alvo.role = 'owner' and v_caller_role <> 'owner' then
    raise exception 'Só o dono pode desativar outro dono' using errcode = '42501';
  end if;

  if not p_ativo and v_alvo.role = 'owner' then
    perform public.assert_ha_outro_owner(v_tenant, v_alvo.id);
  end if;

  update public.memberships set ativo = p_ativo where id = v_alvo.id;
end;
$$;

-- Lista os membros da empresa ativa com e-mail (auth.users não é exposto).
create or replace function public.listar_membros()
returns table (
  membership_id uuid,
  user_id uuid,
  nome text,
  email text,
  role text,
  ativo boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.user_id, p.nome, u.email::text, m.role, m.ativo, m.created_at
  from public.memberships m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.tenant_id = public.current_tenant_id()
    and public.has_role(array['owner', 'admin'])
  order by m.ativo desc, p.nome
$$;

revoke execute on function public.assert_ha_outro_owner(uuid, uuid) from authenticated;
revoke execute on function public.audit_trigger() from authenticated;
revoke execute on function public.handle_new_user() from authenticated;

grant execute on function public.criar_empresa(text, text, text, text, text) to authenticated;
grant execute on function public.trocar_empresa(uuid) to authenticated;
grant execute on function public.criar_convite(text, text) to authenticated;
grant execute on function public.obter_convite(text) to anon, authenticated;
grant execute on function public.aceitar_convite(text) to authenticated;
grant execute on function public.alterar_papel(uuid, text) to authenticated;
grant execute on function public.definir_membro_ativo(uuid, boolean) to authenticated;
grant execute on function public.listar_membros() to authenticated;
