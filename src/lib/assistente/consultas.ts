import "server-only";
import { z } from "zod";
import { STATUS_OS, type Etapa, type StatusOs } from "@/lib/os";
import { COLUNAS, COLUNA_LABEL, colunaDaOs } from "@/lib/quadro";
import { STATUS_NOTA } from "@/lib/notas";
import { ETAPAS_LEAD } from "@/lib/vendas";
import { ErroConsulta, type Supabase } from "./acoes";

type Consulta<S extends z.ZodType> = {
  descricao: string;
  /** Aparece na tela enquanto o assistente consulta. */
  andamento: string;
  entrada: S;
  rodar: (sb: Supabase, d: z.output<S>, hoje: string) => Promise<unknown>;
};
const consulta = <S extends z.ZodType>(c: Consulta<S>) => c;

const REGIMES = { 1: "Simples Nacional", 2: "Simples Nacional, acima do sublimite", 3: "Regime normal", 4: "MEI" } as const;

const data = z.iso.date().describe("AAAA-MM-DD");
const periodo = z.object({ inicio: data, fim: data });
const termo = z.string().trim().max(80).optional();
const LISTA = 40;
/** Consulta vai sempre por GET: o PostgREST abre a transação como READ ONLY e o banco recusa qualquer gravação. */
const LEITURA = { get: true } as const;

function lido<T>(r: { data: T; error: { code?: string; message: string } | null }) {
  if (!r.error) return r.data;
  if (r.error.code === "22023" || r.error.code === "42501") throw new ErroConsulta(r.error.message);
  throw new Error(`consulta: ${r.error.message}`);
}

