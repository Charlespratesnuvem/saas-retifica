-- =============================================================================
-- Fase 3 — Peças e Estoque
-- Tabelas: pecas, pecas_aplicacoes, estoque_movimentos, fornecedores,
-- notas_entrada, notas_entrada_itens, pecas_fornecedor_codigos, canais_venda,
-- canais_venda_credenciais, pecas_anuncios. Colunas de estoque em os_itens.
-- Saldo e custo médio só mudam por movimento (funções). O saldo nunca fica
-- negativo. Só peça da retífica mexe no estoque; peça do cliente não.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- pecas
-- -----------------------------------------------------------------------------
create table public.pecas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  codigo text not null check (length(trim(codigo)) between 1 and 30),
  descricao text not null check (length(trim(descricao)) between 2 and 160),
  fabricante text check (fabricante is null or length(fabricante) <= 80),
  codigo_fabricante text check (codigo_fabricante is null or length(codigo_fabricante) <= 60),
  aplicacao text check (aplicacao is null or length(aplicacao) <= 500),
  unidade text not null default 'un' check (length(trim(unidade)) between 1 and 10),
  localizacao text check (localizacao is null or length(localizacao) <= 60),
  estoque_minimo numeric(12, 3) not null default 0 check (estoque_minimo >= 0),
  -- Mantidos pelo banco (movimentos).
  saldo numeric(12, 3) not null default 0 check (saldo >= 0),
  custo_medio numeric(14, 4) not null default 0 check (custo_medio >= 0),
  ultimo_custo numeric(14, 4) check (ultimo_custo is null or ultimo_custo >= 0),
  -- Tabela de preço por perfil (vazio = usa o preço do cliente final).
  preco_venda numeric(12, 2) check (preco_venda is null or preco_venda >= 0),
  preco_oficina numeric(12, 2) check (preco_oficina is null or preco_oficina >= 0),
  preco_frotista numeric(12, 2) check (preco_frotista is null or preco_frotista >= 0),
  -- Dados fiscais (NF-e na Fase 5).
  ncm text check (ncm is null or ncm ~ '^[0-9]{8}$'),
  cest text check (cest is null or cest ~ '^[0-9]{7}$'),
  origem smallint check (origem is null or origem between 0 and 8),
  cfop text check (cfop is null or cfop ~ '^[0-9]{4}$'),
  csosn_cst text check (csosn_cst is null or csosn_cst ~ '^[0-9]{2,3}$'),
  gtin text check (gtin is null or gtin ~ '^([0-9]{8}|[0-9]{12,14})$'),
  -- Dados para anúncio em marketplace.
  condicao text not null default 'novo' check (condicao in ('novo', 'recondicionado', 'usado')),
  peso_kg numeric(8, 3) check (peso_kg is null or peso_kg > 0),
  altura_cm numeric(7, 1) check (altura_cm is null or altura_cm > 0),
  largura_cm numeric(7, 1) check (largura_cm is null or largura_cm > 0),
  comprimento_cm numeric(7, 1) check (comprimento_cm is null or comprimento_cm > 0),
  ativo boolean not null default true,
  busca text generated always as (
    public.texto_busca(codigo || ' ' || descricao || ' ' || coalesce(fabricante, '') || ' '
      || coalesce(codigo_fabricante, '') || ' ' || coalesce(aplicacao, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  unique (tenant_id, id)
);

create unique index pecas_codigo_key on public.pecas (tenant_id, lower(codigo));
create index pecas_gtin_idx on public.pecas (tenant_id, gtin) where gtin is not null;
create index pecas_descricao_idx on public.pecas (tenant_id, descricao);

create trigger pecas_updated_at before update on public.pecas
  for each row execute function public.set_updated_at();

-- Código interno automático quando vier vazio.
create or replace function public.pecas_preparar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.codigo is null or trim(new.codigo) = '' then
    new.codigo := 'P' || lpad(public.next_number('peca')::text, 5, '0');
  end if;
  new.codigo := trim(new.codigo);
  return new;
end;
$$;

create trigger pecas_preparar before insert on public.pecas
  for each row execute function public.pecas_preparar();

create table public.pecas_aplicacoes (
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  peca_id uuid not null,
  modelo_motor_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, peca_id, modelo_motor_id),
  foreign key (tenant_id, peca_id) references public.pecas (tenant_id, id) on delete cascade,
  foreign key (tenant_id, modelo_motor_id) references public.modelos_motor (tenant_id, id) on delete cascade
);

create index pecas_aplicacoes_modelo_idx on public.pecas_aplicacoes (tenant_id, modelo_motor_id);

-- -----------------------------------------------------------------------------
-- fornecedores
-- -----------------------------------------------------------------------------
create table public.fornecedores (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  nome text not null check (length(trim(nome)) between 2 and 160),
  nome_fantasia text check (nome_fantasia is null or length(nome_fantasia) <= 160),
  cpf_cnpj text check (cpf_cnpj is null or cpf_cnpj ~ '^([0-9]{11}|[0-9]{14})$'),
  ie text check (ie is null or length(ie) <= 20),
  telefone text check (telefone is null or length(telefone) <= 20),
  email text check (email is null or length(email) <= 200),
  cidade text check (cidade is null or length(cidade) <= 80),
  uf char(2),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create unique index fornecedores_documento_key on public.fornecedores (tenant_id, cpf_cnpj) where cpf_cnpj is not null;

create trigger fornecedores_updated_at before update on public.fornecedores
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- notas_entrada e itens
-- -----------------------------------------------------------------------------
create table public.notas_entrada (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  chave text not null check (chave ~ '^[0-9]{44}$'),
  numero bigint not null,
  serie integer not null default 0,
  modelo smallint not null default 55,
  emissao timestamptz not null,
  fornecedor_id uuid not null,
  destinatario_cnpj text,
  natureza_operacao text,
  valor_produtos numeric(14, 2) not null default 0,
  valor_frete numeric(14, 2) not null default 0,
  valor_seguro numeric(14, 2) not null default 0,
  valor_desconto numeric(14, 2) not null default 0,
  valor_outros numeric(14, 2) not null default 0,
  valor_ipi numeric(14, 2) not null default 0,
  valor_icms_st numeric(14, 2) not null default 0,
  valor_total numeric(14, 2) not null default 0,
  duplicatas jsonb not null default '[]'::jsonb,
  xml text check (xml is null or length(xml) <= 1048576),
  status text not null default 'conferencia' check (status in ('conferencia', 'lancada')),
  lancada_em timestamptz,
  lancada_por uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  unique (tenant_id, id),
  unique (tenant_id, chave),
  foreign key (tenant_id, fornecedor_id) references public.fornecedores (tenant_id, id) on delete restrict
);

create index notas_entrada_emissao_idx on public.notas_entrada (tenant_id, emissao desc);

create trigger notas_entrada_updated_at before update on public.notas_entrada
  for each row execute function public.set_updated_at();

create table public.notas_entrada_itens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  nota_id uuid not null,
  numero_item integer not null,
  codigo_produto text not null,
  descricao text not null,
  gtin text,
  ncm text,
  cest text,
  cfop text,
  origem smallint,
  unidade text not null default 'un',
  quantidade numeric(14, 4) not null check (quantidade > 0),
  valor_unitario numeric(16, 6) not null default 0,
  valor_produto numeric(14, 2) not null default 0,
  -- Produto + frete + seguro + outras − desconto + IPI + ICMS ST do item.
  custo_total numeric(14, 2) not null check (custo_total >= 0),
  peca_id uuid,
  fator_conversao numeric(12, 4) not null default 1 check (fator_conversao > 0 and fator_conversao <= 100000),
  acao text not null default 'estoque' check (acao in ('estoque', 'ignorar')),
  movimento_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (nota_id, numero_item),
  foreign key (tenant_id, nota_id) references public.notas_entrada (tenant_id, id) on delete cascade,
  foreign key (tenant_id, peca_id) references public.pecas (tenant_id, id) on delete restrict
);

create index notas_entrada_itens_nota_idx on public.notas_entrada_itens (tenant_id, nota_id, numero_item);

create trigger notas_entrada_itens_updated_at before update on public.notas_entrada_itens
  for each row execute function public.set_updated_at();

create table public.pecas_fornecedor_codigos (
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  fornecedor_id uuid not null,
  codigo_produto text not null,
  peca_id uuid not null,
  fator_conversao numeric(12, 4) not null default 1,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, fornecedor_id, codigo_produto),
  foreign key (tenant_id, fornecedor_id) references public.fornecedores (tenant_id, id) on delete cascade,
  foreign key (tenant_id, peca_id) references public.pecas (tenant_id, id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- estoque_movimentos
-- -----------------------------------------------------------------------------
create table public.estoque_movimentos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  peca_id uuid not null,
  tipo text not null check (tipo in (
    'entrada_nf', 'entrada_manual', 'ajuste', 'saida_os', 'estorno_nf', 'venda_marketplace'
  )),
  quantidade numeric(12, 3) not null check (quantidade <> 0),
  custo_unitario numeric(14, 4) not null default 0,
  saldo_apos numeric(12, 3) not null,
  custo_medio_apos numeric(14, 4) not null,
  os_id uuid,
  os_item_id uuid,
  nota_entrada_id uuid,
  observacao text check (observacao is null or length(observacao) <= 500),
  user_id uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, peca_id) references public.pecas (tenant_id, id) on delete restrict,
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete set null (os_id),
  foreign key (tenant_id, nota_entrada_id) references public.notas_entrada (tenant_id, id) on delete set null (nota_entrada_id)
);

