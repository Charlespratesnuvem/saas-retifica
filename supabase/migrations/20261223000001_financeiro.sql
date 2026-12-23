-- =============================================================================
-- Fase 4 — Financeiro
-- Tabelas: lancamentos, integracoes_cobranca, integracoes_cobranca_credenciais,
-- cobranca_clientes, cobrancas, cobranca_eventos.
-- Lançamento só muda por função. A OS aprovada gera a conta a receber e a nota
-- de compra lançada gera as contas a pagar. O serviço de cobrança (Asaas ou
-- outro) dá baixa por webhook; as situações chegam aqui já traduzidas.
-- =============================================================================

create or replace function public.hoje_sp()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- -----------------------------------------------------------------------------
-- lancamentos (contas a receber e a pagar)
-- -----------------------------------------------------------------------------
create table public.lancamentos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  tipo text not null check (tipo in ('receber', 'pagar')),
  origem text not null default 'manual' check (origem in ('manual', 'os', 'nota_entrada')),
  descricao text not null check (length(trim(descricao)) between 2 and 200),
  categoria text not null check (categoria in (
    'servicos_pecas', 'venda_avulsa', 'outras_receitas',
    'compra_pecas', 'salarios', 'aluguel', 'contas_consumo', 'impostos', 'ferramentas_manutencao',
    'servicos_terceiros', 'taxas_bancarias', 'outras_despesas'
  )),
  valor numeric(14, 2) not null check (valor > 0),
  vencimento date not null,
  status text not null default 'aberto' check (status in ('aberto', 'pago', 'cancelado')),
  parcela smallint not null default 1 check (parcela >= 1),
  parcelas smallint not null default 1,
  grupo_id uuid not null default gen_random_uuid(),
  cliente_id uuid,
  fornecedor_id uuid,
  os_id uuid,
  nota_entrada_id uuid,
  pago_em date,
  valor_pago numeric(14, 2) check (valor_pago is null or valor_pago > 0),
  forma_pagamento text check (forma_pagamento in (
    'dinheiro', 'pix', 'boleto', 'cartao_credito', 'cartao_debito', 'transferencia', 'cheque', 'outro'
  )),
  -- Cobrança que deu a baixa; vazio em baixa manual.
  cobranca_id uuid,
  baixado_por uuid references auth.users (id),
  observacao text check (observacao is null or length(observacao) <= 1000),
  motivo_cancelamento text check (motivo_cancelamento is null or length(motivo_cancelamento) <= 500),
  busca text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  unique (tenant_id, id),
  foreign key (tenant_id, cliente_id) references public.clientes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, fornecedor_id) references public.fornecedores (tenant_id, id) on delete restrict,
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete restrict,
  foreign key (tenant_id, nota_entrada_id) references public.notas_entrada (tenant_id, id)
    on delete set null (nota_entrada_id),
  constraint lancamentos_parcela_valida check (parcela <= parcelas),
  constraint lancamentos_pago_completo check (
    (status = 'pago') = (pago_em is not null and valor_pago is not null and forma_pagamento is not null)
  ),
  constraint lancamentos_cobranca_so_pago check (cobranca_id is null or status = 'pago'),
  constraint lancamentos_partes check (
    (tipo = 'receber' and fornecedor_id is null and nota_entrada_id is null)
    or (tipo = 'pagar' and cliente_id is null and os_id is null)
  ),
  constraint lancamentos_categoria_do_tipo check (
    (tipo = 'receber') = (categoria in ('servicos_pecas', 'venda_avulsa', 'outras_receitas'))
  )
);

create index lancamentos_vencimento_idx on public.lancamentos (tenant_id, tipo, status, vencimento);
create index lancamentos_pagamento_idx on public.lancamentos (tenant_id, pago_em) where status = 'pago';
create index lancamentos_os_idx on public.lancamentos (tenant_id, os_id) where os_id is not null;
create index lancamentos_nota_idx on public.lancamentos (tenant_id, nota_entrada_id) where nota_entrada_id is not null;

create trigger lancamentos_updated_at before update on public.lancamentos
  for each row execute function public.set_updated_at();

create or replace function public.lancamentos_preparar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.busca := public.texto_busca(concat_ws(' ', new.descricao,
    (select nome from public.clientes where id = new.cliente_id),
    (select concat_ws(' ', nome, nome_fantasia) from public.fornecedores where id = new.fornecedor_id)));
  return new;
end;
$$;

create trigger lancamentos_preparar before insert or update of descricao, cliente_id, fornecedor_id
  on public.lancamentos for each row execute function public.lancamentos_preparar();

-- -----------------------------------------------------------------------------
-- Conexão com o serviço de cobrança
-- -----------------------------------------------------------------------------
create table public.integracoes_cobranca (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  -- Nome do adaptador em src/lib/cobranca. Livre de propósito: ligar outro
  -- serviço não exige migração.
  provedor text not null check (provedor ~ '^[a-z][a-z0-9_]{1,29}$'),
  ambiente text not null check (ambiente in ('teste', 'producao')),
  conta_externa_id text not null check (length(conta_externa_id) between 1 and 120),
  conta_nome text check (conta_nome is null or length(conta_nome) <= 160),
  ativo boolean not null default true,
  webhook_ok boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, provedor, ambiente, conta_externa_id)
);

create unique index integracoes_cobranca_ativa_key on public.integracoes_cobranca (tenant_id) where ativo;

create trigger integracoes_cobranca_updated_at before update on public.integracoes_cobranca
  for each row execute function public.set_updated_at();

