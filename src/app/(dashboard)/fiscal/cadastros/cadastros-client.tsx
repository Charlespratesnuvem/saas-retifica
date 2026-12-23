"use client";

import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { ORIGENS_FISCAIS } from "@/lib/estoque";
import type { GrupoOpcao } from "../../estoque/peca-form";
import { corrigirPeca, corrigirServico } from "../actions";

function Grupo({ id, grupos, valor }: { id: string; grupos: GrupoOpcao[]; valor: string | null }) {
  return (
    <NativeSelect id={id} name="grupo_fiscal_id" defaultValue={valor ?? ""}>
      <option value="">Padrão ({grupos.find((g) => g.padrao)?.nome ?? "nenhum"})</option>
      {grupos.map((g) => (
        <option key={g.id} value={g.id}>
          {g.nome}
        </option>
      ))}
    </NativeSelect>
  );
}

export type PecaFiscal = {
  id: string;
  descricao: string;
  ncm: string | null;
  cest: string | null;
  origem: number | null;
  cfop: string | null;
  csosn_cst: string | null;
  grupo_fiscal_id: string | null;
};

export function PecaFiscalForm({ peca, grupos }: { peca: PecaFiscal; grupos: GrupoOpcao[] }) {
  const p = `pf-${peca.id}-`;
  return (
    <FormAcao acao={corrigirPeca} rotulo="Salvar" nome={`Dados fiscais de ${peca.descricao}`} variante="outline" className="mt-3 grid gap-3 sm:grid-cols-4">
      {(erros) => {
        const campo = (nome: "ncm" | "cest" | "cfop" | "csosn_cst", label: string, hint?: string) => (
          <FormField id={p + nome} label={label} error={erros[nome]} hint={hint}>
            <Input id={p + nome} name={nome} defaultValue={peca[nome] ?? ""} inputMode="numeric" aria-invalid={!!erros[nome]} />
          </FormField>
        );
        return (
          <>
            <input type="hidden" name="id" value={peca.id} />
            {campo("ncm", "NCM")}
            {campo("cest", "CEST")}
            {campo("cfop", "CFOP", "Vazio = do grupo")}
            {campo("csosn_cst", "CSOSN", "Vazio = do grupo")}
            <div className="sm:col-span-2">
              <FormField id={p + "origem"} label="Origem" error={erros.origem}>
                <NativeSelect id={p + "origem"} name="origem" defaultValue={String(peca.origem ?? "")}>
                  <option value="">Não informada</option>
                  {ORIGENS_FISCAIS.map((o) => (
                    <option key={o.valor} value={String(o.valor)}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </div>
            <div className="sm:col-span-2">
              <FormField id={p + "grupo"} label="Grupo fiscal" error={erros.grupo_fiscal_id}>
                <Grupo id={p + "grupo"} grupos={grupos} valor={peca.grupo_fiscal_id} />
              </FormField>
            </div>
          </>
        );
      }}
    </FormAcao>
  );
}

export function ServicoFiscalForm({
  servico,
  grupos,
  podeEditar,
}: {
  servico: { id: string; descricao: string; grupo_fiscal_id: string | null };
  grupos: GrupoOpcao[];
  podeEditar: boolean;
}) {
  return (
    <FormAcao
      acao={corrigirServico}
      rotulo="Salvar"
      nome={`Grupo fiscal de ${servico.descricao}`}
      variante="outline"
      desativado={!podeEditar}
      className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end [&>div:last-child]:col-span-1"
    >
      {(erros) => (
        <>
          <input type="hidden" name="id" value={servico.id} />
          <FormField id={`sf-${servico.id}`} label={servico.descricao} error={erros.grupo_fiscal_id}>
            <Grupo id={`sf-${servico.id}`} grupos={grupos} valor={servico.grupo_fiscal_id} />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}
