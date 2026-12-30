import "server-only";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";
import { mensagemDeErro } from "@/lib/actions";
import { CATEGORIAS, FORMA_LABEL, FORMAS_PAGAMENTO, TIPOS_LANCAMENTO, type TipoLancamento } from "@/lib/financeiro";
import { ACAO_STATUS_LABEL, STATUS_OS, STATUS_OS_LABEL, dataBr, numeroOs, proximosStatus, type EntradaOs, type StatusOs } from "@/lib/os";
import { moeda } from "@/lib/vendas";

export type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Erro que o assistente lê e pode corrigir ou explicar. */
export class ErroConsulta extends Error {}

export type ResumoAcao = { titulo: string; linhas: [string, string][] };
type Preparada = { dados: Record<string, unknown>; resumo: ResumoAcao };

type Acao<S extends z.ZodType> = {
  descricao: string;
  entrada: S;
  /** Confere no banco e monta o cartão com os dados de lá. */
  preparar: (sb: Supabase, d: z.output<S>, hoje: string) => Promise<Preparada>;
  /** Roda com a sessão de quem confirmou. Devolve a mensagem de erro, ou null. */
  executar: (sb: Supabase, d: z.output<S>) => Promise<string | null>;
};
const acao = <S extends z.ZodType>(a: Acao<S>) => a;

const valor = z.number().positive().max(99_999_999).multipleOf(0.01).describe("Em reais, com centavos: 1234.56");
const data = z.iso.date().describe("AAAA-MM-DD");

