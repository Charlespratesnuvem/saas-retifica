import { apenasDigitos } from "@/lib/validation/documentos";

export type Endereco = {
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
  codigo_ibge: string;
};
export type EnderecoComCep = Endereco & { cep: string; complemento: string };
export type ResultadoCep =
  | { situacao: "achou"; endereco: Endereco }
  | { situacao: "nao_existe" }
  | { situacao: "sem_resposta" };

const TEMPO_MAXIMO_MS = 6000;
const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

async function lerJson(url: string) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(TEMPO_MAXIMO_MS) });
  return { status: resp.status, dados: resp.ok ? ((await resp.json()) as unknown) : null };
}

/**
 * Consulta o CEP direto do navegador: ViaCEP e, se ele não responder,
 * BrasilAPI (que às vezes não traz o código IBGE; nesse caso ele é digitado).
 * Os dois são públicos e gratuitos.
 */
export async function buscarCep(cep: string): Promise<ResultadoCep> {
  const digitos = apenasDigitos(cep);
  if (digitos.length !== 8) return { situacao: "nao_existe" };
  try {
    const { dados } = await lerJson(`https://viacep.com.br/ws/${digitos}/json/`);
    if (dados) {
      const d = dados as Record<string, unknown>;
      if (d.erro) return { situacao: "nao_existe" };
      return {
        situacao: "achou",
        endereco: {
          logradouro: texto(d.logradouro),
          bairro: texto(d.bairro),
          cidade: texto(d.localidade),
          uf: texto(d.uf),
          codigo_ibge: texto(d.ibge),
        },
      };
    }
  } catch {
    // Fora do ar: tenta o segundo serviço.
  }
  try {
    const { status, dados } = await lerJson(`https://brasilapi.com.br/api/cep/v1/${digitos}`);
    if (status === 404) return { situacao: "nao_existe" };
    if (dados) {
      const d = dados as Record<string, unknown>;
      return {
        situacao: "achou",
        endereco: {
          logradouro: texto(d.street),
          bairro: texto(d.neighborhood),
          cidade: texto(d.city),
          uf: texto(d.state),
          codigo_ibge: texto((d.ibge as { city?: unknown } | undefined)?.city),
        },
      };
    }
  } catch {
    // Os dois fora do ar: o endereço continua podendo ser digitado.
  }
  return { situacao: "sem_resposta" };
}

/** Acha o CEP pela rua. Devolve null se o serviço não responder. */
export async function buscarPorRua(uf: string, cidade: string, rua: string): Promise<EnderecoComCep[] | null> {
  try {
    const { dados } = await lerJson(
      `https://viacep.com.br/ws/${encodeURIComponent(uf)}/${encodeURIComponent(cidade)}/${encodeURIComponent(rua)}/json/`,
    );
    if (!Array.isArray(dados)) return null;
    return (dados as Record<string, unknown>[]).map((d) => ({
      cep: texto(d.cep),
      logradouro: texto(d.logradouro),
      complemento: texto(d.complemento),
      bairro: texto(d.bairro),
      cidade: texto(d.localidade),
      uf: texto(d.uf),
      codigo_ibge: texto(d.ibge),
    }));
  } catch {
    return null;
  }
}
