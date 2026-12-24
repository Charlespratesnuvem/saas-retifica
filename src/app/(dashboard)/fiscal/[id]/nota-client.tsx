"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { BotaoAcao, FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { ORIGENS_FISCAIS } from "@/lib/estoque";
import { CSOSN, CSOSN_LABEL, FORMA_NFE_LABEL, FORMAS_NFE } from "@/lib/notas";
import { cancelar, conferirNota, emitirNota, enviarCarta, excluirRascunho, salvarDadosNota, salvarItemNota } from "../actions";

export function Emitir({ id, producao, reenvio }: { id: string; producao: boolean; reenvio: boolean }) {
  return (
    <BotaoAcao
      acao={() => emitirNota(id)}
      variante="default"
      tamanho="default"
      confirmar={producao ? "Enviar ao governo? A nota terá valor fiscal." : undefined}
    >
      {reenvio ? "Enviar de novo" : producao ? "Emitir nota" : "Emitir nota de teste"}
    </BotaoAcao>
  );
}

export function Conferir({ id }: { id: string }) {
  return <BotaoAcao acao={() => conferirNota(id)}>Conferir situação</BotaoAcao>;
}

export function Excluir({ id }: { id: string }) {
  const router = useRouter();
  return (
    <BotaoAcao acao={() => excluirRascunho(id)} confirmar="Excluir este rascunho?" variante="ghost" aoConcluir={() => router.push("/fiscal")}>
      Excluir rascunho
    </BotaoAcao>
  );
}

export type DadosNota = {
  id: string;
  tipo: "nfse" | "nfe";
  finalidade: string;
  natureza_operacao: string;
  iss_retido: boolean;
  forma_pagamento: string | null;
  chave_referenciada: string | null;
  informacoes: string | null;
};

