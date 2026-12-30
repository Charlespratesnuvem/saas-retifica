-- =============================================================================
-- Quadro de produção (parte 1): colunas com os nomes da oficina, entrada curta
-- para serviço já autorizado, lista "ligar hoje", falta de peça, cobrança de
-- lavação e análise sem autorização e faturamento no fim do quadro.
-- A coluna do quadro é calculada (src/lib/quadro.ts), não gravada.
-- Ver docs/modulo-quadro-producao.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Colunas da OS
-- -----------------------------------------------------------------------------
alter table public.ordens_servico
  add column entrada text not null default 'completa' check (entrada in ('completa', 'autorizada')),
  add column aguardando_pecas_desde timestamptz,
  add column aguardando_pecas_nota text check (length(aguardando_pecas_nota) between 3 and 300),
  add column faturada_em timestamptz,
  add column contato_proximo_em date,
  add column nao_autorizada_em timestamptz,
  add column nao_autorizada_motivo text check (length(nao_autorizada_motivo) <= 500),
  add column nao_autorizada_dispensa text check (length(nao_autorizada_dispensa) between 3 and 300),
  -- O orçamento que o cliente não quis. Os itens da OS passam a ser só os cobrados.
  add column orcamento_recusado jsonb,
  add column numero_externo text check (length(trim(numero_externo)) between 1 and 20),
  add column a_faturar boolean generated always as (
    tipo = 'normal' and coalesce((orcamento_snapshot ->> 'total')::numeric, 0) > 0 and faturada_em is null
  ) stored;

comment on column public.ordens_servico.numero_externo is
  'Número da mesma OS no sistema antigo da oficina (Master Key), enquanto os dois são usados.';

create unique index ordens_servico_numero_externo_key
  on public.ordens_servico (tenant_id, lower(numero_externo)) where numero_externo is not null;
create index ordens_servico_contato_idx
  on public.ordens_servico (tenant_id, contato_proximo_em) where status = 'aguardando_aprovacao';
create index ordens_servico_a_faturar_idx
  on public.ordens_servico (tenant_id) where status = 'entregue' and a_faturar;

grant update (numero_externo) on public.ordens_servico to authenticated;

-- -----------------------------------------------------------------------------
-- quadro_config e os_contatos
-- -----------------------------------------------------------------------------
create table public.quadro_config (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  usa_desmontagem boolean not null default false,
  usa_montagem boolean not null default false,
  usa_numero_externo boolean not null default true,
  -- Dias depois do envio em que o orçamento sem resposta entra em "ligar hoje".
  dias_contato smallint[] not null default '{1,3,7}' check (cardinality(dias_contato) between 1 and 6),
  dias_decisao smallint not null default 15 check (dias_decisao between 2 and 180),
  -- Cobrados mesmo quando o cliente não autoriza (lavação e análise).
  servicos_sem_autorizacao uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
create trigger quadro_config_updated_at before update on public.quadro_config
  for each row execute function public.set_updated_at();
create trigger quadro_config_audit after insert or update or delete on public.quadro_config
  for each row execute function public.audit_trigger();

create table public.os_contatos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  os_id uuid not null,
  resultado text not null check (resultado in ('nao_atendeu', 'vai_pensar', 'retornar_em', 'autorizou', 'recusou')),
  observacao text check (length(observacao) <= 500),
  retornar_em date,
  user_id uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade,
  constraint os_contatos_data check ((resultado = 'retornar_em') = (retornar_em is not null))
);
create index os_contatos_os_idx on public.os_contatos (tenant_id, os_id, created_at desc);

alter table public.quadro_config enable row level security;
alter table public.os_contatos enable row level security;
create policy quadro_config_select on public.quadro_config for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy os_contatos_select on public.os_contatos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
revoke insert, update, delete on public.quadro_config, public.os_contatos from authenticated;
revoke all on public.quadro_config, public.os_contatos from anon;

