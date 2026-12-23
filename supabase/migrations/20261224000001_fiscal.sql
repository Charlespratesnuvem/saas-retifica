-- =============================================================================
-- Fase 5 — Fiscal
-- CNPJ alfanumérico, dados fiscais dos cadastros, grupos fiscais, notas
-- emitidas (NFS-e e NF-e) a partir da OS, notas recebidas e alíquota do Simples.
-- Especificação: docs/modulo-fiscal.md
-- =============================================================================

-- -----------------------------------------------------------------------------
-- CNPJ alfanumérico (IN RFB 2.119/2022, alterada pela 2.229/2024).
-- As 12 primeiras posições aceitam A-Z; cada caractere vale ASCII - 48.
-- -----------------------------------------------------------------------------
create or replace function public.documento_valido(p_doc text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := p_doc;
  soma int;
  resto int;
  d1 int;
  d2 int;
  pesos1 int[] := array[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  pesos2 int[] := array[6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
begin
  if v ~ '^[0-9]{11}$' then
    if v ~ '^(.)\1{10}$' then return false; end if;
    soma := 0;
    for i in 1..9 loop soma := soma + substr(v, i, 1)::int * (11 - i); end loop;
    resto := (soma * 10) % 11; d1 := case when resto = 10 then 0 else resto end;
    soma := 0;
    for i in 1..10 loop soma := soma + substr(v, i, 1)::int * (12 - i); end loop;
    resto := (soma * 10) % 11; d2 := case when resto = 10 then 0 else resto end;
    return d1 = substr(v, 10, 1)::int and d2 = substr(v, 11, 1)::int;
  elsif v ~ '^[0-9A-Z]{12}[0-9]{2}$' then
    if v ~ '^(.)\1{13}$' then return false; end if;
    soma := 0;
    for i in 1..12 loop soma := soma + (ascii(substr(v, i, 1)) - 48) * pesos1[i]; end loop;
    resto := soma % 11; d1 := case when resto < 2 then 0 else 11 - resto end;
    soma := 0;
    for i in 1..13 loop soma := soma + (ascii(substr(v, i, 1)) - 48) * pesos2[i]; end loop;
    resto := soma % 11; d2 := case when resto < 2 then 0 else 11 - resto end;
    return d1 = substr(v, 13, 1)::int and d2 = substr(v, 14, 1)::int;
  end if;
  return false;
end;
$$;

alter table public.tenants drop constraint tenants_cnpj_check;
alter table public.tenants add constraint tenants_cnpj_check
  check (cnpj is null or cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$');
alter table public.fornecedores drop constraint fornecedores_cpf_cnpj_check;
alter table public.fornecedores add constraint fornecedores_cpf_cnpj_check
  check (cpf_cnpj is null or cpf_cnpj ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$');
-- A chave de acesso leva o CNPJ do emitente nas posições 7 a 20.
alter table public.notas_entrada drop constraint notas_entrada_chave_check;
alter table public.notas_entrada add constraint notas_entrada_chave_check
  check (chave ~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$');

-- Mesmas funções das fases anteriores; muda só o tratamento do documento.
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
    nullif(regexp_replace(upper(coalesce(p_cnpj, '')), '[^0-9A-Z]', '', 'g'), ''),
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
  v_doc text := nullif(regexp_replace(upper(coalesce(v_emit ->> 'cpf_cnpj', '')), '[^0-9A-Z]', '', 'g'), '');
  v_chave text := regexp_replace(upper(coalesce(p_dados ->> 'chave', '')), '[^0-9A-Z]', '', 'g');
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
  if v_chave !~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$' then
    raise exception 'Chave de acesso inválida' using errcode = '22023';
  end if;
  select numero into v_existente from public.notas_entrada where tenant_id = v_tenant and chave = v_chave;
  if v_existente is not null then
    raise exception 'Esta nota já foi importada (NF %)', v_existente using errcode = '22023';
  end if;
  if jsonb_typeof(p_dados -> 'itens') <> 'array' or jsonb_array_length(p_dados -> 'itens') = 0 then
    raise exception 'A nota não tem itens' using errcode = '22023';
  end if;
  if v_doc is null or v_doc !~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$' then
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
    nullif(regexp_replace(upper(coalesce(p_dados ->> 'destinatario_cnpj', '')), '[^0-9A-Z]', '', 'g'), ''),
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

-- -----------------------------------------------------------------------------
-- Papéis do fiscal. O contador corrige dados fiscais (pedido do Charles).
-- -----------------------------------------------------------------------------
create or replace function public.pode_configurar_fiscal()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_role(array['owner', 'admin', 'contador']) $$;
create or replace function public.pode_emitir_fiscal()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_role(array['owner', 'admin', 'financeiro']) $$;
create or replace function public.pode_ver_fiscal()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.has_role(array['owner', 'admin', 'financeiro', 'contador', 'atendente']) $$;

-- -----------------------------------------------------------------------------
-- Tabela oficial do Simples (Anexos I e III). Referência: não é dado de empresa.
-- pct_*: repartição da alíquota efetiva. Até 2026 não há CBS nem IBS no DAS.
-- -----------------------------------------------------------------------------
create table public.simples_faixas (
  anexo text not null check (anexo in ('I', 'III')),
  vigencia date not null,
  faixa smallint not null check (faixa between 1 and 6),
  receita_ate numeric(14, 2) not null,
  aliquota numeric(6, 3) not null,
  deduzir numeric(14, 2) not null,
  pct_cbs numeric(6, 3) not null default 0,
  pct_ibs numeric(6, 3) not null default 0,
  -- ICMS no Anexo I, ISS no Anexo III. Zero na 6ª faixa: recolhido por fora.
  pct_icms_iss numeric(6, 3) not null default 0,
  primary key (anexo, vigencia, faixa)
);

insert into public.simples_faixas (anexo, vigencia, faixa, receita_ate, aliquota, deduzir, pct_cbs, pct_ibs, pct_icms_iss)
values
  ('I', '2018-01-01', 1, 180000, 4, 0, 0, 0, 34),
  ('I', '2018-01-01', 2, 360000, 7.3, 5940, 0, 0, 34),
  ('I', '2018-01-01', 3, 720000, 9.5, 13860, 0, 0, 33.5),
  ('I', '2018-01-01', 4, 1800000, 10.7, 22500, 0, 0, 33.5),
  ('I', '2018-01-01', 5, 3600000, 14.3, 87300, 0, 0, 33.5),
  ('I', '2018-01-01', 6, 4800000, 19, 378000, 0, 0, 0),
  ('III', '2018-01-01', 1, 180000, 6, 0, 0, 0, 33.5),
  ('III', '2018-01-01', 2, 360000, 11.2, 9360, 0, 0, 32),
  ('III', '2018-01-01', 3, 720000, 13.5, 17640, 0, 0, 32.5),
  ('III', '2018-01-01', 4, 1800000, 16, 35640, 0, 0, 32.5),
  ('III', '2018-01-01', 5, 3600000, 21, 125640, 0, 0, 33.5),
  ('III', '2018-01-01', 6, 4800000, 33, 648000, 0, 0, 0),
  ('I', '2027-01-01', 1, 180000, 4, 0, 15.33, 0.17, 34),
  ('I', '2027-01-01', 2, 360000, 7.3, 5940, 15.33, 0.17, 34),
  ('I', '2027-01-01', 3, 720000, 9.5, 13860, 15.33, 0.17, 33.5),
  ('I', '2027-01-01', 4, 1800000, 10.7, 22500, 15.33, 0.17, 33.5),
  ('I', '2027-01-01', 5, 3600000, 14.3, 87300, 15.33, 0.17, 33.5),
  ('I', '2027-01-01', 6, 4800000, 18.9, 378000, 34.02, 0, 0),
  ('III', '2027-01-01', 1, 180000, 6, 0, 15.43, 0.17, 33.5),
  ('III', '2027-01-01', 2, 360000, 11.2, 9360, 16.91, 0.19, 32),
  ('III', '2027-01-01', 3, 720000, 13.5, 17640, 16.41, 0.19, 32.5),
  ('III', '2027-01-01', 4, 1800000, 16, 35640, 16.41, 0.19, 32.5),
  ('III', '2027-01-01', 5, 3600000, 21, 125640, 15.43, 0.17, 33.5),
  ('III', '2027-01-01', 6, 4800000, 32.9, 648000, 19.29, 0, 0);

-- -----------------------------------------------------------------------------
-- Configuração fiscal da empresa
-- -----------------------------------------------------------------------------
create table public.fiscal_config (
  tenant_id uuid primary key references public.tenants (id) on delete restrict,
  -- Dono, administrador e contador editam.
  ie text check (ie is null or ie ~ '^[0-9A-Z]{2,14}$'),
  im text check (im is null or length(im) between 1 and 15),
  cnae text check (cnae is null or cnae ~ '^[0-9]{7}$'),
  -- CRT: 1 Simples, 2 Simples com excesso de sublimite, 3 regime normal, 4 MEI.
  regime_tributario smallint not null default 1 check (regime_tributario between 1 and 4),
  -- Alíquotas efetivas digitadas (%). Vazio = calculada pela receita.
  aliquota_servicos_manual numeric(7, 4) check (aliquota_servicos_manual > 0 and aliquota_servicos_manual < 40),
  aliquota_pecas_manual numeric(7, 4) check (aliquota_pecas_manual > 0 and aliquota_pecas_manual < 40),
  ibs_cbs_desde date not null default '2027-01-01',
  serie_nfse integer not null default 1 check (serie_nfse between 1 and 49999),
  -- Próximo número da NFS-e, para quem já emitiu por API nesta série.
  proximo_numero_nfse bigint not null default 1 check (proximo_numero_nfse >= 1),
  observacao_nfse text check (length(observacao_nfse) <= 1000),
  observacao_nfe text check (length(observacao_nfe) <= 1000),
  -- Por função.
  ambiente text not null default 'homologacao' check (ambiente in ('homologacao', 'producao')),
  conferido_em timestamptz,
  conferido_por uuid references auth.users (id),
  -- Só o servidor escreve.
  provedor text check (provedor ~ '^[a-z][a-z0-9_]{1,29}$'),
  empresa_externa_id text,
  webhook_ok boolean not null default false,
  certificado_valido_ate timestamptz,
  recebidas_versao bigint not null default 0,
  sincronizado_em timestamptz,
  sincronizacao_erro text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger fiscal_config_updated_at before update on public.fiscal_config
  for each row execute function public.set_updated_at();

-- Tokens cifrados pelo servidor. Nenhum usuário lê.
create table public.fiscal_credenciais (
  tenant_id uuid primary key references public.tenants (id) on delete restrict,
  conta_cifrada text,
  homologacao_cifrada text,
  producao_cifrada text,
  webhook_token_hash text unique check (webhook_token_hash ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Grupos fiscais: a tributação que se repete, ligada em massa a peças e serviços
-- -----------------------------------------------------------------------------
create table public.grupos_fiscais (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  tipo text not null check (tipo in ('peca', 'servico')),
  nome text not null check (length(trim(nome)) between 2 and 80),
  padrao boolean not null default false,
  ativo boolean not null default true,
  -- Peça (NF-e)
  cfop text check (cfop ~ '^5[0-9]{3}$'),
  csosn text check (csosn in ('101', '102', '103', '300', '400', '500')),
  pis_cst text check (pis_cst ~ '^[0-9]{2}$'),
  cofins_cst text check (cofins_cst ~ '^[0-9]{2}$'),
  -- Serviço (NFS-e)
  codigo_servico text check (codigo_servico ~ '^[0-9]{6}$'),
  codigo_servico_municipal text check (length(codigo_servico_municipal) between 1 and 20),
  nbs text check (nbs ~ '^[0-9]{9}$'),
  indicador_operacao text check (indicador_operacao ~ '^[0-9]{6}$'),
  -- IBS/CBS e Simples
  ibs_cbs_cst text not null default '000' check (ibs_cbs_cst ~ '^[0-9]{3}$'),
  ibs_cbs_classe text not null default '000001' check (ibs_cbs_classe ~ '^[0-9]{6}$'),
  atividade_simples text not null check (atividade_simples ~ '^[0-9]{1,2}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, tipo, id),
  constraint grupos_fiscais_completo check (
    (tipo = 'peca' and cfop is not null and csosn is not null and pis_cst is not null and cofins_cst is not null)
    or (tipo = 'servico' and codigo_servico is not null)
  ),
  constraint grupos_fiscais_padrao_ativo check (ativo or not padrao)
);
create unique index grupos_fiscais_padrao_key on public.grupos_fiscais (tenant_id, tipo) where padrao;
create unique index grupos_fiscais_nome_key on public.grupos_fiscais (tenant_id, tipo, lower(nome));
create trigger grupos_fiscais_updated_at before update on public.grupos_fiscais
  for each row execute function public.set_updated_at();

-- Receita bruta mensal informada (meses antes do sistema ou correção).
create table public.fiscal_receitas (
  tenant_id uuid not null default public.current_tenant_id()
    references public.tenants (id) on delete restrict,
  mes date not null check (extract(day from mes) = 1),
  valor numeric(14, 2) not null check (valor >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id),
  primary key (tenant_id, mes)
);

-- -----------------------------------------------------------------------------
-- Dados fiscais nos cadastros
-- -----------------------------------------------------------------------------
alter table public.clientes
  -- 1 contribuinte de ICMS, 2 isento de inscrição, 9 não contribuinte.
  add column indicador_ie smallint not null default 9 check (indicador_ie in (1, 2, 9)),
  add column im text check (im is null or length(im) <= 15);
update public.clientes set indicador_ie = 1
where tipo <> 'pf' and regexp_replace(coalesce(ie, ''), '[^0-9]', '', 'g') ~ '^[0-9]{2,14}$';
grant insert (indicador_ie, im), update (indicador_ie, im) on public.clientes to authenticated;

alter table public.pecas
  add column grupo_fiscal_id uuid,
  add column ncm_valido boolean,
  add column ncm_verificado_em timestamptz,
  add foreign key (tenant_id, grupo_fiscal_id) references public.grupos_fiscais (tenant_id, id)
    on delete set null (grupo_fiscal_id);
alter table public.servicos
  add column grupo_fiscal_id uuid,
  add foreign key (tenant_id, grupo_fiscal_id) references public.grupos_fiscais (tenant_id, id)
    on delete set null (grupo_fiscal_id);

grant insert (grupo_fiscal_id), update (grupo_fiscal_id) on public.pecas to authenticated;
grant insert (grupo_fiscal_id), update (grupo_fiscal_id) on public.servicos to authenticated;

-- NCM trocado volta para a fila de conferência.
create or replace function public.pecas_ncm_mudou()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.ncm is distinct from old.ncm then
    new.ncm_valido := null;
    new.ncm_verificado_em := null;
  end if;
  return new;
end;
$$;
create trigger pecas_ncm_mudou before update of ncm on public.pecas
  for each row execute function public.pecas_ncm_mudou();

-- -----------------------------------------------------------------------------
-- Notas emitidas
-- -----------------------------------------------------------------------------
create table public.notas_fiscais (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  tipo text not null check (tipo in ('nfse', 'nfe')),
  finalidade text not null check (finalidade in ('servico', 'venda', 'entrada_conserto', 'retorno_conserto')),
  os_id uuid not null,
  cliente_id uuid not null,
  status text not null default 'rascunho'
    check (status in ('rascunho', 'processando', 'autorizada', 'rejeitada', 'cancelada')),
  ambiente text check (ambiente in ('homologacao', 'producao')),
  natureza_operacao text not null check (length(natureza_operacao) between 2 and 60),
  valor_bruto numeric(14, 2) not null check (valor_bruto > 0),
  valor_desconto numeric(14, 2) not null default 0 check (valor_desconto >= 0),
  valor_total numeric(14, 2) not null check (valor_total > 0),
  iss_retido boolean not null default false,
  -- Código da NF-e: 01 dinheiro, 02 cheque, 03 crédito, 04 débito, 15 boleto, 17 Pix, 18 transferência, 91 pagamento posterior.
  forma_pagamento text check (forma_pagamento in ('01', '02', '03', '04', '15', '17', '18', '91')),
  informacoes text check (length(informacoes) <= 2000),
  chave_referenciada text check (chave_referenciada ~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$'),
  -- Congelados no envio.
  aliquotas jsonb,
  serie text,
  numero bigint,
  chave text,
  protocolo text,
  link_consulta text,
  xml text,
  xml_cancelamento text,
  caminho_pdf text,
  -- Última mensagem do governo ou falha de comunicação.
  mensagem text,
  tentativa_em timestamptz,
  autorizada_em timestamptz,
  cancelada_em timestamptz,
  motivo_cancelamento text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id),
  unique (tenant_id, id),
  foreign key (tenant_id, os_id) references public.ordens_servico (tenant_id, id) on delete restrict,
  foreign key (tenant_id, cliente_id) references public.clientes (tenant_id, id) on delete restrict,
  constraint notas_fiscais_tipo_finalidade check ((tipo = 'nfse') = (finalidade = 'servico'))
);
-- Nota de teste (homologação) autorizada não impede a nota de verdade.
create unique index notas_fiscais_os_key on public.notas_fiscais (os_id, finalidade)
  where status <> 'cancelada' and not (status = 'autorizada' and ambiente = 'homologacao');
create unique index notas_fiscais_dps_key on public.notas_fiscais (tenant_id, ambiente, serie, numero)
  where tipo = 'nfse' and status <> 'rascunho';
create index notas_fiscais_lista_idx on public.notas_fiscais (tenant_id, created_at desc);
create index notas_fiscais_processando_idx on public.notas_fiscais (tentativa_em) where status = 'processando';
create trigger notas_fiscais_updated_at before update on public.notas_fiscais
  for each row execute function public.set_updated_at();

create table public.notas_fiscais_itens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  nota_id uuid not null,
  ordem integer not null,
  peca_id uuid,
  servico_id uuid,
  codigo text not null,
  descricao text not null,
  unidade text not null,
  quantidade numeric(12, 3) not null check (quantidade > 0),
  valor_unitario numeric(14, 2) not null,
  valor_bruto numeric(14, 2) not null,
  valor_desconto numeric(14, 2) not null default 0,
  gtin text,
  ncm text check (ncm ~ '^[0-9]{8}$'),
  cest text check (cest ~ '^[0-9]{7}$'),
  origem smallint check (origem between 0 and 8),
  cfop text check (cfop ~ '^[1256][0-9]{3}$'),
  csosn text check (csosn in ('101', '102', '103', '300', '400', '500')),
  pis_cst text check (pis_cst ~ '^[0-9]{2}$'),
  cofins_cst text check (cofins_cst ~ '^[0-9]{2}$'),
  codigo_servico text check (codigo_servico ~ '^[0-9]{6}$'),
  codigo_servico_municipal text check (length(codigo_servico_municipal) between 1 and 20),
  nbs text check (nbs ~ '^[0-9]{9}$'),
  indicador_operacao text check (indicador_operacao ~ '^[0-9]{6}$'),
  ibs_cbs_cst text check (ibs_cbs_cst ~ '^[0-9]{3}$'),
  ibs_cbs_classe text check (ibs_cbs_classe ~ '^[0-9]{6}$'),
  atividade_simples text check (atividade_simples ~ '^[0-9]{1,2}$'),
  unique (tenant_id, id),
  foreign key (tenant_id, nota_id) references public.notas_fiscais (tenant_id, id) on delete cascade,
  foreign key (tenant_id, peca_id) references public.pecas (tenant_id, id) on delete set null (peca_id),
  foreign key (tenant_id, servico_id) references public.servicos (tenant_id, id) on delete set null (servico_id)
);
create index notas_fiscais_itens_nota_idx on public.notas_fiscais_itens (tenant_id, nota_id, ordem);

create table public.notas_fiscais_eventos (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  nota_id uuid not null,
  tipo text not null check (tipo in ('envio', 'autorizada', 'rejeitada', 'cancelada', 'carta_correcao', 'falha')),
  texto text,
  xml text,
  user_id uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, nota_id) references public.notas_fiscais (tenant_id, id) on delete cascade
);
create index notas_fiscais_eventos_nota_idx on public.notas_fiscais_eventos (tenant_id, nota_id, id);

create table public.fiscal_inutilizacoes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  ambiente text not null check (ambiente in ('homologacao', 'producao')),
  serie integer not null check (serie between 0 and 999),
  numero_inicial bigint not null check (numero_inicial > 0),
  numero_final bigint not null,
  justificativa text not null check (length(justificativa) between 15 and 255),
  protocolo text,
  xml text,
  user_id uuid,
  created_at timestamptz not null default now(),
  constraint fiscal_inutilizacoes_faixa check (numero_final >= numero_inicial)
);
create index fiscal_inutilizacoes_idx on public.fiscal_inutilizacoes (tenant_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Notas que fornecedores emitiram contra o CNPJ
-- -----------------------------------------------------------------------------
create table public.notas_recebidas (
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  chave text not null check (chave ~ '^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$'),
  emitente_nome text not null,
  emitente_documento text,
  valor numeric(14, 2) not null default 0,
  emissao timestamptz not null,
  situacao text not null,
  manifestacao text,
  -- O XML completo só é liberado depois da ciência da operação.
  completa boolean not null default false,
  versao bigint not null default 0,
  created_at timestamptz not null default now(),
  primary key (tenant_id, chave)
);
create index notas_recebidas_emissao_idx on public.notas_recebidas (tenant_id, emissao desc);

-- -----------------------------------------------------------------------------
-- Mudou dado fiscal: a conferência do contador deixa de valer
-- -----------------------------------------------------------------------------
create or replace function public.fiscal_desfazer_conferencia()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then
    return null;
  end if;
  update public.fiscal_config set conferido_em = null, conferido_por = null
  where tenant_id = coalesce(new.tenant_id, old.tenant_id) and conferido_em is not null;
  return null;
end;
$$;
create trigger grupos_fiscais_conferencia after insert or update or delete on public.grupos_fiscais
  for each row execute function public.fiscal_desfazer_conferencia();

create or replace function public.fiscal_config_conferencia()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (new.ie, new.im, new.cnae, new.regime_tributario, new.aliquota_servicos_manual, new.aliquota_pecas_manual,
      new.ibs_cbs_desde, new.serie_nfse, new.proximo_numero_nfse)
     is distinct from
     (old.ie, old.im, old.cnae, old.regime_tributario, old.aliquota_servicos_manual, old.aliquota_pecas_manual,
      old.ibs_cbs_desde, old.serie_nfse, old.proximo_numero_nfse) then
    new.conferido_em := null;
    new.conferido_por := null;
  end if;
  return new;
end;
$$;
create trigger fiscal_config_conferencia before update on public.fiscal_config
  for each row execute function public.fiscal_config_conferencia();

-- -----------------------------------------------------------------------------
-- Padrões de cada empresa
-- -----------------------------------------------------------------------------
create or replace function public.semear_padroes_fiscais(p_tenant uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.fiscal_config (tenant_id) values (p_tenant) on conflict do nothing;
  if not exists (select 1 from public.grupos_fiscais where tenant_id = p_tenant) then
    insert into public.grupos_fiscais (tenant_id, tipo, nome, padrao, cfop, csosn, pis_cst, cofins_cst, atividade_simples)
    values
      (p_tenant, 'peca', 'Peças: revenda tributada no Simples', true, '5102', '102', '49', '49', '01'),
      (p_tenant, 'peca', 'Autopeças: ICMS-ST já pago e PIS/COFINS monofásico', false, '5405', '500', '04', '04', '01');
    -- LC 116, item 14.03: recondicionamento de motores (exceto peças).
    insert into public.grupos_fiscais (tenant_id, tipo, nome, padrao, codigo_servico, nbs, indicador_operacao, atividade_simples)
    values (p_tenant, 'servico', 'Retífica: recondicionamento de motores (14.03)', true, '140301', '120013110', '050101', '7');
  end if;
end;
$$;

create or replace function public.tenants_semear_fiscal()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform public.semear_padroes_fiscais(new.id);
  return null;
end;
$$;
create trigger tenants_semear_fiscal after insert on public.tenants
  for each row execute function public.tenants_semear_fiscal();
do $$ begin perform public.semear_padroes_fiscais(id) from public.tenants; end; $$;

-- -----------------------------------------------------------------------------
-- Auditoria e RLS
-- -----------------------------------------------------------------------------
create or replace function public.audit_fiscal_config()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := case when tg_op = 'DELETE' then old.tenant_id else new.tenant_id end;
begin
  -- Tabelas sem id próprio: o registro é a própria empresa.
  insert into public.audit_log (tenant_id, user_id, tabela, registro_id, acao, antes, depois)
  values (v_tenant, auth.uid(), tg_table_name, v_tenant, tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end;
$$;
create trigger fiscal_config_audit after update on public.fiscal_config
  for each row when (old.* is distinct from new.* and old.sincronizado_em is not distinct from new.sincronizado_em)
  execute function public.audit_fiscal_config();
create trigger grupos_fiscais_audit after insert or update or delete on public.grupos_fiscais
  for each row execute function public.audit_trigger();
create trigger fiscal_receitas_audit after insert or update or delete on public.fiscal_receitas
  for each row execute function public.audit_fiscal_config();
create trigger notas_fiscais_itens_audit after update on public.notas_fiscais_itens
  for each row execute function public.audit_trigger();

alter table public.simples_faixas enable row level security;
alter table public.fiscal_config enable row level security;
alter table public.fiscal_credenciais enable row level security;
alter table public.grupos_fiscais enable row level security;
alter table public.fiscal_receitas enable row level security;
alter table public.notas_fiscais enable row level security;
alter table public.notas_fiscais_itens enable row level security;
alter table public.notas_fiscais_eventos enable row level security;
alter table public.fiscal_inutilizacoes enable row level security;
alter table public.notas_recebidas enable row level security;

revoke all on public.simples_faixas, public.fiscal_config, public.fiscal_credenciais, public.grupos_fiscais,
  public.fiscal_receitas, public.notas_fiscais, public.notas_fiscais_itens, public.notas_fiscais_eventos,
  public.fiscal_inutilizacoes, public.notas_recebidas from anon, authenticated;
grant select on public.simples_faixas, public.fiscal_config, public.grupos_fiscais, public.fiscal_receitas,
  public.notas_fiscais, public.notas_fiscais_itens, public.notas_fiscais_eventos, public.fiscal_inutilizacoes,
  public.notas_recebidas to authenticated;

create policy simples_faixas_select on public.simples_faixas for select to authenticated using (true);

create policy fiscal_config_select on public.fiscal_config for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_ver_fiscal()));
create policy fiscal_config_update on public.fiscal_config for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_configurar_fiscal()))
  with check (tenant_id = (select public.current_tenant_id()));
grant update (ie, im, cnae, regime_tributario, aliquota_servicos_manual, aliquota_pecas_manual, ibs_cbs_desde,
  serie_nfse, proximo_numero_nfse, observacao_nfse, observacao_nfe) on public.fiscal_config to authenticated;

create policy grupos_fiscais_select on public.grupos_fiscais for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));
create policy grupos_fiscais_insert on public.grupos_fiscais for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and (select public.pode_configurar_fiscal()));
create policy grupos_fiscais_update on public.grupos_fiscais for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_configurar_fiscal()))
  with check (tenant_id = (select public.current_tenant_id()));
grant insert (tipo, nome, cfop, csosn, pis_cst, cofins_cst, codigo_servico, codigo_servico_municipal, nbs,
  indicador_operacao, ibs_cbs_cst, ibs_cbs_classe, atividade_simples) on public.grupos_fiscais to authenticated;
grant update (nome, ativo, cfop, csosn, pis_cst, cofins_cst, codigo_servico, codigo_servico_municipal, nbs,
  indicador_operacao, ibs_cbs_cst, ibs_cbs_classe, atividade_simples) on public.grupos_fiscais to authenticated;

create policy fiscal_receitas_select on public.fiscal_receitas for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador'])));
create policy fiscal_receitas_insert on public.fiscal_receitas for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador'])));
create policy fiscal_receitas_update on public.fiscal_receitas for update to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador'])))
  with check (tenant_id = (select public.current_tenant_id()));
create policy fiscal_receitas_delete on public.fiscal_receitas for delete to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (select public.has_role(array['owner', 'admin', 'financeiro', 'contador'])));
grant insert (mes, valor), update (mes, valor), delete on public.fiscal_receitas to authenticated;

