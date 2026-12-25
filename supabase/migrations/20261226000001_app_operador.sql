-- =============================================================================
-- App dos operadores: lançamentos feitos no celular, com ou sem internet.
-- Spec: docs/modulo-app-operador.md
-- =============================================================================

-- Quando o operador começou de fato. Vazio = a etapa está na fila.
alter table public.os_etapas add column comecada_em timestamptz;

create table public.os_lancamentos (
  -- Criado no aparelho: enviar de novo não repete.
  id uuid primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  os_id uuid not null,
  user_id uuid not null references auth.users (id),
  tipo text not null check (tipo in ('comecou', 'terminou', 'falta_peca', 'peca_chegou')),
  etapa text not null check (public.ordem_etapa(etapa) is not null),
  feito_em timestamptz not null,
  recebido_em timestamptz not null default now(),
  medida text check (length(medida) <= 120),
  nota text check (length(nota) <= 300),
  situacao text not null default 'aplicado' check (situacao in ('aplicado', 'conferir', 'conferido')),
  motivo text,
  conferido_por uuid references auth.users (id),
  conferido_em timestamptz,
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade,
  unique (tenant_id, id)
);
create index os_lancamentos_os_idx on public.os_lancamentos (tenant_id, os_id, feito_em);
create index os_lancamentos_conferir_idx on public.os_lancamentos (tenant_id) where situacao = 'conferir';

alter table public.os_lancamentos enable row level security;
create policy os_lancamentos_select on public.os_lancamentos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
revoke insert, update, delete on public.os_lancamentos from authenticated;
revoke all on public.os_lancamentos from anon;