export function DadosDaNota({ n }: { n: DadosNota }) {
  return (
    <FormAcao acao={salvarDadosNota} rotulo="Salvar dados da nota" nome="Dados da nota" variante="outline">
      {(erros) => (
        <>
          <input type="hidden" name="id" value={n.id} />
          <FormField id="nota-natureza" label="Natureza da operação" error={erros.natureza_operacao}>
            <Input id="nota-natureza" name="natureza_operacao" defaultValue={n.natureza_operacao} />
          </FormField>
          {n.finalidade === "venda" ? (
            <FormField id="nota-forma" label="Forma de pagamento" error={erros.forma_pagamento}>
              <NativeSelect id="nota-forma" name="forma_pagamento" defaultValue={n.forma_pagamento ?? ""}>
                <option value="">Escolha</option>
                {FORMAS_NFE.map((f) => (
                  <option key={f} value={f}>
                    {FORMA_NFE_LABEL[f]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : (
            // Mantém o valor ao salvar os demais tipos de nota.
            <input type="hidden" name="forma_pagamento" value={n.forma_pagamento ?? ""} />
          )}
          {n.tipo === "nfse" ? (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="iss_retido" defaultChecked={n.iss_retido} />
              ISS retido pelo cliente
            </label>
          ) : null}
          {n.finalidade === "retorno_conserto" ? (
            <FormField
              id="nota-chave"
              label="Chave da nota de remessa do cliente"
              error={erros.chave_referenciada}
              hint="44 posições. Já vem preenchida se a entrada foi emitida aqui."
            >
              <Input id="nota-chave" name="chave_referenciada" defaultValue={n.chave_referenciada ?? ""} />
            </FormField>
          ) : (
            <input type="hidden" name="chave_referenciada" value={n.chave_referenciada ?? ""} />
          )}
          <div className="sm:col-span-2">
            <FormField id="nota-info" label="Informações complementares" error={erros.informacoes}>
              <Textarea id="nota-info" name="informacoes" rows={2} defaultValue={n.informacoes ?? ""} />
            </FormField>
          </div>
        </>
      )}
    </FormAcao>
  );
}

export type ItemNota = {
  id: string;
  descricao: string;
  ncm: string | null;
  cest: string | null;
  origem: number | null;
  cfop: string | null;
  csosn: string | null;
  pis_cst: string | null;
  cofins_cst: string | null;
  codigo_servico: string | null;
  codigo_servico_municipal: string | null;
  nbs: string | null;
  indicador_operacao: string | null;
  ibs_cbs_cst: string | null;
  ibs_cbs_classe: string | null;
  atividade_simples: string | null;
};

export function TributacaoItem({ item, notaId, tipo }: { item: ItemNota; notaId: string; tipo: "nfse" | "nfe" }) {
  const p = `item-${item.id}-`;
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-sm underline">Corrigir tributação</summary>
      <FormAcao
        acao={salvarItemNota}
        rotulo="Salvar tributação"
        nome={`Tributação de ${item.descricao}`}
        variante="outline"
        className="mt-3 grid gap-3 sm:grid-cols-4"
      >
        {(erros) => {
          const campo = (nome: keyof ItemNota, label: string) => (
            <FormField id={p + nome} label={label} error={erros[nome]}>
              <Input id={p + nome} name={nome} defaultValue={String(item[nome] ?? "")} aria-invalid={!!erros[nome]} />
            </FormField>
          );
          return (
            <>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="nota_id" value={notaId} />
              {tipo === "nfe" ? (
                <>
                  {campo("ncm", "NCM")}
                  {campo("cest", "CEST")}
                  {campo("cfop", "CFOP")}
                  <FormField id={p + "csosn"} label="CSOSN" error={erros.csosn}>
                    <NativeSelect id={p + "csosn"} name="csosn" defaultValue={item.csosn ?? ""}>
                      <option value="">Escolha</option>
                      {CSOSN.map((c) => (
                        <option key={c} value={c}>
                          {CSOSN_LABEL[c]}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  <div className="sm:col-span-2">
                    <FormField id={p + "origem"} label="Origem" error={erros.origem}>
                      <NativeSelect id={p + "origem"} name="origem" defaultValue={String(item.origem ?? "")}>
                        <option value="">Escolha</option>
                        {ORIGENS_FISCAIS.map((o) => (
                          <option key={o.valor} value={String(o.valor)}>
                            {o.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </FormField>
                  </div>
                  {campo("pis_cst", "CST do PIS")}
                  {campo("cofins_cst", "CST da COFINS")}
                </>
              ) : (
                <>
                  {campo("codigo_servico", "Código nacional")}
                  {campo("codigo_servico_municipal", "Código municipal")}
                  {campo("nbs", "NBS")}
                  {campo("indicador_operacao", "Indicador da operação")}
                </>
              )}
              {campo("ibs_cbs_cst", "CST do IBS/CBS")}
              {campo("ibs_cbs_classe", "Classificação IBS/CBS")}
              {campo("atividade_simples", "Atividade no Simples")}
            </>
          );
        }}
      </FormAcao>
    </details>
  );
}

export function Cancelar({ id }: { id: string }) {
  return (
    <FormAcao acao={cancelar} rotulo="Cancelar nota" enviando="Cancelando…" nome="Cancelar nota" variante="destructive" className="grid gap-3">
      {(erros) => (
        <>
          <input type="hidden" name="id" value={id} />
          <FormField id="cancelar-motivo" label="Motivo do cancelamento" error={erros.motivo} hint="De 15 a 255 caracteres. Vai para o governo.">
            <Input id="cancelar-motivo" name="motivo" />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}

export function CartaCorrecao({ id }: { id: string }) {
  return (
    <FormAcao acao={enviarCarta} rotulo="Enviar carta" enviando="Enviando…" nome="Carta de correção" variante="outline" limpar className="grid gap-3">
      {(erros) => (
        <>
          <input type="hidden" name="id" value={id} />
          <FormField
            id="carta-texto"
            label="O que deve ser corrigido"
            error={erros.correcao}
            hint="Não serve para mudar valor, imposto, cliente ou data de emissão. A última carta substitui as anteriores."
          >
            <Textarea id="carta-texto" name="correcao" rows={3} />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}
