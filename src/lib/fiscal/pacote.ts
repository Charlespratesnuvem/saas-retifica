import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { strToU8, zipSync } from "fflate";
import { FINALIDADE_LABEL, STATUS_NOTA_LABEL, type StatusNota } from "@/lib/notas";

const LOTE = 200;

type Linha = {
  id: string;
  tipo: string;
  finalidade: string;
  status: StatusNota;
  ambiente: string;
  serie: string | null;
  numero: number | null;
  chave: string | null;
  valor_total: number;
  autorizada_em: string | null;
  cancelada_em: string | null;
  xml: string | null;
  xml_cancelamento: string | null;
  clientes: { nome: string; cpf_cnpj: string };
};

/** Lê tudo em lotes: a API devolve no máximo 1000 linhas por vez. */
async function tudo<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const linhas: T[] = [];
  for (let de = 0; ; de += LOTE) {
    const { data, error } = await pagina(de, de + LOTE - 1);
    if (error) throw new Error(`pacote: ${error.message}`);
    const lote = data as T[];
    linhas.push(...lote);
    if (lote.length < LOTE) return linhas;
  }
}

/** Célula de CSV. O apóstrofo impede que a planilha execute texto como fórmula. */
function celula(v: string | number | null) {
  const s = v === null ? "" : String(v);
  return `"${(typeof v === "string" && /^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}

const dia = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const reais = (v: number) => Number(v).toFixed(2).replace(".", ",");

/** Zip com os XMLs do mês (AAAA-MM), por situação, e um resumo em CSV. O RLS limita à empresa. */
export async function pacoteDoMes(supabase: SupabaseClient, tenantId: string, mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const inicio = `${mes}-01T00:00:00-03:00`;
  const fim = `${m === 12 ? a + 1 : a}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00-03:00`;

  const [notas, cartas, inutilizadas] = await Promise.all([
    tudo<Linha>((de, ate) =>
      supabase
        .from("notas_fiscais")
        .select(
          "id, tipo, finalidade, status, ambiente, serie, numero, chave, valor_total, autorizada_em, cancelada_em, xml, xml_cancelamento, clientes(nome, cpf_cnpj)",
        )
        .eq("tenant_id", tenantId)
        .neq("status", "rascunho")
        // Rejeitada não tem data de autorização: entra pelo mês do envio.
        .or(
          `and(autorizada_em.gte.${inicio},autorizada_em.lt.${fim}),and(cancelada_em.gte.${inicio},cancelada_em.lt.${fim}),and(autorizada_em.is.null,tentativa_em.gte.${inicio},tentativa_em.lt.${fim})`,
        )
        .order("created_at")
        .order("id")
        .range(de, ate),
    ),
    tudo<{ id: number; xml: string | null; notas_fiscais: { chave: string | null; ambiente: string } }>((de, ate) =>
      supabase
        .from("notas_fiscais_eventos")
        .select("id, xml, notas_fiscais(chave, ambiente)")
        .eq("tenant_id", tenantId)
        .eq("tipo", "carta_correcao")
        .gte("created_at", inicio)
        .lt("created_at", fim)
        .order("id")
        .range(de, ate),
    ),
    tudo<{ id: string; ambiente: string; serie: number; numero_inicial: number; numero_final: number; xml: string | null }>((de, ate) =>
      supabase
        .from("fiscal_inutilizacoes")
        .select("id, ambiente, serie, numero_inicial, numero_final, xml")
        .eq("tenant_id", tenantId)
        .gte("created_at", inicio)
        .lt("created_at", fim)
        .order("id")
        .range(de, ate),
    ),
  ]);

  const arquivos: Record<string, Uint8Array> = {};
  const guardar = (ambiente: string, pasta: string, nome: string, xml: string | null) => {
    if (!xml) return;
    const raiz = ambiente === "producao" ? "" : "teste-sem-valor-fiscal/";
    arquivos[`${raiz}${pasta}/${nome.replace(/[^\w-]/g, "_")}.xml`] = strToU8(xml);
  };
  const csv = [
    ["Nota", "Ambiente", "Situação", "Série", "Número", "Autorizada em", "Cancelada em", "Cliente", "CPF/CNPJ", "Valor", "Chave", "XML"]
      .map(celula)
      .join(";"),
  ];
  for (const n of notas) {
    const nome = `${n.tipo}-${n.chave ?? n.id}`;
    guardar(n.ambiente, n.status === "cancelada" ? "canceladas" : "autorizadas", nome, n.xml);
    guardar(n.ambiente, "canceladas", `${nome}-cancelamento`, n.xml_cancelamento);
    csv.push(
      [
        FINALIDADE_LABEL[n.finalidade],
        n.ambiente === "producao" ? "Produção" : "Teste",
        STATUS_NOTA_LABEL[n.status],
        n.serie,
        n.numero,
        dia(n.autorizada_em),
        dia(n.cancelada_em),
        n.clientes.nome,
        n.clientes.cpf_cnpj,
        reais(n.valor_total),
        n.chave,
        n.xml ? "incluído" : "não disponível",
      ]
        .map(celula)
        .join(";"),
    );
  }
  for (const c of cartas) guardar(c.notas_fiscais.ambiente, "cartas-de-correcao", `${c.notas_fiscais.chave ?? "nota"}-${c.id}`, c.xml);
  for (const i of inutilizadas) guardar(i.ambiente, "inutilizadas", `serie-${i.serie}-de-${i.numero_inicial}-a-${i.numero_final}`, i.xml);
  // BOM: o Excel abre os acentos corretamente.
  arquivos["resumo.csv"] = strToU8(`\uFEFF${csv.join("\r\n")}\r\n`);
  return zipSync(arquivos, { level: 6 });
}
