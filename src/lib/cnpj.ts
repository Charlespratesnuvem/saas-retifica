import { cnpjValido, limparDocumento } from "@/lib/validation/documentos";

export type DadosCnpj = {
  razao_social: string;
  nome_fantasia: string;
  email: string;
  telefone: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  codigo_ibge: string;
  /** Situação na Receita: "ATIVA", "BAIXADA", "INAPTA"… */
  situacao: string;
};
export type ResultadoCnpj = { situacao: "achou"; dados: DadosCnpj } | { situacao: "nao_existe" } | { situacao: "sem_resposta" };

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Cadastro público do CNPJ na Receita, pela BrasilAPI, direto do navegador. */
export async function buscarCnpj(cnpj: string): Promise<ResultadoCnpj> {
  if (!cnpjValido(cnpj)) return { situacao: "nao_existe" };
  try {
    const resp = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${limparDocumento(cnpj)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (resp.status === 404) return { situacao: "nao_existe" };
    if (!resp.ok) return { situacao: "sem_resposta" };
    const d = (await resp.json()) as Record<string, unknown>;
    return {
      situacao: "achou",
      dados: {
        razao_social: texto(d.razao_social),
        nome_fantasia: texto(d.nome_fantasia),
        email: texto(d.email).toLowerCase(),
        telefone: texto(d.ddd_telefone_1),
        cep: texto(d.cep),
        logradouro: [texto(d.descricao_tipo_de_logradouro), texto(d.logradouro)].filter(Boolean).join(" "),
        numero: texto(d.numero),
        complemento: texto(d.complemento).replace(/\s+/g, " "),
        bairro: texto(d.bairro),
        cidade: texto(d.municipio),
        uf: texto(d.uf),
        codigo_ibge: texto(d.codigo_municipio_ibge),
        situacao: texto(d.descricao_situacao_cadastral).toUpperCase(),
      },
    };
  } catch {
    return { situacao: "sem_resposta" };
  }
}
