import type { Papel } from "@/lib/validation/schemas";
import { STATUS_OS_LABEL, dataBr, numeroOs, type StatusOs } from "@/lib/os";
import { moeda, quantidadeBr } from "@/lib/vendas";

export const PAPEIS_ASSISTENTE = ["owner", "admin"] as const satisfies readonly Papel[];

type Lista<T> = { total: number; itens: T[] };
type OsCurta = { id: string; numero: number; cliente: string };
type ContaCurta = { id: string; descricao: string; quem: string | null; valor: number; vencimento: string };

/** Retorno de relatorio_empresa() no banco. */
export type Relatorio = {
  inicio: string;
  fim: string;
  hoje: string;
  vendas: { leads: number; orcamentos_enviados: number; orcamentos_aprovados: number; valor_aprovado: number };
  operacao: {
    os_abertas: number;
    os_entregues: number;
    voltas_de_etapa: number;
    em_andamento: number;
    por_situacao: Partial<Record<StatusOs, number>>;
  };
  financeiro: {
    recebido: number;
    taxas: number;
    pago: number;
    a_receber_total: number;
    a_pagar_total: number;
    receber_atrasado: number;
    pagar_atrasado: number;
  };
  estoque: { valor: number; abaixo_minimo: number; a_comprar: number };
  fiscal: { notas_autorizadas: number; valor_autorizado: number; rejeitadas: number; certificado_valido_ate: string | null };
  pendencias: {
    os_atrasadas: Lista<OsCurta & { status: StatusOs; previsao: string }>;
    os_prontas: Lista<OsCurta>;
    orcamentos_parados: Lista<OsCurta & { enviado_em: string }>;
    receber_atrasadas: Lista<ContaCurta> & { valor: number };
    pagar_proximas: Lista<ContaCurta> & { valor: number };
    pecas_comprar: Lista<{ id: string; codigo: string; descricao: string; disponivel: number; minimo: number }>;
    notas_rejeitadas: Lista<{ id: string; tipo: "nfse" | "nfe"; valor: number; mensagem: string | null }>;
  };
};

export type Indicador = { id: string; label: string; valor: string; nota?: string; alerta?: boolean };

export const saldoDoPeriodo = (r: Relatorio) => r.financeiro.recebido - r.financeiro.taxas - r.financeiro.pago;

/** O que aconteceu no período. */
export function indicadoresDoPeriodo(r: Relatorio): Indicador[] {
  const { vendas: v, operacao: o, financeiro: f } = r;
  const saldo = saldoDoPeriodo(r);
  return [
    { id: "recebido", label: "Recebido", valor: moeda(f.recebido), nota: f.taxas > 0 ? `${moeda(f.taxas)} de taxas da cobrança` : undefined },
    { id: "pago", label: "Pago", valor: moeda(f.pago) },
    { id: "saldo", label: "Saldo", valor: moeda(saldo), nota: "recebido − taxas − pago", alerta: saldo < 0 },
    {
      id: "aprovado",
      label: "Orçamentos aprovados",
      valor: moeda(v.valor_aprovado),
      nota: `${v.orcamentos_aprovados} aprovados, ${v.orcamentos_enviados} enviados`,
    },
    { id: "leads", label: "Novos leads", valor: String(v.leads) },
    { id: "abertas", label: "OS abertas", valor: String(o.os_abertas) },
    { id: "entregues", label: "OS entregues", valor: String(o.os_entregues) },
    { id: "voltas", label: "Voltas de etapa", valor: String(o.voltas_de_etapa), nota: "retrabalho no chão de fábrica" },
    { id: "notas", label: "Notas autorizadas", valor: String(r.fiscal.notas_autorizadas), nota: moeda(r.fiscal.valor_autorizado) },
  ];
}

/** A situação neste momento, qualquer que seja o período. */
export function indicadoresDeAgora(r: Relatorio): Indicador[] {
  const { financeiro: f, estoque: e } = r;
  return [
    { id: "andamento", label: "OS em andamento", valor: String(r.operacao.em_andamento) },
    {
      id: "a-receber",
      label: "A receber",
      valor: moeda(f.a_receber_total),
      nota: f.receber_atrasado > 0 ? `${moeda(f.receber_atrasado)} em atraso` : undefined,
    },
    {
      id: "a-pagar",
      label: "A pagar",
      valor: moeda(f.a_pagar_total),
      nota: f.pagar_atrasado > 0 ? `${moeda(f.pagar_atrasado)} em atraso` : undefined,
    },
    { id: "estoque", label: "Estoque ao custo", valor: moeda(e.valor) },
  ];
}

