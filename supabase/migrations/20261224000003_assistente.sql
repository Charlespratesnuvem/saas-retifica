-- =============================================================================
-- Assistente e Relatórios
-- relatorio_empresa() é a fonte única da tela, do e-mail diário e do assistente.
-- O assistente só propõe ações (assistente_acoes); quem executa é o usuário, ao
-- confirmar, pelas mesmas funções das telas.
-- =============================================================================

create or replace function public.relatorio_empresa(p_tenant uuid, p_inicio date, p_fim date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with periodo as (
    select (p_inicio::timestamp at time zone 'America/Sao_Paulo') as de,
      ((p_fim + 1)::timestamp at time zone 'America/Sao_Paulo') as ate,
      public.hoje_sp() as hoje
  ),
  os as (
    select o.id, o.numero, o.tipo, o.status, o.previsao_entrega, o.created_at, o.data_entrega,
      o.orcamento_enviado_em, o.orcamento_aprovado_em, (o.orcamento_snapshot ->> 'total')::numeric as aprovado,
      c.nome as cliente
    from public.ordens_servico o
    join public.clientes c on c.id = o.cliente_id
    where o.tenant_id = p_tenant
  ),
  contas as (
    select l.*, coalesce(cl.nome, f.nome_fantasia, f.nome) as quem,
      greatest(cb.valor - cb.valor_liquido, 0) as taxa
    from public.lancamentos l
    left join public.clientes cl on cl.id = l.cliente_id
    left join public.fornecedores f on f.id = l.fornecedor_id
    left join public.cobrancas cb on cb.id = l.cobranca_id
    where l.tenant_id = p_tenant and l.status <> 'cancelado'
  ),
  pecas as (
    select * from public.pecas_estoque where tenant_id = p_tenant
  )
  select jsonb_build_object(
    'inicio', p_inicio,
    'fim', p_fim,
    'hoje', p.hoje,
    'vendas', jsonb_build_object(
      'leads', (select count(*) from public.leads where tenant_id = p_tenant and created_at >= p.de and created_at < p.ate),
      'orcamentos_enviados', (select count(*) from os where orcamento_enviado_em >= p.de and orcamento_enviado_em < p.ate),
      'orcamentos_aprovados', (select count(*) from os
        where orcamento_aprovado_em >= p.de and orcamento_aprovado_em < p.ate and status <> 'cancelada'),
      'valor_aprovado', (select coalesce(sum(aprovado), 0) from os
        where orcamento_aprovado_em >= p.de and orcamento_aprovado_em < p.ate and status <> 'cancelada')
    ),
    'operacao', jsonb_build_object(
      'os_abertas', (select count(*) from os where created_at >= p.de and created_at < p.ate),
      'os_entregues', (select count(*) from os where status = 'entregue' and data_entrega >= p.de and data_entrega < p.ate),
      'voltas_de_etapa', (select count(*) from public.os_etapas
        where tenant_id = p_tenant and retrabalho and iniciada_em >= p.de and iniciada_em < p.ate),
      'em_andamento', (select count(*) from os where status not in ('entregue', 'cancelada')),
      'por_situacao', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (
        select status, count(*) as n from os where status not in ('entregue', 'cancelada') group by status) s)
    ),
    'financeiro', (
      select jsonb_build_object(
        'recebido', coalesce(sum(valor_pago) filter (where tipo = 'receber' and pago_em between p_inicio and p_fim), 0),
        'taxas', coalesce(sum(taxa) filter (where tipo = 'receber' and pago_em between p_inicio and p_fim), 0),
        'pago', coalesce(sum(valor_pago) filter (where tipo = 'pagar' and pago_em between p_inicio and p_fim), 0),
        'a_receber_total', coalesce(sum(valor) filter (where tipo = 'receber' and status = 'aberto'), 0),
        'a_pagar_total', coalesce(sum(valor) filter (where tipo = 'pagar' and status = 'aberto'), 0),
        'receber_atrasado', coalesce(sum(valor) filter (where tipo = 'receber' and status = 'aberto' and vencimento < p.hoje), 0),
        'pagar_atrasado', coalesce(sum(valor) filter (where tipo = 'pagar' and status = 'aberto' and vencimento < p.hoje), 0)
      ) from contas
    ),
    'estoque', (
      select jsonb_build_object(
        'valor', coalesce(sum(valor_estoque) filter (where ativo), 0),
        'abaixo_minimo', count(*) filter (where ativo and abaixo_minimo),
        'a_comprar', count(*) filter (where a_comprar)
      ) from pecas
    ),
    'fiscal', jsonb_build_object(
      'notas_autorizadas', (select count(*) from public.notas_fiscais where tenant_id = p_tenant and status = 'autorizada'
        and ambiente = 'producao' and autorizada_em >= p.de and autorizada_em < p.ate),
      'valor_autorizado', (select coalesce(sum(valor_total), 0) from public.notas_fiscais where tenant_id = p_tenant
        and status = 'autorizada' and ambiente = 'producao' and finalidade in ('servico', 'venda')
        and autorizada_em >= p.de and autorizada_em < p.ate),
      'rejeitadas', (select count(*) from public.notas_fiscais where tenant_id = p_tenant and status = 'rejeitada'),
      'certificado_valido_ate', (select certificado_valido_ate from public.fiscal_config where tenant_id = p_tenant)
    ),
    -- Listas com no máximo 10 itens; "total" diz quantos são.
    'pendencias', jsonb_build_object(
      'os_atrasadas', (select jsonb_build_object('total', count(*), 'itens', coalesce(jsonb_agg(
          jsonb_build_object('id', id, 'numero', numero, 'cliente', cliente, 'status', status, 'previsao', previsao_entrega)
          order by previsao_entrega, numero) filter (where n <= 10), '[]'::jsonb))
        from (select *, row_number() over (order by previsao_entrega, numero) as n from os
          where status not in ('pronta', 'entregue', 'cancelada') and previsao_entrega < p.hoje) x),
      'os_prontas', (select jsonb_build_object('total', count(*), 'itens', coalesce(jsonb_agg(
          jsonb_build_object('id', id, 'numero', numero, 'cliente', cliente) order by numero) filter (where n <= 10), '[]'::jsonb))
        from (select *, row_number() over (order by numero) as n from os where status = 'pronta') x),
      'orcamentos_parados', (select jsonb_build_object('total', count(*), 'itens', coalesce(jsonb_agg(
          jsonb_build_object('id', id, 'numero', numero, 'cliente', cliente, 'enviado_em', orcamento_enviado_em)
          order by orcamento_enviado_em, numero) filter (where n <= 10), '[]'::jsonb))
        from (select *, row_number() over (order by orcamento_enviado_em, numero) as n from os
          where status = 'aguardando_aprovacao' and orcamento_enviado_em < now() - interval '3 days') x),
      'receber_atrasadas', (select jsonb_build_object('total', count(*), 'valor', coalesce(sum(valor), 0), 'itens', coalesce(jsonb_agg(
          jsonb_build_object('id', id, 'descricao', descricao, 'quem', quem, 'valor', valor, 'vencimento', vencimento)
          order by vencimento, id) filter (where n <= 10), '[]'::jsonb))
        from (select *, row_number() over (order by vencimento, id) as n from contas
          where tipo = 'receber' and status = 'aberto' and vencimento < p.hoje) x),
      -- Atrasadas e as que vencem até daqui a 7 dias.
      'pagar_proximas', (select jsonb_build_object('total', count(*), 'valor', coalesce(sum(valor), 0), 'itens', coalesce(jsonb_agg(
          jsonb_build_object('id', id, 'descricao', descricao, 'quem', quem, 'valor', valor, 'vencimento', vencimento)
          order by vencimento, id) filter (where n <= 10), '[]'::jsonb))
        from (select *, row_number() over (order by vencimento, id) as n from contas
          where tipo = 'pagar' and status = 'aberto' and vencimento <= p.hoje + 7) x),
      'pecas_comprar', (select jsonb_build_object('total', count(*), 'itens', coalesce(jsonb_agg(
          jsonb_build_object('id', id, 'codigo', codigo, 'descricao', descricao, 'disponivel', disponivel, 'minimo', estoque_minimo)
          order by n) filter (where n <= 10), '[]'::jsonb))
        from (select *, row_number() over (order by a_comprar desc, descricao, id) as n from pecas
          where a_comprar or (ativo and abaixo_minimo)) x),
      'notas_rejeitadas', (select jsonb_build_object('total', count(*), 'itens', coalesce(jsonb_agg(
          jsonb_build_object('id', id, 'tipo', tipo, 'valor', valor_total, 'mensagem', left(mensagem, 300))
          order by created_at) filter (where n <= 10), '[]'::jsonb))
        from (select *, row_number() over (order by created_at, id) as n from public.notas_fiscais
          where tenant_id = p_tenant and status = 'rejeitada') x)
    )
  )
  from periodo p
