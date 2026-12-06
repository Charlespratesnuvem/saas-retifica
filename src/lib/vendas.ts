import type { TipoCliente } from "@/lib/validation/clientes";

export const ETAPAS_LEAD = [
  "novo",
  "motor_recebido",
  "em_orcamento",
  "aguardando_aprovacao",
  "aprovado",
  "perdido",
] as const;
export type EtapaLead = (typeof ETAPAS_LEAD)[number];

export const ETAPA_LEAD_LABEL: Record<EtapaLead, string> = {
  novo: "Novo lead",
  motor_recebido: "Motor recebido",
  em_orcamento: "Em orçamento",
  aguardando_aprovacao: "Aguardando aprovação",
  aprovado: "Aprovado",
  perdido: "Perdido",
};

export const ETAPA_LEAD_COR: Record<EtapaLead, string> = {
  novo: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  motor_recebido: "bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200",
  em_orcamento: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  aguardando_aprovacao: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  aprovado: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  perdido: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
};

export const CANAIS = [
  "whatsapp",
  "telefone",
  "site",
  "formulario",
  "indicacao",
  "instagram",
  "facebook",
  "meta_ads",
  "google_ads",
  "balcao",
  "outro",
] as const;
export type Canal = (typeof CANAIS)[number];

export const CANAL_LABEL: Record<Canal, string> = {
  whatsapp: "WhatsApp",
  telefone: "Telefone",
  site: "Site",
  formulario: "Formulário",
  indicacao: "Indicação",
  instagram: "Instagram",
  facebook: "Facebook",
  meta_ads: "Anúncio Meta",
  google_ads: "Anúncio Google",
  balcao: "Balcão",
  outro: "Outro",
};

export function moeda(v: number | string | null | undefined) {
  const n = Number(v ?? 0);
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** "11988887777" → "(11) 98888-7777". */
export function formatarTelefone(t: string | null | undefined) {
  const d = (t ?? "").replace(/\D/g, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return t ?? "";
}

/** Link do WhatsApp com DDI do Brasil. */
export function linkWhatsapp(telefone: string | null | undefined, texto: string) {
  const d = (telefone ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  const numero = d.length <= 11 ? `55${d}` : d;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

export type PrecosServico = { preco: number | null; preco_oficina: number | null; preco_frotista: number | null };

/** Preço sugerido conforme o perfil do cliente; vazio usa o do cliente final. */
export function precoPorPerfil(s: PrecosServico, tipo: TipoCliente): number | null {
  const especifico = tipo === "oficina_parceira" ? s.preco_oficina : tipo === "frotista_pj" ? s.preco_frotista : null;
  const v = especifico ?? s.preco;
  return v === null || v === undefined ? null : Number(v);
}

/** Data de hoje em São Paulo, no formato AAAA-MM-DD. */
export function hojeSp(deslocamentoDias = 0) {
  const d = new Date(Date.now() + deslocamentoDias * 86_400_000);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export type ItemOrcamento = {
  tipo: "servico" | "peca";
  descricao: string;
  quantidade: number | string;
  unidade: string;
  valor_unitario: number | string;
  valor_total: number | string;
  origem_peca: "retifica" | "cliente" | null;
};

export type Orcamento = {
  itens: ItemOrcamento[];
  servicos: number;
  pecas: number;
  subtotal: number;
  desconto: number;
  total: number;
  prazo_dias: number | null;
  validade: string | null;
  condicoes: string | null;
};

export function quantidadeBr(q: number | string) {
  return Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

/** "1.234,56" → 1234.56; vazio → null; inválido → NaN. */
export function numeroBrLivre(v: string) {
  const s = v.trim().replace(/\s|R\$/g, "");
  if (s === "") return null;
  return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
}
