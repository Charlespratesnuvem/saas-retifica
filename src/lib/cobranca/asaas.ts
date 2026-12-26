import "server-only";
import { z } from "zod";
import { serverEnv } from "@/lib/env.server";
import type { FormaPagamento, MetodoCobranca } from "@/lib/financeiro";
import { ErroCobranca, type Aviso, type EstadoCobranca, type MovimentoExtrato, type ProvedorCobranca, type SituacaoExterna } from "./tipos";

// Documentação: https://docs.asaas.com

const TEMPO_LIMITE_MS = 15_000;

function ambienteDaChave(chave: string) {
  if (chave.startsWith("$aact_hmlg_")) return "teste" as const;
  if (chave.startsWith("$aact_prod_")) return "producao" as const;
  return null;
}

function urlBase(chave: string) {
  const simulado = serverEnv().ASAAS_API_URL;
  if (simulado) return simulado;
  return ambienteDaChave(chave) === "producao" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3";
}

const erroSchema = z.object({ errors: z.array(z.object({ code: z.string().optional(), description: z.string() })) });

async function chamar(chave: string, metodo: "GET" | "POST" | "DELETE", caminho: string, corpo?: unknown): Promise<unknown> {
  let res: Response;
  let texto: string;
  try {
    res = await fetch(`${urlBase(chave)}${caminho}`, {
      method: metodo,
      headers: {
        access_token: chave,
        "User-Agent": "GestaoRetifica",
        ...(corpo ? { "Content-Type": "application/json" } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      cache: "no-store",
    });
    texto = await res.text();
  } catch (e) {
    console.error("[asaas] sem resposta", metodo, caminho.split("?")[0], e);
    throw new ErroCobranca("O Asaas não respondeu. Tente de novo em instantes.", false);
  }

  let json: unknown = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    // Resposta sem JSON: tratada abaixo pelo código HTTP.
  }
  if (res.ok) return json;

  if (res.status === 401) throw new ErroCobranca("O Asaas recusou a chave de API. Conecte a conta de novo.", true, 401);
  if (res.status === 403) {
    throw new ErroCobranca("A chave de API não tem permissão para esta ação no Asaas.", true, 403);
  }
  if (res.status === 429 || res.status >= 500) {
    throw new ErroCobranca("O Asaas está indisponível agora. Tente de novo em instantes.", false, res.status);
  }
  const erros = erroSchema.safeParse(json);
  const detalhe = erros.success ? erros.data.errors.map((e) => e.description).join(" ") : `erro ${res.status}`;
  throw new ErroCobranca(`Asaas: ${detalhe}`, true, res.status);
}

/** Resposta fora do formato: o pedido pode ter sido aceito, então não é recusa. */
function ler<T>(schema: z.ZodType<T>, valor: unknown): T {
  const r = schema.safeParse(valor);
  if (r.success) return r.data;
  console.error("[asaas] resposta inesperada", r.error.issues);
  throw new ErroCobranca("O Asaas respondeu em um formato inesperado.", false);
}

const pagamentoSchema = z.object({
  id: z.string().min(1),
  status: z.string().nullish(),
  value: z.number().nullish(),
  netValue: z.number().nullish(),
  dueDate: z.string().nullish(),
  confirmedDate: z.string().nullish(),
  paymentDate: z.string().nullish(),
  clientPaymentDate: z.string().nullish(),
  billingType: z.string().nullish(),
  externalReference: z.string().nullish(),
  invoiceUrl: z.string().nullish(),
  bankSlipUrl: z.string().nullish(),
  deleted: z.boolean().nullish(),
});
type Pagamento = z.infer<typeof pagamentoSchema>;

const SITUACAO: Record<string, SituacaoExterna> = {
  PENDING: "pendente",
  AWAITING_RISK_ANALYSIS: "pendente",
  OVERDUE: "vencida",
  DUNNING_REQUESTED: "vencida",
  CONFIRMED: "confirmada",
  RECEIVED: "recebida",
  RECEIVED_IN_CASH: "recebida",
  DUNNING_RECEIVED: "recebida",
  REFUNDED: "estornada",
  CHARGEBACK_REQUESTED: "contestada",
  CHARGEBACK_DISPUTE: "contestada",
  AWAITING_CHARGEBACK_REVERSAL: "contestada",
};

const FORMA: Record<string, FormaPagamento> = {
  PIX: "pix",
  BOLETO: "boleto",
  CREDIT_CARD: "cartao_credito",
  DEBIT_CARD: "cartao_debito",
  TRANSFER: "transferencia",
  DEPOSIT: "transferencia",
};

const METODO: Record<MetodoCobranca, string> = {
  livre: "UNDEFINED",
  pix: "PIX",
  boleto: "BOLETO",
  cartao: "CREDIT_CARD",
};

const dia = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined);
const link = (v: string | null | undefined) => (v?.startsWith("https://") ? v : undefined);