$$;

-- Versão para o usuário logado: empresa ativa, só dono e administrador.
create or replace function public.relatorio_geral(p_inicio date, p_fim date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce(public.has_role(array['owner', 'admin']), false) then
    raise exception 'Seu papel não permite ver os relatórios' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 1100 then
    raise exception 'Período inválido' using errcode = '22023';
  end if;
  return public.relatorio_empresa(public.current_tenant_id(), p_inicio, p_fim);
end;
$$;

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------
create table public.assistente_config (
  tenant_id uuid primary key references public.tenants (id) on delete restrict,
  conectado boolean not null default false,
  resumo_diario boolean not null default false,
  resumo_hora smallint not null default 7 check (resumo_hora between 0 and 23),
  resumo_ultimo date,
  resumo_erro text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger assistente_config_updated_at before update on public.assistente_config
  for each row execute function public.set_updated_at();

-- Chave da Anthropic cifrada pelo servidor. Nenhum usuário lê.
create table public.assistente_credenciais (
  tenant_id uuid primary key references public.tenants (id) on delete restrict,
  chave_cifrada text not null,
  updated_at timestamptz not null default now()
);

create table public.assistente_conversas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete cascade,
  titulo text not null check (length(titulo) between 1 and 80),
  -- Pergunta em andamento: impede duas respostas ao mesmo tempo na conversa.
  ocupada_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create index assistente_conversas_usuario_idx on public.assistente_conversas (tenant_id, user_id, updated_at desc);
create trigger assistente_conversas_updated_at before update on public.assistente_conversas
  for each row execute function public.set_updated_at();

create table public.assistente_mensagens (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  conversa_id uuid not null,
  papel text not null check (papel in ('user', 'assistant', 'system')),
  -- Blocos da API, devolvidos ao modelo sem alteração. json, e não jsonb, para
  -- manter a ordem das chaves.
  conteudo json not null,
  -- Só o que aparece na tela; vazio em consultas e avisos internos.
  texto text,
  tokens_entrada integer not null default 0,
  tokens_cache_gravado integer not null default 0,
  tokens_cache_lido integer not null default 0,
  tokens_saida integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, conversa_id) references public.assistente_conversas (tenant_id, id) on delete cascade
);
create index assistente_mensagens_conversa_idx on public.assistente_mensagens (conversa_id, id);
create index assistente_mensagens_periodo_idx on public.assistente_mensagens (tenant_id, created_at);

create table public.assistente_acoes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  conversa_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo text not null check (tipo in ('lancar_conta', 'baixar_conta', 'mudar_vencimento', 'mudar_previsao_os', 'avancar_os')),
  dados jsonb not null,
  -- Texto do cartão, montado pelo servidor: {titulo, linhas: [[rótulo, valor]]}.
  resumo jsonb not null,
  status text not null default 'pendente' check (status in ('pendente', 'executando', 'executada', 'recusada', 'falhou')),
  erro text,
  -- O assistente já foi avisado do resultado.
  informada boolean not null default false,
  decidida_em timestamptz,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, conversa_id) references public.assistente_conversas (tenant_id, id) on delete cascade
);
create index assistente_acoes_conversa_idx on public.assistente_acoes (conversa_id, created_at);

