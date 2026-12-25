"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { buscarCep, buscarPorRua, type EnderecoComCep } from "@/lib/cep";
import { buscarCnpj, type DadosCnpj } from "@/lib/cnpj";
import { apenasDigitos, cnpjValido, limparDocumento } from "@/lib/validation/documentos";

export type CampoEndereco =
  | "cep"
  | "logradouro"
  | "numero"
  | "complemento"
  | "bairro"
  | "cidade"
  | "uf"
  | "codigo_ibge";

type Acesso = {
  ler: (campo: CampoEndereco) => string;
  gravar: (campo: CampoEndereco, valor: string) => void;
};

// A linha de dica existe sempre: se só aparecesse ao sair do campo, empurraria
// o botão Salvar no meio do clique e o clique se perderia.
export const DICA_CEP = "Preenche o endereço sozinho.";
export const DICA_CNPJ = "Preenche com os dados da Receita.";

/**
 * Preenche o endereço pelo CEP. Só consulta quando o CEP muda, para não
 * apagar uma correção digitada ao passar pelo campo.
 */
export function useCep(acesso: Acesso, cepInicial: string) {
  const ultimo = useRef(apenasDigitos(cepInicial));
  const [aviso, setAviso] = useState<string>();

  async function aoSair() {
    const cep = apenasDigitos(acesso.ler("cep"));
    if (cep === ultimo.current) return;
    ultimo.current = cep;
    if (cep.length !== 8) return setAviso(undefined);
    setAviso("Buscando endereço…");
    const r = await buscarCep(cep);
    // O CEP mudou de novo enquanto a resposta vinha.
    if (cep !== ultimo.current) return;
    if (r.situacao !== "achou") {
      return setAviso(
        r.situacao === "nao_existe"
          ? "CEP não encontrado. Confira o número ou preencha o endereço."
          : "A busca de CEP não respondeu. Preencha o endereço à mão.",
      );
    }
    for (const [campo, valor] of Object.entries(r.endereco) as [CampoEndereco, string][]) {
      if (valor) acesso.gravar(campo, valor);
    }
    // Sem o código, a nota sairia com o da cidade anterior.
    if (!r.endereco.codigo_ibge) acesso.gravar("codigo_ibge", "");
    setAviso(r.endereco.codigo_ibge ? "Endereço preenchido. Falta o número." : "Endereço preenchido. Informe o número e o código IBGE da cidade.");
  }

  return {
    aviso,
    aoSair,
    /** Marca o CEP como já consultado (veio do CNPJ ou da busca por rua). */
    aceitar(cep: string, texto?: string) {
      ultimo.current = apenasDigitos(cep);
      setAviso(texto);
    },
  };
}

/** Acha o CEP pela rua, cidade e UF já digitadas. */
export function BuscaPorRua({ acesso, aoEscolher }: { acesso: Acesso; aoEscolher: (cep: string) => void }) {
  const [lista, setLista] = useState<EnderecoComCep[] | null>(null);
  const [aviso, setAviso] = useState<string>();
  const [buscando, setBuscando] = useState(false);

  async function buscar() {
    const [uf, cidade, rua] = [acesso.ler("uf").trim(), acesso.ler("cidade").trim(), acesso.ler("logradouro").trim()];
    setLista(null);
    if (uf.length !== 2 || cidade.length < 3 || rua.length < 3) {
      return setAviso("Preencha rua, cidade e UF e clique de novo.");
    }
    setAviso(undefined);
    setBuscando(true);
    const r = await buscarPorRua(uf, cidade, rua);
    setBuscando(false);
    if (r === null) return setAviso("A busca não respondeu. Tente de novo em instantes.");
    if (!r.length) return setAviso("Nenhuma rua encontrada com esse nome.");
    setLista(r);
  }

  return (
    <div className="grid content-end gap-2 text-sm">
      <div>
        <Button type="button" variant="ghost" size="sm" disabled={buscando} onClick={() => void buscar()}>
          {buscando ? "Buscando…" : "Não sei o CEP"}
        </Button>
      </div>
      {aviso ? <p className="text-xs text-muted-foreground">{aviso}</p> : null}
      {lista ? (
        <ul className="max-h-56 divide-y overflow-y-auto rounded-md border" aria-label="Ruas encontradas">
          {lista.map((e) => (
            <li key={`${e.cep}${e.complemento}`}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-accent"
                onClick={() => {
                  for (const campo of ["cep", "logradouro", "bairro", "cidade", "uf", "codigo_ibge"] as const) {
                    if (e[campo]) acesso.gravar(campo, e[campo]);
                  }
                  setLista(null);
                  aoEscolher(e.cep);
                }}
              >
                <span className="font-medium">{e.cep}</span> · {[e.logradouro, e.complemento, e.bairro].filter(Boolean).join(", ")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Busca o cadastro da Receita quando um CNPJ novo é digitado. */
export function useCnpj(cnpjInicial: string, aoAchar: (dados: DadosCnpj) => void) {
  const ultimo = useRef(limparDocumento(cnpjInicial));
  const [aviso, setAviso] = useState<string>();

  async function aoSair(valor: string) {
    const cnpj = limparDocumento(valor);
    if (cnpj === ultimo.current) return;
    ultimo.current = cnpj;
    if (!cnpjValido(cnpj)) return setAviso(undefined);
    setAviso("Buscando dados na Receita…");
    const r = await buscarCnpj(cnpj);
    if (cnpj !== ultimo.current) return;
    if (r.situacao !== "achou") {
      return setAviso(
        r.situacao === "nao_existe" ? "CNPJ não encontrado na base pública. Confira o número." : "A busca de CNPJ não respondeu. Preencha à mão.",
      );
    }
    aoAchar(r.dados);
    setAviso(
      r.dados.situacao && r.dados.situacao !== "ATIVA"
        ? `Atenção: na Receita este CNPJ está ${r.dados.situacao.toLowerCase()}.`
        : "Dados preenchidos pela Receita. Confira antes de salvar.",
    );
  }
  return { aviso, aoSair };
}