create policy notas_fiscais_select on public.notas_fiscais for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_ver_fiscal()));
create policy notas_fiscais_update on public.notas_fiscais for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and status in ('rascunho', 'rejeitada')
    and ((select public.pode_configurar_fiscal()) or (select public.pode_emitir_fiscal())))
  with check (tenant_id = (select public.current_tenant_id()) and status in ('rascunho', 'rejeitada'));
grant update (natureza_operacao, iss_retido, forma_pagamento, informacoes, chave_referenciada) on public.notas_fiscais to authenticated;

create policy notas_fiscais_itens_select on public.notas_fiscais_itens for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_ver_fiscal()));
create policy notas_fiscais_itens_update on public.notas_fiscais_itens for update to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and ((select public.pode_configurar_fiscal()) or (select public.pode_emitir_fiscal()))
    and exists (select 1 from public.notas_fiscais n where n.id = nota_id and n.status in ('rascunho', 'rejeitada')))
  with check (tenant_id = (select public.current_tenant_id()));
grant update (ncm, cest, origem, cfop, csosn, pis_cst, cofins_cst, codigo_servico, codigo_servico_municipal, nbs,
  indicador_operacao, ibs_cbs_cst, ibs_cbs_classe, atividade_simples) on public.notas_fiscais_itens to authenticated;