function estado(p: Pagamento): EstadoCobranca {
  return {
    situacao: p.deleted ? "cancelada" : (SITUACAO[p.status ?? ""] ?? null),
    dados: {
      externo_id: p.id,
      valor: p.value ?? undefined,
      valor_liquido: p.netValue ?? undefined,
      vencimento: dia(p.dueDate),
      // Dia em que o cliente pagou; o crédito na conta pode vir depois.
      pago_em: dia(p.clientPaymentDate) ?? dia(p.confirmedDate) ?? dia(p.paymentDate),
      forma: p.status === "RECEIVED_IN_CASH" ? "dinheiro" : FORMA[p.billingType ?? ""],
      link_pagamento: link(p.invoiceUrl),
      link_boleto: link(p.bankSlipUrl),
    },
  };
}

/** Evento → situação. Evento fora da lista só fica guardado. */
const EVENTOS: Record<string, { situacao: SituacaoExterna | null; forcar?: boolean; alerta?: string }> = {
  PAYMENT_CREATED: { situacao: "pendente" },
  PAYMENT_UPDATED: { situacao: "pendente" },
  PAYMENT_OVERDUE: { situacao: "vencida" },
  PAYMENT_CONFIRMED: { situacao: "confirmada" },
  PAYMENT_RECEIVED: { situacao: "recebida" },
  PAYMENT_DUNNING_RECEIVED: { situacao: "recebida" },
  PAYMENT_DELETED: { situacao: "cancelada" },
  PAYMENT_RESTORED: { situacao: "pendente", forcar: true },
  PAYMENT_RECEIVED_IN_CASH_UNDONE: { situacao: "pendente", forcar: true },
  PAYMENT_REFUNDED: { situacao: "estornada" },
  PAYMENT_PARTIALLY_REFUNDED: {
    situacao: null,
    alerta: "Parte deste pagamento foi devolvida ao cliente. Confira o valor no Asaas.",
  },
  PAYMENT_REPROVED_BY_RISK_ANALYSIS: { situacao: null, alerta: "O cartão do cliente foi recusado na análise do Asaas." },
  PAYMENT_CREDIT_CARD_CAPTURE_REFUSED: { situacao: null, alerta: "O cartão do cliente foi recusado." },
  PAYMENT_CHARGEBACK_REQUESTED: { situacao: "contestada" },
  PAYMENT_CHARGEBACK_DISPUTE: { situacao: "contestada" },
  PAYMENT_AWAITING_CHARGEBACK_REVERSAL: { situacao: "contestada" },
};

const extratoSchema = z.object({
  hasMore: z.boolean().nullish(),
  data: z.array(
    z.object({
      id: z.string().min(1),
      value: z.number(),
      balance: z.number().nullish(),
      type: z.string().nullish(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}/),
      description: z.string().nullish(),
      paymentId: z.string().nullish(),
    }),
  ),
});
const PAGINA_EXTRATO = 100;
const PAGINAS_EXTRATO = 50;

/** Tipo novo ou desconhecido cai em "movimento" e vai para conferência. */
function naturezaDoExtrato(tipo: string, valor: number): MovimentoExtrato["natureza"] {
  if (tipo === "PAYMENT_RECEIVED") return "cobranca";
  if (tipo === "PAYMENT_FEE") return "taxa_cobranca";
  if (tipo === "PAYMENT_REVERSAL") return "estorno";
  // Antecipação entra agora e sai quando o cliente paga; bloqueio volta depois.
  if (/^(RECEIVABLE_ANTICIPATION_(GROSS_CREDIT|DEBIT)|PAYMENT_CUSTODY_BLOCK(_REVERSAL)?)$/.test(tipo)) return "interna";
  if (tipo.endsWith("_FEE") && valor < 0) return "taxa";
  return "movimento";
}

const avisoSchema = z.object({ id: z.string().min(1).max(200), event: z.string().min(1).max(100), payment: pagamentoSchema });
const listaSchema = z.object({ data: z.array(z.unknown()) });
const comId = z.object({ id: z.string().min(1) });

