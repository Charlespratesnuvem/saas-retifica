import "server-only";
import { z } from "zod";
import { serverEnv } from "@/lib/env.server";
import { corpoNfe, corpoNfse } from "./focus-notas";
import {
  ErroFiscal,
  type Ambiente,
  type EmpresaNoProvedor,
  type EstadoNota,
  type ProvedorFiscal,
  type TipoNota,
} from "./tipos";

// Documentação: https://doc.focusnfe.com.br

const TEMPO_LIMITE_MS = 30_000;

function origem(ambiente: Ambiente) {
  const simulado = serverEnv().FOCUSNFE_API_URL;
  if (simulado) return `${simulado}/${ambiente}`;
  return ambiente === "producao" ? "https://api.focusnfe.com.br" : "https://homologacao.focusnfe.com.br";
}

const autorizacao = (token: string) => `Basic ${Buffer.from(`${token}:`).toString("base64")}`;

const erroSchema = z.object({
  codigo: z.string().nullish(),
  mensagem: z.string().nullish(),
  erros: z
    .array(z.object({ codigo: z.union([z.string(), z.number()]).nullish(), mensagem: z.string().nullish(), correcao: z.string().nullish() }))
    .nullish(),
});

function textoDosErros(corpo: unknown) {
  const r = erroSchema.safeParse(corpo);
  if (!r.success) return undefined;
  const itens = (r.data.erros ?? [])
    .map((e) => [e.codigo ? `${e.codigo}:` : "", e.mensagem, e.correcao].filter(Boolean).join(" "))
    .filter(Boolean);
  return (itens.length ? itens.join("\n") : (r.data.mensagem ?? undefined))?.slice(0, 2000);
}

async function pedir(token: string, ambiente: Ambiente, metodo: "GET" | "POST" | "PUT" | "DELETE", caminho: string, corpo?: unknown) {
  let res: Response;
  let texto: string;
  try {
    res = await fetch(`${origem(ambiente)}/v2${caminho}`, {
      method: metodo,
      headers: { Authorization: autorizacao(token), ...(corpo ? { "Content-Type": "application/json" } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      cache: "no-store",
    });
    texto = await res.text();
  } catch (e) {
    console.error("[focus] sem resposta", metodo, caminho.split("?")[0], e);
    throw new ErroFiscal("A Focus NFe não respondeu. O sistema tenta de novo sozinho em alguns minutos.", false);
  }
  let json: unknown = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    // Resposta sem JSON (XML ou página de erro).
  }
  if (res.ok) return { json, texto, cabecalhos: res.headers };
  if (res.status === 401 || res.status === 403) {
    throw new ErroFiscal("A Focus NFe recusou o token de acesso. Conecte a conta de novo.", true, res.status);
  }
  if (res.status === 429 || res.status >= 500) {
    throw new ErroFiscal("A Focus NFe está indisponível agora. O sistema tenta de novo sozinho em alguns minutos.", false, res.status);
  }
  throw new ErroFiscal(textoDosErros(json) ?? `A Focus NFe recusou o pedido (erro ${res.status}).`, true, res.status);
}

function ler<T>(schema: z.ZodType<T>, valor: unknown): T {
  const r = schema.safeParse(valor);
  if (r.success) return r.data;
  console.error("[focus] resposta inesperada", r.error.issues);
  throw new ErroFiscal("A Focus NFe respondeu em um formato inesperado.", false);
}

const txt = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined || v === "" ? undefined : String(v)));

const notaSchema = z.object({
  status: z.string(),
  status_sefaz: txt,
  mensagem_sefaz: txt,
  chave_nfe: txt,
  numero: txt,
  serie: txt,
  protocolo: txt,
  codigo_verificacao: txt,
  url: txt,
  url_danfse: txt,
  caminho_xml_nota_fiscal: txt,
  caminho_danfe: txt,
  caminho_xml_cancelamento: txt,
});