create index estoque_movimentos_peca_idx on public.estoque_movimentos (tenant_id, peca_id, created_at desc);
create index estoque_movimentos_os_idx on public.estoque_movimentos (tenant_id, os_id) where os_id is not null;

alter table public.notas_entrada_itens
  add foreign key (tenant_id, movimento_id) references public.estoque_movimentos (tenant_id, id) on delete set null (movimento_id);

-- -----------------------------------------------------------------------------
-- Estoque na OS
-- -----------------------------------------------------------------------------
alter table public.os_itens
  add column peca_id uuid,
  add column estoque_situacao text check (estoque_situacao in ('reservada', 'baixada')),
  add column custo_unitario numeric(14, 4),
  add column estoque_baixado_em timestamptz,
  add foreign key (tenant_id, peca_id) references public.pecas (tenant_id, id) on delete restrict,
  add constraint os_itens_peca_so_da_retifica check (peca_id is null or origem_peca = 'retifica'),
  add constraint os_itens_situacao_tem_peca check (estoque_situacao is null or peca_id is not null);

create index os_itens_reservas_idx on public.os_itens (tenant_id, peca_id) where estoque_situacao = 'reservada';
create index os_itens_peca_idx on public.os_itens (tenant_id, peca_id) where peca_id is not null;

-- Saldo, reservado e disponível de cada peça (respeita o RLS de quem consulta).
create view public.pecas_estoque with (security_invoker = true) as
select
  p.*,
  coalesce(r.reservado, 0)::numeric(12, 3) as reservado,
  (p.saldo - coalesce(r.reservado, 0))::numeric(12, 3) as disponivel,
  round(p.saldo * p.custo_medio, 2) as valor_estoque,
  (p.estoque_minimo > 0 and p.saldo - coalesce(r.reservado, 0) <= p.estoque_minimo) as abaixo_minimo,
  (p.saldo - coalesce(r.reservado, 0) < 0) as a_comprar