async function contaAberta(sb: Supabase, id: string) {
  const { data: c, error } = await sb
    .from("lancamentos")
    .select("id, tipo, origem, descricao, categoria, valor, vencimento, status, parcela, parcelas, observacao, clientes(nome), fornecedores(nome, nome_fantasia)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`conta: ${error.message}`);
  if (!c) throw new ErroConsulta("Conta não encontrada. Use o id que veio de buscar_contas.");
  if (c.status !== "aberto") throw new ErroConsulta(`Esta conta já está ${c.status === "pago" ? "paga" : "cancelada"}.`);
  const cliente = c.clientes as unknown as { nome: string } | null;
  const fornecedor = c.fornecedores as unknown as { nome: string; nome_fantasia: string | null } | null;
  return { ...c, tipo: c.tipo as TipoLancamento, valor: Number(c.valor), quem: cliente?.nome ?? fornecedor?.nome_fantasia ?? fornecedor?.nome ?? null };
}
const linhasDaConta = (c: Awaited<ReturnType<typeof contaAberta>>): [string, string][] => [
  ["Conta", c.descricao + (c.parcelas > 1 ? ` (${c.parcela}/${c.parcelas})` : "")],
  ...(c.quem ? ([[c.tipo === "receber" ? "Cliente" : "Fornecedor", c.quem]] as [string, string][]) : []),
];

/** Com a emissão automática ligada, pagamento ou OS pronta podem emitir nota, e isso precisa estar no cartão. */
async function avisoDeNotas(sb: Supabase): Promise<[string, string][]> {
  const { data: c, error } = await sb.from("fiscal_config").select("emissao_automatica").maybeSingle();
  if (error) throw new Error(`fiscal: ${error.message}`);
  return c?.emissao_automatica ? [["Notas fiscais", "A emissão automática está ligada: as notas da OS podem ser emitidas ao confirmar."]] : [];
}

async function osPorNumero(sb: Supabase, numero: number) {
  const { data: o, error } = await sb
    .from("ordens_servico")
    .select("id, numero, status, entrada, previsao_entrega, clientes(nome)")
    .eq("numero", numero)
    .maybeSingle();
  if (error) throw new Error(`os: ${error.message}`);
  if (!o) throw new ErroConsulta(`A OS ${numero} não existe.`);
  return { ...o, status: o.status as StatusOs, entrada: o.entrada as EntradaOs, cliente: (o.clientes as unknown as { nome: string }).nome };
}

export const ACOES = {
  lancar_conta: acao({
    descricao:
      "Propõe lançar uma conta a pagar ou a receber avulsa. Conta de OS e de nota de compra nasce sozinha no sistema: não use para elas. " +
      `Categorias a receber: ${Object.keys(CATEGORIAS.receber).join(", ")}. A pagar: ${Object.keys(CATEGORIAS.pagar).join(", ")}.`,
    entrada: z.object({
      tipo: z.enum(TIPOS_LANCAMENTO),
      descricao: z.string().trim().min(2).max(200),
      categoria: z.string(),
      valor,
      vencimento: data,
      repetir_meses: z.number().int().min(2).max(60).optional().describe("Só para conta que se repete todo mês com o mesmo valor"),
    }),
    preparar: async (_sb, d) => {
      const categoria = CATEGORIAS[d.tipo][d.categoria];
      if (!categoria) throw new ErroConsulta(`Categoria inválida. Use uma destas: ${Object.keys(CATEGORIAS[d.tipo]).join(", ")}.`);
      return {
        dados: d,
        resumo: {
          titulo: d.tipo === "pagar" ? "Lançar conta a pagar" : "Lançar conta a receber",
          linhas: [
            ["Descrição", d.descricao],
            ["Categoria", categoria],
            ["Valor", d.repetir_meses ? `${moeda(d.valor)} por mês, ${d.repetir_meses} vezes` : moeda(d.valor)],
            [d.repetir_meses ? "Primeiro vencimento" : "Vencimento", dataBr(d.vencimento)],
          ],
        },
      };
    },
    executar: async (sb, d) => {
      const { error } = await sb.rpc("criar_lancamento", {
        p_dados: {
          tipo: d.tipo,
          descricao: d.descricao,
          categoria: d.categoria,
          valor: d.valor,
          vencimento: d.vencimento,
          modo: d.repetir_meses ? "repetir" : "unico",
          quantidade: d.repetir_meses ?? 1,
        },
      });
      return error ? mensagemDeErro(error) : null;
    },
  }),

  baixar_conta: acao({
    descricao: "Propõe registrar que uma conta aberta foi paga ou recebida. Pegue o id em buscar_contas. Pergunte a forma de pagamento e a data se a pessoa não disse.",
    entrada: z.object({
      conta_id: z.uuid(),
      valor,
      data,
      forma: z.enum(FORMAS_PAGAMENTO),
      restante: z.enum(["desconto", "aberto"]).optional().describe("Obrigatório se o valor for menor que o da conta: dar desconto ou manter o resto em aberto"),
    }),
    preparar: async (sb, d, hoje) => {
      const c = await contaAberta(sb, d.conta_id);
      if (d.data > hoje) throw new ErroConsulta("A data do pagamento não pode ser no futuro.");
      if (d.valor < c.valor && !d.restante) throw new ErroConsulta("O valor é menor que o da conta. Pergunte se é desconto ou se o restante fica em aberto.");
      return {
        dados: d,
        resumo: {
          titulo: c.tipo === "receber" ? "Registrar recebimento" : "Registrar pagamento",
          linhas: [
            ...linhasDaConta(c),
            ["Valor da conta", moeda(c.valor)],
            [c.tipo === "receber" ? "Recebido" : "Pago", `${moeda(d.valor)} em ${dataBr(d.data)}, ${FORMA_LABEL[d.forma]}`],
            ...(d.valor < c.valor
              ? ([["Diferença", `${moeda(c.valor - d.valor)} ${d.restante === "desconto" ? "de desconto" : "continua em aberto"}`]] as [string, string][])
              : d.valor > c.valor
                ? ([["Diferença", `${moeda(d.valor - c.valor)} de juros`]] as [string, string][])
                : []),
            ...(c.origem === "os" ? await avisoDeNotas(sb) : []),
          ],
        },
      };
    },
    executar: async (sb, d) => {
      const { error } = await sb.rpc("baixar_lancamento", {
        p_id: d.conta_id,
        p_valor: d.valor,
        p_data: d.data,
        p_forma: d.forma,
        p_restante: d.restante ?? null,
      });
      return error ? mensagemDeErro(error) : null;
    },
  }),

  mudar_vencimento: acao({
    descricao: "Propõe mudar o vencimento de uma conta aberta. Pegue o id em buscar_contas.",
    entrada: z.object({ conta_id: z.uuid(), vencimento: data }),
    preparar: async (sb, d) => {
      const c = await contaAberta(sb, d.conta_id);
      return {
        dados: d,
        resumo: {
          titulo: "Mudar vencimento",
          linhas: [...linhasDaConta(c), ["Valor", moeda(c.valor)], ["Vencimento", `de ${dataBr(c.vencimento)} para ${dataBr(d.vencimento)}`]],
        },
      };
    },
    executar: async (sb, d) => {
      let c;
      try {
        c = await contaAberta(sb, d.conta_id);
      } catch (e) {
        if (e instanceof ErroConsulta) return e.message;
        throw e;
      }
      const { error } = await sb.rpc("editar_lancamento", {
        p_id: c.id,
        p_descricao: c.descricao,
        p_categoria: c.categoria,
        p_valor: c.valor,
        p_vencimento: d.vencimento,
        p_observacao: c.observacao,
      });
      return error ? mensagemDeErro(error) : null;
    },
  }),

  mudar_previsao_os: acao({
    descricao: "Propõe mudar a previsão de entrega de uma OS em andamento.",
    entrada: z.object({ os_numero: z.number().int().positive(), previsao: data }),
    preparar: async (sb, d) => {
      const o = await osPorNumero(sb, d.os_numero);
      if (o.status === "entregue" || o.status === "cancelada") throw new ErroConsulta(`A OS já está ${STATUS_OS_LABEL[o.status].toLowerCase()}.`);
      return {
        dados: d,
        resumo: {
          titulo: "Mudar previsão de entrega",
          linhas: [
            ["OS", `${numeroOs(o.numero)} · ${o.cliente}`],
            ["Previsão", o.previsao_entrega ? `de ${dataBr(o.previsao_entrega)} para ${dataBr(d.previsao)}` : dataBr(d.previsao)],
          ],
        },
      };
    },
    executar: async (sb, d) => {
      const { error, count } = await sb
        .from("ordens_servico")
        .update({ previsao_entrega: d.previsao }, { count: "exact" })
        .eq("numero", d.os_numero);
      if (error) return mensagemDeErro(error);
      return count === 0 ? "Esta OS não pode mais ser alterada." : null;
    },
  }),

  avancar_os: acao({
    descricao:
      "Propõe passar uma OS para a próxima situação. Ordem: recebida, em_analise, aguardando_aprovacao, aprovada, em_execucao, pronta, entregue. " +
      "Serviço já autorizado na entrada vai de recebida direto para aprovada. " +
      "O sistema recusa se faltar foto, análise, orçamento ou peça. Não cancela OS.",
    entrada: z.object({
      os_numero: z.number().int().positive(),
      para: z.enum(STATUS_OS),
      observacao: z.string().trim().max(500).optional(),
    }),
    preparar: async (sb, d) => {
      const o = await osPorNumero(sb, d.os_numero);
      const pode = proximosStatus(o.status, o.entrada);
      if (!pode.includes(d.para)) {
        throw new ErroConsulta(`A OS está em "${o.status}". ${pode.length ? `Só pode ir para: ${pode.join(", ")}.` : "Não muda mais."}`);
      }
      return {
        dados: { ...d, de: o.status },
        resumo: {
          titulo: d.para === "em_analise" && o.status !== "recebida" ? "Voltar OS para análise" : (ACAO_STATUS_LABEL[d.para] ?? "Mudar situação da OS"),
          linhas: [
            ["OS", `${numeroOs(o.numero)} · ${o.cliente}`],
            ["Situação", `de ${STATUS_OS_LABEL[o.status]} para ${STATUS_OS_LABEL[d.para]}`],
            ...(d.observacao ? ([["Observação", d.observacao]] as [string, string][]) : []),
            ["Atenção", "Estoque e contas ligados a esta mudança são atualizados junto, como na tela da OS."],
            ...(d.para === "pronta" || d.para === "entregue" ? await avisoDeNotas(sb) : []),
          ],
        },
      };
    },
    executar: async (sb, d) => {
      const { data: o } = await sb.from("ordens_servico").select("id").eq("numero", d.os_numero).maybeSingle();
      if (!o) return "OS não encontrada.";
      const { error } = await sb.rpc("avancar_os", { p_os_id: o.id, p_para: d.para, p_observacao: d.observacao || undefined });
      return error ? mensagemDeErro(error) : null;
    },
  }),
} as const;

export type TipoAcao = keyof typeof ACOES;
export const TIPOS_ACAO = Object.keys(ACOES) as TipoAcao[];

// Cada ação tem a própria entrada; estas duas funções escondem essa diferença de quem chama.
type Generica = Acao<z.ZodType>;

export async function prepararAcao(sb: Supabase, tipo: TipoAcao, entrada: unknown, hoje: string) {
  const a = ACOES[tipo] as unknown as Generica;
  const d = a.entrada.safeParse(entrada);
  if (!d.success) throw new ErroConsulta(z.prettifyError(d.error));
  return a.preparar(sb, d.data, hoje);
}

export async function executarAcao(sb: Supabase, tipo: TipoAcao, dados: unknown) {
  const a = ACOES[tipo] as unknown as Generica;
  const d = a.entrada.safeParse(dados);
  if (!d.success) return "A proposta está incompleta. Peça de novo ao assistente.";
  return a.executar(sb, d.data);
}