create or replace function public.semear_quadro(p_tenant uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.servicos (tenant_id, descricao, unidade)
  values (p_tenant, 'Análise Dimensional e Diagnóstico', 'un')
  on conflict do nothing;
  insert into public.quadro_config (tenant_id, servicos_sem_autorizacao)
  select p_tenant, coalesce(array_agg(s.id order by s.descricao desc), '{}')
  from public.servicos s
  where s.tenant_id = p_tenant
    and lower(s.descricao) in ('lavagem química', 'análise dimensional e diagnóstico')
  on conflict do nothing;
end;
$$;

create or replace function public.tenants_semear_quadro()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.semear_quadro(new.id);
  return null;
end;
$$;
-- Gatilhos rodam em ordem alfabética: este precisa vir depois de tenants_semear_vendas.
create trigger tenants_semear_z_quadro after insert on public.tenants
  for each row execute function public.tenants_semear_quadro();

create or replace function public.salvar_quadro_config(
  p_usa_desmontagem boolean, p_usa_montagem boolean, p_usa_numero_externo boolean,
  p_dias_contato smallint[], p_dias_decisao smallint, p_servicos uuid[]
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Só o dono ou o administrador mudam o quadro' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_dias_contato), 0) not between 1 and 6
     or exists (select 1 from unnest(p_dias_contato) d where d is null or d < 1)
     or p_dias_contato <> array(select distinct d from unnest(p_dias_contato) d order by d) then
    raise exception 'Informe os dias de ligação em ordem crescente, por exemplo 1, 3, 7' using errcode = '22023';
  end if;
  if p_dias_decisao is null or p_dias_decisao > 180 or p_dias_decisao <= p_dias_contato[cardinality(p_dias_contato)] then
    raise exception 'O prazo para decidir precisa ser maior que o último dia de ligação' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_servicos) s
    where not exists (select 1 from public.servicos x where x.id = s and x.tenant_id = v_tenant)
  ) then
    raise exception 'Serviço não encontrado' using errcode = 'P0002';
  end if;
  update public.quadro_config set
    usa_desmontagem = p_usa_desmontagem, usa_montagem = p_usa_montagem, usa_numero_externo = p_usa_numero_externo,
    dias_contato = p_dias_contato, dias_decisao = p_dias_decisao,
    servicos_sem_autorizacao = coalesce(p_servicos, '{}')
  where tenant_id = v_tenant;
end;
$$;