from public.pecas p
left join lateral (
  select sum(i.quantidade) as reservado
  from public.os_itens i
  where i.tenant_id = p.tenant_id and i.peca_id = p.id and i.estoque_situacao = 'reservada'
) r on true;

-- -----------------------------------------------------------------------------
-- Marketplaces (estrutura; a conexão é a Fase 3b)
-- -----------------------------------------------------------------------------
create table public.canais_venda (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  provedor text not null check (provedor in ('mercado_livre', 'shopee', 'amazon', 'magalu', 'outro')),
  nome text not null check (length(trim(nome)) between 2 and 80),
  status text not null default 'desconectado' check (status in ('desconectado', 'conectado', 'erro')),
  conta_externa_id text,
  conta_apelido text,
  conectado_em timestamptz,
  ultimo_erro text,
  -- Unidades de cada peça que ficam fora dos anúncios (margem de segurança).
  estoque_reserva numeric(12, 3) not null default 0 check (estoque_reserva >= 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create trigger canais_venda_updated_at before update on public.canais_venda
  for each row execute function public.set_updated_at();

-- Tokens OAuth cifrados pelo servidor. Nenhum usuário lê.
create table public.canais_venda_credenciais (
  canal_id uuid primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  access_token_cifrado text,
  refresh_token_cifrado text,
  expira_em timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, canal_id) references public.canais_venda (tenant_id, id) on delete cascade
);

create table public.pecas_anuncios (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  peca_id uuid not null,
  canal_id uuid not null,
  anuncio_externo_id text,
  titulo text not null check (length(trim(titulo)) between 2 and 120),
  preco numeric(12, 2) not null check (preco > 0),
  status text not null default 'rascunho' check (status in ('rascunho', 'ativo', 'pausado', 'encerrado', 'erro')),
  sincronizar_estoque boolean not null default true,
  estoque_publicado numeric(12, 3),
  precisa_sincronizar boolean not null default true,
  sincronizado_em timestamptz,
  ultimo_erro text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (canal_id, peca_id),
  foreign key (tenant_id, peca_id) references public.pecas (tenant_id, id) on delete cascade,
  foreign key (tenant_id, canal_id) references public.canais_venda (tenant_id, id) on delete cascade
);

create index pecas_anuncios_sync_idx on public.pecas_anuncios (tenant_id, canal_id) where precisa_sincronizar;

create trigger pecas_anuncios_updated_at before update on public.pecas_anuncios
  for each row execute function public.set_updated_at();

-- Saldo ou reserva mudou: anúncios da peça precisam ser sincronizados.
create or replace function public.pecas_marcar_sincronizar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'pecas' then
    update public.pecas_anuncios set precisa_sincronizar = true
    where peca_id = new.id and tenant_id = new.tenant_id and not precisa_sincronizar;
  elsif coalesce(new.peca_id, old.peca_id) is not null then
    update public.pecas_anuncios set precisa_sincronizar = true
    where peca_id in (new.peca_id, old.peca_id) and not precisa_sincronizar;
  end if;
  return null;
end;
$$;

create trigger pecas_sincronizar_anuncios after update of saldo, ativo on public.pecas
  for each row execute function public.pecas_marcar_sincronizar();
create trigger os_itens_sincronizar_anuncios after update of estoque_situacao on public.os_itens
  for each row execute function public.pecas_marcar_sincronizar();

-- Quantas unidades podem ir para os anúncios de um canal.
create or replace function public.quantidade_para_anuncio(p_peca_id uuid, p_canal_id uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select greatest(floor(e.disponivel - coalesce(c.estoque_reserva, 0)), 0)
  from public.pecas_estoque e
  left join public.canais_venda c on c.id = p_canal_id and c.tenant_id = e.tenant_id
  where e.id = p_peca_id and e.ativo
$$;

-- -----------------------------------------------------------------------------
-- Auditoria
-- -----------------------------------------------------------------------------
create trigger pecas_audit after insert or update or delete on public.pecas
  for each row execute function public.audit_trigger();
create trigger fornecedores_audit after insert or update or delete on public.fornecedores
  for each row execute function public.audit_trigger();
create trigger canais_venda_audit after insert or update or delete on public.canais_venda
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.pecas enable row level security;
alter table public.pecas_aplicacoes enable row level security;
alter table public.fornecedores enable row level security;
alter table public.notas_entrada enable row level security;
alter table public.notas_entrada_itens enable row level security;
alter table public.pecas_fornecedor_codigos enable row level security;
alter table public.estoque_movimentos enable row level security;
alter table public.canais_venda enable row level security;
alter table public.canais_venda_credenciais enable row level security;
alter table public.pecas_anuncios enable row level security;

create policy pecas_select on public.pecas for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy pecas_insert on public.pecas for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
  );
create policy pecas_update on public.pecas for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy pecas_aplicacoes_select on public.pecas_aplicacoes for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy pecas_aplicacoes_insert on public.pecas_aplicacoes for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
  );