create policy notas_fiscais_eventos_select on public.notas_fiscais_eventos for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_ver_fiscal()));
create policy fiscal_inutilizacoes_select on public.fiscal_inutilizacoes for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_ver_fiscal()));
create policy notas_recebidas_select on public.notas_recebidas for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.pode_ver_fiscal()));

-- -----------------------------------------------------------------------------
-- Alíquota efetiva do Simples
-- -----------------------------------------------------------------------------

-- Receita de cada mês da janela: a informada vale; sem ela, soma das notas
-- autorizadas em produção. Mês sem nenhuma das duas fica nulo.
create or replace function public.fiscal_receitas_janela(p_tenant uuid, p_data date)
returns table (mes date, informada numeric, emitida numeric)
language sql stable security definer set search_path = ''
as $$
  with fim as (
    -- Até 2026: 12 meses antes do mês da nota. Desde 2027, termina um mês antes (LC 214/2025).
    select (date_trunc('month', p_data)
      - make_interval(months => case when p_data >= date '2027-01-01' then 2 else 1 end))::date as ultimo
  )
  select m::date, r.valor, n.total
  from fim
  cross join lateral generate_series(fim.ultimo - interval '11 months', fim.ultimo, interval '1 month') m
  left join public.fiscal_receitas r on r.tenant_id = p_tenant and r.mes = m::date
  left join lateral (
    select sum(valor_total) as total from public.notas_fiscais
    where tenant_id = p_tenant and ambiente = 'producao' and status = 'autorizada'
      and finalidade in ('servico', 'venda')
      and date_trunc('month', autorizada_em at time zone 'America/Sao_Paulo') = m
  ) n on true
  order by 1
