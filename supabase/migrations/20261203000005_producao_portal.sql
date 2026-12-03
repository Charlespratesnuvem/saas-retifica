-- =============================================================================
-- Fase 1d — Chão de fábrica e portal do cliente
-- os_etapas guarda cada passagem da OS por uma etapa, com operador e tempo.
-- As linhas são abertas e fechadas por gatilho sempre que etapa_atual muda,
-- então o tempo fica certo venha a mudança do Kanban ou de avancar_os().
-- portal_os() entrega ao link público só o que o cliente pode ver.
-- =============================================================================

create table public.os_etapas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  os_id uuid not null,
  etapa text not null check (etapa in (
    'desmontagem', 'lavagem_quimica', 'analise_dimensional', 'usinagem',
    'montagem', 'controle_qualidade', 'expedicao'
  )),
  operador_id uuid references auth.users (id),
  iniciada_em timestamptz not null default now(),
  finalizada_em timestamptz,
  duracao_min numeric(10, 1) generated always as (
    case when finalizada_em is null then null
         else round((extract(epoch from (finalizada_em - iniciada_em)) / 60)::numeric, 1) end
  ) stored,
  retrabalho boolean not null default false,
  observacao text,
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade,
  unique (tenant_id, id),
  constraint os_etapas_periodo check (finalizada_em is null or finalizada_em >= iniciada_em)
);

-- Uma etapa aberta por OS.
create unique index os_etapas_aberta_key on public.os_etapas (os_id) where finalizada_em is null;
create index os_etapas_relatorio_idx on public.os_etapas (tenant_id, finalizada_em);

create or replace function public.ordem_etapa(p_etapa text)
returns int
language sql
immutable
set search_path = ''
as $$
  select array_position(array[
    'desmontagem', 'lavagem_quimica', 'analise_dimensional', 'usinagem',
    'montagem', 'controle_qualidade', 'expedicao'
  ], p_etapa)
$$;

-- Fecha a etapa aberta e abre a nova quando etapa_atual muda; fecha tudo
-- quando a OS é entregue ou cancelada.
create or replace function public.os_registrar_etapa()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.etapa_atual is distinct from old.etapa_atual
     or (new.status in ('entregue', 'cancelada') and old.status not in ('entregue', 'cancelada')) then
    update public.os_etapas set finalizada_em = now()
    where os_id = new.id and finalizada_em is null;
  end if;

  if new.etapa_atual is distinct from old.etapa_atual
     and new.etapa_atual is not null
     and new.status not in ('entregue', 'cancelada') then
    insert into public.os_etapas (tenant_id, os_id, etapa, operador_id, retrabalho)
    values (
      new.tenant_id, new.id, new.etapa_atual, auth.uid(),
      old.etapa_atual is not null and public.ordem_etapa(new.etapa_atual) < public.ordem_etapa(old.etapa_atual)
    );
  end if;
  return new;
end;
$$;

create trigger ordens_servico_etapas after update of etapa_atual, status on public.ordens_servico
  for each row execute function public.os_registrar_etapa();

alter table public.os_etapas enable row level security;
create policy os_etapas_select on public.os_etapas for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
revoke insert, update, delete on public.os_etapas from authenticated;