export type GrupoPendencia = { id: string; titulo: string; total: number; itens: { id: string; texto: string; href: string }[]; verTodos: string };

/** Só os grupos que têm algo a resolver, na ordem de urgência. */
export function gruposDePendencias(r: Relatorio): GrupoPendencia[] {
  const p = r.pendencias;
  const conta = (c: ContaCurta) => ({
    id: c.id,
    texto: `${c.descricao}${c.quem ? ` · ${c.quem}` : ""}: ${moeda(c.valor)}, ${c.vencimento < r.hoje ? "venceu" : "vence"} em ${dataBr(c.vencimento)}`,
    href: `/financeiro/${c.id}`,
  });
  const os = (o: OsCurta, resto = "") => ({ id: o.id, texto: `${numeroOs(o.numero)} · ${o.cliente}${resto}`, href: `/os/${o.id}` });
  const grupos: GrupoPendencia[] = [
    {
      id: "os-atrasadas",
      titulo: "OS atrasadas",
      total: p.os_atrasadas.total,
      itens: p.os_atrasadas.itens.map((o) => os(o, `: prevista para ${dataBr(o.previsao)}, ${STATUS_OS_LABEL[o.status].toLowerCase()}`)),
      verTodos: "/os",
    },
    {
      id: "receber-atrasadas",
      titulo: `Clientes em atraso (${moeda(p.receber_atrasadas.valor)})`,
      total: p.receber_atrasadas.total,
      itens: p.receber_atrasadas.itens.map(conta),
      verTodos: "/financeiro?situacao=atrasadas",
    },
    {
      id: "pagar-proximas",
      titulo: `Contas a pagar atrasadas ou até ${dataBr(maisDias(r.hoje, 7))} (${moeda(p.pagar_proximas.valor)})`,
      total: p.pagar_proximas.total,
      itens: p.pagar_proximas.itens.map(conta),
      verTodos: "/financeiro?tipo=pagar",
    },
    {
      id: "notas-rejeitadas",
      titulo: "Notas fiscais rejeitadas",
      total: p.notas_rejeitadas.total,
      itens: p.notas_rejeitadas.itens.map((n) => ({
        id: n.id,
        texto: `${n.tipo === "nfse" ? "NFS-e" : "NF-e"} de ${moeda(n.valor)}${n.mensagem ? `: ${n.mensagem}` : ""}`,
        href: `/fiscal/${n.id}`,
      })),
      verTodos: "/fiscal",
    },
    {
      id: "orcamentos-parados",
      titulo: "Orçamentos sem resposta há mais de 3 dias",
      total: p.orcamentos_parados.total,
      itens: p.orcamentos_parados.itens.map((o) => os(o, `: enviado em ${dataBr(o.enviado_em)}`)),
      verTodos: "/os?status=aguardando_aprovacao",
    },
    {
      id: "os-prontas",
      titulo: "Motores prontos esperando retirada",
      total: p.os_prontas.total,
      itens: p.os_prontas.itens.map((o) => os(o)),
      verTodos: "/os?status=pronta",
    },
    {
      id: "pecas-comprar",
      titulo: "Peças para comprar",
      total: p.pecas_comprar.total,
      itens: p.pecas_comprar.itens.map((x) => ({
        id: x.id,
        texto: `${x.codigo} · ${x.descricao}: disponível ${quantidadeBr(x.disponivel)}, mínimo ${quantidadeBr(x.minimo)}`,
        href: `/estoque/pecas/${x.id}`,
      })),
      verTodos: "/estoque",
    },
  ];
  return grupos.filter((g) => g.total > 0);
}

/** Aviso do certificado digital: vencido ou a 30 dias de vencer. */
export function avisoCertificado(r: Relatorio) {
  const ate = r.fiscal.certificado_valido_ate;
  if (!ate) return null;
  const dias = Math.floor((new Date(ate).getTime() - Date.now()) / 86_400_000);
  if (dias > 30) return null;
  return dias < 0
    ? `O certificado digital venceu em ${dataBr(ate)}. As notas não saem até renovar.`
    : `O certificado digital vence em ${dataBr(ate)}. Renove antes para não parar as notas.`;
}

export function maisDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