const SITUACAO: Record<string, EstadoNota["situacao"]> = {
  processando_autorizacao: "processando",
  autorizado: "autorizada",
  cancelado: "cancelada",
  erro_autorizacao: "rejeitada",
  denegado: "rejeitada",
  // O cancelamento falhou: a nota continua valendo.
  erro_cancelamento: "autorizada",
};

function estado(json: unknown): EstadoNota {
  const n = ler(notaSchema, json);
  const situacao = SITUACAO[n.status];
  if (!situacao) throw new ErroFiscal(`Situação desconhecida na Focus NFe: ${n.status}`, false);
  const numero = Number(n.numero);
  return {
    situacao,
    numero: Number.isSafeInteger(numero) && numero > 0 ? numero : undefined,
    serie: n.serie,
    // A SEFAZ devolve "NFe" + 44 posições.
    chave: n.chave_nfe?.replace(/^NFe/, "") ?? n.codigo_verificacao,
    protocolo: n.protocolo,
    link_consulta: n.url?.startsWith("https://") ? n.url : undefined,
    mensagem: textoDosErros(json) ?? n.mensagem_sefaz,
    caminho_xml: n.caminho_xml_nota_fiscal,
    caminho_pdf: n.caminho_danfe ?? n.url_danfse,
    caminho_xml_cancelamento: n.caminho_xml_cancelamento,
  };
}

const rota = (tipo: TipoNota) => (tipo === "nfe" ? "/nfe" : "/nfsen");
const seg = encodeURIComponent;

const empresaSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  cnpj: txt,
  token_producao: txt,
  token_homologacao: txt,
  certificado_valido_ate: txt,
});
function empresaLida(json: unknown): EmpresaNoProvedor {
  const e = ler(empresaSchema, json);
  const validade = e.certificado_valido_ate ? new Date(e.certificado_valido_ate) : null;
  return {
    externaId: e.id,
    tokenProducao: e.token_producao,
    tokenHomologacao: e.token_homologacao,
    certificadoValidoAte: validade && !Number.isNaN(validade.getTime()) ? validade.toISOString() : undefined,
  };
}

const recebidaSchema = z.object({
  chave_nfe: z.string().transform((v) => v.replace(/^NFe/, "")),
  nome_emitente: txt,
  documento_emitente: txt,
  valor_total: z.coerce.number().catch(0),
  data_emissao: z.string(),
  situacao: txt,
  manifestacao_destinatario: txt,
  nfe_completa: z.boolean().nullish(),
  versao: z.coerce.number().int().catch(0),
});

const EVENTOS = ["nfe", "nfsen", "nfe_recebida"] as const;

/** Arquivos ficam no domínio da API ou no armazenamento que ela indica. */
function enderecoArquivo(ambiente: Ambiente, caminho: string) {
  const base = origem(ambiente);
  if (caminho.startsWith("/") && !caminho.startsWith("//")) return { url: `${base}${caminho}`, comToken: true };
  const u = new URL(caminho);
  const permitido = u.protocol === "https:" && (u.hostname.endsWith(".focusnfe.com.br") || u.hostname.endsWith(".amazonaws.com"));
  if (!permitido) throw new ErroFiscal("O endereço do arquivo não é da Focus NFe.", true);
  return { url: caminho, comToken: u.hostname.endsWith(".focusnfe.com.br") };
}