create trigger assistente_config_audit after insert or update or delete on public.assistente_config
  for each row execute function public.audit_trigger();
create trigger assistente_acoes_audit after insert or update or delete on public.assistente_acoes
  for each row execute function public.audit_trigger();

-- -----------------------------------------------------------------------------
-- RLS: só leitura. Conversa é de quem perguntou.
-- -----------------------------------------------------------------------------
alter table public.assistente_config enable row level security;
alter table public.assistente_credenciais enable row level security;
alter table public.assistente_conversas enable row level security;
alter table public.assistente_mensagens enable row level security;
alter table public.assistente_acoes enable row level security;

create policy assistente_config_select on public.assistente_config for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.has_role(array['owner', 'admin'])));
create policy assistente_conversas_select on public.assistente_conversas for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and user_id = (select auth.uid())
    and (select public.has_role(array['owner', 'admin']))
  );
create policy assistente_mensagens_select on public.assistente_mensagens for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and conversa_id in (select id from public.assistente_conversas)
  );
create policy assistente_acoes_select on public.assistente_acoes for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and user_id = (select auth.uid())
    and (select public.has_role(array['owner', 'admin']))
  );

revoke all on public.assistente_config, public.assistente_credenciais, public.assistente_conversas,
  public.assistente_mensagens, public.assistente_acoes from anon, authenticated;
