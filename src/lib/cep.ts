import { apenasDigitos } from "@/lib/validation/documentos";

export type Endereco = {
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
  codigo_ibge: string;
};

/**
 * Consulta o CEP no ViaCEP (serviço público e gratuito), direto do navegador.
 * Devolve null quando o CEP não existe ou o serviço não responde; o usuário
 * pode preencher o endereço à mão.
 */
export async function buscarCep(cep: string, signal?: AbortSignal): Promise<Endereco | null> {
  const digitos = apenasDigitos(cep);
  if (digitos.length !== 8) return null;
  try {
    const resp = await fetch(`https://viacep.com.br/ws/${digitos}/json/`, { signal });
    if (!resp.ok) return null;
    const d = (await resp.json()) as Record<string, string | boolean>;
    if (d.erro) return null;
    return {
      logradouro: String(d.logradouro ?? ""),
      bairro: String(d.bairro ?? ""),
      cidade: String(d.localidade ?? ""),
      uf: String(d.uf ?? ""),
      codigo_ibge: String(d.ibge ?? ""),
    };
  } catch {
    return null;
  }
}