export const asaas: ProvedorCobranca = {
  id: "asaas",
  nome: "Asaas",
  cabecalhoToken: "asaas-access-token",
  ambienteDaChave,

  async conferirConta(chave) {
    const c = ler(
      z.object({ agency: z.string(), account: z.string(), accountDigit: z.string() }),
      await chamar(chave, "GET", "/myAccount/accountNumber"),
    );
    return { id: `${c.agency}-${c.account}-${c.accountDigit}`, nome: `Agência ${c.agency}, conta ${c.account}-${c.accountDigit}` };
  },

  async garantirCliente(chave, cliente) {
    const achados = ler(listaSchema, await chamar(chave, "GET", `/customers?cpfCnpj=${encodeURIComponent(cliente.cpf_cnpj)}&limit=1`));
    const existente = comId.safeParse(achados.data[0]);
    if (existente.success) return existente.data.id;
    const novo = await chamar(chave, "POST", "/customers", {
      name: cliente.nome,
      cpfCnpj: cliente.cpf_cnpj,
      email: cliente.email ?? undefined,
      mobilePhone: cliente.telefone ?? undefined,
      externalReference: cliente.id,
      // Avisos do Asaas são cobrados à parte; a retífica envia o link.
      notificationDisabled: true,
    });
    return ler(comId, novo).id;
  },

  async criarCobranca(chave, pedido) {
    const p = await chamar(chave, "POST", "/payments", {
      customer: pedido.clienteExternoId,
      billingType: METODO[pedido.metodo],
      value: pedido.valor,
      dueDate: pedido.vencimento,
      description: pedido.descricao.slice(0, 500),
      externalReference: pedido.referencia,
    });
    return estado(ler(pagamentoSchema, p));
  },

  async buscarPorReferencia(chave, referencia) {
    const l = ler(listaSchema, await chamar(chave, "GET", `/payments?externalReference=${encodeURIComponent(referencia)}&limit=1`));
    return l.data.length ? estado(ler(pagamentoSchema, l.data[0])) : null;
  },

  async consultarCobranca(chave, externoId) {
    return estado(ler(pagamentoSchema, await chamar(chave, "GET", `/payments/${encodeURIComponent(externoId)}`)));
  },

  async cancelarCobranca(chave, externoId) {
    await chamar(chave, "DELETE", `/payments/${encodeURIComponent(externoId)}`);
  },

  async listarExtrato(chave, desde, ate) {
    const movimentos: MovimentoExtrato[] = [];
    let saldo: number | null = null;
    for (let pagina = 0; pagina < PAGINAS_EXTRATO; pagina++) {
      const q = new URLSearchParams({
        startDate: desde,
        finishDate: ate,
        order: "asc",
        limit: String(PAGINA_EXTRATO),
        offset: String(pagina * PAGINA_EXTRATO),
      });
      const r = ler(extratoSchema, await chamar(chave, "GET", `/financialTransactions?${q}`));
      for (const t of r.data) {
        saldo = t.balance ?? saldo;
        movimentos.push({
          externo_id: t.id,
          data: t.date.slice(0, 10),
          valor: t.value,
          descricao: t.description?.trim() || t.type || "Movimento do Asaas",
          natureza: naturezaDoExtrato(t.type ?? "", t.value),
          cobranca_externa_id: t.paymentId ?? undefined,
        });
      }
      if (!r.hasMore || !r.data.length) break;
    }
    return { movimentos, saldo };
  },

  async configurarWebhook(chave, { url, token, email, anteriorId }) {
    if (anteriorId) {
      try {
        await chamar(chave, "DELETE", `/webhooks/${encodeURIComponent(anteriorId)}`);
      } catch (e) {
        // Já removido no painel: segue e cria o novo.
        if (!(e instanceof ErroCobranca && e.status === 404)) throw e;
      }
    }
    const w = await chamar(chave, "POST", "/webhooks", {
      name: "Gestão de Retífica",
      url,
      email,
      enabled: true,
      interrupted: false,
      authToken: token,
      sendType: "SEQUENTIALLY",
      events: Object.keys(EVENTOS),
    });
    return ler(comId, w).id;
  },

  lerAviso(corpo): Aviso | null {
    const r = avisoSchema.safeParse(corpo);
    if (!r.success) return null;
    const { id, event, payment } = r.data;
    const regra = EVENTOS[event];
    const { dados } = estado(payment);
    return {
      eventoId: id,
      tipo: event,
      situacao: regra?.situacao ?? null,
      forcar: regra?.forcar ?? false,
      referencia: payment.externalReference ?? undefined,
      dados: { ...dados, alerta: regra?.alerta },
    };
  },
};