grant select on public.assistente_config, public.assistente_acoes to authenticated;
grant select (id, tenant_id, user_id, titulo, created_at, updated_at) on public.assistente_conversas to authenticated;
grant select (id, tenant_id, conversa_id, papel, texto, created_at) on public.assistente_mensagens to authenticated;

-- -----------------------------------------------------------------------------
-- Funções
-- -----------------------------------------------------------------------------
create or replace function public.salvar_resumo_diario(p_ligado boolean, p_hora integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if not coalesce(public.has_role(array['owner', 'admin']), false) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  if p_ligado is null or p_hora is null or p_hora not between 0 and 23 then
    raise exception 'Escolha a hora do resumo' using errcode = '22023';
  end if;
  insert into public.assistente_config (tenant_id, resumo_diario, resumo_hora)
  values (v_tenant, p_ligado, p_hora)
  on conflict (tenant_id) do update set
    resumo_diario = excluded.resumo_diario, resumo_hora = excluded.resumo_hora, resumo_erro = null;
end;
$$;

-- Perguntas de hoje e consumo do mês, da empresa toda.
create or replace function public.assistente_consumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje timestamptz := public.hoje_sp()::timestamp at time zone 'America/Sao_Paulo';
  v_mes timestamptz := date_trunc('month', public.hoje_sp()::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not coalesce(public.has_role(array['owner', 'admin']), false) then
    raise exception 'Seu papel não permite esta ação' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'perguntas_hoje', count(*) filter (where papel = 'user' and texto is not null and created_at >= v_hoje),
      'perguntas_mes', count(*) filter (where papel = 'user' and texto is not null),
      'entrada', coalesce(sum(tokens_entrada), 0),
      'cache_gravado', coalesce(sum(tokens_cache_gravado), 0),
      'cache_lido', coalesce(sum(tokens_cache_lido), 0),
      'saida', coalesce(sum(tokens_saida), 0)
    )
    from public.assistente_mensagens
    where tenant_id = public.current_tenant_id() and created_at >= v_mes
  );
end;
$$;