/** Texto no mesmo formato da coluna "busca" do banco, sem os caracteres especiais do filtro. */
function paraBusca(t: string | undefined) {
  const s = (t ?? "")
    .replace(/[,()*%_\\:"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  return s ? `%${s}%` : null;
}
/** Dia de São Paulo (UTC−3, sem horário de verão) em instante. */
const inicioDoDia = (d: string) => `${d}T00:00:00-03:00`;
const fimDoDia = (d: string) => `${d}T23:59:59.999-03:00`;

export const CONSULTAS = {
  relatorio: consulta({
    descricao:
      "Relatório geral da empresa: vendas, OS, dinheiro, estoque e notas no período, e pendências de agora. Comece por ele em perguntas amplas. " +
      "Para comparar períodos, chame uma vez para cada um.",
    andamento: "Montando o relatório",
    entrada: periodo,
    rodar: async (sb, d) => lido(await sb.rpc("relatorio_geral", { p_inicio: d.inicio, p_fim: d.fim }, LEITURA)),
  }),

  buscar_os: consulta({
    descricao: `Lista ordens de serviço, da mais nova para a mais antiga (até ${LISTA}; "total" diz quantas existem).`,
    andamento: "Consultando as OS",
    entrada: z.object({
      cliente: termo.describe("Parte do nome do cliente"),
      situacao: z.enum(STATUS_OS).optional(),
      em_andamento: z.boolean().optional().describe("Só as não entregues nem canceladas"),
      atrasadas: z.boolean().optional().describe("Previsão de entrega vencida e ainda não prontas"),
      entrada_de: data.optional(),
      entrada_ate: data.optional(),
    }),
    rodar: async (sb, d, hoje) => {
      let q = sb
        .from("ordens_servico")
        .select(
          "id, numero, tipo, status, etapa_atual, aguardando_pecas_desde, nao_autorizada_em, faturada_em, data_entrada, previsao_entrega, data_entrega, orcamento_aprovado_em, total_aprovado:orcamento_snapshot->total, clientes!inner(nome, busca), motores(descricao, modelos_motor(fabricante, modelo))",
          { count: "exact" },
        )
        .order("numero", { ascending: false })
        .limit(LISTA);
      const t = paraBusca(d.cliente);
      if (t) q = q.like("clientes.busca", t);
      if (d.situacao) q = q.eq("status", d.situacao);
      if (d.em_andamento) q = q.not("status", "in", "(entregue,cancelada)");
      if (d.atrasadas) q = q.not("status", "in", "(pronta,entregue,cancelada)").lt("previsao_entrega", hoje);
      if (d.entrada_de) q = q.gte("data_entrada", inicioDoDia(d.entrada_de));
      if (d.entrada_ate) q = q.lte("data_entrada", fimDoDia(d.entrada_ate));
      const r = await q;
      const lista = lido(r) ?? [];
      return {
        total: r.count,
        os: lista.map(({ clientes, motores, ...o }) => {
          const m = motores as unknown as { descricao: string | null; modelos_motor: { fabricante: string; modelo: string } | null } | null;
          return {
            ...o,
            cliente: (clientes as unknown as { nome: string }).nome,
            motor: m?.modelos_motor ? `${m.modelos_motor.fabricante} ${m.modelos_motor.modelo}` : m?.descricao,
          };
        }),
      };
    },
  }),

  detalhar_os: consulta({
    descricao: "Tudo sobre uma OS pelo número: itens do orçamento, custo das peças da retífica, contas, etapas com tempo e histórico.",
    andamento: "Abrindo a OS",
    entrada: z.object({ numero: z.number().int().positive() }),
    rodar: async (sb, d) => {
      const os = lido(
        await sb
          .from("ordens_servico")
          .select(
            "id, numero, tipo, status, entrada, etapa_atual, aguardando_pecas_desde, aguardando_pecas_nota, nao_autorizada_em, nao_autorizada_motivo, faturada_em, relato_cliente, data_entrada, previsao_entrega, data_entrega, motivo_cancelamento, orcamento_desconto, orcamento_enviado_em, orcamento_aprovado_em, orcamento_recusado_em, orcamento_recusa_motivo, clientes(id, nome, tipo)",
          )
          .eq("numero", d.numero)
          .maybeSingle(),
      );
      if (!os) throw new ErroConsulta(`A OS ${d.numero} não existe.`);
      const [itens, contas, etapas, historico, analise, equipe] = await Promise.all([
        sb.from("os_itens").select("tipo, descricao, quantidade, unidade, valor_unitario, valor_total, origem_peca, custo_unitario, pecas(custo_medio)").eq("os_id", os.id).order("ordem"),
        sb.from("lancamentos").select("id, descricao, valor, valor_pago, vencimento, status, parcela, parcelas, pago_em, forma_pagamento").eq("os_id", os.id).order("vencimento"),
        sb.from("os_etapas").select("etapa, operador_id, iniciada_em, finalizada_em, duracao_min, retrabalho").eq("os_id", os.id).order("iniciada_em"),
        sb.from("os_historico").select("de, para, observacao, created_at").eq("os_id", os.id).order("created_at"),
        sb.from("analises_dimensionais").select("status, diagnostico, concluida_em").eq("os_id", os.id).maybeSingle(),
        sb.rpc("nomes_equipe", {}, LEITURA),
      ]);
      const nomes = new Map(((lido(equipe) ?? []) as { user_id: string; nome: string }[]).map((n) => [n.user_id, n.nome]));
      return {
        ...os,
        itens: lido(itens),
        contas: lido(contas),
        etapas: (lido(etapas) ?? []).map(({ operador_id, ...e }) => ({ ...e, operador: operador_id ? nomes.get(operador_id) : null })),
        historico: lido(historico),
        analise_dimensional_e_diagnostico: lido(analise),
      };
    },
  }),

  buscar_contas: consulta({
    descricao: `Contas a pagar ou a receber, com a soma de todas as encontradas (lista até ${LISTA}). Traz o id de cada conta.`,
    andamento: "Consultando o financeiro",
    entrada: z.object({
      tipo: z.enum(["receber", "pagar"]),
      situacao: z.enum(["abertas", "atrasadas", "pagas", "todas"]),
      busca: termo.describe("Parte da descrição, do cliente ou do fornecedor"),
      de: data.optional().describe("Vencimento a partir de; em pagas, data do pagamento"),
      ate: data.optional(),
    }),
    rodar: async (sb, d, hoje) => {
      const coluna = d.situacao === "pagas" ? "pago_em" : "vencimento";
      let q = sb
        .from("lancamentos")
        .select(
          "id, descricao, categoria, origem, valor, valor_pago, vencimento, status, parcela, parcelas, pago_em, forma_pagamento, clientes(nome), fornecedores(nome, nome_fantasia)",
          { count: "exact" },
        )
        .eq("tipo", d.tipo)
        .neq("status", "cancelado")
        .order(coluna)
        .order("id")
        .limit(1000);
      if (d.situacao === "abertas") q = q.eq("status", "aberto");
      if (d.situacao === "atrasadas") q = q.eq("status", "aberto").lt("vencimento", hoje);
      if (d.situacao === "pagas") q = q.eq("status", "pago");
      if (d.de) q = q.gte(coluna, d.de);
      if (d.ate) q = q.lte(coluna, d.ate);
      const t = paraBusca(d.busca);
      if (t) q = q.like("busca", t);
      const r = await q;
      const contas = lido(r) ?? [];
      const centavos = contas.reduce((s, c) => s + Math.round(Number(c.valor_pago ?? c.valor) * 100), 0);
      return {
        total: r.count,
        soma: centavos / 100,
        ...((r.count ?? 0) > contas.length ? { aviso: `A soma cobre só as primeiras ${contas.length}. Use um período menor.` } : {}),
        contas: contas.slice(0, LISTA).map(({ clientes, fornecedores, ...c }) => {
          const f = fornecedores as unknown as { nome: string; nome_fantasia: string | null } | null;
          return { ...c, quem: (clientes as unknown as { nome: string } | null)?.nome ?? f?.nome_fantasia ?? f?.nome ?? null };
        }),
      };
    },
  }),

  buscar_clientes: consulta({
    descricao: "Clientes pelo nome, com quantas OS cada um tem. Documentos e telefones não vêm: indique a tela do cliente.",
    andamento: "Consultando os clientes",
    entrada: z.object({ nome: termo, tipo: z.enum(["pf", "oficina_parceira", "frotista_pj"]).optional() }),
    rodar: async (sb, d) => {
      let q = sb.from("clientes").select("id, nome, tipo, cidade, uf, ativo, created_at, ordens_servico(count)", { count: "exact" }).order("nome").limit(LISTA);
      const t = paraBusca(d.nome);
      if (t) q = q.like("busca", t);
      if (d.tipo) q = q.eq("tipo", d.tipo);
      const r = await q;
      return {
        total: r.count,
        clientes: (lido(r) ?? []).map(({ ordens_servico, ...c }) => ({ ...c, os: (ordens_servico as unknown as { count: number }[])[0]?.count ?? 0 })),
      };
    },
  }),

  buscar_pecas: consulta({
    descricao: "Peças do estoque: saldo, reservado, disponível, mínimo, custo e preço.",
    andamento: "Consultando o estoque",
    entrada: z.object({ busca: termo.describe("Código, descrição, fabricante ou aplicação"), so_para_comprar: z.boolean().optional() }),
    rodar: async (sb, d) => {
      let q = sb
        .from("pecas_estoque")
        .select("id, codigo, descricao, fabricante, unidade, saldo, reservado, disponivel, estoque_minimo, custo_medio, preco_venda, valor_estoque, abaixo_minimo, a_comprar", { count: "exact" })
        .eq("ativo", true)
        .order("descricao")
        .limit(LISTA);
      const t = paraBusca(d.busca);
      if (t) q = q.like("busca", t);
      if (d.so_para_comprar) q = q.or("abaixo_minimo.eq.true,a_comprar.eq.true");
      const r = await q;
      return { total: r.count, pecas: lido(r) };
    },
  }),

  buscar_leads: consulta({
    descricao: "Contatos do funil de vendas, do mais novo para o mais antigo.",
    andamento: "Consultando o funil de vendas",
    entrada: z.object({ etapa: z.enum(ETAPAS_LEAD).optional(), busca: termo, de: data.optional(), ate: data.optional() }),
    rodar: async (sb, d) => {
      let q = sb
        .from("leads")
        .select("id, nome, empresa, motor, canal, utm_campaign, etapa, etapa_desde, perda_observacao, created_at", { count: "exact" })
        .order("created_at", { ascending: false })
        .limit(LISTA);
      if (d.etapa) q = q.eq("etapa", d.etapa);
      const t = paraBusca(d.busca);
      if (t) q = q.like("busca", t);
      if (d.de) q = q.gte("created_at", inicioDoDia(d.de));
      if (d.ate) q = q.lte("created_at", fimDoDia(d.ate));
      const r = await q;
      return { total: r.count, leads: lido(r) };
    },
  }),

  vendas_por_origem: consulta({
    descricao: "Dos leads que chegaram no período: conversão por canal e campanha, e motivos de perda.",
    andamento: "Calculando a conversão",
    entrada: periodo,
    rodar: async (sb, d) => lido(await sb.rpc("indicadores_vendas", { p_inicio: d.inicio, p_fim: d.fim }, LEITURA)),
  }),

  tempos_da_equipe: consulta({
    descricao: "Tempo por operador e etapa do chão de fábrica, em minutos, das etapas encerradas no período. Conta voltas de etapa como retrabalho.",
    andamento: "Calculando os tempos",
    entrada: periodo,
    rodar: async (sb, d) =>
      ((lido(await sb.rpc("relatorio_tempos", { p_inicio: d.inicio, p_fim: d.fim }, LEITURA)) ?? []) as Record<string, unknown>[]).map(
        ({ operador, etapa, passagens, retrabalhos, total_min, media_min }) => ({
          operador: String(operador).split("@")[0],
          etapa,
          passagens,
          retrabalhos,
          total_min,
          media_min,
        }),
      ),
  }),

  buscar_notas: consulta({
    descricao: "Notas fiscais emitidas pelo sistema. Ambiente homologacao é teste, sem valor fiscal.",
    andamento: "Consultando as notas fiscais",
    entrada: z.object({ situacao: z.enum(STATUS_NOTA).optional(), de: data.optional().describe("Data de criação"), ate: data.optional() }),
    rodar: async (sb, d) => {
      let q = sb
        .from("notas_fiscais")
        .select("id, tipo, finalidade, status, ambiente, numero, serie, valor_total, mensagem, created_at, autorizada_em, clientes(nome), ordens_servico(numero)", { count: "exact" })
        .order("created_at", { ascending: false })
        .limit(LISTA);
      if (d.situacao) q = q.eq("status", d.situacao);
      if (d.de) q = q.gte("created_at", inicioDoDia(d.de));
      if (d.ate) q = q.lte("created_at", fimDoDia(d.ate));
      const r = await q;
      return { total: r.count, notas: lido(r) };
    },
  }),

  lucro_ou_prejuizo: consulta({
    descricao:
      "Resultado do período: lucro ou prejuízo estimado (OS entregues, outras receitas, despesas por categoria e imposto) e, separado, o caixa (dinheiro que entrou e saiu), com categorias e mês a mês. " +
      "Use quando a pergunta for se a empresa ganhou ou perdeu dinheiro, para onde vai o dinheiro ou como evoluiu.",
    andamento: "Calculando o resultado",
    entrada: periodo,
    rodar: async (sb, d) => ({
      ...(lido(await sb.rpc("resultado_empresa", { p_inicio: d.inicio, p_fim: d.fim }, LEITURA)) as Record<string, unknown>),
      como_ler: [
        "Lucro ou prejuízo e saldo de caixa são coisas diferentes: diga qual está usando.",
        "É estimativa gerencial, não a contabilidade. Conta só o que foi lançado: se salários, aluguel e outras despesas não estão em contas a pagar, o lucro real é menor. Avise quando as despesas parecerem incompletas.",
        "OS entra quando é entregue. Despesas e outras receitas entram pelo vencimento. A compra de peças não aparece no resultado, porque o custo entra quando a peça é usada; aparece no caixa.",
      ],
    }),
  }),

  lucro_por_os: consulta({
    descricao: `Receita, custos, lucro e margem de cada OS entregue no período (até ${LISTA}). Mão de obra própria e despesas fixas não entram. Mostra quais serviços e clientes dão lucro ou prejuízo.`,
    andamento: "Calculando o lucro das OS",
    entrada: periodo.extend({ ordem: z.enum(["menor_lucro", "maior_lucro"]).default("menor_lucro") }),
    rodar: async (sb, d) => {
      const r = await sb
        .rpc("lucro_das_os", { p_inicio: d.inicio, p_fim: d.fim }, { ...LEITURA, count: "exact" })
        .order("lucro", { ascending: d.ordem === "menor_lucro" })
        .order("numero")
        .limit(LISTA);
      return { total: r.count, os: lido(r) };
    },
  }),

  analise_de_clientes: consulta({
    descricao:
      `Clientes com compras no período e no período anterior de mesma duração, valor médio por OS, última OS, dias sem voltar, garantias, orçamentos recusados e valor em atraso (até ${LISTA}), mais um resumo da carteira. ` +
      'Ordem "valor": quem mais comprou no período. "sumidos": já compraram e não abrem OS há mais de 90 dias, do maior para o menor histórico. "atraso": quem deve.',
    andamento: "Analisando os clientes",
    entrada: periodo.extend({ ordem: z.enum(["valor", "sumidos", "atraso"]).default("valor") }),
    rodar: async (sb, d) =>
      lido(await sb.rpc("analise_clientes", { p_inicio: d.inicio, p_fim: d.fim, p_ordem: d.ordem, p_limite: LISTA }, LEITURA)),
  }),

  quadro_de_producao: consulta({
    descricao: "O quadro de produção agora: quantas OS em cada coluna e quais são, desde quando estão ali, com quem, previsão de entrega e peça em falta. Serve para achar gargalos.",
    andamento: "Olhando o quadro de produção",
    entrada: z.object({}),
    rodar: async (sb, _d, hoje) => {
      const [ordens, abertas, equipe] = await Promise.all([
        sb
          .from("ordens_servico")
          .select(
            "id, numero, tipo, status, etapa_atual, data_entrada, previsao_entrega, a_faturar, aguardando_pecas_desde, aguardando_pecas_nota, nao_autorizada_em, orcamento_enviado_em, clientes(nome), motores(descricao, modelos_motor(fabricante, modelo)), analises_dimensionais(status)",
          )
          .or("status.in.(em_analise,aguardando_aprovacao,aprovada,em_execucao,pronta),and(status.eq.entregue,a_faturar.is.true)")
          .order("previsao_entrega", { ascending: true, nullsFirst: false })
          .order("numero"),
        sb.from("os_etapas").select("os_id, iniciada_em, operador_id, retrabalho").is("finalizada_em", null),
        sb.rpc("nomes_equipe", {}, LEITURA),
      ]);
      const nomes = new Map(((lido(equipe) ?? []) as { user_id: string; nome: string }[]).map((n) => [n.user_id, n.nome]));
      const etapas = new Map((lido(abertas) ?? []).map((e) => [e.os_id, e]));
      const colunas = COLUNAS.map((c) => ({ coluna: COLUNA_LABEL[c], quantidade: 0, atrasadas: 0, os: [] as object[] }));
      for (const o of lido(ordens) ?? []) {
        // Uma análise por OS: a API devolve objeto ou lista conforme a restrição.
        const analises = [o.analises_dimensionais as unknown].flat() as ({ status: string } | null)[];
        const coluna = colunaDaOs({
          status: o.status as StatusOs,
          etapa: o.etapa_atual as Etapa | null,
          analiseConcluida: analises.some((a) => a?.status === "concluida"),
          aguardandoPecas: o.aguardando_pecas_desde !== null,
          aFaturar: o.a_faturar === true,
          naoAutorizada: o.nao_autorizada_em !== null,
        });
        if (!coluna) continue;
        const c = colunas[COLUNAS.indexOf(coluna)];
        const m = o.motores as unknown as { descricao: string | null; modelos_motor: { fabricante: string; modelo: string } | null } | null;
        const etapa = etapas.get(o.id);
        const atrasada = ["pronta", "entregue"].includes(o.status) ? false : o.previsao_entrega !== null && o.previsao_entrega < hoje;
        c.quantidade++;
        if (atrasada) c.atrasadas++;
        if (c.os.length >= LISTA / 2) continue;
        c.os.push({
          numero: o.numero,
          garantia: o.tipo === "garantia",
          cliente: (o.clientes as unknown as { nome: string }).nome,
          motor: m?.modelos_motor ? `${m.modelos_motor.fabricante} ${m.modelos_motor.modelo}` : m?.descricao,
          entrada: o.data_entrada,
          previsao: o.previsao_entrega,
          atrasada,
          desde: coluna === "aguardando_autorizacao" ? o.orcamento_enviado_em : coluna === "aguardando_pecas" ? o.aguardando_pecas_desde : (etapa?.iniciada_em ?? null),
          operador: etapa?.operador_id ? (nomes.get(etapa.operador_id) ?? null) : null,
          retrabalho: etapa?.retrabalho ?? false,
          falta_peca: o.aguardando_pecas_nota,
        });
      }
      return { aviso: `Cada coluna lista até ${LISTA / 2} OS; "quantidade" conta todas.`, colunas };
    },
  }),

  dados_da_empresa: consulta({
    descricao: "Quem é a empresa: nome, cidade, regime tributário, tamanho da equipe por papel e quantidade de clientes, OS, serviços e peças cadastrados.",
    andamento: "Vendo os dados da empresa",
    entrada: z.object({}),
    rodar: async (sb) => {
      const contar = (tabela: string) => sb.from(tabela).select("*", { count: "exact", head: true });
      const [empresa, fiscal, equipe, clientes, os, servicos, pecas] = await Promise.all([
        sb.rpc("empresa_da_consulta", {}, LEITURA),
        sb.from("fiscal_config").select("regime_tributario, cnae, ambiente").maybeSingle(),
        sb.from("memberships").select("role").eq("ativo", true),
        contar("clientes"),
        contar("ordens_servico"),
        contar("servicos"),
        contar("pecas"),
      ]);
      const papeis: Record<string, number> = {};
      for (const { role } of lido(equipe) ?? []) papeis[role] = (papeis[role] ?? 0) + 1;
      const f = lido(fiscal);
      return {
        ...(lido(empresa) as Record<string, unknown>),
        regime_tributario: f ? REGIMES[f.regime_tributario as keyof typeof REGIMES] : null,
        cnae: f?.cnae ?? null,
        notas_fiscais_em: f?.ambiente ?? null,
        equipe: papeis,
        cadastros: { clientes: clientes.count, ordens_de_servico: os.count, servicos: servicos.count, pecas: pecas.count },
      };
    },
  }),
} as const;

export type NomeConsulta = keyof typeof CONSULTAS;
export const NOMES_CONSULTA = Object.keys(CONSULTAS) as NomeConsulta[];

export async function rodarConsulta(sb: Supabase, nome: NomeConsulta, entrada: unknown, hoje: string) {
  const c = CONSULTAS[nome] as unknown as Consulta<z.ZodType>;
  const d = c.entrada.safeParse(entrada);
  if (!d.success) throw new ErroConsulta(z.prettifyError(d.error));
  return c.rodar(sb, d.data, hoje);
}