export const focusnfe: ProvedorFiscal = {
  id: "focusnfe",
  nome: "Focus NFe",

  async buscarEmpresa(tokenConta, cnpj) {
    const { json } = await pedir(tokenConta, "producao", "GET", `/empresas?cnpj=${seg(cnpj)}`);
    const lista = z.array(z.unknown()).safeParse(json);
    const achada = (lista.success ? lista.data : []).find((e) => empresaSchema.safeParse(e).data?.cnpj === cnpj);
    return achada ? empresaLida(achada) : null;
  },

  async salvarEmpresa(tokenConta, e, { externaId, certificado, numeracaoNfe }) {
    const corpo = {
      nome: e.razao_social,
      nome_fantasia: e.nome_fantasia,
      cnpj: e.cnpj,
      inscricao_estadual: e.ie ?? undefined,
      inscricao_municipal: e.im ?? undefined,
      regime_tributario: e.regime_tributario,
      logradouro: e.logradouro,
      numero: e.numero,
      complemento: e.complemento ?? undefined,
      bairro: e.bairro,
      municipio: e.cidade,
      uf: e.uf,
      cep: e.cep,
      telefone: e.telefone?.replace(/\D/g, "") || undefined,
      email: e.email ?? undefined,
      enviar_email_destinatario: true,
      // Nota de teste não vai para o e-mail do cliente.
      enviar_email_homologacao: false,
      habilita_nfe: true,
      habilita_nfsen_producao: true,
      habilita_nfsen_homologacao: true,
      habilita_manifestacao: true,
      ...(certificado ? { arquivo_certificado_base64: certificado.base64, senha_certificado: certificado.senha } : {}),
      ...(numeracaoNfe
        ? { serie_nfe_producao: numeracaoNfe.serie, proximo_numero_nfe_producao: numeracaoNfe.proximoNumero }
        : {}),
    };
    const { json } = externaId
      ? await pedir(tokenConta, "producao", "PUT", `/empresas/${seg(externaId)}`, corpo)
      : await pedir(tokenConta, "producao", "POST", "/empresas", corpo);
    return empresaLida(json);
  },

  async ligarAvisos({ token, ambiente }, { cnpj, url, tokenAviso }) {
    const { json } = await pedir(token, ambiente, "GET", "/hooks");
    const hooks = z
      .array(z.object({ id: z.union([z.string(), z.number()]), url: txt, cnpj: txt }))
      .catch([])
      .parse(json);
    // Troca os avisos antigos deste sistema; os de outros sistemas ficam.
    for (const h of hooks.filter((x) => x.url === url && (!x.cnpj || x.cnpj === cnpj))) {
      await pedir(token, ambiente, "DELETE", `/hooks/${seg(String(h.id))}`);
    }
    for (const event of EVENTOS) {
      if (event === "nfe_recebida" && ambiente !== "producao") continue;
      await pedir(token, ambiente, "POST", "/hooks", { cnpj, event, url, authorization: tokenAviso });
    }
  },

  async enviar({ token, ambiente }, nota) {
    const corpo = nota.tipo === "nfe" ? corpoNfe(nota) : corpoNfse(nota);
    const { json } = await pedir(token, ambiente, "POST", `${rota(nota.tipo)}?ref=${seg(nota.referencia)}`, corpo);
    return estado(json);
  },

  async consultar({ token, ambiente }, tipo, referencia) {
    try {
      const { json } = await pedir(token, ambiente, "GET", `${rota(tipo)}/${seg(referencia)}${tipo === "nfe" ? "?completa=0" : ""}`);
      return estado(json);
    } catch (e) {
      if (e instanceof ErroFiscal && e.status === 404) return null;
      throw e;
    }
  },

  async cancelar({ token, ambiente }, tipo, referencia, justificativa) {
    const { json } = await pedir(token, ambiente, "DELETE", `${rota(tipo)}/${seg(referencia)}`, { justificativa });
    const r = z.object({ status: z.string() }).safeParse(json);
    if (r.success && r.data.status === "erro_cancelamento") {
      const n = notaSchema.safeParse(json);
      throw new ErroFiscal(textoDosErros(json) ?? n.data?.mensagem_sefaz ?? "O governo recusou o cancelamento.", true);
    }
  },

  async cartaCorrecao({ token, ambiente }, referencia, texto) {
    const { json } = await pedir(token, ambiente, "POST", `/nfe/${seg(referencia)}/carta_correcao`, { correcao: texto });
    const r = ler(z.object({ status: z.string(), mensagem_sefaz: txt, caminho_xml_carta_correcao: txt }), json);
    if (r.status !== "autorizado") throw new ErroFiscal(r.mensagem_sefaz ?? "A SEFAZ recusou a carta de correção.", true);
    return { caminhoXml: r.caminho_xml_carta_correcao };
  },

  async inutilizar({ token, ambiente }, d) {
    const { json } = await pedir(token, ambiente, "POST", "/nfe/inutilizacao", {
      cnpj: d.cnpj,
      serie: String(d.serie),
      numero_inicial: String(d.inicial),
      numero_final: String(d.final),
      justificativa: d.justificativa,
    });
    const r = ler(z.object({ status: z.string(), mensagem_sefaz: txt, protocolo_sefaz: txt, caminho_xml: txt }), json);
    if (r.status !== "autorizado") throw new ErroFiscal(r.mensagem_sefaz ?? "A SEFAZ recusou a inutilização.", true);
    return { protocolo: r.protocolo_sefaz, caminhoXml: r.caminho_xml };
  },

  async baixar({ token, ambiente }, caminho) {
    const { url, comToken } = enderecoArquivo(ambiente, caminho);
    let res: Response;
    try {
      res = await fetch(url, {
        headers: comToken ? { Authorization: autorizacao(token) } : {},
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
        cache: "no-store",
      });
      if (res.ok) return await res.arrayBuffer();
    } catch (e) {
      console.error("[focus] arquivo", e);
      throw new ErroFiscal("Não foi possível baixar o arquivo da nota. Tente de novo.", false);
    }
    throw new ErroFiscal("O arquivo da nota não está disponível agora. Tente de novo.", false, res.status);
  },

  async recebidas({ token, ambiente }, cnpj, aposVersao) {
    const { json, cabecalhos } = await pedir(token, ambiente, "GET", `/nfes_recebidas?cnpj=${seg(cnpj)}&versao=${aposVersao}`);
    const notas = ler(z.array(recebidaSchema), json).map((n) => ({
      chave: n.chave_nfe,
      emitente_nome: n.nome_emitente ?? "Emitente não informado",
      emitente_documento: n.documento_emitente ?? null,
      valor: n.valor_total,
      emissao: n.data_emissao,
      situacao: n.situacao ?? "autorizada",
      manifestacao: n.manifestacao_destinatario ?? null,
      completa: n.nfe_completa ?? false,
      versao: n.versao,
    }));
    const maior = Math.max(aposVersao, ...notas.map((n) => n.versao));
    // Sem notas na página, o cabeçalho diz até onde a fila já foi lida.
    return { notas, versao: notas.length ? maior : Math.max(maior, Number(cabecalhos.get("x-max-version")) || 0) };
  },

  async xmlRecebida({ token, ambiente }, chave) {
    return (await pedir(token, ambiente, "GET", `/nfes_recebidas/${seg(chave)}.xml`)).texto;
  },

  async manifestar({ token, ambiente }, chave, tipo, justificativa) {
    await pedir(token, ambiente, "POST", `/nfes_recebidas/${seg(chave)}/manifesto`, { tipo, justificativa });
  },

  async ncmExiste({ token, ambiente }, ncm) {
    try {
      await pedir(token, ambiente, "GET", `/ncms/${seg(ncm)}`);
      return true;
    } catch (e) {
      if (e instanceof ErroFiscal && e.status === 404) return false;
      throw e;
    }
  },

  lerAviso(corpo) {
    const r = z.object({ ref: z.string().nullish(), chave_nfe: z.string().nullish(), chave: z.string().nullish() }).safeParse(corpo);
    if (!r.success) return null;
    if (r.data.ref) return { referencia: r.data.ref };
    return r.data.chave_nfe || r.data.chave ? { recebida: true } : null;
  },
};
