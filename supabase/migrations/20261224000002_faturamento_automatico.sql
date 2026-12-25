-- Faturamento automático: a OS pronta e paga (ou entregue) emite as notas
-- sozinha; "Faturar OS" cria as parcelas e as cobranças e emite na hora; e cada
-- OS mostra custo e resultado. Especificação em docs/modulo-faturamento.md.

alter table public.fiscal_config add column emissao_automatica boolean not null default false;
grant update (emissao_automatica) on public.fiscal_config to authenticated;

-- Uma linha por OS a faturar. Os gatilhos só gravam aqui; quem fala com o
-- serviço de notas é o servidor, então uma falha lá nunca impede um pagamento.
create table public.faturamentos (
  os_id uuid primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  motivo text not null check (motivo in ('pagamento', 'entrega', 'manual')),
  -- Ambiente na hora do pedido. Mudar para produção não emite em massa o que
  -- ficou para trás no modo de teste.
  ambiente text not null check (ambiente in ('homologacao', 'producao')),
  status text not null default 'pendente' check (status in ('pendente', 'conferir', 'concluido')),
  mensagem text,
  proxima_em timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete cascade
);
create index faturamentos_fila_idx on public.faturamentos (proxima_em) where status <> 'concluido';
create index faturamentos_tenant_idx on public.faturamentos (tenant_id, status);
create trigger faturamentos_updated_at before update on public.faturamentos
  for each row execute function public.set_updated_at();
alter table public.faturamentos enable row level security;
revoke all on public.faturamentos from anon, authenticated;
grant select on public.faturamentos to authenticated;
grant select, insert, update, delete on public.faturamentos to service_role;
create policy faturamentos_select on public.faturamentos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_ver_fiscal()));

-- -----------------------------------------------------------------------------
-- Notas: a mesma regra para o usuário e para a rotina
-- -----------------------------------------------------------------------------

