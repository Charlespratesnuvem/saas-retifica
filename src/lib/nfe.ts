import "server-only";
import { XMLParser } from "fast-xml-parser";
import { notaDadosSchema, type NotaDados } from "@/lib/validation/estoque";

/* eslint-disable @typescript-eslint/no-explicit-any */
type No = any;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  // Mantém tudo como texto: NCM, GTIN e códigos têm zeros à esquerda.
  parseTagValue: false,
  parseAttributeValue: false,
  // Sem expansão de entidades (evita XML malicioso).
  processEntities: false,
  isArray: (nome) => nome === "det" || nome === "dup",
});

export class NotaInvalida extends Error {}

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => {
  const n = Number(texto(v));
  return Number.isFinite(n) ? n : 0;
};
const opc = (v: unknown, max: number) => {
  const s = texto(v);
  return s ? s.slice(0, max) : undefined;
};
const centavos = (n: number) => Math.round(n * 100) / 100;

/** Primeiro grupo filho de ICMS (ICMS00, ICMS10, ICMSSN102…). */
function grupoIcms(imposto: No): No {
  const icms = imposto?.ICMS;
  if (!icms || typeof icms !== "object") return {};
  const chave = Object.keys(icms).find((k) => k.startsWith("ICMS"));
  return chave ? icms[chave] : {};
}

/**
 * Lê o XML de uma NF-e (com ou sem o envelope nfeProc) e devolve os dados
 * que o estoque usa. Lança NotaInvalida com mensagem para o usuário.
 */
export function lerNfe(xml: string): NotaDados {
  let raiz: No;
  try {
    raiz = parser.parse(xml);
  } catch {
    throw new NotaInvalida("O arquivo não é um XML válido.");
  }
  const nfe = raiz?.nfeProc?.NFe ?? raiz?.NFe;
  const inf = nfe?.infNFe;
  if (!inf) throw new NotaInvalida("O arquivo não é o XML de uma NF-e.");

  const ide = inf.ide ?? {};
  if (texto(ide.mod) !== "55") throw new NotaInvalida("Só NF-e modelo 55 pode ser importada.");

  const chave =
    texto(raiz?.nfeProc?.protNFe?.infProt?.chNFe) || texto(inf["@_Id"]).replace(/^NFe/, "");
  const emit = inf.emit ?? {};
  const ender = emit.enderEmit ?? {};
  const tot = inf.total?.ICMSTot ?? {};

  const itens = (inf.det ?? []).map((d: No, i: number) => {
    const p = d.prod ?? {};
    const icms = grupoIcms(d.imposto);
    const ipi = num(d.imposto?.IPI?.IPITrib?.vIPI);
    const vProd = num(p.vProd);
    const custo = vProd + num(p.vFrete) + num(p.vSeg) + num(p.vOutro) - num(p.vDesc) + ipi + num(icms.vICMSST);
    const gtin = texto(p.cEANTrib) && /^\d+$/.test(texto(p.cEANTrib)) ? texto(p.cEANTrib) : texto(p.cEAN);
    return {
      numero_item: Number(texto(d["@_nItem"])) || i + 1,
      codigo_produto: texto(p.cProd).slice(0, 60) || String(i + 1),
      descricao: texto(p.xProd).slice(0, 200) || "Item sem descrição",
      gtin: /^\d{8,14}$/.test(gtin) ? gtin : undefined,
      ncm: opc(p.NCM, 8),
      cest: opc(p.CEST, 7),
      cfop: opc(p.CFOP, 4),
      origem: opc(icms.orig, 1),
      unidade: (texto(p.uCom) || "un").slice(0, 10).toLowerCase(),
      quantidade: num(p.qCom),
      valor_unitario: num(p.vUnCom),
      valor_produto: centavos(vProd),
      custo_total: centavos(Math.max(custo, 0)),
    };
  });

  const dados = {
    chave,
    numero: Number(texto(ide.nNF)),
    serie: Number(texto(ide.serie)) || 0,
    modelo: 55 as const,
    emissao: texto(ide.dhEmi) || texto(ide.dEmi),
    natureza_operacao: opc(ide.natOp, 200),
    destinatario_cnpj: opc(inf.dest?.CNPJ, 14) ?? opc(inf.dest?.CPF, 11),
    emitente: {
      cpf_cnpj: texto(emit.CNPJ) || texto(emit.CPF),
      nome: texto(emit.xNome).slice(0, 200),
      nome_fantasia: opc(emit.xFant, 200),
      ie: opc(emit.IE, 20),
      telefone: opc(ender.fone, 20),
      email: undefined,
      cidade: opc(ender.xMun, 80),
      uf: opc(ender.UF, 2),
    },
    totais: {
      produtos: num(tot.vProd),
      frete: num(tot.vFrete),
      seguro: num(tot.vSeg),
      desconto: num(tot.vDesc),
      outros: num(tot.vOutro),
      ipi: num(tot.vIPI),
      icms_st: num(tot.vST),
      total: num(tot.vNF),
    },
    duplicatas: (inf.cobr?.dup ?? []).map((d: No) => ({
      numero: texto(d.nDup).slice(0, 60),
      vencimento: texto(d.dVenc).slice(0, 10),
      valor: num(d.vDup),
    })),
    itens,
  };

  const r = notaDadosSchema.safeParse(dados);
  if (!r.success) {
    const campo = r.error.issues[0]?.path.join(".") ?? "";
    throw new NotaInvalida(`Não foi possível ler a nota (campo ${campo || "desconhecido"}). Confira se é o XML autorizado.`);
  }
  return r.data;
}
