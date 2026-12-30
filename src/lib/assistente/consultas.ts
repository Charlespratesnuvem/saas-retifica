import "server-only";
import { z } from "zod";
import { STATUS_OS } from "@/lib/os";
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

const data = z.iso.date().describe("AAAA-MM-DD");
const periodo = z.object({ inicio: data, fim: data });
const termo = z.string().trim().max(80).optional();
const LISTA = 40;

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
    rodar: async (sb, d) => lido(await sb.rpc("relatorio_geral", { p_inicio: d.inicio, p_fim: d.fim })),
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
        sb.rpc("nomes_equipe"),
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
    descricao: `Contas a pagar ou a receber, com a soma de todas as encontradas (lista até ${LISTA}). Dá o id usado nas propostas.`,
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
    rodar: async (sb, d) => lido(await sb.rpc("indicadores_vendas", { p_inicio: d.inicio, p_fim: d.fim })),
  }),

  tempos_da_equipe: consulta({
    descricao: "Tempo por operador e etapa do chão de fábrica, em minutos, das etapas encerradas no período. Conta voltas de etapa como retrabalho.",
    andamento: "Calculando os tempos",
    entrada: periodo,
    rodar: async (sb, d) =>
      ((lido(await sb.rpc("relatorio_tempos", { p_inicio: d.inicio, p_fim: d.fim })) ?? []) as Record<string, unknown>[]).map(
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
} as const;

export type NomeConsulta = keyof typeof CONSULTAS;
export const NOMES_CONSULTA = Object.keys(CONSULTAS) as NomeConsulta[];

export async function rodarConsulta(sb: Supabase, nome: NomeConsulta, entrada: unknown, hoje: string) {
  const c = CONSULTAS[nome] as unknown as Consulta<z.ZodType>;
  const d = c.entrada.safeParse(entrada);
  if (!d.success) throw new ErroConsulta(z.prettifyError(d.error));
  return c.rodar(sb, d.data, hoje);
}