-- Com qualquer valor em aberto, a nota sai como pagamento posterior.
create or replace function public.fiscal_forma_pagamento_os(p_tenant uuid, p_os uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case when l.status = 'aberto' then '91' else case l.forma_pagamento
    when 'dinheiro' then '01' when 'cheque' then '02' when 'cartao_credito' then '03' when 'cartao_debito' then '04'
    when 'boleto' then '15' when 'pix' then '17' when 'transferencia' then '18' end end
  from public.lancamentos l
  where l.tenant_id = p_tenant and l.os_id = p_os and l.status in ('pago', 'aberto')
  order by l.status = 'aberto' desc, l.pago_em desc limit 1
$$;

create or replace function public.fiscal_gerar_notas(p_tenant uuid, p_os_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := p_tenant;
  v_os public.ordens_servico%rowtype;
  v_inter boolean;
  v_total numeric;
  v_desc numeric;
  v_acum numeric := 0;
  v_dado numeric := 0;
  v_parte numeric;
  v_nota uuid;
  v_notas int := 0;
  v_tipo text;
  v_ordem int;
  i record;
begin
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
  v_inter := coalesce(public.fiscal_interestadual(v_tenant, v_os.cliente_id), false);

  select coalesce(sum(valor_total), 0) into v_total from public.os_itens
  where os_id = v_os.id and valor_total > 0 and origem_peca is distinct from 'cliente';
  v_desc := least(coalesce(v_os.orcamento_desconto, 0), v_total);
  if v_total - v_desc <= 0 then
    raise exception 'Esta OS não tem valor a faturar' using errcode = '22023';
  end if;

  -- Serviços primeiro. O desconto anda pelo acumulado, então os centavos fecham.
  foreach v_tipo in array array['servico', 'peca'] loop
    v_nota := null;
    v_ordem := 0;
    if public.fiscal_os_tem_nota(v_tenant, v_os.id, case v_tipo when 'servico' then 'servico' else 'venda' end) then
      -- Já faturada: só soma, para o desconto da outra nota continuar certo.
      select v_acum + coalesce(sum(valor_total), 0) into v_acum from public.os_itens
      where os_id = v_os.id and tipo = v_tipo and valor_total > 0 and origem_peca is distinct from 'cliente';
      v_dado := round(v_desc * v_acum / v_total, 2);
      continue;
    end if;
    for i in
      select it.*, p.codigo as peca_codigo, p.gtin, p.ncm, p.cest, p.origem, p.cfop as peca_cfop, p.csosn_cst,
        s.codigo as servico_codigo, g.cfop as g_cfop, g.csosn, g.pis_cst, g.cofins_cst, g.codigo_servico,
        g.codigo_servico_municipal, g.nbs, g.indicador_operacao, g.ibs_cbs_cst, g.ibs_cbs_classe, g.atividade_simples
      from public.os_itens it
      left join public.pecas p on p.id = it.peca_id
      left join public.servicos s on s.id = it.servico_id
      left join public.grupos_fiscais g on g.id = coalesce(
        (select id from public.grupos_fiscais where id = coalesce(p.grupo_fiscal_id, s.grupo_fiscal_id) and ativo),
        (select id from public.grupos_fiscais where tenant_id = v_tenant and tipo = v_tipo and padrao))
      where it.os_id = v_os.id and it.tipo = v_tipo and it.valor_total > 0
        and it.origem_peca is distinct from 'cliente'
      order by it.ordem, it.created_at, it.id
    loop
      if v_nota is null then
        insert into public.notas_fiscais (tenant_id, tipo, finalidade, os_id, cliente_id, natureza_operacao,
          valor_bruto, valor_total, forma_pagamento, informacoes)
        select v_tenant, case v_tipo when 'servico' then 'nfse' else 'nfe' end,
          case v_tipo when 'servico' then 'servico' else 'venda' end, v_os.id, v_os.cliente_id,
          case v_tipo when 'servico' then 'Prestação de serviço' else 'Venda de mercadoria' end, 0.01, 0.01,
          case when v_tipo = 'peca' then public.fiscal_forma_pagamento_os(v_tenant, v_os.id) end,
          nullif(concat_ws(E'\n', 'OS ' || lpad(v_os.numero::text, 5, '0'),
            case v_tipo when 'servico' then c.observacao_nfse else c.observacao_nfe end), '')
        from public.fiscal_config c where c.tenant_id = v_tenant
        returning id into v_nota;
        v_notas := v_notas + 1;
      end if;
      v_ordem := v_ordem + 1;
      v_acum := v_acum + i.valor_total;
      v_parte := round(v_desc * v_acum / v_total, 2) - v_dado;
      v_dado := v_dado + v_parte;
      insert into public.notas_fiscais_itens (tenant_id, nota_id, ordem, peca_id, servico_id, codigo, descricao, unidade,
        quantidade, valor_unitario, valor_bruto, valor_desconto, gtin, ncm, cest, origem, cfop, csosn, pis_cst, cofins_cst,
        codigo_servico, codigo_servico_municipal, nbs, indicador_operacao, ibs_cbs_cst, ibs_cbs_classe, atividade_simples)
      values (v_tenant, v_nota, v_ordem, i.peca_id, i.servico_id,
        coalesce(i.peca_codigo, i.servico_codigo, 'ITEM' || v_ordem), i.descricao, i.unidade,
        i.quantidade, i.valor_unitario, i.valor_total, v_parte, i.gtin, i.ncm, i.cest,
        case when v_tipo = 'peca' then i.origem end,
        case when v_tipo = 'peca' then case
          when v_inter then '6' || substr(coalesce(i.peca_cfop, i.g_cfop), 2)
          else coalesce(i.peca_cfop, i.g_cfop) end end,
        -- CST de regime normal no cadastro da peça não vale para o Simples.
        case when v_tipo = 'peca' then case when i.csosn_cst in ('101', '102', '103', '300', '400', '500')
          then i.csosn_cst else i.csosn end end,
        i.pis_cst, i.cofins_cst, i.codigo_servico, i.codigo_servico_municipal, i.nbs, i.indicador_operacao,
        i.ibs_cbs_cst, i.ibs_cbs_classe, i.atividade_simples);
    end loop;
    if v_nota is not null then
      update public.notas_fiscais n set valor_bruto = x.bruto, valor_desconto = x.desconto, valor_total = x.bruto - x.desconto
      from (select sum(valor_bruto) as bruto, sum(valor_desconto) as desconto
            from public.notas_fiscais_itens where nota_id = v_nota) x
      where n.id = v_nota;
    end if;
  end loop;
  if v_notas = 0 then
    raise exception 'As notas desta OS já foram geradas' using errcode = '22023';
  end if;
  return v_notas;
end;
$$;

create or replace function public.gerar_notas_da_os(p_os_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.pode_emitir_fiscal() then
    raise exception 'Seu papel não permite faturar a OS' using errcode = '42501';
  end if;
  return public.fiscal_gerar_notas(public.current_tenant_id(), p_os_id);
end;
$$;

create or replace function public.fiscal_pendencias_nota(p_tenant uuid, p_nota_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid := p_tenant;
  n public.notas_fiscais%rowtype;
  t public.tenants%rowtype;
  c public.clientes%rowtype;
  f public.fiscal_config%rowtype;
  p text[][] := '{}';
  i record;
  v_nfe boolean;
  v_aliq jsonb;
begin
  select * into n from public.notas_fiscais where id = p_nota_id and tenant_id = v_tenant;
  if n.id is null then
    raise exception 'Nota não encontrada' using errcode = 'P0002';
  end if;
  select * into t from public.tenants where id = v_tenant;
  select * into c from public.clientes where id = n.cliente_id;
  select * into f from public.fiscal_config where tenant_id = v_tenant;
  v_nfe := n.tipo = 'nfe';

  if f.empresa_externa_id is null then p := p || array[['fiscal', 'Conecte o serviço de emissão de notas']]; end if;
  if f.certificado_valido_ate is null then
    p := p || array[['fiscal', 'Envie o certificado digital A1']];
  elsif f.certificado_valido_ate < now() then
    p := p || array[['fiscal', 'O certificado digital venceu']];
  end if;
  if f.regime_tributario <> 1 then
    p := p || array[['fiscal', 'Por enquanto só empresas do Simples Nacional (CRT 1) emitem pelo sistema']];
  end if;
  if t.cnpj is null then p := p || array[['empresa', 'CNPJ da empresa']]; end if;
  if t.razao_social is null then p := p || array[['empresa', 'Razão social da empresa']]; end if;
  if t.codigo_ibge is null then p := p || array[['empresa', 'Código IBGE da cidade da empresa']]; end if;
  if t.logradouro is null or t.numero is null or t.bairro is null or t.cidade is null or t.uf is null or t.cep is null then
    p := p || array[['empresa', 'Endereço completo da empresa']];
  end if;
  if n.finalidade = 'venda' and n.forma_pagamento is null then
    p := p || array[['nota', 'Forma de pagamento']];
  end if;
  if v_nfe and f.ie is null then p := p || array[['fiscal', 'Inscrição estadual da empresa']]; end if;

  if v_nfe and (c.logradouro is null or c.numero is null or c.bairro is null or c.cidade is null or c.uf is null
     or c.cep is null or c.codigo_ibge is null) then
    p := p || array[['cliente', 'Endereço completo do cliente, com CEP e código IBGE']];
  end if;
  if c.indicador_ie = 1 and regexp_replace(coalesce(c.ie, ''), '[^0-9]', '', 'g') !~ '^[0-9]{2,14}$' then
    p := p || array[['cliente', 'Inscrição estadual do cliente contribuinte de ICMS']];
  end if;
  if not v_nfe and (select count(distinct (codigo_servico, coalesce(codigo_servico_municipal, ''), coalesce(nbs, '')))
      from public.notas_fiscais_itens where nota_id = n.id) > 1 then
    p := p || array[['nota', 'A NFS-e aceita um só código de serviço. Use o mesmo código em todos os itens']];
  end if;

  for i in select * from public.notas_fiscais_itens where nota_id = n.id order by ordem loop
    if v_nfe then
      if i.ncm is null then p := p || array[['item', 'NCM de "' || i.descricao || '"']]; end if;
      if i.origem is null then p := p || array[['item', 'Origem de "' || i.descricao || '"']]; end if;
      if i.cfop is null or i.csosn is null or i.pis_cst is null or i.cofins_cst is null then
        p := p || array[['item', 'CFOP, CSOSN e PIS/COFINS de "' || i.descricao || '"']];
      end if;
      if i.csosn = '500' and i.cest is null then
        p := p || array[['item', 'CEST de "' || i.descricao || '" (obrigatório com substituição tributária)']];
      end if;
    elsif i.codigo_servico is null then
      p := p || array[['item', 'Código de serviço de "' || i.descricao || '"']];
    end if;
  end loop;

  -- A NFS-e sempre informa a carga de tributos do Simples (pTotTribSN).
  if n.finalidade in ('servico', 'venda') and (not v_nfe or public.hoje_sp() >= f.ibs_cbs_desde or n.iss_retido
     or exists (select 1 from public.notas_fiscais_itens where nota_id = n.id and csosn = '101')) then
    v_aliq := public.fiscal_calcular_aliquota(v_tenant, case when v_nfe then 'I' else 'III' end, public.hoje_sp());
    if v_aliq ->> 'efetiva' is null then
      p := p || array[['fiscal', case when (v_aliq ->> 'acima_do_limite')::boolean
        then 'A receita de 12 meses passou de R$ 4,8 milhões. Fale com o contador'
        else 'Informe a receita dos últimos 12 meses ou a alíquota do Simples' end]];
    end if;
  end if;

  return coalesce((select jsonb_agg(jsonb_build_object('onde', p[k][1], 'texto', p[k][2]))
    from generate_subscripts(p, 1) k), '[]'::jsonb);
end;
$$;

create or replace function public.fiscal_pendencias(p_nota_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.pode_ver_fiscal() then
    raise exception 'Nota não encontrada' using errcode = 'P0002';
  end if;
  return public.fiscal_pendencias_nota(public.current_tenant_id(), p_nota_id);
end;
$$;

create or replace function public.fiscal_reservar_envio(p_tenant uuid, p_nota_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := p_tenant;
  n public.notas_fiscais%rowtype;
  f public.fiscal_config%rowtype;
  v_num bigint;
  v_pend jsonb;
begin
  select * into n from public.notas_fiscais where id = p_nota_id and tenant_id = v_tenant for update;
  if n.id is null then
    raise exception 'Nota não encontrada' using errcode = 'P0002';
  end if;
  if n.status not in ('rascunho', 'rejeitada') then
    raise exception 'Esta nota já foi enviada' using errcode = '22023';
  end if;
  v_pend := public.fiscal_pendencias_nota(v_tenant, n.id);
  if jsonb_array_length(v_pend) > 0 then
    raise exception 'Falta corrigir: %', v_pend -> 0 ->> 'texto' using errcode = '22023';
  end if;
  select * into f from public.fiscal_config where tenant_id = v_tenant for update;

  -- NFS-e: a numeração é nossa e se mantém ao reenviar no mesmo ambiente e série.
  -- NF-e: quem numera é o provedor.
  if n.tipo = 'nfse' and (n.numero is null or n.ambiente is distinct from f.ambiente or n.serie is distinct from f.serie_nfse::text) then
    insert into public.tenant_counters as k (tenant_id, chave, valor)
    values (v_tenant, 'nfse_' || f.ambiente || '_' || f.serie_nfse, f.proximo_numero_nfse)
    on conflict (tenant_id, chave) do update set valor = greatest(k.valor + 1, f.proximo_numero_nfse)
    returning k.valor into v_num;
    update public.notas_fiscais set numero = v_num, serie = f.serie_nfse::text where id = n.id;
  end if;

  update public.notas_fiscais set
    status = 'processando', ambiente = f.ambiente, tentativa_em = now(), mensagem = null,
    aliquotas = coalesce(case when n.finalidade in ('servico', 'venda')
      then public.fiscal_calcular_aliquota(v_tenant, case n.tipo when 'nfe' then 'I' else 'III' end, public.hoje_sp()) end, '{}'::jsonb)
        || jsonb_build_object('ibs_cbs', public.hoje_sp() >= f.ibs_cbs_desde)
  where id = n.id;
  insert into public.notas_fiscais_eventos (tenant_id, nota_id, tipo, texto)
  values (v_tenant, n.id, 'envio', case f.ambiente when 'producao' then 'Produção' else 'Homologação' end);
end;
$$;

create or replace function public.iniciar_emissao(p_nota_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.pode_emitir_fiscal() then
    raise exception 'Seu papel não permite emitir notas' using errcode = '42501';
  end if;
  perform public.fiscal_reservar_envio(public.current_tenant_id(), p_nota_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Quando faturar
-- -----------------------------------------------------------------------------

-- OS pronta e toda paga, ou entregue (a nota acompanha a saída, mesmo a prazo).
-- Uma vez por OS e ambiente: nota cancelada depois não é reemitida sozinha.
create or replace function public.faturamento_avaliar(p_os_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.ordens_servico%rowtype;
  v_ambiente text;
begin
  select * into v from public.ordens_servico where id = p_os_id;
  if v.tipo is distinct from 'normal' or v.status not in ('pronta', 'entregue')
     or coalesce((v.orcamento_snapshot ->> 'total')::numeric, 0) <= 0 then
    return;
  end if;
  if v.status = 'pronta' and (
    not exists (select 1 from public.lancamentos where os_id = v.id and tenant_id = v.tenant_id and status = 'pago')
    or exists (select 1 from public.lancamentos where os_id = v.id and tenant_id = v.tenant_id and status = 'aberto')
  ) then
    return;
  end if;
  select ambiente into v_ambiente from public.fiscal_config where tenant_id = v.tenant_id and emissao_automatica;
  if v_ambiente is null then
    return;
  end if;
  insert into public.faturamentos as f (os_id, tenant_id, motivo, ambiente)
  values (v.id, v.tenant_id, case v.status when 'pronta' then 'pagamento' else 'entrega' end, v_ambiente)
  on conflict (os_id) do update set
    motivo = excluded.motivo, ambiente = excluded.ambiente, status = 'pendente', mensagem = null,
    proxima_em = now(), created_at = now()
  where f.status <> 'concluido' or f.ambiente <> excluded.ambiente;
end;
$$;

create or replace function public.os_faturar_automatico()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'lancamentos' then
    perform public.faturamento_avaliar(new.os_id);
  else
    perform public.faturamento_avaliar(new.id);
  end if;
  return null;
end;
$$;
create trigger lancamentos_faturar after update of status on public.lancamentos
  for each row when (new.os_id is not null and new.status in ('pago', 'cancelado') and new.status is distinct from old.status)
  execute function public.os_faturar_automatico();
create trigger ordens_servico_faturar after update of status on public.ordens_servico
  for each row when (new.status in ('pronta', 'entregue') and new.status is distinct from old.status)
  execute function public.os_faturar_automatico();

-- Separa o que processar agora. Marca antes, para duas instâncias não repetirem.
create or replace function public.faturamento_reservar(p_tenant uuid, p_os uuid, p_limite int)
returns table (tenant_id uuid, os_id uuid)
language sql security definer set search_path = ''
as $$
  update public.faturamentos f set proxima_em = now() + interval '10 minutes'
  where f.os_id in (
    select q.os_id from public.faturamentos q
    join public.fiscal_config c on c.tenant_id = q.tenant_id and c.ambiente = q.ambiente
    where q.status <> 'concluido' and q.proxima_em <= now() and q.created_at > now() - interval '30 days'
      and (q.motivo = 'manual' or c.emissao_automatica)
      and (p_tenant is null or q.tenant_id = p_tenant) and (p_os is null or q.os_id = p_os)
    order by q.proxima_em limit p_limite for update of q skip locked)
  returning f.tenant_id, f.os_id
$$;

-- Cria os rascunhos que faltam, completa o que foi corrigido no cadastro e
-- reserva para envio cada nota sem pendência. Devolve as notas a enviar.
create or replace function public.faturamento_preparar(p_tenant uuid, p_os uuid)
returns setof uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_nota record;
  v_pend jsonb;
  v_falta text[] := '{}';
begin
  perform 1 from public.faturamentos where os_id = p_os and tenant_id = p_tenant for update;
  if not found then
    raise exception 'Faturamento não encontrado' using errcode = 'P0002';
  end if;

  begin
    perform public.fiscal_gerar_notas(p_tenant, p_os);
  exception when sqlstate '22023' then
    -- Já geradas: segue com as que existem.
    if not exists (select 1 from public.notas_fiscais
        where os_id = p_os and tenant_id = p_tenant and finalidade in ('servico', 'venda')) then
      update public.faturamentos set status = 'conferir', mensagem = sqlerrm where os_id = p_os;
      return;
    end if;
  end;

  -- Só preenche campo vazio: correção digitada na nota não se perde.
  update public.notas_fiscais_itens i set
    ncm = coalesce(i.ncm, p.ncm), cest = coalesce(i.cest, p.cest),
    origem = coalesce(i.origem, p.origem), gtin = coalesce(i.gtin, p.gtin)
  from public.pecas p, public.notas_fiscais n
  where n.id = i.nota_id and n.os_id = p_os and n.tenant_id = p_tenant and n.status = 'rascunho' and n.finalidade = 'venda'
    and p.id = i.peca_id and p.tenant_id = p_tenant;
  update public.notas_fiscais n set forma_pagamento = coalesce(public.fiscal_forma_pagamento_os(p_tenant, p_os), n.forma_pagamento)
  where n.os_id = p_os and n.tenant_id = p_tenant and n.status = 'rascunho' and n.finalidade = 'venda'
    and (n.forma_pagamento is null or n.forma_pagamento = '91');

  for v_nota in
    select id from public.notas_fiscais
    where os_id = p_os and tenant_id = p_tenant and status = 'rascunho' and finalidade in ('servico', 'venda')
    order by finalidade, id
  loop
    v_pend := public.fiscal_pendencias_nota(p_tenant, v_nota.id);
    if jsonb_array_length(v_pend) = 0 then
      perform public.fiscal_reservar_envio(p_tenant, v_nota.id);
      return next v_nota.id;
    else
      v_falta := v_falta || array(select x ->> 'texto' from jsonb_array_elements(v_pend) x);
    end if;
  end loop;

  update public.faturamentos set
    status = case when v_falta = '{}' then 'concluido' else 'conferir' end,
    mensagem = (select left(string_agg(distinct x, '; '), 1000) from unnest(v_falta) x)
  where os_id = p_os;
end;
$$;

-- -----------------------------------------------------------------------------
-- Faturar OS (pelo botão)
-- -----------------------------------------------------------------------------

-- Ajusta vencimento e parcelas e pede as notas. Devolve as contas a cobrar.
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
-- Custos e resultado da OS
-- -----------------------------------------------------------------------------
alter table public.lancamentos add column custo_os_id uuid,
  add foreign key (tenant_id, custo_os_id) references public.ordens_servico (tenant_id, id) on delete restrict,
  add constraint lancamentos_custo_so_pagar check (custo_os_id is null or tipo = 'pagar');
-- Com duas ligações para ordens_servico, consulta que junta as tabelas pela API
-- precisa dizer qual usa: ordens_servico!lancamentos_tenant_id_os_id_fkey.
comment on column public.lancamentos.custo_os_id is 'Conta a pagar que é custo de uma OS (ex.: serviço de terceiro). os_id é só da conta a receber.';
create index lancamentos_custo_os_idx on public.lancamentos (tenant_id, custo_os_id) where custo_os_id is not null;

create or replace function public.lancar_custo_os(
  p_os_id uuid, p_descricao text, p_categoria text, p_valor numeric, p_vencimento date
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_id uuid;
begin
  if not public.pode_mexer_lancamento('pagar') then
    raise exception 'Seu papel não permite lançar custos' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ordens_servico where id = p_os_id and tenant_id = v_tenant and status <> 'cancelada') then
    raise exception 'OS não encontrada ou cancelada' using errcode = 'P0002';
  end if;
  if round(p_valor, 2) is null or round(p_valor, 2) <= 0 then
    raise exception 'Informe o valor' using errcode = '22023';
  end if;
  insert into public.lancamentos (tenant_id, tipo, origem, descricao, categoria, valor, vencimento, custo_os_id)
  values (v_tenant, 'pagar', 'manual', trim(p_descricao), p_categoria, round(p_valor, 2), p_vencimento, p_os_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Peça já baixada usa o custo da baixa; antes disso, o custo médio de hoje.
-- Imposto é estimativa: alíquota efetiva congelada nas notas com valor fiscal.
create or replace function public.resultado_os(p_os_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_receita numeric;
  v_pecas numeric;
  v_outros numeric;
  v_taxas numeric;
  v_imposto numeric;
begin
  if not public.has_role(array['owner', 'admin', 'financeiro', 'contador']) then
    raise exception 'Seu papel não permite ver custos' using errcode = '42501';
  end if;
  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  v_receita := case when v_os.tipo = 'normal'
    then coalesce((coalesce(v_os.orcamento_snapshot, public.orcamento_json(v_os.id)) ->> 'total')::numeric, 0) else 0 end;
  select coalesce(sum(round(i.quantidade * coalesce(i.custo_unitario, p.custo_medio, 0), 2)), 0) into v_pecas
  from public.os_itens i join public.pecas p on p.id = i.peca_id
  where i.os_id = v_os.id and i.tenant_id = v_tenant;
  select coalesce(sum(coalesce(valor_pago, valor)), 0) into v_outros from public.lancamentos
  where custo_os_id = v_os.id and tenant_id = v_tenant and status <> 'cancelado';
  select coalesce(sum(greatest(c.valor - c.valor_liquido, 0)), 0) into v_taxas
  from public.cobrancas c join public.lancamentos l on l.id = c.lancamento_id
  where l.os_id = v_os.id and c.tenant_id = v_tenant and c.status in ('confirmada', 'recebida');
  select coalesce(sum(round(n.valor_total * coalesce((n.aliquotas ->> 'efetiva')::numeric, 0) / 100, 2)), 0) into v_imposto
  from public.notas_fiscais n
  where n.os_id = v_os.id and n.tenant_id = v_tenant and n.status = 'autorizada' and n.ambiente = 'producao'
    and n.finalidade in ('servico', 'venda');
  return jsonb_build_object('receita', v_receita, 'pecas', v_pecas, 'outros', v_outros, 'taxas', v_taxas,
    'imposto', v_imposto, 'lucro', v_receita - v_pecas - v_outros - v_taxas - v_imposto);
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
    'fiscal_forma_pagamento_os(uuid, uuid)', 'fiscal_gerar_notas(uuid, uuid)', 'fiscal_pendencias_nota(uuid, uuid)',
    'fiscal_reservar_envio(uuid, uuid)', 'faturamento_avaliar(uuid)', 'os_faturar_automatico()',
    'faturamento_reservar(uuid, uuid, int)', 'faturamento_preparar(uuid, uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'faturar_os(uuid, integer, date, boolean, boolean)', 'lancar_custo_os(uuid, text, text, numeric, date)', 'resultado_os(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