-- Chave cifrada pelo servidor e hash do token do webhook. Nenhum usuário lê.
create table public.integracoes_cobranca_credenciais (
  integracao_id uuid primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  chave_cifrada text,
  webhook_token_hash text unique check (webhook_token_hash ~ '^[0-9a-f]{64}$'),
  webhook_externo_id text,
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, integracao_id) references public.integracoes_cobranca (tenant_id, id) on delete cascade
);

create table public.cobranca_clientes (
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  integracao_id uuid not null,
  cliente_id uuid not null,
  externo_id text not null,
  created_at timestamptz not null default now(),
  primary key (integracao_id, cliente_id),
  foreign key (tenant_id, integracao_id) references public.integracoes_cobranca (tenant_id, id) on delete cascade,
  foreign key (tenant_id, cliente_id) references public.clientes (tenant_id, id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- cobrancas
-- -----------------------------------------------------------------------------
create table public.cobrancas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  lancamento_id uuid not null,
  integracao_id uuid not null,
  externo_id text,
  metodo text not null check (metodo in ('livre', 'pix', 'boleto', 'cartao')),
  status text not null default 'criando' check (status in (
    'criando', 'pendente', 'vencida', 'confirmada', 'recebida', 'cancelada', 'estornada', 'contestada', 'erro'
  )),
  valor numeric(14, 2) not null check (valor > 0),
  valor_liquido numeric(14, 2),
  vencimento date not null,
  link_pagamento text,
  link_boleto text,
  pago_em date,
  alerta text,
  erro text,
  -- Pedido em andamento: impede dois cliques de criarem duas cobranças.
  tentativa_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  unique (tenant_id, id),
  unique (integracao_id, externo_id),
  foreign key (tenant_id, lancamento_id) references public.lancamentos (tenant_id, id) on delete restrict,
  foreign key (tenant_id, integracao_id) references public.integracoes_cobranca (tenant_id, id) on delete restrict
);

create unique index cobrancas_aberta_key on public.cobrancas (lancamento_id)
  where status in ('criando', 'pendente', 'vencida');
create index cobrancas_lancamento_idx on public.cobrancas (tenant_id, lancamento_id, created_at desc);

create trigger cobrancas_updated_at before update on public.cobrancas
  for each row execute function public.set_updated_at();

alter table public.lancamentos
  add foreign key (tenant_id, cobranca_id) references public.cobrancas (tenant_id, id) on delete restrict;

create table public.cobranca_eventos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  integracao_id uuid not null,
  evento_externo_id text not null,
  tipo text not null,
  cobranca_id uuid,
  payload jsonb not null,
  erro text,
  created_at timestamptz not null default now(),
  unique (integracao_id, evento_externo_id),
  foreign key (tenant_id, integracao_id) references public.integracoes_cobranca (tenant_id, id) on delete cascade,
  foreign key (tenant_id, cobranca_id) references public.cobrancas (tenant_id, id) on delete set null (cobranca_id)
);

create index cobranca_eventos_erro_idx on public.cobranca_eventos (tenant_id, created_at desc) where erro is not null;

-- -----------------------------------------------------------------------------
-- Auditoria
-- -----------------------------------------------------------------------------
create trigger lancamentos_audit after insert or update or delete on public.lancamentos
  for each row execute function public.audit_trigger();
create trigger integracoes_cobranca_audit after insert or update or delete on public.integracoes_cobranca
  for each row execute function public.audit_trigger();
create trigger cobrancas_audit after insert or update or delete on public.cobrancas
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS: só leitura. Atendente vê apenas o que é a receber; técnico não vê nada.
-- -----------------------------------------------------------------------------
alter table public.lancamentos enable row level security;
alter table public.integracoes_cobranca enable row level security;
alter table public.integracoes_cobranca_credenciais enable row level security;
alter table public.cobranca_clientes enable row level security;
alter table public.cobrancas enable row level security;
alter table public.cobranca_eventos enable row level security;

create policy lancamentos_select on public.lancamentos for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (
      (select public.has_role(array['owner', 'admin', 'financeiro', 'contador']))
      or (tipo = 'receber' and (select public.has_role(array['atendente'])))
    )
  );
create policy cobrancas_select on public.cobrancas for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador', 'atendente']))
  );
create policy integracoes_cobranca_select on public.integracoes_cobranca for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador', 'atendente']))
  );

revoke insert, update, delete on public.lancamentos, public.cobrancas, public.integracoes_cobranca from authenticated;
revoke all on public.integracoes_cobranca_credenciais, public.cobranca_clientes, public.cobranca_eventos
  from authenticated;
revoke all on public.lancamentos, public.cobrancas, public.integracoes_cobranca,
  public.integracoes_cobranca_credenciais, public.cobranca_clientes, public.cobranca_eventos from anon;