create policy pecas_aplicacoes_delete on public.pecas_aplicacoes for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
  );

create policy fornecedores_select on public.fornecedores for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy fornecedores_insert on public.fornecedores for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
  );
create policy fornecedores_update on public.fornecedores for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy notas_entrada_select on public.notas_entrada for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy notas_entrada_delete on public.notas_entrada for delete to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
    and status = 'conferencia'
  );

create policy notas_entrada_itens_select on public.notas_entrada_itens for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy notas_entrada_itens_update on public.notas_entrada_itens for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente', 'financeiro']))
    and exists (
      select 1 from public.notas_entrada n
      where n.id = notas_entrada_itens.nota_id and n.status = 'conferencia'
    )
  )
  with check (tenant_id = (select public.current_tenant_id()));

create policy pecas_fornecedor_codigos_select on public.pecas_fornecedor_codigos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));

create policy estoque_movimentos_select on public.estoque_movimentos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));

create policy canais_venda_select on public.canais_venda for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy canais_venda_insert on public.canais_venda for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])));
create policy canais_venda_update on public.canais_venda for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])))
  with check (tenant_id = (select public.current_tenant_id()));

create policy pecas_anuncios_select on public.pecas_anuncios for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy pecas_anuncios_insert on public.pecas_anuncios for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  );
create policy pecas_anuncios_update on public.pecas_anuncios for update to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'atendente']))
  )
  with check (tenant_id = (select public.current_tenant_id()));

-- Colunas que o usuário pode escrever direto.
revoke insert, update, delete on public.pecas from authenticated;
grant insert (codigo, descricao, fabricante, codigo_fabricante, aplicacao, unidade, localizacao, estoque_minimo,
  preco_venda, preco_oficina, preco_frotista, ncm, cest, origem, cfop, csosn_cst, gtin, condicao,
  peso_kg, altura_cm, largura_cm, comprimento_cm) on public.pecas to authenticated;
grant update (codigo, descricao, fabricante, codigo_fabricante, aplicacao, unidade, localizacao, estoque_minimo,
  preco_venda, preco_oficina, preco_frotista, ncm, cest, origem, cfop, csosn_cst, gtin, condicao,
  peso_kg, altura_cm, largura_cm, comprimento_cm, ativo) on public.pecas to authenticated;

revoke insert, update, delete on public.pecas_aplicacoes from authenticated;
grant insert (peca_id, modelo_motor_id) on public.pecas_aplicacoes to authenticated;
grant delete on public.pecas_aplicacoes to authenticated;

revoke insert, update, delete on public.fornecedores from authenticated;
grant insert (nome, nome_fantasia, cpf_cnpj, ie, telefone, email, cidade, uf) on public.fornecedores to authenticated;
grant update (nome, nome_fantasia, ie, telefone, email, cidade, uf, ativo) on public.fornecedores to authenticated;

revoke insert, update, delete on public.notas_entrada from authenticated;
grant delete on public.notas_entrada to authenticated;

revoke insert, update, delete on public.notas_entrada_itens from authenticated;
grant update (peca_id, fator_conversao, acao) on public.notas_entrada_itens to authenticated;

revoke insert, update, delete on public.pecas_fornecedor_codigos from authenticated;
revoke insert, update, delete on public.estoque_movimentos from authenticated;

revoke insert, update, delete on public.canais_venda from authenticated;
grant insert (provedor, nome, estoque_reserva) on public.canais_venda to authenticated;
grant update (nome, estoque_reserva, ativo) on public.canais_venda to authenticated;

revoke all on public.canais_venda_credenciais from authenticated, anon;

revoke insert, update, delete on public.pecas_anuncios from authenticated;
grant insert (peca_id, canal_id, titulo, preco, sincronizar_estoque) on public.pecas_anuncios to authenticated;
grant update (titulo, preco, sincronizar_estoque) on public.pecas_anuncios to authenticated;

-- Peça do cadastro no item do orçamento.
grant insert (peca_id) on public.os_itens to authenticated;
grant update (peca_id) on public.os_itens to authenticated;

revoke all on public.pecas, public.pecas_aplicacoes, public.fornecedores, public.notas_entrada,
  public.notas_entrada_itens, public.pecas_fornecedor_codigos, public.estoque_movimentos,
  public.canais_venda, public.canais_venda_credenciais, public.pecas_anuncios, public.pecas_estoque from anon;
grant select on public.pecas_estoque to authenticated;