create or replace function public.primeira_etapa(p_tenant uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case when exists (select 1 from public.quadro_config where tenant_id = p_tenant and usa_desmontagem)
    then 'desmontagem' else 'lavagem_quimica' end
$$;

create or replace function public.proximo_dia_util(p_dia date)
returns date
language sql immutable set search_path = ''
as $$
  select p_dia + case extract(isodow from p_dia)::int when 6 then 2 when 7 then 1 else 0 end
$$;

-- Lavação e análise: vale o preço que está no orçamento; senão, o da tabela do perfil do cliente.
create or replace function public.cobranca_sem_autorizacao(p_os_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with base as (
    select s.id, s.descricao, u.ordem,
      coalesce(
        (select sum(i.valor_total) from public.os_itens i where i.os_id = o.id and i.servico_id = s.id),
        case c.tipo when 'oficina_parceira' then s.preco_oficina when 'frotista_pj' then s.preco_frotista end,
        s.preco
      ) as valor
    from public.ordens_servico o
    join public.clientes c on c.id = o.cliente_id
    join public.quadro_config q on q.tenant_id = o.tenant_id
    cross join unnest(q.servicos_sem_autorizacao) with ordinality as u (servico_id, ordem)
    join public.servicos s on s.id = u.servico_id and s.tenant_id = o.tenant_id
    where o.id = p_os_id and o.tipo = 'normal'
  )
  select jsonb_build_object(
    'itens', coalesce(jsonb_agg(jsonb_build_object('servico_id', id, 'descricao', descricao, 'valor', valor) order by ordem), '[]'::jsonb),
    'total', coalesce(sum(valor), 0)
  ) from base
$$;

-- Versão para a tela da OS, com a empresa conferida.
create or replace function public.sem_autorizacao_da_os(p_os_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select public.cobranca_sem_autorizacao(o.id) from public.ordens_servico o
  where o.id = p_os_id and o.tenant_id = public.current_tenant_id()
$$;

-- -----------------------------------------------------------------------------
-- Regras que valem venha a mudança de onde vier
-- -----------------------------------------------------------------------------
create or replace function public.quadro_os_preparar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.contato_proximo_em := case when new.status = 'aguardando_aprovacao' then
      public.proximo_dia_util(public.hoje_sp()
        + coalesce((select dias_contato[1] from public.quadro_config where tenant_id = new.tenant_id), 1::smallint)::int)
    end;
  end if;
  if old.aguardando_pecas_desde is not null and new.aguardando_pecas_desde is not null
     and (new.status, new.etapa_atual) is distinct from (old.status, old.etapa_atual)
     and new.status in ('em_execucao', 'pronta') then
    raise exception 'Esta OS está aguardando peças. Marque que a peça chegou antes de mover.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger ordens_servico_quadro before update on public.ordens_servico
  for each row execute function public.quadro_os_preparar();

create or replace function public.os_orcamento_editavel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.orcamento_desconto, new.orcamento_prazo_dias, new.orcamento_validade, new.orcamento_condicoes)
     is distinct from
     (old.orcamento_desconto, old.orcamento_prazo_dias, old.orcamento_validade, old.orcamento_condicoes)
     and old.status not in ('recebida', 'em_analise')
     and (new.nao_autorizada_em is null or old.nao_autorizada_em is not null) then
    raise exception 'O orçamento só pode ser alterado com a OS em análise. Volte a OS para análise para revisar.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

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
  -- Sem autorização a OS ainda passa por pronta e entregue, mas a venda se perdeu.
  v_etapa := case when new.nao_autorizada_em is not null then 'perdido'
    else public.etapa_lead_da_os(new.status, new.orcamento_recusado_em is not null) end;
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

-- -----------------------------------------------------------------------------
-- Situação e etapa (mesmas funções de antes, com as regras novas)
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
    when v_os.status = 'recebida' and p_para = 'aprovada' and v_os.entrada = 'autorizada' then true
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

  -- Serviço que o cliente já trouxe autorizado: sem análise, mas com foto e preço.
  if p_para = 'aprovada' and v_os.status = 'recebida' then
    if not exists (
      select 1 from public.os_fotos where os_id = v_os.id and tenant_id = v_tenant and etapa = 'recepcao'
    ) then
      raise exception 'Tire pelo menos 1 foto da peça antes de liberar para a produção' using errcode = '22023';
    end if;
    if not exists (select 1 from public.os_itens where os_id = v_os.id and tenant_id = v_tenant) then
      raise exception 'Inclua o serviço autorizado antes de liberar para a produção' using errcode = '22023';
    end if;
    if (public.orcamento_json(v_os.id) ->> 'total')::numeric < 0 then
      raise exception 'O desconto é maior que o valor do orçamento' using errcode = '22023';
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
      when p_para = 'em_analise' and v_os.status = 'recebida' then public.primeira_etapa(v_tenant)
      when p_para = 'aguardando_aprovacao' then 'analise_dimensional'
      when p_para = 'em_execucao' then 'usinagem'
      when p_para in ('pronta', 'entregue') then 'expedicao'
      else etapa_atual
    end,
    entrada = case when p_para = 'em_analise' then 'completa' else entrada end,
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
      when p_para = 'aprovada' and v_os.status = 'recebida' then orcamento_aprovacao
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

  if p_etapa in ('desmontagem', 'montagem') and not exists (
    select 1 from public.quadro_config c
    where c.tenant_id = v_tenant and case p_etapa when 'desmontagem' then c.usa_desmontagem else c.usa_montagem end
  ) then
    raise exception 'Esta etapa está desligada em Configurações, Quadro de produção' using errcode = '22023';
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
    if v_os.nao_autorizada_em is not null then
      raise exception 'O cliente não autorizou o serviço. Para executar agora, abra uma nova OS.' using errcode = '22023';
    end if;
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

-- -----------------------------------------------------------------------------
-- Entrada
-- -----------------------------------------------------------------------------

-- Abre a OS completa ou, no serviço já autorizado, com itens, preço e quem autorizou.
-- A autorizada fica na recepção até ter foto; avancar_os(..., 'aprovada') libera.
create or replace function public.abrir_os(
  p_cliente_id uuid, p_motor_id uuid, p_relato text default null, p_km integer default null,
  p_previsao date default null, p_numero_externo text default null, p_entrada text default 'completa',
  p_itens jsonb default null, p_autorizado_por text default null, p_canal text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_externo text := nullif(trim(p_numero_externo), '');
  v_os uuid;
  v_item record;
begin
  if p_entrada = 'autorizada' then
    if not public.has_role(array['owner', 'admin', 'atendente']) then
      raise exception 'Só o balcão abre OS com serviço já autorizado' using errcode = '42501';
    end if;
    if length(trim(coalesce(p_autorizado_por, ''))) < 3 then
      raise exception 'Informe quem autorizou o serviço' using errcode = '22023';
    end if;
    if p_canal is null or p_canal not in ('balcao', 'telefone', 'whatsapp') then
      raise exception 'Informe como o cliente autorizou' using errcode = '22023';
    end if;
    if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
      raise exception 'Inclua o serviço autorizado' using errcode = '22023';
    end if;
  elsif p_entrada is distinct from 'completa' then
    raise exception 'Tipo de entrada inválido' using errcode = '22023';
  end if;
  if v_externo is not null and exists (
    select 1 from public.ordens_servico where tenant_id = v_tenant and lower(numero_externo) = lower(v_externo)
  ) then
    raise exception 'Já existe uma OS com o número % do Master Key', v_externo using errcode = '22023';
  end if;

  v_os := public.criar_os(p_cliente_id, p_motor_id, p_relato, p_km, p_previsao);
  update public.ordens_servico set numero_externo = v_externo where id = v_os and v_externo is not null;

  if p_entrada = 'autorizada' then
    delete from public.os_checklist_itens where os_id = v_os and tenant_id = v_tenant;
    for v_item in
      select x.*, n from jsonb_array_elements(p_itens) with ordinality as e (j, n),
        jsonb_to_record(e.j) as x (servico_id uuid, descricao text, quantidade numeric, valor_unitario numeric)
    loop
      insert into public.os_itens (tenant_id, os_id, ordem, tipo, servico_id, descricao, quantidade, valor_unitario)
      values (v_tenant, v_os, v_item.n, 'servico', v_item.servico_id, trim(v_item.descricao),
        coalesce(v_item.quantidade, 1), coalesce(v_item.valor_unitario, 0));
    end loop;
    update public.ordens_servico set
      entrada = 'autorizada', fotos_minimas = 1,
      orcamento_aprovacao = jsonb_build_object(
        'canal', p_canal, 'nome', left(trim(p_autorizado_por), 120), 'user_id', auth.uid(), 'na_entrada', true)
    where id = v_os;
  end if;
  return v_os;
end;
$$;

-- O serviço autorizado precisou de análise: desfaz a aprovação, a reserva de
-- peças e a conta a receber, e a OS segue o caminho completo.
create or replace function public.devolver_para_analise(p_os_id uuid, p_motivo text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_os.entrada <> 'autorizada' or v_os.status not in ('aprovada', 'em_execucao') then
    raise exception 'Só um serviço que entrou já autorizado volta para análise' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe por que a peça precisa de análise' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.lancamentos l where l.os_id = v_os.id and l.tenant_id = v_tenant
      and (l.status = 'pago' or exists (
        select 1 from public.cobrancas c where c.lancamento_id = l.id and c.status in ('criando', 'pendente', 'vencida')))
  ) then
    raise exception 'Esta OS já tem pagamento ou cobrança. Resolva no Financeiro antes de voltar para análise.'
      using errcode = '22023';
  end if;

  update public.lancamentos set status = 'cancelado', motivo_cancelamento = 'OS voltou para análise'
  where os_id = v_os.id and tenant_id = v_tenant and status = 'aberto';
  update public.os_itens set estoque_situacao = null
  where os_id = v_os.id and tenant_id = v_tenant and estoque_situacao = 'reservada';
  update public.ordens_servico set
    status = 'em_analise', etapa_atual = public.primeira_etapa(v_tenant), entrada = 'completa',
    aguardando_pecas_desde = null, aguardando_pecas_nota = null,
    orcamento_aprovado_em = null, orcamento_aprovacao = null, orcamento_snapshot = null
  where id = v_os.id;
  insert into public.os_historico (tenant_id, os_id, de, para, observacao)
  values (v_tenant, v_os.id, v_os.status, 'em_analise', left('Precisa de análise: ' || trim(p_motivo), 500));
end;
$$;

-- -----------------------------------------------------------------------------
-- Falta de peça
-- -----------------------------------------------------------------------------
create or replace function public.marcar_falta_peca(p_os_id uuid, p_nota text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_nota, ''))) not between 3 and 300 then
    raise exception 'Informe qual peça falta' using errcode = '22023';
  end if;
  update public.ordens_servico set
    aguardando_pecas_desde = coalesce(aguardando_pecas_desde, now()), aguardando_pecas_nota = trim(p_nota)
  where id = p_os_id and tenant_id = public.current_tenant_id() and status in ('aprovada', 'em_execucao');
  if not found then
    raise exception 'Só uma OS autorizada e ainda não pronta fica aguardando peças' using errcode = '22023';
  end if;
  insert into public.os_historico (tenant_id, os_id, de, para, observacao)
  select tenant_id, id, status, status, 'Falta peça: ' || trim(p_nota) from public.ordens_servico where id = p_os_id;
end;
$$;

create or replace function public.marcar_peca_chegou(p_os_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_os public.ordens_servico%rowtype;
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  select * into v_os from public.ordens_servico
  where id = p_os_id and tenant_id = public.current_tenant_id() and aguardando_pecas_desde is not null for update;
  if v_os.id is null then
    raise exception 'Esta OS não está aguardando peças' using errcode = '22023';
  end if;
  update public.ordens_servico set aguardando_pecas_desde = null, aguardando_pecas_nota = null where id = v_os.id;
  insert into public.os_historico (tenant_id, os_id, de, para, observacao)
  values (v_os.tenant_id, v_os.id, v_os.status, v_os.status, 'Peça chegou: ' || v_os.aguardando_pecas_nota);
end;
$$;

-- -----------------------------------------------------------------------------
-- Ligar hoje
-- -----------------------------------------------------------------------------
create or replace function public.registrar_contato(
  p_os_id uuid, p_resultado text, p_observacao text default null, p_retornar_em date default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_cfg public.quadro_config%rowtype;
  v_obs text := nullif(left(trim(p_observacao), 500), '');
  v_hoje date := public.hoje_sp();
  v_envio date;
  v_proximo date;
begin
  if not public.has_role(array['owner', 'admin', 'atendente']) then
    raise exception 'Seu papel não permite registrar contato' using errcode = '42501';
  end if;
  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_os.status <> 'aguardando_aprovacao' then
    raise exception 'Esta OS não está aguardando autorização' using errcode = '22023';
  end if;
  if p_resultado is null or p_resultado not in ('nao_atendeu', 'vai_pensar', 'retornar_em', 'autorizou', 'recusou') then
    raise exception 'Escolha o resultado da ligação' using errcode = '22023';
  end if;
  if p_resultado = 'retornar_em' and (p_retornar_em is null or p_retornar_em <= v_hoje or p_retornar_em > v_hoje + 365) then
    raise exception 'Informe a data para ligar de novo, a partir de amanhã' using errcode = '22023';
  end if;
  if p_resultado = 'recusou' and v_obs is null then
    raise exception 'Informe o motivo da recusa' using errcode = '22023';
  end if;

  insert into public.os_contatos (tenant_id, os_id, resultado, observacao, retornar_em)
  values (v_tenant, v_os.id, p_resultado, v_obs, case when p_resultado = 'retornar_em' then p_retornar_em end);

  if p_resultado = 'autorizou' then
    perform public.avancar_os(v_os.id, 'aprovada', v_obs);
    update public.ordens_servico set orcamento_aprovacao = orcamento_aprovacao || '{"canal": "telefone"}'::jsonb
    where id = v_os.id;
    return;
  elsif p_resultado = 'recusou' then
    update public.ordens_servico set orcamento_recusado_em = now(), orcamento_recusa_motivo = v_obs where id = v_os.id;
    insert into public.os_historico (tenant_id, os_id, de, para, observacao)
    values (v_tenant, v_os.id, v_os.status, v_os.status, left('Cliente não autorizou: ' || v_obs, 500));
    return;
  end if;

  select * into v_cfg from public.quadro_config where tenant_id = v_tenant;
  v_envio := (v_os.orcamento_enviado_em at time zone 'America/Sao_Paulo')::date;
  v_proximo := case p_resultado
    when 'nao_atendeu' then v_hoje + 1
    when 'retornar_em' then p_retornar_em
    -- Próximo dia combinado depois de hoje; passado o último, o dia de decidir.
    else coalesce(
      (select min(v_envio + d) from unnest(v_cfg.dias_contato || v_cfg.dias_decisao) d where v_envio + d > v_hoje),
      v_hoje + 1)
  end;
  update public.ordens_servico set contato_proximo_em = public.proximo_dia_util(v_proximo) where id = v_os.id;
end;
$$;

-- Orçamentos para ligar: passou do prazo de decidir ou recusado primeiro,
-- depois os maiores valores e os mais antigos.
create or replace function public.ligar_hoje()
returns table (
  os_id uuid, numero bigint, numero_externo text, cliente text, telefone text, motor text, total numeric,
  enviado_em timestamptz, dias integer, contatos integer, ultimo_resultado text, ultima_observacao text,
  recusado_motivo text, decidir boolean
)
language sql stable security definer set search_path = ''
as $$
  select o.id, o.numero, o.numero_externo, c.nome, coalesce(c.whatsapp, c.telefone),
    coalesce(mm.fabricante || ' ' || mm.modelo, m.descricao, 'Motor'),
    (public.orcamento_json(o.id) ->> 'total')::numeric, o.orcamento_enviado_em, d.dias,
    (select count(*)::int from public.os_contatos k where k.os_id = o.id and k.created_at >= o.orcamento_enviado_em),
    u.resultado, u.observacao,
    case when o.orcamento_recusado_em is not null then o.orcamento_recusa_motivo end,
    o.orcamento_recusado_em is not null or d.dias >= q.dias_decisao
  from public.ordens_servico o
  join public.clientes c on c.id = o.cliente_id
  join public.motores m on m.id = o.motor_id
  left join public.modelos_motor mm on mm.id = m.modelo_motor_id
  join public.quadro_config q on q.tenant_id = o.tenant_id
  cross join lateral (
    select public.hoje_sp() - (o.orcamento_enviado_em at time zone 'America/Sao_Paulo')::date as dias
  ) d
  left join lateral (
    select k.resultado, k.observacao from public.os_contatos k
    where k.os_id = o.id and k.created_at >= o.orcamento_enviado_em order by k.created_at desc limit 1
  ) u on true
  where o.tenant_id = public.current_tenant_id()
    and public.has_role(array['owner', 'admin', 'atendente'])
    and o.status = 'aguardando_aprovacao'
    and (o.contato_proximo_em <= public.hoje_sp() or o.orcamento_recusado_em is not null)
  order by 14 desc, 7 desc, o.orcamento_enviado_em
$$;

-- -----------------------------------------------------------------------------
-- Cliente não autorizou: cobra só lavação e análise, fatura e devolve a peça
-- -----------------------------------------------------------------------------
create or replace function public.encerrar_nao_autorizada(
  p_os_id uuid, p_motivo text, p_itens jsonb, p_dispensar_motivo text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_motivo text := left(trim(coalesce(p_motivo, '')), 500);
  v_dispensa text := nullif(left(trim(p_dispensar_motivo), 300), '');
  v_recusado jsonb;
  v_item record;
begin
  if not public.has_role(array['owner', 'admin', 'atendente']) then
    raise exception 'Seu papel não permite encerrar o orçamento' using errcode = '42501';
  end if;
  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_os.status <> 'aguardando_aprovacao' then
    raise exception 'Só um orçamento aguardando autorização pode ser encerrado' using errcode = '22023';
  end if;
  if length(v_motivo) < 3 then
    raise exception 'Informe o motivo do cliente' using errcode = '22023';
  end if;
  if v_dispensa is null and (jsonb_typeof(p_itens) is distinct from 'array' or not exists (
    select 1 from jsonb_array_elements(p_itens) e where (e ->> 'valor')::numeric > 0
  )) then
    raise exception 'Informe o valor da lavação e da análise, ou o motivo para não cobrar' using errcode = '22023';
  end if;
  if length(v_dispensa) < 3 then
    raise exception 'Informe o motivo para não cobrar' using errcode = '22023';
  end if;

  v_recusado := public.orcamento_json(v_os.id);
  delete from public.os_itens where os_id = v_os.id and tenant_id = v_tenant;
  if v_dispensa is null then
    for v_item in
      select x.*, n from jsonb_array_elements(p_itens) with ordinality as e (j, n),
        jsonb_to_record(e.j) as x (servico_id uuid, descricao text, valor numeric)
    loop
      continue when coalesce(v_item.valor, 0) = 0;
      insert into public.os_itens (tenant_id, os_id, ordem, tipo, servico_id, descricao, valor_unitario)
      values (v_tenant, v_os.id, v_item.n, 'servico', v_item.servico_id, trim(v_item.descricao), v_item.valor);
    end loop;
  end if;

  -- O desconto era do orçamento recusado.
  update public.ordens_servico set
    orcamento_desconto = 0, nao_autorizada_em = now(), nao_autorizada_motivo = v_motivo,
    nao_autorizada_dispensa = v_dispensa, orcamento_recusado = v_recusado,
    orcamento_recusado_em = coalesce(orcamento_recusado_em, now()),
    orcamento_recusa_motivo = coalesce(orcamento_recusa_motivo, v_motivo)
  where id = v_os.id;
  update public.ordens_servico set
    status = 'pronta', etapa_atual = 'expedicao', orcamento_snapshot = public.orcamento_json(v_os.id)
  where id = v_os.id;
  perform public.financeiro_gerar_da_os(v_os.id);
  insert into public.os_historico (tenant_id, os_id, de, para, observacao)
  values (v_tenant, v_os.id, v_os.status, 'pronta', left('Não autorizada: ' || v_motivo
    || case when v_dispensa is null then '. Cobrança só de lavação e análise.' else '. Cobrança dispensada: ' || v_dispensa end, 500));
end;
$$;

-- -----------------------------------------------------------------------------
-- Faturada
-- -----------------------------------------------------------------------------

-- Faturada quando todas as notas da OS saíram no ambiente em uso.
create or replace function public.quadro_avaliar_faturada(p_os_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_os public.ordens_servico%rowtype;
  v_ambiente text;
begin
  select * into v_os from public.ordens_servico where id = p_os_id;
  if v_os.tipo is distinct from 'normal' or v_os.status not in ('pronta', 'entregue') or v_os.faturada_em is not null then
    return;
  end if;
  select ambiente into v_ambiente from public.fiscal_config where tenant_id = v_os.tenant_id;
  if exists (
    select 1 from public.os_itens i
    where i.os_id = v_os.id and i.valor_total > 0 and i.origem_peca is distinct from 'cliente'
      and not exists (
        select 1 from public.notas_fiscais n
        where n.os_id = v_os.id and n.tenant_id = v_os.tenant_id and n.status = 'autorizada' and n.ambiente = v_ambiente
          and n.finalidade = case i.tipo when 'servico' then 'servico' else 'venda' end)
  ) or coalesce((v_os.orcamento_snapshot ->> 'total')::numeric, 0) <= 0 then
    return;
  end if;
  update public.ordens_servico set faturada_em = now() where id = v_os.id;
end;
$$;

create or replace function public.nota_marcar_faturada()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Nota cancelada devolve a OS para "Pronto, a faturar".
  if new.status = 'cancelada' and old.status = 'autorizada' then
    update public.ordens_servico set faturada_em = null
    where id = new.os_id and tenant_id = new.tenant_id and faturada_em is not null;
  end if;
  perform public.quadro_avaliar_faturada(new.os_id);
  return null;
end;
$$;
create trigger notas_fiscais_faturada after update of status on public.notas_fiscais
  for each row when (new.os_id is not null and new.finalidade in ('servico', 'venda')
    and new.status is distinct from old.status and new.status in ('autorizada', 'cancelada'))
  execute function public.nota_marcar_faturada();

create or replace function public.faturar_os(
  p_os_id uuid, p_parcelas integer, p_vencimento date, p_cobrar boolean, p_notas boolean
)
returns setof uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_abertas uuid[];
begin
  if not public.pode_emitir_fiscal() then
    raise exception 'Seu papel não permite faturar a OS' using errcode = '42501';
  end if;
  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_os.tipo <> 'normal' then
    raise exception 'OS de garantia não é faturada' using errcode = '22023';
  end if;
  if v_os.status not in ('pronta', 'entregue') then
    raise exception 'A OS é faturada quando fica pronta' using errcode = '22023';
  end if;
  if p_cobrar and not exists (select 1 from public.integracoes_cobranca where tenant_id = v_tenant and ativo) then
    raise exception 'Conecte um serviço de cobrança em Configurações antes de cobrar' using errcode = '22023';
  end if;
  if p_parcelas is null or p_parcelas not between 1 and 60 then
    raise exception 'Informe de 1 a 60 parcelas' using errcode = '22023';
  end if;
  if p_vencimento is null or p_vencimento < public.hoje_sp() then
    raise exception 'O vencimento não pode ser no passado' using errcode = '22023';
  end if;

  perform public.financeiro_gerar_da_os(v_os.id);
  -- Conta que já tem cobrança aberta não muda de valor nem de data.
  select coalesce(array_agg(l.id order by l.vencimento, l.parcela), '{}') into v_abertas
  from public.lancamentos l
  where l.os_id = v_os.id and l.tenant_id = v_tenant and l.status = 'aberto'
    and not exists (select 1 from public.cobrancas c where c.lancamento_id = l.id and c.status in ('criando', 'pendente', 'vencida'));
  if cardinality(v_abertas) = 1 then
    if p_parcelas > 1 then
      perform public.parcelar_lancamento(v_abertas[1], p_parcelas, p_vencimento);
    else
      update public.lancamentos set vencimento = p_vencimento where id = v_abertas[1];
    end if;
  elsif p_parcelas > 1 then
    raise exception 'Esta OS já está parcelada ou não tem valor em aberto. Deixe 1 parcela para manter as contas como estão.'
      using errcode = '22023';
  end if;

  if p_notas then
    insert into public.faturamentos as f (os_id, tenant_id, motivo, ambiente)
    select v_os.id, v_tenant, 'manual', c.ambiente from public.fiscal_config c where c.tenant_id = v_tenant
    on conflict (os_id) do update set
      motivo = 'manual', ambiente = excluded.ambiente, status = 'pendente', mensagem = null,
      proxima_em = now(), created_at = now();
    perform public.quadro_avaliar_faturada(v_os.id);
  else
    -- Faturada sem nota pelo sistema (ex.: nota emitida por fora).
    update public.ordens_servico set faturada_em = coalesce(faturada_em, now()) where id = v_os.id;
  end if;

  if p_cobrar then
    -- "criando" entra para retomar a tentativa que ficou sem resposta.
    return query
      select l.id from public.lancamentos l
      where l.os_id = v_os.id and l.tenant_id = v_tenant and l.status = 'aberto'
        and not exists (select 1 from public.cobrancas c where c.lancamento_id = l.id and c.status in ('pendente', 'vencida'))
      order by l.vencimento, l.parcela;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Links públicos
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
      when o.nao_autorizada_em is not null then 'encerrado'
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
    'orcamento', coalesce(o.orcamento_recusado, o.orcamento_snapshot, public.orcamento_json(o.id)),
    'sem_autorizacao', case when o.status = 'aguardando_aprovacao' then public.cobranca_sem_autorizacao(o.id) end,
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
    'entrada', o.entrada,
    'aguardando_pecas', o.aguardando_pecas_desde is not null,
    'nao_autorizada', o.nao_autorizada_em is not null,
    'etapas_ligadas', (
      select jsonb_build_object('desmontagem', q.usa_desmontagem, 'montagem', q.usa_montagem)
      from public.quadro_config q where q.tenant_id = o.tenant_id
    ),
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

-- -----------------------------------------------------------------------------
-- Permissões das funções
-- -----------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'semear_quadro(uuid)', 'tenants_semear_quadro()', 'primeira_etapa(uuid)', 'cobranca_sem_autorizacao(uuid)',
    'quadro_os_preparar()', 'quadro_avaliar_faturada(uuid)', 'nota_marcar_faturada()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'salvar_quadro_config(boolean, boolean, boolean, smallint[], smallint, uuid[])',
    'abrir_os(uuid, uuid, text, integer, date, text, text, jsonb, text, text)', 'devolver_para_analise(uuid, text)',
    'marcar_falta_peca(uuid, text)', 'marcar_peca_chegou(uuid)', 'registrar_contato(uuid, text, text, date)',
    'ligar_hoje()', 'encerrar_nao_autorizada(uuid, text, jsonb, text)', 'sem_autorizacao_da_os(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- OS e empresas que já existem
-- -----------------------------------------------------------------------------
do $$
begin
  perform public.semear_quadro(id) from public.tenants;
end;
$$;

update public.ordens_servico set etapa_atual = 'lavagem_quimica'
where etapa_atual = 'desmontagem' and status = 'em_analise';
update public.ordens_servico set etapa_atual = 'controle_qualidade'
where etapa_atual = 'montagem' and status = 'em_execucao';
-- Entregues antes do quadro novo não voltam como "a faturar".
update public.ordens_servico set faturada_em = coalesce(data_entrega, now()) where status = 'entregue';
update public.ordens_servico set contato_proximo_em =
  public.proximo_dia_util((orcamento_enviado_em at time zone 'America/Sao_Paulo')::date + 1)
where status = 'aguardando_aprovacao' and orcamento_enviado_em is not null;
do $$
begin
  perform public.quadro_avaliar_faturada(id) from public.ordens_servico where status = 'pronta';
end;
$$;