$$;

-- Percentuais em %. Sem receita completa nem alíquota digitada, efetiva é nula.
create or replace function public.fiscal_calcular_aliquota(p_tenant uuid, p_anexo text, p_data date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cfg public.fiscal_config%rowtype;
  v_manual numeric;
  v_rbt numeric;
  v_faltam int;
  v_f public.simples_faixas%rowtype;
  v_ef numeric;
  v_cbs numeric;
  v_ibs numeric;
  v_local numeric;
begin
  select * into v_cfg from public.fiscal_config where tenant_id = p_tenant;
  v_manual := case p_anexo when 'I' then v_cfg.aliquota_pecas_manual else v_cfg.aliquota_servicos_manual end;
  select sum(coalesce(informada, emitida)), count(*) filter (where informada is null and emitida is null)
  into v_rbt, v_faltam from public.fiscal_receitas_janela(p_tenant, p_data);

  if v_manual is null and v_faltam > 0 then
    return jsonb_build_object('efetiva', null, 'meses_faltando', v_faltam, 'manual', false);
  end if;
  if v_manual is null and v_rbt > 4800000 then
    return jsonb_build_object('efetiva', null, 'meses_faltando', 0, 'manual', false, 'acima_do_limite', true, 'rbt12', v_rbt);
  end if;

  if v_faltam = 0 and v_rbt <= 4800000 then
    select * into v_f from public.simples_faixas
    where anexo = p_anexo and receita_ate >= v_rbt
      and vigencia = (select max(vigencia) from public.simples_faixas where anexo = p_anexo and vigencia <= p_data)
    order by faixa limit 1;
  else
    -- Só a alíquota digitada: a faixa é a primeira cuja alíquota máxima a comporta.
    select * into v_f from public.simples_faixas f
    where anexo = p_anexo
      and vigencia = (select max(vigencia) from public.simples_faixas where anexo = p_anexo and vigencia <= p_data)
      and round((f.receita_ate * f.aliquota / 100 - f.deduzir) / f.receita_ate * 100, 4) >= v_manual
    order by faixa limit 1;
    if v_f.anexo is null then
      select * into v_f from public.simples_faixas
      where anexo = p_anexo
        and vigencia = (select max(vigencia) from public.simples_faixas where anexo = p_anexo and vigencia <= p_data)
      order by faixa desc limit 1;
    end if;
  end if;

  v_ef := coalesce(v_manual, case when v_rbt > 0
    then (v_rbt * v_f.aliquota / 100 - v_f.deduzir) / v_rbt * 100 else v_f.aliquota end);
  v_cbs := v_ef * v_f.pct_cbs / 100;
  v_ibs := v_ef * v_f.pct_ibs / 100;
  v_local := v_ef * v_f.pct_icms_iss / 100;
  -- ISS não passa de 5%: o excedente vai para os tributos federais e o IBS.
  if p_anexo = 'III' and v_f.faixa = 5 and v_local > 5 then
    v_local := 5;
    if v_f.pct_cbs > 0 then
      v_cbs := (v_ef - 5) * 0.2320;
      v_ibs := (v_ef - 5) * 0.0026;
    end if;
  end if;
  return jsonb_build_object(
    'efetiva', round(v_ef, 4), 'cbs', round(v_cbs, 4), 'ibs', round(v_ibs, 4), 'icms_iss', round(v_local, 4),
    'faixa', v_f.faixa, 'anexo', p_anexo, 'rbt12', v_rbt, 'meses_faltando', v_faltam, 'manual', v_manual is not null
  );
end;
$$;

-- Para a tela: alíquotas de hoje e a janela de receitas.
create or replace function public.fiscal_resumo_simples()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if not public.has_role(array['owner', 'admin', 'financeiro', 'contador']) then
    raise exception 'Seu papel não permite ver a receita' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'servicos', public.fiscal_calcular_aliquota(v_tenant, 'III', public.hoje_sp()),
    'pecas', public.fiscal_calcular_aliquota(v_tenant, 'I', public.hoje_sp()),
    'meses', (select jsonb_agg(jsonb_build_object('mes', mes, 'informada', informada, 'emitida', emitida) order by mes)
      from public.fiscal_receitas_janela(v_tenant, public.hoje_sp()))
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Cadastros: o contador muda só os campos fiscais
-- -----------------------------------------------------------------------------
create or replace function public.corrigir_fiscal_peca(p_peca_id uuid, p_dados jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_role(array['owner', 'admin', 'financeiro', 'contador']) then
    raise exception 'Seu papel não permite alterar dados fiscais' using errcode = '42501';
  end if;
  update public.pecas set
    ncm = nullif(p_dados ->> 'ncm', ''),
    cest = nullif(p_dados ->> 'cest', ''),
    origem = nullif(p_dados ->> 'origem', '')::smallint,
    cfop = nullif(p_dados ->> 'cfop', ''),
    csosn_cst = nullif(p_dados ->> 'csosn_cst', ''),
    grupo_fiscal_id = nullif(p_dados ->> 'grupo_fiscal_id', '')::uuid
  where id = p_peca_id and tenant_id = public.current_tenant_id()
    and (nullif(p_dados ->> 'grupo_fiscal_id', '') is null or exists (
      select 1 from public.grupos_fiscais g where g.id = (p_dados ->> 'grupo_fiscal_id')::uuid
        and g.tenant_id = public.current_tenant_id() and g.tipo = 'peca'));
  if not found then
    raise exception 'Peça ou grupo fiscal não encontrado' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.corrigir_fiscal_servico(p_servico_id uuid, p_grupo_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.pode_configurar_fiscal() then
    raise exception 'Seu papel não permite alterar dados fiscais' using errcode = '42501';
  end if;
  update public.servicos set grupo_fiscal_id = p_grupo_id
  where id = p_servico_id and tenant_id = public.current_tenant_id()
    and (p_grupo_id is null or exists (
      select 1 from public.grupos_fiscais g where g.id = p_grupo_id
        and g.tenant_id = public.current_tenant_id() and g.tipo = 'servico'));
  if not found then
    raise exception 'Serviço ou grupo fiscal não encontrado' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.definir_grupo_fiscal_padrao(p_grupo_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tipo text;
begin
  if not public.pode_configurar_fiscal() then
    raise exception 'Seu papel não permite alterar dados fiscais' using errcode = '42501';
  end if;
  select tipo into v_tipo from public.grupos_fiscais
  where id = p_grupo_id and tenant_id = public.current_tenant_id() and ativo;
  if v_tipo is null then
    raise exception 'Grupo fiscal não encontrado ou inativo' using errcode = 'P0002';
  end if;
  update public.grupos_fiscais set padrao = false
  where tenant_id = public.current_tenant_id() and tipo = v_tipo and padrao and id <> p_grupo_id;
  update public.grupos_fiscais set padrao = true where id = p_grupo_id;
end;
$$;

create or replace function public.conferir_dados_fiscais()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.pode_configurar_fiscal() then
    raise exception 'Seu papel não permite conferir os dados fiscais' using errcode = '42501';
  end if;
  update public.fiscal_config set conferido_em = now(), conferido_por = auth.uid()
  where tenant_id = public.current_tenant_id();
end;
$$;

create or replace function public.definir_ambiente_fiscal(p_ambiente text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.fiscal_config%rowtype;
begin
  if not public.has_role(array['owner', 'admin']) then
    raise exception 'Só o dono ou o administrador mudam o ambiente' using errcode = '42501';
  end if;
  select * into v from public.fiscal_config where tenant_id = public.current_tenant_id() for update;
  if p_ambiente = 'producao' then
    if v.empresa_externa_id is null then
      raise exception 'Conecte o serviço de notas antes de ir para produção' using errcode = '22023';
    end if;
    if v.certificado_valido_ate is null or v.certificado_valido_ate < now() then
      raise exception 'Envie um certificado digital válido antes de ir para produção' using errcode = '22023';
    end if;
    if v.conferido_em is null then
      raise exception 'O contador precisa marcar os dados fiscais como conferidos antes' using errcode = '22023';
    end if;
  elsif p_ambiente is distinct from 'homologacao' then
    raise exception 'Ambiente inválido' using errcode = '22023';
  end if;
  update public.fiscal_config set ambiente = p_ambiente where tenant_id = v.tenant_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- OS → rascunhos
-- -----------------------------------------------------------------------------

-- A OS já tem nota que vale? Em produção, as de teste autorizadas não contam.
create or replace function public.fiscal_os_tem_nota(p_tenant uuid, p_os uuid, p_finalidade text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.notas_fiscais n join public.fiscal_config c on c.tenant_id = n.tenant_id
    where n.tenant_id = p_tenant and n.os_id = p_os and n.finalidade = p_finalidade and n.status <> 'cancelada'
      and not (c.ambiente = 'producao' and n.status = 'autorizada' and n.ambiente = 'homologacao'))
$$;

-- Contribuinte de outro estado: operação interestadual. Os demais retiram no balcão.
create or replace function public.fiscal_interestadual(p_tenant uuid, p_cliente uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select c.indicador_ie = 1 and c.uf is not null and t.uf is not null and c.uf <> t.uf
  from public.clientes c join public.tenants t on t.id = c.tenant_id
  where c.id = p_cliente and c.tenant_id = p_tenant
$$;

create or replace function public.gerar_notas_da_os(p_os_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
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
          case when v_tipo = 'peca' then (
            select case when l.status = 'aberto' then '91' else case l.forma_pagamento when 'dinheiro' then '01' when 'cheque' then '02' when 'cartao_credito' then '03'
              when 'cartao_debito' then '04' when 'boleto' then '15' when 'pix' then '17' when 'transferencia' then '18' end end
            from public.lancamentos l where l.os_id = v_os.id and l.status in ('pago', 'aberto')
            order by l.status = 'pago' desc, l.pago_em desc limit 1) end,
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

-- NF-e do motor do cliente: entrada (o cliente não emite nota) ou retorno.
create or replace function public.gerar_nota_conserto(
  p_os_id uuid, p_finalidade text, p_valor numeric, p_ncm text, p_chave text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_os public.ordens_servico%rowtype;
  v_motor text;
  v_nota uuid;
  v_inter boolean;
begin
  if not public.pode_emitir_fiscal() then
    raise exception 'Seu papel não permite emitir notas' using errcode = '42501';
  end if;
  if p_finalidade is null or p_finalidade not in ('entrada_conserto', 'retorno_conserto') then
    raise exception 'Escolha entrada ou retorno de conserto' using errcode = '22023';
  end if;
  if p_valor is null or p_valor <= 0 then
    raise exception 'Informe o valor do motor' using errcode = '22023';
  end if;
  select * into v_os from public.ordens_servico where id = p_os_id and tenant_id = v_tenant for update;
  if v_os.id is null then
    raise exception 'OS não encontrada' using errcode = 'P0002';
  end if;
  if v_os.status = 'cancelada' and p_finalidade = 'entrada_conserto' then
    raise exception 'Esta OS foi cancelada' using errcode = '22023';
  end if;
  if public.fiscal_os_tem_nota(v_tenant, v_os.id, p_finalidade) then
    raise exception 'Esta OS já tem essa nota' using errcode = '22023';
  end if;
  select left(concat_ws(' ', 'Motor', coalesce(nullif(concat_ws(' ', mm.fabricante, mm.modelo), ''), m.descricao),
    'nº ' || m.numero_motor), 120) into v_motor
  from public.motores m left join public.modelos_motor mm on mm.id = m.modelo_motor_id where m.id = v_os.motor_id;
  v_inter := coalesce(public.fiscal_interestadual(v_tenant, v_os.cliente_id), false);

  insert into public.notas_fiscais (tenant_id, tipo, finalidade, os_id, cliente_id, natureza_operacao,
    valor_bruto, valor_total, informacoes, chave_referenciada)
  values (v_tenant, 'nfe', p_finalidade, v_os.id, v_os.cliente_id,
    case p_finalidade when 'entrada_conserto' then 'Entrada de bem para conserto' else 'Retorno de bem recebido para conserto' end,
    round(p_valor, 2), round(p_valor, 2),
    'OS ' || lpad(v_os.numero::text, 5, '0') || '. Bem de propriedade do cliente, sem transferência de titularidade.',
    coalesce(nullif(p_chave, ''), case when p_finalidade = 'retorno_conserto' then (
      select n.chave from public.notas_fiscais n join public.fiscal_config c on c.tenant_id = n.tenant_id
      where n.os_id = v_os.id and n.finalidade = 'entrada_conserto' and n.status = 'autorizada' and n.ambiente = c.ambiente
      order by n.autorizada_em desc limit 1) end))
  returning id into v_nota;
  insert into public.notas_fiscais_itens (tenant_id, nota_id, ordem, codigo, descricao, unidade, quantidade, valor_unitario,
    valor_bruto, ncm, origem, cfop, csosn, pis_cst, cofins_cst, ibs_cbs_cst, ibs_cbs_classe, atividade_simples)
  values (v_tenant, v_nota, 1, 'MOTOR', v_motor, 'un', 1, round(p_valor, 2), round(p_valor, 2), nullif(p_ncm, ''), 0,
    case p_finalidade when 'entrada_conserto' then case when v_inter then '2915' else '1915' end
      else case when v_inter then '6916' else '5916' end end,
    '400', case p_finalidade when 'entrada_conserto' then '98' else '08' end,
    case p_finalidade when 'entrada_conserto' then '98' else '08' end, '410', '410999', '90');
  return v_nota;
end;
$$;

create or replace function public.excluir_nota_rascunho(p_nota_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.pode_emitir_fiscal() then
    raise exception 'Seu papel não permite excluir notas' using errcode = '42501';
  end if;
  -- Nota já enviada guarda número e histórico; não se apaga.
  delete from public.notas_fiscais
  where id = p_nota_id and tenant_id = public.current_tenant_id() and status = 'rascunho' and numero is null;
  if not found then
    raise exception 'Só um rascunho que nunca foi enviado pode ser excluído' using errcode = '22023';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Envio
-- -----------------------------------------------------------------------------

-- O que impede o envio. onde: empresa, fiscal, cliente, item, nota.
create or replace function public.fiscal_pendencias(p_nota_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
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
  if n.id is null or not public.pode_ver_fiscal() then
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

-- Reserva a nota para envio. O servidor chama o provedor em seguida.
create or replace function public.iniciar_emissao(p_nota_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  n public.notas_fiscais%rowtype;
  f public.fiscal_config%rowtype;
  v_num bigint;
  v_pend jsonb;
begin
  if not public.pode_emitir_fiscal() then
    raise exception 'Seu papel não permite emitir notas' using errcode = '42501';
  end if;
  select * into n from public.notas_fiscais where id = p_nota_id and tenant_id = v_tenant for update;
  if n.id is null then
    raise exception 'Nota não encontrada' using errcode = 'P0002';
  end if;
  if n.status not in ('rascunho', 'rejeitada') then
    raise exception 'Esta nota já foi enviada' using errcode = '22023';
  end if;
  v_pend := public.fiscal_pendencias(n.id);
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

-- Resultado consultado no provedor. Só anda para a frente: autorizada não volta.
create or replace function public.nota_gravar_resultado(p_tenant uuid, p_nota_id uuid, p_status text, p_dados jsonb)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  n public.notas_fiscais%rowtype;
begin
  select * into n from public.notas_fiscais where id = p_nota_id and tenant_id = p_tenant for update;
  if n.id is null then
    raise exception 'Nota não encontrada' using errcode = 'P0002';
  end if;
  if p_status not in ('autorizada', 'rejeitada', 'cancelada')
     or not ((n.status = 'processando')
       or (n.status = 'rejeitada' and p_status = 'autorizada')
       or (n.status = 'autorizada' and p_status = 'cancelada')) then
    -- Completa arquivos que chegaram depois.
    update public.notas_fiscais set
      xml = coalesce(xml, p_dados ->> 'xml'),
      caminho_pdf = coalesce(caminho_pdf, p_dados ->> 'caminho_pdf'),
      xml_cancelamento = coalesce(xml_cancelamento, p_dados ->> 'xml_cancelamento')
    where id = n.id and n.status in ('autorizada', 'cancelada');
    return n.status;
  end if;
  update public.notas_fiscais set
    status = p_status,
    mensagem = left(p_dados ->> 'mensagem', 2000),
    -- A NFS-e nasce com número próprio, dado pelo Emissor Nacional.
    numero = case when tipo = 'nfe' then coalesce((p_dados ->> 'numero')::bigint, numero) else numero end,
    serie = case when tipo = 'nfe' then coalesce(p_dados ->> 'serie', serie) else serie end,
    protocolo = coalesce(p_dados ->> 'protocolo', protocolo),
    chave = coalesce(p_dados ->> 'chave', chave),
    link_consulta = coalesce(p_dados ->> 'link_consulta', link_consulta),
    xml = coalesce(p_dados ->> 'xml', xml),
    caminho_pdf = coalesce(p_dados ->> 'caminho_pdf', caminho_pdf),
    xml_cancelamento = coalesce(p_dados ->> 'xml_cancelamento', xml_cancelamento),
    autorizada_em = case when p_status in ('autorizada', 'cancelada') then coalesce(autorizada_em, now()) end,
    cancelada_em = case when p_status = 'cancelada' then now() end,
    motivo_cancelamento = coalesce(p_dados ->> 'motivo', motivo_cancelamento)
  where id = n.id;
  insert into public.notas_fiscais_eventos (tenant_id, nota_id, tipo, texto, user_id)
  values (p_tenant, n.id, p_status, left(coalesce(p_dados ->> 'motivo', p_dados ->> 'mensagem'), 2000),
    (p_dados ->> 'user_id')::uuid);
  return p_status;
end;
$$;

create or replace function public.nota_registrar_evento(
  p_tenant uuid, p_nota_id uuid, p_tipo text, p_texto text, p_xml text, p_user uuid
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_tipo not in ('carta_correcao', 'falha') then
    raise exception 'Evento inválido' using errcode = '22023';
  end if;
  if p_tipo = 'falha' then
    update public.notas_fiscais set mensagem = left(p_texto, 2000) where id = p_nota_id and tenant_id = p_tenant;
  end if;
  insert into public.notas_fiscais_eventos (tenant_id, nota_id, tipo, texto, xml, user_id)
  values (p_tenant, p_nota_id, p_tipo, left(p_texto, 2000), p_xml, p_user);
end;
$$;

-- -----------------------------------------------------------------------------
-- Rotina automática
-- -----------------------------------------------------------------------------

-- Empresas a sincronizar agora. Marca antes, para duas instâncias não repetirem.
create or replace function public.fiscal_reservar_sincronizacao(p_intervalo interval, p_limite int)
returns setof uuid
language sql security definer set search_path = ''
as $$
  update public.fiscal_config c set sincronizado_em = now()
  where c.tenant_id in (
    select f.tenant_id from public.fiscal_config f join public.tenants t on t.id = f.tenant_id
    where f.empresa_externa_id is not null and t.status <> 'cancelado'
      and (f.sincronizado_em is null or f.sincronizado_em < now() - p_intervalo)
    order by f.sincronizado_em nulls first limit p_limite for update of f skip locked)
  returning c.tenant_id
$$;

create or replace function public.gravar_notas_recebidas(p_tenant uuid, p_notas jsonb, p_versao bigint)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_n int;
begin
  insert into public.notas_recebidas as r (tenant_id, chave, emitente_nome, emitente_documento, valor, emissao,
    situacao, manifestacao, completa, versao)
  select p_tenant, x ->> 'chave', left(coalesce(x ->> 'emitente_nome', 'Emitente não informado'), 200),
    x ->> 'emitente_documento', coalesce((x ->> 'valor')::numeric, 0), (x ->> 'emissao')::timestamptz,
    x ->> 'situacao', x ->> 'manifestacao', coalesce((x ->> 'completa')::boolean, false), (x ->> 'versao')::bigint
  from jsonb_array_elements(p_notas) x
  on conflict (tenant_id, chave) do update set
    situacao = excluded.situacao, manifestacao = coalesce(excluded.manifestacao, r.manifestacao),
    completa = r.completa or excluded.completa, versao = excluded.versao, valor = excluded.valor
  where excluded.versao >= r.versao;
  get diagnostics v_n = row_count;
  update public.fiscal_config set recebidas_versao = greatest(recebidas_versao, p_versao) where tenant_id = p_tenant;
  return v_n;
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
    'pecas_ncm_mudou()', 'fiscal_desfazer_conferencia()', 'fiscal_config_conferencia()', 'audit_fiscal_config()',
    'semear_padroes_fiscais(uuid)', 'tenants_semear_fiscal()', 'fiscal_interestadual(uuid, uuid)',
    'fiscal_os_tem_nota(uuid, uuid, text)',
    'fiscal_receitas_janela(uuid, date)', 'fiscal_calcular_aliquota(uuid, text, date)',
    'nota_gravar_resultado(uuid, uuid, text, jsonb)', 'nota_registrar_evento(uuid, uuid, text, text, text, uuid)',
    'fiscal_reservar_sincronizacao(interval, int)', 'gravar_notas_recebidas(uuid, jsonb, bigint)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array[
    'pode_configurar_fiscal()', 'pode_emitir_fiscal()', 'pode_ver_fiscal()', 'fiscal_resumo_simples()',
    'corrigir_fiscal_peca(uuid, jsonb)', 'corrigir_fiscal_servico(uuid, uuid)', 'definir_grupo_fiscal_padrao(uuid)',
    'conferir_dados_fiscais()', 'definir_ambiente_fiscal(text)', 'gerar_notas_da_os(uuid)',
    'gerar_nota_conserto(uuid, text, numeric, text, text)', 'excluir_nota_rascunho(uuid)', 'fiscal_pendencias(uuid)',
    'iniciar_emissao(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