-- -----------------------------------------------------------------------------
-- Lançamentos: funções do dia a dia
-- -----------------------------------------------------------------------------
create or replace function public.pode_mexer_lancamento(p_tipo text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role(array['owner', 'admin', 'financeiro'])
    or (p_tipo = 'receber' and public.has_role(array['atendente']))
$$;

-- Trava e devolve um lançamento aberto e sem cobrança em andamento.
create or replace function public.lancamento_para_mexer(p_id uuid)
returns public.lancamentos
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lancamentos%rowtype;
begin
  select * into v from public.lancamentos
  where id = p_id and tenant_id = public.current_tenant_id()
  for update;
  if v.id is null then
    raise exception 'Conta não encontrada' using errcode = 'P0002';
  end if;
  if not public.pode_mexer_lancamento(v.tipo) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  if v.status <> 'aberto' then
    raise exception 'Esta conta já está %', case v.status when 'pago' then 'paga' else 'cancelada' end
      using errcode = '22023';
  end if;
  if exists (
    select 1 from public.cobrancas
    where lancamento_id = v.id and status in ('criando', 'pendente', 'vencida')
  ) then
    raise exception 'Esta conta tem uma cobrança aberta. Cancele a cobrança antes.' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- modo: unico, parcelado (divide o valor) ou repetir (mesmo valor todo mês).
create or replace function public.criar_lancamento(p_dados jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_tipo text := p_dados ->> 'tipo';
  v_modo text := coalesce(p_dados ->> 'modo', 'unico');
  v_n int := coalesce((p_dados ->> 'quantidade')::int, 1);
  v_valor numeric := round((p_dados ->> 'valor')::numeric, 2);
  v_venc date := (p_dados ->> 'vencimento')::date;
  v_cliente uuid := nullif(p_dados ->> 'cliente_id', '')::uuid;
  v_fornecedor uuid := nullif(p_dados ->> 'fornecedor_id', '')::uuid;
  v_grupo uuid := gen_random_uuid();
  v_base numeric;
  v_id uuid;
  v_primeiro uuid;
begin
  if v_tenant is null then
    raise exception 'Nenhuma empresa ativa' using errcode = '42501';
  end if;
  if v_tipo is null or v_tipo not in ('receber', 'pagar') then
    raise exception 'Escolha se a conta é a receber ou a pagar' using errcode = '22023';
  end if;
  if not public.pode_mexer_lancamento(v_tipo) then
    raise exception 'Seu papel não permite lançar esta conta' using errcode = '42501';
  end if;
  if v_modo = 'unico' then
    v_n := 1;
  elsif v_modo not in ('parcelado', 'repetir') or v_n not between 2 and 60 then
    raise exception 'Informe de 2 a 60 meses' using errcode = '22023';
  end if;
  if v_valor is null or v_valor <= 0 or v_venc is null then
    raise exception 'Informe o valor e o vencimento' using errcode = '22023';
  end if;
  v_base := case when v_modo = 'parcelado' then trunc(v_valor / v_n, 2) else v_valor end;
  if v_base <= 0 then
    raise exception 'O valor é pequeno demais para tantas parcelas' using errcode = '22023';
  end if;
  if v_cliente is not null
     and not exists (select 1 from public.clientes where id = v_cliente and tenant_id = v_tenant) then
    raise exception 'Cliente não encontrado' using errcode = 'P0002';
  end if;
  if v_fornecedor is not null
     and not exists (select 1 from public.fornecedores where id = v_fornecedor and tenant_id = v_tenant) then
    raise exception 'Fornecedor não encontrado' using errcode = 'P0002';
  end if;

  for i in 1..v_n loop
    insert into public.lancamentos (
      tenant_id, tipo, descricao, categoria, valor, vencimento, parcela, parcelas, grupo_id,
      cliente_id, fornecedor_id, observacao
    )
    values (
      v_tenant, v_tipo, trim(p_dados ->> 'descricao'), p_dados ->> 'categoria',
      case when v_modo = 'parcelado' and i = v_n then v_valor - v_base * (v_n - 1) else v_base end,
      (v_venc + make_interval(months => i - 1))::date, i, v_n, v_grupo,
      case when v_tipo = 'receber' then v_cliente end,
      case when v_tipo = 'pagar' then v_fornecedor end,
      nullif(trim(p_dados ->> 'observacao'), '')
    )
    returning id into v_id;
    v_primeiro := coalesce(v_primeiro, v_id);
  end loop;
  return v_primeiro;
end;
$$;

-- Conta que veio da OS ou da nota mantém o valor de origem.
create or replace function public.editar_lancamento(
  p_id uuid,
  p_descricao text,
  p_categoria text,
  p_valor numeric,
  p_vencimento date,
  p_observacao text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lancamentos%rowtype := public.lancamento_para_mexer(p_id);
begin
  if p_valor is null or p_valor <= 0 or p_vencimento is null then
    raise exception 'Informe o valor e o vencimento' using errcode = '22023';
  end if;
  if v.origem <> 'manual' and round(p_valor, 2) <> v.valor then
    raise exception 'O valor desta conta vem da %. Use desconto na baixa ou parcele a conta.',
      case v.origem when 'os' then 'OS' else 'nota de compra' end using errcode = '22023';
  end if;
  update public.lancamentos set
    descricao = trim(p_descricao),
    categoria = p_categoria,
    valor = round(p_valor, 2),
    vencimento = p_vencimento,
    observacao = nullif(trim(p_observacao), '')
  where id = v.id;
end;
$$;

-- Entrada (opcional, vence hoje) + N parcelas mensais. A soma não muda.
create or replace function public.parcelar_lancamento(
  p_id uuid,
  p_quantidade integer,
  p_primeiro_vencimento date,
  p_entrada numeric default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lancamentos%rowtype := public.lancamento_para_mexer(p_id);
  v_entrada numeric := coalesce(round(p_entrada, 2), 0);
  v_tem int := case when coalesce(round(p_entrada, 2), 0) > 0 then 1 else 0 end;
  v_total int;
  v_resto numeric;
  v_base numeric;
  v_valor numeric;
  v_venc date;
begin
  if p_quantidade is null or p_quantidade not between 1 and 60 or p_quantidade + v_tem < 2 then
    raise exception 'Informe de 2 a 60 parcelas, ou uma entrada e pelo menos 1 parcela' using errcode = '22023';
  end if;
  if p_primeiro_vencimento is null then
    raise exception 'Informe o vencimento da primeira parcela' using errcode = '22023';
  end if;
  if v_entrada < 0 or v_entrada >= v.valor then
    raise exception 'A entrada precisa ser menor que o valor da conta' using errcode = '22023';
  end if;
  v_total := p_quantidade + v_tem;
  v_resto := v.valor - v_entrada;
  v_base := trunc(v_resto / p_quantidade, 2);
  if v_base <= 0 then
    raise exception 'O valor é pequeno demais para tantas parcelas' using errcode = '22023';
  end if;

  for i in 1..v_total loop
    if v_tem = 1 and i = 1 then
      v_valor := v_entrada;
      v_venc := public.hoje_sp();
    else
      v_valor := case when i = v_total then v_resto - v_base * (p_quantidade - 1) else v_base end;
      v_venc := (p_primeiro_vencimento + make_interval(months => i - 1 - v_tem))::date;
    end if;
    if i = 1 then
      update public.lancamentos set valor = v_valor, vencimento = v_venc, parcela = 1, parcelas = v_total
      where id = v.id;
    else
      insert into public.lancamentos (
        tenant_id, tipo, origem, descricao, categoria, valor, vencimento, parcela, parcelas, grupo_id,
        cliente_id, fornecedor_id, os_id, nota_entrada_id, observacao
      )
      values (
        v.tenant_id, v.tipo, v.origem, v.descricao, v.categoria, v_valor, v_venc, i, v_total, v.grupo_id,
        v.cliente_id, v.fornecedor_id, v.os_id, v.nota_entrada_id, v.observacao
      );
    end if;
  end loop;
end;
$$;

-- p_restante (só quando o valor é menor): 'desconto' ou 'aberto'.
create or replace function public.baixar_lancamento(
  p_id uuid,
  p_valor numeric,
  p_data date,
  p_forma text,
  p_restante text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lancamentos%rowtype := public.lancamento_para_mexer(p_id);
  v_valor numeric := round(p_valor, 2);
begin
  if v_valor is null or v_valor <= 0 then
    raise exception 'Informe o valor' using errcode = '22023';
  end if;
  if p_data is null or p_data > public.hoje_sp() then
    raise exception 'A data do pagamento não pode ser no futuro' using errcode = '22023';
  end if;
  if p_forma is null then
    raise exception 'Escolha a forma de pagamento' using errcode = '22023';
  end if;
  if v_valor < v.valor and (p_restante is null or p_restante not in ('desconto', 'aberto')) then
    raise exception 'O valor é menor que o da conta. Escolha entre dar desconto ou manter o restante em aberto.'
      using errcode = '22023';
  end if;

  if v_valor < v.valor and p_restante = 'aberto' then
    insert into public.lancamentos (
      tenant_id, tipo, origem, descricao, categoria, valor, vencimento, parcela, parcelas, grupo_id,
      cliente_id, fornecedor_id, os_id, nota_entrada_id, observacao
    )
    values (
      v.tenant_id, v.tipo, v.origem, v.descricao, v.categoria, v.valor - v_valor, v.vencimento, v.parcela, v.parcelas,
      v.grupo_id, v.cliente_id, v.fornecedor_id, v.os_id, v.nota_entrada_id,
      'Restante de um pagamento parcial'
    );
    update public.lancamentos set valor = v_valor where id = v.id;
  end if;

  update public.lancamentos set
    status = 'pago', pago_em = p_data, valor_pago = v_valor, forma_pagamento = p_forma, baixado_por = auth.uid()
  where id = v.id;
end;
$$;

create or replace function public.desfazer_baixa(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lancamentos%rowtype;
begin
  if not public.has_role(array['owner', 'admin', 'financeiro']) then
    raise exception 'Seu papel não permite desfazer pagamentos' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe o motivo' using errcode = '22023';
  end if;
  select * into v from public.lancamentos
  where id = p_id and tenant_id = public.current_tenant_id() for update;
  if v.id is null then
    raise exception 'Conta não encontrada' using errcode = 'P0002';
  end if;
  if v.status <> 'pago' then
    raise exception 'Esta conta não está paga' using errcode = '22023';
  end if;
  if v.cobranca_id is not null then
    raise exception 'Este pagamento veio da cobrança online. Faça o estorno no serviço de cobrança.'
      using errcode = '22023';
  end if;
  update public.lancamentos set
    status = 'aberto', pago_em = null, valor_pago = null, forma_pagamento = null, baixado_por = null,
    observacao = left(concat_ws(E'\n', v.observacao, 'Pagamento desfeito: ' || trim(p_motivo)), 1000)
  where id = v.id;
end;
$$;

create or replace function public.cancelar_lancamento(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.lancamentos%rowtype := public.lancamento_para_mexer(p_id);
begin
  -- Perdoar uma conta de OS ou de nota é decisão de quem cuida do financeiro.
  if v.origem <> 'manual' and not public.has_role(array['owner', 'admin', 'financeiro']) then
    raise exception 'Seu papel não permite cancelar esta conta' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe o motivo' using errcode = '22023';
  end if;
  update public.lancamentos set status = 'cancelado', motivo_cancelamento = left(trim(p_motivo), 500)
  where id = v.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- OS → conta a receber
-- -----------------------------------------------------------------------------
create or replace function public.financeiro_gerar_da_os(p_os_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_os public.ordens_servico%rowtype;
  v_total numeric;
  v_id uuid;
begin
  select * into v_os from public.ordens_servico where id = p_os_id;
  v_total := round((v_os.orcamento_snapshot ->> 'total')::numeric, 2);
  if v_os.tipo <> 'normal' or coalesce(v_total, 0) <= 0 then
    return null;
  end if;
  if exists (select 1 from public.lancamentos where os_id = v_os.id and status <> 'cancelado') then
    return null;
  end if;
  insert into public.lancamentos (
    tenant_id, tipo, origem, descricao, categoria, valor, vencimento, cliente_id, os_id
  )
  values (
    v_os.tenant_id, 'receber', 'os', 'OS ' || lpad(v_os.numero::text, 5, '0'), 'servicos_pecas', v_total,
    greatest(
      coalesce(v_os.previsao_entrega, public.hoje_sp() + coalesce(v_os.orcamento_prazo_dias::int, 7)),
      public.hoje_sp()
    ),
    v_os.cliente_id, v_os.id
  )
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.os_movimentar_financeiro()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is not distinct from old.status then
    return null;
  end if;
  if new.status = 'aprovada' then
    perform public.financeiro_gerar_da_os(new.id);
  elsif new.status = 'cancelada' then
    update public.lancamentos l set status = 'cancelado', motivo_cancelamento = 'OS cancelada'
    where l.os_id = new.id and l.status = 'aberto'
      and not exists (
        select 1 from public.cobrancas c
        where c.lancamento_id = l.id and c.status in ('criando', 'pendente', 'vencida')
      );
  end if;
  return null;
end;
$$;

create trigger ordens_servico_financeiro after update of status on public.ordens_servico
  for each row execute function public.os_movimentar_financeiro();

-- Botão para OS aprovada antes do módulo ou com a conta cancelada por engano.
create or replace function public.gerar_receber_os(p_os_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_id uuid;
begin
  if not public.pode_mexer_lancamento('receber') then
    raise exception 'Seu papel não permite lançar contas' using errcode = '42501';
  end if;
  select status into v_status from public.ordens_servico
  where id = p_os_id and tenant_id = public.current_tenant_id() for update;
  if v_status is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_status not in ('aprovada', 'em_execucao', 'pronta', 'entregue') then
    raise exception 'A conta a receber nasce quando o orçamento é aprovado' using errcode = '22023';
  end if;
  v_id := public.financeiro_gerar_da_os(p_os_id);
  if v_id is null then
    raise exception 'Esta OS já tem conta a receber ou não tem valor a cobrar' using errcode = '22023';
  end if;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Nota de compra → contas a pagar
-- -----------------------------------------------------------------------------
create or replace function public.nota_movimentar_financeiro()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grupo uuid := gen_random_uuid();
  v_n int;
  v_i int := 0;
  v_dup record;
  v_desc text := 'NF ' || new.numero || ' · ' ||
    (select left(coalesce(nome_fantasia, nome), 150) from public.fornecedores where id = new.fornecedor_id);
  v_emissao date := (new.emissao at time zone 'America/Sao_Paulo')::date;
begin
  if new.status is not distinct from old.status then
    return null;
  end if;
  if new.status = 'conferencia' then
    if exists (select 1 from public.lancamentos where nota_entrada_id = new.id and status = 'pago') then
      raise exception 'Esta nota tem conta a pagar já paga. Desfaça o pagamento no Financeiro antes de estornar.'
        using errcode = '22023';
    end if;
    update public.lancamentos set status = 'cancelado', motivo_cancelamento = 'Nota de compra estornada'
    where nota_entrada_id = new.id and status = 'aberto';
    return null;
  end if;

  select count(*) into v_n from jsonb_array_elements(new.duplicatas) d where (d ->> 'valor')::numeric > 0;
  if v_n > 0 then
    for v_dup in
      select round((d ->> 'valor')::numeric, 2) as valor,
        case when d ->> 'vencimento' ~ '^\d{4}-\d{2}-\d{2}$' then (d ->> 'vencimento')::date else v_emissao end as venc
      from jsonb_array_elements(new.duplicatas) d
      where (d ->> 'valor')::numeric > 0
      order by 2
    loop
      v_i := v_i + 1;
      insert into public.lancamentos (
        tenant_id, tipo, origem, descricao, categoria, valor, vencimento, parcela, parcelas, grupo_id,
        fornecedor_id, nota_entrada_id
      )
      values (new.tenant_id, 'pagar', 'nota_entrada', v_desc, 'compra_pecas', v_dup.valor, v_dup.venc, v_i, v_n,
        v_grupo, new.fornecedor_id, new.id);
    end loop;
  elsif new.valor_total > 0 then
    insert into public.lancamentos (
      tenant_id, tipo, origem, descricao, categoria, valor, vencimento, fornecedor_id, nota_entrada_id
    )
    values (new.tenant_id, 'pagar', 'nota_entrada', v_desc, 'compra_pecas', new.valor_total, v_emissao,
      new.fornecedor_id, new.id);
  end if;
  return null;
end;
$$;

create trigger notas_entrada_financeiro after update of status on public.notas_entrada
  for each row execute function public.nota_movimentar_financeiro();

-- -----------------------------------------------------------------------------
-- Resumo (respeita o RLS: atendente só soma o que é a receber)
-- -----------------------------------------------------------------------------
create or replace function public.indicadores_financeiro(p_inicio date, p_fim date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'recebido', coalesce(sum(l.valor_pago) filter (where l.tipo = 'receber' and l.pago_em between p_inicio and p_fim), 0),
    'pago', coalesce(sum(l.valor_pago) filter (where l.tipo = 'pagar' and l.pago_em between p_inicio and p_fim), 0),
    'taxas', coalesce(sum(greatest(c.valor - c.valor_liquido, 0))
      filter (where l.tipo = 'receber' and l.pago_em between p_inicio and p_fim), 0),
    'a_receber', coalesce(sum(l.valor) filter (
      where l.tipo = 'receber' and l.status = 'aberto' and l.vencimento between p_inicio and p_fim), 0),
    'a_pagar', coalesce(sum(l.valor) filter (
      where l.tipo = 'pagar' and l.status = 'aberto' and l.vencimento between p_inicio and p_fim), 0),
    'receber_atrasado', coalesce(sum(l.valor) filter (
      where l.tipo = 'receber' and l.status = 'aberto' and l.vencimento < public.hoje_sp()), 0),
    'pagar_atrasado', coalesce(sum(l.valor) filter (
      where l.tipo = 'pagar' and l.status = 'aberto' and l.vencimento < public.hoje_sp()), 0)
  )
  from public.lancamentos l
  left join public.cobrancas c on c.id = l.cobranca_id
  where l.tenant_id = (select public.current_tenant_id()) and l.status <> 'cancelado'
$$;

-- -----------------------------------------------------------------------------
-- Cobrança: o usuário inicia; o servidor fala com o serviço e grava o resultado
-- -----------------------------------------------------------------------------

-- Reserva a cobrança antes de falar com o serviço. Se a tentativa anterior
-- ficou sem resposta, devolve a mesma cobrança para continuar.
create or replace function public.iniciar_cobranca(p_lancamento_id uuid, p_metodo text, p_vencimento date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v public.lancamentos%rowtype;
  v_cob public.cobrancas%rowtype;
  v_integracao uuid;
  v_venc date;
  v_id uuid;
begin
  select * into v from public.lancamentos where id = p_lancamento_id and tenant_id = v_tenant for update;
  if v.id is null then
    raise exception 'Conta não encontrada' using errcode = 'P0002';
  end if;
  if v.tipo <> 'receber' or not public.pode_mexer_lancamento('receber') then
    raise exception 'Seu papel não permite cobrar esta conta' using errcode = '42501';
  end if;
  if v.status <> 'aberto' then
    raise exception 'Só uma conta aberta pode ser cobrada' using errcode = '22023';
  end if;
  if v.cliente_id is null then
    raise exception 'Esta conta não tem cliente. A cobrança online precisa do nome e do documento.' using errcode = '22023';
  end if;

  select * into v_cob from public.cobrancas
  where lancamento_id = v.id and status in ('criando', 'pendente', 'vencida') for update;
  if v_cob.id is not null then
    if v_cob.status <> 'criando' then
      raise exception 'Esta conta já tem uma cobrança aberta' using errcode = '22023';
    end if;
    if v_cob.tentativa_em > now() - interval '2 minutes' then
      raise exception 'A cobrança está sendo criada. Aguarde um instante.' using errcode = '22023';
    end if;
    update public.cobrancas set tentativa_em = now(), erro = null where id = v_cob.id;
    return v_cob.id;
  end if;

  select id into v_integracao from public.integracoes_cobranca where tenant_id = v_tenant and ativo;
  if v_integracao is null then
    raise exception 'Conecte um serviço de cobrança em Configurações antes de cobrar' using errcode = '22023';
  end if;
  v_venc := coalesce(p_vencimento, greatest(v.vencimento, public.hoje_sp()));
  if v_venc < public.hoje_sp() then
    raise exception 'O vencimento da cobrança não pode ser no passado' using errcode = '22023';
  end if;
  insert into public.cobrancas (tenant_id, lancamento_id, integracao_id, metodo, valor, vencimento, tentativa_em)
  values (v_tenant, v.id, v_integracao, p_metodo, v.valor, v_venc, now())
  returning id into v_id;
  return v_id;
end;
$$;

-- Leva a cobrança para a situação informada e reflete na conta a receber.
-- Sem p_forcar, uma situação antiga não desfaz uma mais nova.
create or replace function public.cobranca_aplicar_situacao(
  p_cobranca_id uuid,
  p_status text,
  p_dados jsonb,
  p_forcar boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.cobrancas%rowtype;
  v_lanc public.lancamentos%rowtype;
  v_aplica boolean;
  v_pago_em date;
  v_forma text;
  v_valor numeric;
begin
  select * into v from public.cobrancas where id = p_cobranca_id for update;
  if v.id is null then
    raise exception 'Cobrança não encontrada' using errcode = 'P0002';
  end if;
  select * into v_lanc from public.lancamentos where id = v.lancamento_id for update;

  v_aplica := p_forcar or case p_status
    when 'pendente' then v.status in ('criando', 'pendente')
      or (v.status = 'vencida' and (p_dados ->> 'vencimento')::date >= public.hoje_sp())
    when 'vencida' then v.status in ('criando', 'pendente')
    when 'cancelada' then v.status in ('criando', 'pendente', 'vencida', 'erro')
    when 'confirmada' then v.status not in ('recebida', 'estornada')
    when 'recebida' then v.status <> 'estornada'
    when 'estornada' then true
    when 'contestada' then v.status <> 'estornada'
    else false
  end;

  v_valor := coalesce(round((p_dados ->> 'valor')::numeric, 2), v.valor);
  update public.cobrancas set
    externo_id = coalesce(externo_id, p_dados ->> 'externo_id'),
    link_pagamento = coalesce(p_dados ->> 'link_pagamento', link_pagamento),
    link_boleto = coalesce(p_dados ->> 'link_boleto', link_boleto),
    alerta = coalesce(p_dados ->> 'alerta', alerta),
    tentativa_em = null
  where id = v.id;
  if p_status is null or not v_aplica then
    return;
  end if;

  v_pago_em := case when p_status in ('confirmada', 'recebida')
    then coalesce(v.pago_em, (p_dados ->> 'pago_em')::date, public.hoje_sp()) end;
  update public.cobrancas set
    status = p_status,
    erro = null,
    valor = v_valor,
    valor_liquido = coalesce(round((p_dados ->> 'valor_liquido')::numeric, 2), valor_liquido),
    vencimento = coalesce((p_dados ->> 'vencimento')::date, vencimento),
    pago_em = coalesce(v_pago_em, case when p_status = 'contestada' then pago_em end)
  where id = v.id;

  if p_status in ('confirmada', 'recebida') then
    if v_lanc.status = 'aberto' then
      v_forma := coalesce(p_dados ->> 'forma', case v.metodo
        when 'pix' then 'pix' when 'boleto' then 'boleto' when 'cartao' then 'cartao_credito' else 'outro' end);
      update public.lancamentos set
        status = 'pago', pago_em = v_pago_em, valor_pago = v_valor, forma_pagamento = v_forma,
        cobranca_id = v.id, baixado_por = null
      where id = v_lanc.id;
    elsif v_lanc.cobranca_id is distinct from v.id then
      update public.cobrancas set alerta = format(
        'O cliente pagou esta cobrança, mas a conta já estava %s. Confira se é preciso devolver o valor.',
        case v_lanc.status when 'pago' then 'paga' else 'cancelada' end)
      where id = v.id;
    end if;
  elsif p_status in ('pendente', 'vencida', 'cancelada', 'estornada') and v_lanc.cobranca_id = v.id then
    update public.lancamentos set
      status = 'aberto', pago_em = null, valor_pago = null, forma_pagamento = null, cobranca_id = null
    where id = v_lanc.id;
    update public.cobrancas set alerta = 'O pagamento foi estornado e a conta voltou a ficar aberta.'
    where id = v.id;
  elsif p_status = 'contestada' then
    update public.cobrancas set alerta = 'O cliente contestou este pagamento no cartão. Acompanhe no serviço de cobrança.'
    where id = v.id;
  end if;
end;
$$;

-- Resultado do pedido feito pelo servidor (criação, consulta ou cancelamento).
create or replace function public.cobranca_gravar_situacao(
  p_tenant uuid, p_cobranca_id uuid, p_status text, p_dados jsonb, p_forcar boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.cobrancas where id = p_cobranca_id and tenant_id = p_tenant) then
    raise exception 'Cobrança não encontrada' using errcode = 'P0002';
  end if;
  perform public.cobranca_aplicar_situacao(p_cobranca_id, p_status, p_dados, p_forcar);
end;
$$;

-- Definitivo: o serviço recusou e nada foi criado. Senão, fica para tentar de novo.
create or replace function public.cobranca_falhou(p_tenant uuid, p_cobranca_id uuid, p_erro text, p_definitivo boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.cobrancas set
    status = case when p_definitivo then 'erro' else status end,
    erro = left(p_erro, 500),
    tentativa_em = null
  where id = p_cobranca_id and tenant_id = p_tenant and status = 'criando'
$$;

-- Aviso do serviço de cobrança. A conexão vem do hash do token, nunca do corpo.
-- p_status nulo = evento que só é guardado.
create or replace function public.receber_evento_cobranca(
  p_provedor text,
  p_token_hash text,
  p_evento_id text,
  p_tipo text,
  p_status text,
  p_referencia text,
  p_dados jsonb,
  p_forcar boolean,
  p_payload jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_int public.integracoes_cobranca%rowtype;
  v_evento uuid;
  v_cobranca uuid;
begin
  select i.* into v_int
  from public.integracoes_cobranca_credenciais c
  join public.integracoes_cobranca i on i.id = c.integracao_id
  where c.webhook_token_hash = p_token_hash and i.provedor = p_provedor;
  if v_int.id is null then
    raise exception 'Token inválido' using errcode = '42501';
  end if;

  insert into public.cobranca_eventos (tenant_id, integracao_id, evento_externo_id, tipo, payload)
  values (v_int.tenant_id, v_int.id, p_evento_id, p_tipo, p_payload)
  on conflict (integracao_id, evento_externo_id) do nothing
  returning id into v_evento;
  if v_evento is null then
    return 'repetido';
  end if;

  select id into v_cobranca from public.cobrancas
  where integracao_id = v_int.id
    and (externo_id = p_dados ->> 'externo_id' or (externo_id is null and id::text = p_referencia))
  order by (externo_id is not null) desc limit 1;
  if v_cobranca is null then
    return 'ignorado'; -- cobrança criada fora do sistema
  end if;
  update public.cobranca_eventos set cobranca_id = v_cobranca where id = v_evento;

  begin
    perform public.cobranca_aplicar_situacao(v_cobranca, p_status, p_dados, p_forcar);
  exception when others then
    update public.cobranca_eventos set erro = left(sqlerrm, 500) where id = v_evento;
    return 'erro';
  end;
  return 'processado';
end;
$$;

-- Grava a conexão já conferida pelo servidor. Mesma conta = atualiza a chave;
-- conta nova = conexão nova, e a antiga segue recebendo avisos.
create or replace function public.salvar_integracao_cobranca(
  p_tenant uuid,
  p_provedor text,
  p_ambiente text,
  p_conta_externa_id text,
  p_conta_nome text,
  p_chave_cifrada text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  update public.integracoes_cobranca set ativo = false where tenant_id = p_tenant and ativo;
  insert into public.integracoes_cobranca (tenant_id, provedor, ambiente, conta_externa_id, conta_nome)
  values (p_tenant, p_provedor, p_ambiente, p_conta_externa_id, p_conta_nome)
  on conflict (tenant_id, provedor, ambiente, conta_externa_id)
  do update set ativo = true, conta_nome = excluded.conta_nome
  returning id into v_id;
  insert into public.integracoes_cobranca_credenciais (integracao_id, tenant_id, chave_cifrada)
  values (v_id, p_tenant, p_chave_cifrada)
  on conflict (integracao_id) do update set chave_cifrada = excluded.chave_cifrada, updated_at = now();
  return v_id;
end;
$$;

-- Desliga a conexão e apaga a chave. O webhook continua valendo para que
-- cobranças já enviadas ainda deem baixa.
create or replace function public.desconectar_cobranca()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Só o dono ou o administrador desconectam o serviço de cobrança' using errcode = '42501';
  end if;
  update public.integracoes_cobranca set ativo = false
  where tenant_id = public.current_tenant_id() and ativo
  returning id into v_id;
  if v_id is null then
    raise exception 'Nenhum serviço de cobrança conectado' using errcode = '22023';
  end if;
  update public.integracoes_cobranca_credenciais set chave_cifrada = null, updated_at = now()
  where integracao_id = v_id;
end;
$$;

-- Avisos que chegaram e não puderam ser processados nos últimos 30 dias.
create or replace function public.avisos_cobranca_com_erro()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.cobranca_eventos
  where tenant_id = public.current_tenant_id() and public.has_role(array['owner', 'admin'])
    and erro is not null and created_at > now() - interval '30 days'
$$;

-- -----------------------------------------------------------------------------
-- Permissões das funções
-- -----------------------------------------------------------------------------
revoke execute on function public.lancamentos_preparar() from public, authenticated, anon;
revoke execute on function public.lancamento_para_mexer(uuid) from public, authenticated, anon;
revoke execute on function public.financeiro_gerar_da_os(uuid) from public, authenticated, anon;
revoke execute on function public.os_movimentar_financeiro() from public, authenticated, anon;
revoke execute on function public.nota_movimentar_financeiro() from public, authenticated, anon;
revoke execute on function public.cobranca_aplicar_situacao(uuid, text, jsonb, boolean) from public, authenticated, anon;
revoke execute on function public.cobranca_gravar_situacao(uuid, uuid, text, jsonb, boolean) from public, authenticated, anon;
revoke execute on function public.cobranca_falhou(uuid, uuid, text, boolean) from public, authenticated, anon;
revoke execute on function public.receber_evento_cobranca(text, text, text, text, text, text, jsonb, boolean, jsonb)
  from public, authenticated, anon;
revoke execute on function public.salvar_integracao_cobranca(uuid, text, text, text, text, text)
  from public, authenticated, anon;

revoke execute on function public.hoje_sp() from public, anon;
revoke execute on function public.pode_mexer_lancamento(text) from public, anon;
revoke execute on function public.criar_lancamento(jsonb) from public, anon;
revoke execute on function public.editar_lancamento(uuid, text, text, numeric, date, text) from public, anon;
revoke execute on function public.parcelar_lancamento(uuid, integer, date, numeric) from public, anon;
revoke execute on function public.baixar_lancamento(uuid, numeric, date, text, text) from public, anon;
revoke execute on function public.desfazer_baixa(uuid, text) from public, anon;
revoke execute on function public.cancelar_lancamento(uuid, text) from public, anon;
revoke execute on function public.gerar_receber_os(uuid) from public, anon;
revoke execute on function public.indicadores_financeiro(date, date) from public, anon;
revoke execute on function public.iniciar_cobranca(uuid, text, date) from public, anon;
revoke execute on function public.desconectar_cobranca() from public, anon;
revoke execute on function public.avisos_cobranca_com_erro() from public, anon;

grant execute on function public.hoje_sp() to authenticated, service_role;
grant execute on function public.pode_mexer_lancamento(text) to authenticated;
grant execute on function public.criar_lancamento(jsonb) to authenticated;
grant execute on function public.editar_lancamento(uuid, text, text, numeric, date, text) to authenticated;
grant execute on function public.parcelar_lancamento(uuid, integer, date, numeric) to authenticated;
grant execute on function public.baixar_lancamento(uuid, numeric, date, text, text) to authenticated;
grant execute on function public.desfazer_baixa(uuid, text) to authenticated;
grant execute on function public.cancelar_lancamento(uuid, text) to authenticated;
grant execute on function public.gerar_receber_os(uuid) to authenticated;
grant execute on function public.indicadores_financeiro(date, date) to authenticated;
grant execute on function public.iniciar_cobranca(uuid, text, date) to authenticated;
grant execute on function public.desconectar_cobranca() to authenticated;
grant execute on function public.avisos_cobranca_com_erro() to authenticated;

grant execute on function public.cobranca_gravar_situacao(uuid, uuid, text, jsonb, boolean) to service_role;
grant execute on function public.cobranca_falhou(uuid, uuid, text, boolean) to service_role;
grant execute on function public.receber_evento_cobranca(text, text, text, text, text, text, jsonb, boolean, jsonb)
  to service_role;
grant execute on function public.salvar_integracao_cobranca(uuid, text, text, text, text, text) to service_role;

-- -----------------------------------------------------------------------------
-- OS aprovadas antes deste módulo e ainda não entregues
-- -----------------------------------------------------------------------------
do $$
begin
  perform public.financeiro_gerar_da_os(id) from public.ordens_servico
  where status in ('aprovada', 'em_execucao', 'pronta');
end;
$$;