-- Grava de uma vez a pergunta respondida, as propostas e o que o assistente já
-- soube de propostas anteriores. Cria a conversa na primeira pergunta.
create or replace function public.assistente_gravar(
  p_tenant uuid,
  p_user uuid,
  p_conversa uuid,
  p_titulo text,
  p_mensagens json,
  p_acoes jsonb,
  p_informadas uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.assistente_conversas (id, tenant_id, user_id, titulo)
  values (p_conversa, p_tenant, p_user, p_titulo)
  on conflict (id) do update set ocupada_em = null
    where assistente_conversas.tenant_id = p_tenant and assistente_conversas.user_id = p_user;
  if not found then
    raise exception 'Conversa não encontrada' using errcode = 'P0002';
  end if;

  insert into public.assistente_mensagens (
    tenant_id, conversa_id, papel, conteudo, texto, tokens_entrada, tokens_cache_gravado, tokens_cache_lido, tokens_saida
  )
  select p_tenant, p_conversa, m.x ->> 'papel', m.x -> 'conteudo', m.x ->> 'texto',
    coalesce((m.x ->> 'entrada')::int, 0), coalesce((m.x ->> 'cache_gravado')::int, 0),
    coalesce((m.x ->> 'cache_lido')::int, 0), coalesce((m.x ->> 'saida')::int, 0)
  from json_array_elements(p_mensagens) with ordinality as m(x, n)
  order by m.n;

  insert into public.assistente_acoes (id, tenant_id, conversa_id, user_id, tipo, dados, resumo)
  select (a.x ->> 'id')::uuid, p_tenant, p_conversa, p_user, a.x ->> 'tipo', a.x -> 'dados', a.x -> 'resumo'
  from jsonb_array_elements(p_acoes) as a(x);

  update public.assistente_acoes set informada = true
  where tenant_id = p_tenant and conversa_id = p_conversa and id = any(p_informadas);
end;
$$;

-- Marca o resumo de hoje e devolve para quem enviar (donos ativos).
create or replace function public.assistente_reservar_resumos(p_limite integer)
returns table (tenant_id uuid, empresa text, emails text[])
language sql
security definer
set search_path = ''
as $$
  with vez as (
    select c.tenant_id as id
    from public.assistente_config c
    join public.tenants t on t.id = c.tenant_id
    where c.resumo_diario and t.status <> 'cancelado'
      and extract(hour from now() at time zone 'America/Sao_Paulo') >= c.resumo_hora
      and (c.resumo_ultimo is null or c.resumo_ultimo < public.hoje_sp())
    order by c.resumo_ultimo nulls first
    limit p_limite
    for update of c skip locked
  ),
  marcadas as (
    update public.assistente_config c set resumo_ultimo = public.hoje_sp(), resumo_erro = null
    from vez where c.tenant_id = vez.id
    returning c.tenant_id as id
  )
  select m.id, t.nome_fantasia, array(
    select u.email::text from public.memberships s
    join auth.users u on u.id = s.user_id
    where s.tenant_id = m.id and s.ativo and s.role = 'owner' and u.email is not null
    order by u.email
  )
  from marcadas m join public.tenants t on t.id = m.id
$$;

revoke execute on function public.relatorio_empresa(uuid, date, date) from public, anon, authenticated;
revoke execute on function public.relatorio_geral(date, date) from public, anon;
revoke execute on function public.salvar_resumo_diario(boolean, integer) from public, anon;
revoke execute on function public.assistente_consumo() from public, anon;
revoke execute on function public.assistente_gravar(uuid, uuid, uuid, text, json, jsonb, uuid[]) from public, anon, authenticated;
revoke execute on function public.assistente_reservar_resumos(integer) from public, anon, authenticated;
grant execute on function public.relatorio_empresa(uuid, date, date) to service_role;
grant execute on function public.relatorio_geral(date, date) to authenticated;
grant execute on function public.salvar_resumo_diario(boolean, integer) to authenticated;
grant execute on function public.assistente_consumo() to authenticated;
grant execute on function public.assistente_reservar_resumos(integer) to service_role;
grant execute on function public.assistente_gravar(uuid, uuid, uuid, text, json, jsonb, uuid[]) to service_role;