-- -----------------------------------------------------------------------------
-- mover_etapa: o Kanban. Regras por situação da OS:
--   em_analise            desmontagem ↔ lavagem química ↔ Análise Dimensional
--   aprovada              ir para usinagem inicia a execução
--   em_execucao           usinagem ↔ montagem ↔ controle de qualidade;
--                         ir para expedição marca a OS como pronta
--   pronta                voltar da expedição reabre a execução (retrabalho)
-- -----------------------------------------------------------------------------
create or replace function public.mover_etapa(p_os_id uuid, p_etapa text, p_observacao text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_destino int := public.ordem_etapa(p_etapa);
  v_novo_status text;
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite mover a OS' using errcode = '42501';
  end if;
  if v_destino is null then
    raise exception 'Etapa inválida' using errcode = '22023';
  end if;

  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_os.etapa_atual = p_etapa then
    return;
  end if;

  v_novo_status := v_os.status;
  if v_os.status = 'em_analise' then
    if v_destino > 3 then
      raise exception 'Usinagem e montagem só depois da aprovação do orçamento' using errcode = '22023';
    end if;
  elsif v_os.status = 'aprovada' then
    if p_etapa <> 'usinagem' then
      raise exception 'Com a OS aprovada, o próximo passo é a usinagem' using errcode = '22023';
    end if;
    v_novo_status := 'em_execucao';
  elsif v_os.status = 'em_execucao' then
    if v_destino < 4 then
      raise exception 'A OS já passou da análise' using errcode = '22023';
    end if;
    if p_etapa = 'expedicao' then
      v_novo_status := 'pronta';
    end if;
  elsif v_os.status = 'pronta' then
    if v_destino < 4 then
      raise exception 'A OS já passou da análise' using errcode = '22023';
    end if;
    v_novo_status := 'em_execucao';
  else
    raise exception 'Uma OS % não está no chão de fábrica', v_os.status using errcode = '22023';
  end if;

  update public.ordens_servico set status = v_novo_status, etapa_atual = p_etapa where id = v_os.id;

  if v_novo_status <> v_os.status then
    insert into public.os_historico (tenant_id, os_id, de, para, observacao)
    values (v_tenant, v_os.id, v_os.status, v_novo_status, nullif(trim(p_observacao), ''));
  end if;
  if nullif(trim(p_observacao), '') is not null then
    update public.os_etapas set observacao = trim(p_observacao)
    where os_id = v_os.id and finalizada_em is null;
  end if;
end;
$$;

-- O técnico que pega a OS assume a etapa aberta.
create or replace function public.assumir_etapa(p_os_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite assumir etapas' using errcode = '42501';
  end if;
  update public.os_etapas set operador_id = auth.uid()
  where os_id = p_os_id and tenant_id = public.current_tenant_id() and finalizada_em is null;
  if not found then
    raise exception 'Esta OS não tem etapa em andamento' using errcode = 'P0002';
  end if;
end;
$$;

-- Tempos por operador e etapa no período (etapas encerradas).
create or replace function public.relatorio_tempos(p_inicio date, p_fim date)
returns table (
  operador_id uuid,
  operador text,
  etapa text,
  passagens bigint,
  retrabalhos bigint,
  total_min numeric,
  media_min numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    e.operador_id,
    coalesce(nullif(p.nome, ''), u.email, 'Sem operador') as operador,
    e.etapa,
    count(*) as passagens,
    count(*) filter (where e.retrabalho) as retrabalhos,
    round(sum(e.duracao_min), 1) as total_min,
    round(avg(e.duracao_min), 1) as media_min
  from public.os_etapas e
  left join public.profiles p on p.id = e.operador_id
  left join auth.users u on u.id = e.operador_id
  where e.tenant_id = public.current_tenant_id()
    and e.finalizada_em is not null
    and e.finalizada_em >= p_inicio::timestamptz
    and e.finalizada_em < (p_fim + 1)::timestamptz
  group by e.operador_id, p.nome, u.email, e.etapa
  order by operador, public.ordem_etapa(e.etapa)
$$;

-- Nomes da equipe da empresa ativa (para mostrar operadores a qualquer papel).
create or replace function public.nomes_equipe()
returns table (user_id uuid, nome text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, coalesce(nullif(p.nome, ''), split_part(u.email::text, '@', 1))
  from public.memberships m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.tenant_id = public.current_tenant_id()
$$;

-- -----------------------------------------------------------------------------
-- Portal do cliente (link público, sem login). Só dados de acompanhamento:
-- nada de valores, documentos do cliente ou fotos não liberadas.
-- -----------------------------------------------------------------------------
create or replace function public.portal_os(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'numero', o.numero,
    'status', o.status,
    'etapa_atual', o.etapa_atual,
    'data_entrada', o.data_entrada,
    'previsao_entrega', o.previsao_entrega,
    'data_entrega', o.data_entrega,
    'empresa', jsonb_build_object('nome', t.nome_fantasia, 'telefone', t.telefone, 'email', t.email),
    'cliente', split_part(c.nome, ' ', 1),
    'motor', coalesce(mm.fabricante || ' ' || mm.modelo, m.descricao, 'Motor'),
    'etapas', coalesce((
      select jsonb_agg(jsonb_build_object('etapa', e.etapa, 'iniciada_em', e.iniciada_em, 'finalizada_em', e.finalizada_em)
                       order by e.iniciada_em)
      from public.os_etapas e where e.os_id = o.id
    ), '[]'::jsonb),
    'historico', coalesce((
      select jsonb_agg(jsonb_build_object('para', h.para, 'em', h.created_at) order by h.created_at)
      from public.os_historico h where h.os_id = o.id
    ), '[]'::jsonb),
    'fotos', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'etapa', f.etapa, 'legenda', f.legenda, 'path', f.storage_path)
                       order by f.created_at)
      from public.os_fotos f where f.os_id = o.id and f.visivel_portal
    ), '[]'::jsonb)
  )
  from public.ordens_servico o
  join public.tenants t on t.id = o.tenant_id
  join public.clientes c on c.id = o.cliente_id
  join public.motores m on m.id = o.motor_id
  left join public.modelos_motor mm on mm.id = m.modelo_motor_id
  where p_token ~ '^[0-9a-f]{48}$'
    and o.public_token = p_token
    and o.status <> 'cancelada'
$$;

revoke execute on function public.os_registrar_etapa() from authenticated;
grant execute on function public.ordem_etapa(text) to authenticated;
grant execute on function public.mover_etapa(uuid, text, text) to authenticated;
grant execute on function public.assumir_etapa(uuid) to authenticated;
grant execute on function public.relatorio_tempos(date, date) to authenticated;
grant execute on function public.nomes_equipe() to authenticated;
grant execute on function public.portal_os(text) to anon, authenticated;

-- OS que já estão no chão de fábrica ganham a etapa aberta.
insert into public.os_etapas (tenant_id, os_id, etapa)
select o.tenant_id, o.id, o.etapa_atual
from public.ordens_servico o
where o.etapa_atual is not null and o.status not in ('entregue', 'cancelada')
  and not exists (select 1 from public.os_etapas e where e.os_id = o.id and e.finalizada_em is null);