-- -----------------------------------------------------------------------------
-- Movimento de estoque (única forma de mudar saldo e custo médio)
-- -----------------------------------------------------------------------------
create or replace function public.estoque_registrar_movimento(
  p_tenant uuid,
  p_peca_id uuid,
  p_tipo text,
  p_quantidade numeric,
  p_custo numeric default null,
  p_os_id uuid default null,
  p_os_item_id uuid default null,
  p_nota_id uuid default null,
  p_observacao text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_peca public.pecas%rowtype;
  v_saldo numeric;
  v_cm numeric;
  v_custo numeric;
  v_id uuid;
begin
  select * into v_peca from public.pecas where id = p_peca_id and tenant_id = p_tenant for update;
  if v_peca.id is null then
    raise exception 'Peça não encontrada' using errcode = 'P0002';
  end if;
  if p_quantidade is null or p_quantidade = 0 then
    raise exception 'Quantidade inválida' using errcode = '22023';
  end if;

  v_saldo := v_peca.saldo + p_quantidade;
  if v_saldo < 0 then
    raise exception 'Estoque insuficiente de % (%): saldo %, necessário %. Lance a entrada da nota ou ajuste o estoque.',
      v_peca.descricao, v_peca.codigo,
      trim(to_char(v_peca.saldo, 'FM999999990.###')), trim(to_char(abs(p_quantidade), 'FM999999990.###'))
      using errcode = '22023';
  end if;

  v_cm := v_peca.custo_medio;
  v_custo := coalesce(p_custo, v_peca.custo_medio);

  if p_tipo in ('entrada_nf', 'entrada_manual') and p_quantidade > 0 then
    v_cm := case
      when v_peca.saldo <= 0 then v_custo
      else (v_peca.saldo * v_peca.custo_medio + p_quantidade * v_custo) / v_saldo
    end;
  elsif p_tipo = 'estorno_nf' then
    v_cm := case
      when v_saldo > 0 then greatest((v_peca.saldo * v_peca.custo_medio + p_quantidade * v_custo) / v_saldo, 0)
      else v_peca.custo_medio
    end;
  end if;

  update public.pecas set
    saldo = v_saldo,
    custo_medio = round(v_cm, 4),
    ultimo_custo = case when p_tipo in ('entrada_nf', 'entrada_manual') then round(v_custo, 4) else ultimo_custo end
  where id = v_peca.id;

  insert into public.estoque_movimentos (
    tenant_id, peca_id, tipo, quantidade, custo_unitario, saldo_apos, custo_medio_apos,
    os_id, os_item_id, nota_entrada_id, observacao
  )
  values (
    p_tenant, v_peca.id, p_tipo, p_quantidade, round(v_custo, 4), v_saldo, round(v_cm, 4),
    p_os_id, p_os_item_id, p_nota_id, nullif(left(trim(p_observacao), 500), '')
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Entrada sem nota (compra avulsa, devolução, peça recuperada).
create or replace function public.entrada_manual_estoque(
  p_peca_id uuid,
  p_quantidade numeric,
  p_custo numeric,
  p_observacao text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'financeiro']) then
    raise exception 'Seu papel não permite lançar entradas no estoque' using errcode = '42501';
  end if;
  if p_quantidade is null or p_quantidade <= 0 then
    raise exception 'Informe a quantidade' using errcode = '22023';
  end if;
  if p_custo is null or p_custo < 0 then
    raise exception 'Informe o custo unitário' using errcode = '22023';
  end if;
  return public.estoque_registrar_movimento(
    v_tenant, p_peca_id, 'entrada_manual', p_quantidade, p_custo, null, null, null, p_observacao
  );
end;
$$;

-- Inventário: informa o saldo contado; grava a diferença.
create or replace function public.ajustar_estoque(
  p_peca_id uuid,
  p_saldo_contado numeric,
  p_motivo text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_saldo numeric;
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Só o dono ou o administrador ajustam o estoque' using errcode = '42501';
  end if;
  if p_saldo_contado is null or p_saldo_contado < 0 then
    raise exception 'Informe o saldo contado' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe o motivo do ajuste' using errcode = '22023';
  end if;
  select saldo into v_saldo from public.pecas where id = p_peca_id and tenant_id = v_tenant;
  if v_saldo is null then
    raise exception 'Peça não encontrada' using errcode = 'P0002';
  end if;
  if v_saldo = p_saldo_contado then
    raise exception 'O saldo contado é igual ao saldo atual' using errcode = '22023';
  end if;
  return public.estoque_registrar_movimento(
    v_tenant, p_peca_id, 'ajuste', p_saldo_contado - v_saldo, null, null, null, null, p_motivo
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Reserva e baixa acompanham a OS
-- -----------------------------------------------------------------------------
create or replace function public.os_movimentar_estoque()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_falta record;
  v_item record;
  v_mov uuid;
begin
  if new.status is not distinct from old.status then
    return null;
  end if;

  if new.status = 'aprovada' then
    update public.os_itens set estoque_situacao = 'reservada'
    where os_id = new.id and tenant_id = new.tenant_id
      and peca_id is not null and estoque_situacao is null;

  elsif new.status = 'cancelada' then
    update public.os_itens set estoque_situacao = null
    where os_id = new.id and tenant_id = new.tenant_id and estoque_situacao = 'reservada';

  elsif new.status = 'pronta' then
    -- Confere tudo antes de baixar, para a mensagem citar a peça e quanto falta.
    select p.descricao, p.codigo, p.saldo, sum(i.quantidade) as precisa
    into v_falta
    from public.os_itens i
    join public.pecas p on p.id = i.peca_id
    where i.os_id = new.id and i.tenant_id = new.tenant_id and i.estoque_situacao = 'reservada'
    group by p.id, p.descricao, p.codigo, p.saldo
    having sum(i.quantidade) > p.saldo
    limit 1;
    if v_falta.codigo is not null then
      raise exception 'Falta peça no estoque: % (%) tem saldo % e a OS precisa de %. Lance a entrada da nota ou ajuste o estoque.',
        v_falta.descricao, v_falta.codigo,
        trim(to_char(v_falta.saldo, 'FM999999990.###')), trim(to_char(v_falta.precisa, 'FM999999990.###'))
        using errcode = '22023';
    end if;

    for v_item in
      select i.id, i.peca_id, i.quantidade
      from public.os_itens i
      where i.os_id = new.id and i.tenant_id = new.tenant_id and i.estoque_situacao = 'reservada'
      order by i.ordem, i.created_at
    loop
      v_mov := public.estoque_registrar_movimento(
        new.tenant_id, v_item.peca_id, 'saida_os', -v_item.quantidade, null, new.id, v_item.id, null,
        'OS ' || lpad(new.numero::text, 5, '0')
      );
      update public.os_itens set
        estoque_situacao = 'baixada',
        estoque_baixado_em = now(),
        custo_unitario = (select custo_unitario from public.estoque_movimentos where id = v_mov)
      where id = v_item.id;
    end loop;
  end if;
  return null;
end;
$$;

create trigger ordens_servico_estoque after update of status on public.ordens_servico
  for each row execute function public.os_movimentar_estoque();

-- -----------------------------------------------------------------------------
-- Notas de entrada
-- -----------------------------------------------------------------------------

-- Recebe a nota já lida do XML pelo servidor (JSON validado por Zod).
create or replace function public.importar_nota_entrada(p_dados jsonb, p_xml text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_emit jsonb := p_dados -> 'emitente';
  v_tot jsonb := coalesce(p_dados -> 'totais', '{}'::jsonb);
  v_doc text := nullif(regexp_replace(coalesce(v_emit ->> 'cpf_cnpj', ''), '[^0-9]', '', 'g'), '');
  v_chave text := regexp_replace(coalesce(p_dados ->> 'chave', ''), '[^0-9]', '', 'g');
  v_fornecedor uuid;
  v_nota uuid;
  v_existente bigint;
  v_item jsonb;
  v_peca uuid;
  v_fator numeric;
  v_gtin text;
begin
  if v_tenant is null then
    raise exception 'Nenhuma empresa ativa' using errcode = '42501';
  end if;
  if not public.has_role(array['owner', 'admin', 'atendente', 'financeiro']) then
    raise exception 'Seu papel não permite importar notas' using errcode = '42501';
  end if;
  if v_chave !~ '^[0-9]{44}$' then
    raise exception 'Chave de acesso inválida' using errcode = '22023';
  end if;
  select numero into v_existente from public.notas_entrada where tenant_id = v_tenant and chave = v_chave;
  if v_existente is not null then
    raise exception 'Esta nota já foi importada (NF %)', v_existente using errcode = '22023';
  end if;
  if jsonb_typeof(p_dados -> 'itens') <> 'array' or jsonb_array_length(p_dados -> 'itens') = 0 then
    raise exception 'A nota não tem itens' using errcode = '22023';
  end if;
  if v_doc is null or v_doc !~ '^([0-9]{11}|[0-9]{14})$' then
    raise exception 'CNPJ do fornecedor inválido' using errcode = '22023';
  end if;

  select id into v_fornecedor from public.fornecedores where tenant_id = v_tenant and cpf_cnpj = v_doc;
  if v_fornecedor is null then
    insert into public.fornecedores (tenant_id, nome, nome_fantasia, cpf_cnpj, ie, telefone, email, cidade, uf)
    values (
      v_tenant,
      left(coalesce(nullif(trim(v_emit ->> 'nome'), ''), 'Fornecedor ' || v_doc), 160),
      nullif(left(trim(v_emit ->> 'nome_fantasia'), 160), ''),
      v_doc,
      nullif(left(trim(v_emit ->> 'ie'), 20), ''),
      nullif(left(trim(v_emit ->> 'telefone'), 20), ''),
      nullif(left(trim(v_emit ->> 'email'), 200), ''),
      nullif(left(trim(v_emit ->> 'cidade'), 80), ''),
      case when upper(v_emit ->> 'uf') ~ '^[A-Z]{2}$' then upper(v_emit ->> 'uf') end
    )
    returning id into v_fornecedor;
  end if;

  insert into public.notas_entrada (
    tenant_id, chave, numero, serie, modelo, emissao, fornecedor_id, destinatario_cnpj, natureza_operacao,
    valor_produtos, valor_frete, valor_seguro, valor_desconto, valor_outros, valor_ipi, valor_icms_st, valor_total,
    duplicatas, xml
  )
  values (
    v_tenant, v_chave, (p_dados ->> 'numero')::bigint, coalesce((p_dados ->> 'serie')::int, 0),
    coalesce((p_dados ->> 'modelo')::smallint, 55), (p_dados ->> 'emissao')::timestamptz, v_fornecedor,
    nullif(regexp_replace(coalesce(p_dados ->> 'destinatario_cnpj', ''), '[^0-9]', '', 'g'), ''),
    nullif(left(trim(p_dados ->> 'natureza_operacao'), 120), ''),
    coalesce((v_tot ->> 'produtos')::numeric, 0), coalesce((v_tot ->> 'frete')::numeric, 0),
    coalesce((v_tot ->> 'seguro')::numeric, 0), coalesce((v_tot ->> 'desconto')::numeric, 0),
    coalesce((v_tot ->> 'outros')::numeric, 0), coalesce((v_tot ->> 'ipi')::numeric, 0),
    coalesce((v_tot ->> 'icms_st')::numeric, 0), coalesce((v_tot ->> 'total')::numeric, 0),
    coalesce(p_dados -> 'duplicatas', '[]'::jsonb), p_xml
  )
  returning id into v_nota;

  for v_item in select * from jsonb_array_elements(p_dados -> 'itens')
  loop
    v_peca := null;
    v_fator := 1;
    select c.peca_id, c.fator_conversao into v_peca, v_fator
    from public.pecas_fornecedor_codigos c
    join public.pecas p on p.id = c.peca_id and p.ativo
    where c.tenant_id = v_tenant and c.fornecedor_id = v_fornecedor and c.codigo_produto = v_item ->> 'codigo_produto';

    v_gtin := case when (v_item ->> 'gtin') ~ '^([0-9]{8}|[0-9]{12,14})$' then v_item ->> 'gtin' end;
    if v_peca is null and v_gtin is not null then
      select p.id into v_peca from public.pecas p
      where p.tenant_id = v_tenant and p.gtin = v_gtin and p.ativo
      order by p.created_at limit 1;
    end if;

    insert into public.notas_entrada_itens (
      tenant_id, nota_id, numero_item, codigo_produto, descricao, gtin, ncm, cest, cfop, origem, unidade,
      quantidade, valor_unitario, valor_produto, custo_total, peca_id, fator_conversao
    )
    values (
      v_tenant, v_nota, (v_item ->> 'numero_item')::int,
      left(trim(v_item ->> 'codigo_produto'), 60), left(trim(v_item ->> 'descricao'), 160), v_gtin,
      case when (v_item ->> 'ncm') ~ '^[0-9]{8}$' then v_item ->> 'ncm' end,
      case when (v_item ->> 'cest') ~ '^[0-9]{7}$' then v_item ->> 'cest' end,
      case when (v_item ->> 'cfop') ~ '^[0-9]{4}$' then v_item ->> 'cfop' end,
      case when (v_item ->> 'origem') ~ '^[0-8]$' then (v_item ->> 'origem')::smallint end,
      coalesce(nullif(left(trim(v_item ->> 'unidade'), 10), ''), 'un'),
      (v_item ->> 'quantidade')::numeric, coalesce((v_item ->> 'valor_unitario')::numeric, 0),
      coalesce((v_item ->> 'valor_produto')::numeric, 0), greatest((v_item ->> 'custo_total')::numeric, 0),
      v_peca, coalesce(v_fator, 1)
    );
  end loop;

  return v_nota;
end;
$$;

-- Cria a peça a partir do item da nota e liga o item a ela.
create or replace function public.criar_peca_do_item(p_item_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_item public.notas_entrada_itens%rowtype;
  v_status text;
  v_fabricante text;
  v_peca uuid;
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'financeiro']) then
    raise exception 'Seu papel não permite cadastrar peças' using errcode = '42501';
  end if;
  select * into v_item from public.notas_entrada_itens where id = p_item_id and tenant_id = v_tenant for update;
  if v_item.id is null then
    raise exception 'Item não encontrado' using errcode = 'P0002';
  end if;
  select n.status, coalesce(f.nome_fantasia, f.nome) into v_status, v_fabricante
  from public.notas_entrada n join public.fornecedores f on f.id = n.fornecedor_id
  where n.id = v_item.nota_id;
  if v_status <> 'conferencia' then
    raise exception 'Esta nota já foi lançada' using errcode = '22023';
  end if;
  if v_item.peca_id is not null then
    raise exception 'Este item já está ligado a uma peça' using errcode = '22023';
  end if;

  insert into public.pecas (tenant_id, codigo, descricao, codigo_fabricante, unidade, ncm, cest, origem, gtin)
  values (
    v_tenant, null,
    case when length(trim(v_item.descricao)) >= 2 then left(trim(v_item.descricao), 160) else 'Peça ' || v_item.codigo_produto end,
    left(v_item.codigo_produto, 60), lower(left(v_item.unidade, 10)), v_item.ncm, v_item.cest, v_item.origem, v_item.gtin
  )
  returning id into v_peca;

  update public.notas_entrada_itens set peca_id = v_peca, acao = 'estoque' where id = v_item.id;
  return v_peca;
end;
$$;

create or replace function public.lancar_nota_entrada(p_nota_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_nota public.notas_entrada%rowtype;
  v_pendentes int;
  v_item public.notas_entrada_itens%rowtype;
  v_qtd numeric;
  v_mov uuid;
begin
  if not public.has_role(array['owner', 'admin', 'atendente', 'financeiro']) then
    raise exception 'Seu papel não permite lançar notas' using errcode = '42501';
  end if;
  select * into v_nota from public.notas_entrada where id = p_nota_id and tenant_id = v_tenant for update;
  if v_nota.id is null then
    raise exception 'Nota não encontrada' using errcode = 'P0002';
  end if;
  if v_nota.status <> 'conferencia' then
    raise exception 'Esta nota já foi lançada' using errcode = '22023';
  end if;
  select count(*) into v_pendentes from public.notas_entrada_itens
  where nota_id = v_nota.id and acao = 'estoque' and peca_id is null;
  if v_pendentes > 0 then
    raise exception 'Ligue cada item a uma peça ou marque como "não entra no estoque" (faltam %)', v_pendentes
      using errcode = '22023';
  end if;
  if not exists (select 1 from public.notas_entrada_itens where nota_id = v_nota.id and acao = 'estoque') then
    raise exception 'Nenhum item desta nota entra no estoque' using errcode = '22023';
  end if;

  for v_item in
    select * from public.notas_entrada_itens
    where nota_id = v_nota.id and acao = 'estoque' order by numero_item
  loop
    v_qtd := round(v_item.quantidade * v_item.fator_conversao, 3);
    v_mov := public.estoque_registrar_movimento(
      v_tenant, v_item.peca_id, 'entrada_nf', v_qtd, v_item.custo_total / v_qtd,
      null, null, v_nota.id, 'NF ' || v_nota.numero || ' item ' || v_item.numero_item
    );
    update public.notas_entrada_itens set movimento_id = v_mov where id = v_item.id;

    -- Completa dados fiscais vazios da peça com os da nota.
    update public.pecas set
      ncm = coalesce(ncm, v_item.ncm),
      cest = coalesce(cest, v_item.cest),
      gtin = coalesce(gtin, v_item.gtin),
      origem = coalesce(origem, v_item.origem)
    where id = v_item.peca_id;

    insert into public.pecas_fornecedor_codigos (tenant_id, fornecedor_id, codigo_produto, peca_id, fator_conversao)
    values (v_tenant, v_nota.fornecedor_id, v_item.codigo_produto, v_item.peca_id, v_item.fator_conversao)
    on conflict (tenant_id, fornecedor_id, codigo_produto)
    do update set peca_id = excluded.peca_id, fator_conversao = excluded.fator_conversao, updated_at = now();
  end loop;

  update public.notas_entrada set status = 'lancada', lancada_em = now(), lancada_por = auth.uid()
  where id = v_nota.id;
end;
$$;

-- Desfaz as entradas e volta a nota para conferência.
create or replace function public.estornar_nota_entrada(p_nota_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_nota public.notas_entrada%rowtype;
  v_item record;
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Só o dono ou o administrador estornam notas' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Informe o motivo do estorno' using errcode = '22023';
  end if;
  select * into v_nota from public.notas_entrada where id = p_nota_id and tenant_id = v_tenant for update;
  if v_nota.id is null then
    raise exception 'Nota não encontrada' using errcode = 'P0002';
  end if;
  if v_nota.status <> 'lancada' then
    raise exception 'Só uma nota lançada pode ser estornada' using errcode = '22023';
  end if;

  for v_item in
    select i.id, i.peca_id, m.quantidade, m.custo_unitario, i.numero_item
    from public.notas_entrada_itens i
    join public.estoque_movimentos m on m.id = i.movimento_id
    where i.nota_id = v_nota.id
    order by i.numero_item
  loop
    perform public.estoque_registrar_movimento(
      v_tenant, v_item.peca_id, 'estorno_nf', -v_item.quantidade, v_item.custo_unitario,
      null, null, v_nota.id,
      left('Estorno NF ' || v_nota.numero || ' item ' || v_item.numero_item || ': ' || trim(p_motivo), 500)
    );
    update public.notas_entrada_itens set movimento_id = null where id = v_item.id;
  end loop;

  update public.notas_entrada set status = 'conferencia', lancada_em = null, lancada_por = null
  where id = v_nota.id;
end;
$$;

-- Resumo do estoque para a tela principal.
create or replace function public.indicadores_estoque()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'pecas', count(*) filter (where ativo),
    'valor_estoque', coalesce(sum(valor_estoque) filter (where ativo), 0),
    'abaixo_minimo', count(*) filter (where ativo and abaixo_minimo),
    'a_comprar', count(*) filter (where a_comprar)
  )
  from public.pecas_estoque
  where tenant_id = (select public.current_tenant_id())
$$;

-- -----------------------------------------------------------------------------
-- Permissões das funções
-- -----------------------------------------------------------------------------
revoke execute on function public.pecas_preparar() from public, authenticated, anon;
revoke execute on function public.pecas_marcar_sincronizar() from public, authenticated, anon;
revoke execute on function public.os_movimentar_estoque() from public, authenticated, anon;
revoke execute on function public.estoque_registrar_movimento(uuid, uuid, text, numeric, numeric, uuid, uuid, uuid, text)
  from public, authenticated, anon;

revoke execute on function public.entrada_manual_estoque(uuid, numeric, numeric, text) from public, anon;
revoke execute on function public.ajustar_estoque(uuid, numeric, text) from public, anon;
revoke execute on function public.importar_nota_entrada(jsonb, text) from public, anon;
revoke execute on function public.criar_peca_do_item(uuid) from public, anon;
revoke execute on function public.lancar_nota_entrada(uuid) from public, anon;
revoke execute on function public.estornar_nota_entrada(uuid, text) from public, anon;
revoke execute on function public.indicadores_estoque() from public, anon;
revoke execute on function public.quantidade_para_anuncio(uuid, uuid) from public, anon;

grant execute on function public.entrada_manual_estoque(uuid, numeric, numeric, text) to authenticated;
grant execute on function public.ajustar_estoque(uuid, numeric, text) to authenticated;
grant execute on function public.importar_nota_entrada(jsonb, text) to authenticated;
grant execute on function public.criar_peca_do_item(uuid) to authenticated;
grant execute on function public.lancar_nota_entrada(uuid) to authenticated;
grant execute on function public.estornar_nota_entrada(uuid, text) to authenticated;
grant execute on function public.indicadores_estoque() to authenticated;
grant execute on function public.quantidade_para_anuncio(uuid, uuid) to authenticated, service_role;