-- Assumir pelo quadro também conta como começar.
create or replace function public.assumir_etapa(p_os_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite assumir etapas' using errcode = '42501';
  end if;
  update public.os_etapas set operador_id = auth.uid(), comecada_em = coalesce(comecada_em, now())
  where os_id = p_os_id and tenant_id = public.current_tenant_id() and finalizada_em is null;
  if not found then
    raise exception 'Esta OS não tem etapa em andamento' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- registrar_lancamento: aplica o que o operador lançou, na hora em que lançou.
-- Se a OS mudou nesse meio-tempo, guarda para alguém conferir.
-- -----------------------------------------------------------------------------
create or replace function public.registrar_lancamento(
  p_id uuid, p_os_id uuid, p_tipo text, p_etapa text, p_segundos_atras integer default 0,
  p_medida text default null, p_nota text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid uuid := auth.uid();
  v_os public.ordens_servico%rowtype;
  v_et public.os_etapas%rowtype;
  v_ja public.os_lancamentos%rowtype;
  v_feito timestamptz := now() - make_interval(secs => least(greatest(coalesce(p_segundos_atras, 0), 0), 2592000));
  v_proxima text;
  v_situacao text := 'aplicado';
  v_motivo text;
begin
  if v_tenant is null or not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite lançar na produção' using errcode = '42501';
  end if;
  if p_id is null or p_tipo not in ('comecou', 'terminou', 'falta_peca', 'peca_chegou')
     or p_etapa not in ('desmontagem', 'lavagem_quimica', 'usinagem', 'montagem', 'controle_qualidade') then
    raise exception 'Lançamento inválido' using errcode = '22023';
  end if;
  if p_tipo = 'falta_peca' and length(trim(coalesce(p_nota, ''))) not between 3 and 300 then
    raise exception 'Informe qual peça falta' using errcode = '22023';
  end if;

  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;

  -- Depois da trava da OS, para dois envios iguais ao mesmo tempo não repetirem.
  select * into v_ja from public.os_lancamentos where id = p_id;
  if v_ja.id is not null then
    if v_ja.tenant_id <> v_tenant or v_ja.user_id <> v_uid then
      raise exception 'Lançamento inválido' using errcode = '22023';
    end if;
    return jsonb_build_object('situacao', v_ja.situacao, 'motivo', v_ja.motivo);
  end if;

  select * into v_et from public.os_etapas where os_id = v_os.id and finalizada_em is null;

  -- Tudo daqui até o fim do bloco é desfeito se alguma regra recusar.
  begin
    if v_os.status not in ('em_analise', 'aprovada', 'em_execucao')
       or (case when v_os.status = 'aprovada' then 'usinagem' else v_os.etapa_atual end) <> p_etapa then
      raise exception 'A OS já não estava em %', case p_etapa
        when 'desmontagem' then 'Desmontagem' when 'lavagem_quimica' then 'Lavação' when 'usinagem' then 'Usinagem'
        when 'montagem' then 'Montagem' else 'Conferência' end using errcode = '22023';
    end if;
    if p_tipo in ('comecou', 'terminou') and v_et.comecada_em is not null and v_et.operador_id <> v_uid
       and v_os.status <> 'aprovada' then
      raise exception 'Outra pessoa já tinha começado esta etapa' using errcode = '22023';
    end if;

    if p_tipo = 'comecou' then
      if v_os.aguardando_pecas_desde is not null then
        raise exception 'A OS está aguardando peças' using errcode = '22023';
      end if;
      if v_os.status = 'aprovada' then
        perform public.mover_etapa(v_os.id, 'usinagem');
      end if;
      update public.os_etapas set operador_id = v_uid,
        comecada_em = coalesce(comecada_em, v_feito),
        iniciada_em = case when comecada_em is null then v_feito else iniciada_em end
      where os_id = v_os.id and finalizada_em is null;
    elsif p_tipo = 'terminou' then
      if v_et.comecada_em is null or v_os.status = 'aprovada' then
        raise exception 'A etapa não tinha sido começada por esta pessoa' using errcode = '22023';
      end if;
      v_proxima := case p_etapa
        when 'desmontagem' then 'lavagem_quimica'
        when 'lavagem_quimica' then 'analise_dimensional'
        when 'usinagem' then case when exists (
          select 1 from public.quadro_config c where c.tenant_id = v_tenant and c.usa_montagem
        ) then 'montagem' else 'controle_qualidade' end
        when 'montagem' then 'controle_qualidade'
        else 'expedicao' end;
      perform public.mover_etapa(v_os.id, v_proxima);
      update public.os_etapas set finalizada_em = greatest(iniciada_em, v_feito),
        observacao = coalesce('Medida final: ' || nullif(trim(p_medida), ''), observacao)
      where id = v_et.id;
      -- A próxima etapa entra na fila, sem dono.
      update public.os_etapas set operador_id = null, iniciada_em = greatest(v_et.iniciada_em, v_feito)
      where os_id = v_os.id and finalizada_em is null;
    elsif p_tipo = 'falta_peca' then
      if v_os.aguardando_pecas_desde is not null then
        raise exception 'A OS já estava aguardando peças' using errcode = '22023';
      end if;
      perform public.marcar_falta_peca(v_os.id, p_nota);
      update public.ordens_servico set aguardando_pecas_desde = v_feito where id = v_os.id;
    else
      perform public.marcar_peca_chegou(v_os.id);
    end if;
  exception when sqlstate '22023' or sqlstate 'P0002' then
    v_situacao := 'conferir';
    v_motivo := sqlerrm;
  end;

  insert into public.os_lancamentos (id, tenant_id, os_id, user_id, tipo, etapa, feito_em, medida, nota, situacao, motivo)
  values (p_id, v_tenant, v_os.id, v_uid, p_tipo, p_etapa, v_feito,
    nullif(left(trim(p_medida), 120), ''), nullif(left(trim(p_nota), 300), ''), v_situacao, v_motivo);
  return jsonb_build_object('situacao', v_situacao, 'motivo', v_motivo);
end;
$$;

create or replace function public.conferir_lancamento(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(array['owner', 'admin', 'atendente']) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  update public.os_lancamentos set situacao = 'conferido', conferido_por = auth.uid(), conferido_em = now()
  where id = p_id and tenant_id = public.current_tenant_id() and situacao = 'conferir';
  if not found then
    raise exception 'Este lançamento já foi conferido' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- pecas_do_operador: o que o app mostra. Sem cliente, preço, nota ou pagamento.
-- -----------------------------------------------------------------------------
create or replace function public.pecas_do_operador()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if v_tenant is null or not public.has_role(array['owner', 'admin', 'atendente', 'tecnico']) then
    raise exception 'Seu papel não permite usar o app da produção' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'pecas', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.previsao nulls last, x.numero), '[]'::jsonb) from (
        select o.id as os_id, o.numero, o.numero_externo, o.previsao_entrega as previsao,
          coalesce(mm.fabricante || ' ' || mm.modelo, m.descricao, 'Motor') as motor,
          (select string_agg(i.descricao, ', ' order by i.ordem) from public.os_itens i
           where i.os_id = o.id and i.tenant_id = v_tenant and i.tipo = 'servico'
             and o.status in ('aprovada', 'em_execucao')) as servicos,
          case when o.status = 'aprovada' then 'usinagem' else o.etapa_atual end as etapa,
          case when o.aguardando_pecas_desde is not null then 'falta'
               when e.comecada_em is not null and o.status <> 'aprovada' then 'fazendo' else 'fila' end as estado,
          o.status <> 'aprovada' and e.comecada_em is not null as comecada,
          o.aguardando_pecas_nota as falta
        from public.ordens_servico o
        join public.motores m on m.id = o.motor_id
        left join public.modelos_motor mm on mm.id = m.modelo_motor_id
        left join public.os_etapas e on e.os_id = o.id and e.finalizada_em is null
        where o.tenant_id = v_tenant
          and (o.status = 'aprovada'
            or (o.status in ('em_analise', 'em_execucao')
              and o.etapa_atual in ('desmontagem', 'lavagem_quimica', 'usinagem', 'montagem', 'controle_qualidade')))
          and (o.status = 'aprovada' or e.comecada_em is null or e.operador_id = auth.uid())
      ) x
    ),
    'terminadas', (
      select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'os_id', o.id, 'numero', o.numero, 'etapa', l.etapa,
        'medida', l.medida, 'feito_em', l.feito_em) order by l.feito_em desc), '[]'::jsonb)
      from public.os_lancamentos l join public.ordens_servico o on o.id = l.os_id
      where l.tenant_id = v_tenant and l.user_id = auth.uid() and l.tipo = 'terminou' and l.situacao = 'aplicado'
        and (l.feito_em at time zone 'America/Sao_Paulo')::date = public.hoje_sp()
    )
  );
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'registrar_lancamento(uuid, uuid, text, text, integer, text, text)', 'conferir_lancamento(uuid)', 'pecas_do_operador()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
