"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { BotaoAcao, FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { CSOSN, CSOSN_LABEL } from "@/lib/notas";
import {
  conectarFiscal,
  definirAmbiente,
  definirEmissaoAutomatica,
  enviarCertificado,
  inutilizar,
  marcarConferido,
  reenviarCadastro,
  salvarConfigFiscal,
  salvarGrupo,
  salvarNumeracaoNfe,
  salvarReceitas,
  sincronizarAgora,
  tornarPadrao,
} from "./actions";

export function Conectar({ conectado }: { conectado: boolean }) {
  return (
    <FormAcao acao={conectarFiscal} rotulo={conectado ? "Trocar token" : "Conectar"} enviando="Conectando…" nome="Conectar serviço de emissão" limpar className="grid gap-3">
      {(erros) => (
        <FormField
          id="fis-token"
          label="Token principal da conta Focus NFe"
          error={erros.token}
          hint="Guardado cifrado; ninguém consegue vê-lo depois."
        >
          <Input id="fis-token" name="token" type="password" autoComplete="off" spellCheck={false} />
        </FormField>
      )}
    </FormAcao>
  );
}

export function Certificado() {
  return (
    <FormAcao acao={enviarCertificado} rotulo="Enviar certificado" enviando="Enviando…" nome="Enviar certificado digital" limpar>
      {(erros) => (
        <>
          <FormField id="cert-arquivo" label="Arquivo do e-CNPJ A1 (.pfx ou .p12)" error={erros.arquivo}>
            <input
              id="cert-arquivo"
              name="arquivo"
              type="file"
              accept=".pfx,.p12"
              className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:text-sm"
            />
          </FormField>
          <FormField id="cert-senha" label="Senha do certificado" error={erros.senha}>
            <Input id="cert-senha" name="senha" type="password" autoComplete="off" />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}

export function AcoesConexao() {
  return (
    <div className="flex flex-wrap gap-2">
      <BotaoAcao acao={sincronizarAgora}>Conferir agora</BotaoAcao>
      <BotaoAcao acao={reenviarCadastro}>Reenviar cadastro da empresa</BotaoAcao>
    </div>
  );
}

export function Conferido() {
  return (
    <BotaoAcao acao={marcarConferido} variante="default">
      Marcar como conferido
    </BotaoAcao>
  );
}

export function Ambiente({ producao }: { producao: boolean }) {
  return producao ? (
    <BotaoAcao acao={() => definirAmbiente("homologacao")} confirmar="Voltar ao teste? As próximas notas não terão valor fiscal.">
      Voltar ao modo de teste
    </BotaoAcao>
  ) : (
    <BotaoAcao acao={() => definirAmbiente("producao")} confirmar="Ligar a produção? As próximas notas terão valor fiscal." variante="default">
      Ligar produção
    </BotaoAcao>
  );
}

export function EmissaoAutomatica({ ligada }: { ligada: boolean }) {
  return (
    <BotaoAcao acao={() => definirEmissaoAutomatica(!ligada)}>
      {ligada ? "Desligar emissão automática" : "Ligar emissão automática"}
    </BotaoAcao>
  );
}

export type ValoresConfig = {
  ie: string;
  im: string;
  cnae: string;
  regime_tributario: string;
  aliquota_servicos_manual: string;
  aliquota_pecas_manual: string;
  ibs_cbs_desde: string;
  serie_nfse: string;
  proximo_numero_nfse: string;
  observacao_nfse: string;
  observacao_nfe: string;
};

export function DadosFiscais({ v, podeEditar }: { v: ValoresConfig; podeEditar: boolean }) {
  return (
    <FormAcao acao={salvarConfigFiscal} rotulo="Salvar dados fiscais" nome="Dados fiscais da empresa" desativado={!podeEditar}>
      {(erros) => {
        const campo = (nome: keyof ValoresConfig, label: string, hint?: string, props?: React.ComponentProps<"input">) => (
          <FormField id={`cfg-${nome}`} label={label} error={erros[nome]} hint={hint}>
            <Input id={`cfg-${nome}`} name={nome} defaultValue={v[nome]} aria-invalid={!!erros[nome]} {...props} />
          </FormField>
        );
        return (
          <>
            {campo("ie", "Inscrição estadual", "Obrigatória para NF-e de peças")}
            {campo("im", "Inscrição municipal", "Só se a prefeitura exigir no cadastro nacional")}
            {campo("cnae", "CNAE principal", "Ex.: 2950-6/00", { inputMode: "numeric" })}
            <FormField id="cfg-regime_tributario" label="Regime tributário (CRT)" error={erros.regime_tributario}>
              <NativeSelect id="cfg-regime_tributario" name="regime_tributario" defaultValue={v.regime_tributario}>
                <option value="1">1 · Simples Nacional</option>
                <option value="2">2 · Simples, acima do sublimite</option>
                <option value="3">3 · Regime normal</option>
                <option value="4">4 · MEI</option>
              </NativeSelect>
            </FormField>
            {campo("aliquota_servicos_manual", "Alíquota efetiva de serviços (%)", "Vazio = calculada pela receita", { inputMode: "decimal" })}
            {campo("aliquota_pecas_manual", "Alíquota efetiva de peças (%)", "Vazio = calculada pela receita", { inputMode: "decimal" })}
            {campo("ibs_cbs_desde", "Destacar IBS e CBS a partir de", "Regra atual do Simples: 01/01/2027", { type: "date" })}
            <div className="grid grid-cols-2 gap-3">
              {campo("serie_nfse", "Série da NFS-e", undefined, { inputMode: "numeric" })}
              {campo("proximo_numero_nfse", "Próximo número", undefined, { inputMode: "numeric" })}
            </div>
            <div className="sm:col-span-2">
              <FormField id="cfg-observacao_nfse" label="Texto fixo na NFS-e" error={erros.observacao_nfse}>
                <Textarea id="cfg-observacao_nfse" name="observacao_nfse" rows={2} defaultValue={v.observacao_nfse} />
              </FormField>
            </div>
            <div className="sm:col-span-2">
              <FormField id="cfg-observacao_nfe" label="Texto fixo na NF-e" error={erros.observacao_nfe}>
                <Textarea id="cfg-observacao_nfe" name="observacao_nfe" rows={2} defaultValue={v.observacao_nfe} />
              </FormField>
            </div>
          </>
        );
      }}
    </FormAcao>
  );
}

export type MesReceita = { mes: string; rotulo: string; valor: string; emitida: string | null };

export function Receitas({ meses }: { meses: MesReceita[] }) {
  return (
    <FormAcao acao={salvarReceitas} rotulo="Salvar receita" nome="Receita dos últimos 12 meses" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {(erros) => (
        <>
          {meses.map((m) => (
            <FormField key={m.mes} id={`rec-${m.mes}`} label={m.rotulo} hint={m.emitida ? `Notas: ${m.emitida}` : undefined}>
              <Input id={`rec-${m.mes}`} name={m.mes} defaultValue={m.valor} inputMode="decimal" placeholder="0,00" />
            </FormField>
          ))}
          {erros.valores ? (
            <p role="alert" className="col-span-full text-sm text-destructive">
              {erros.valores}
            </p>
          ) : null}
        </>
      )}
    </FormAcao>
  );
}

export type Grupo = {
  id: string;
  tipo: "peca" | "servico";
  nome: string;
  padrao: boolean;
  cfop: string | null;
  csosn: string | null;
  pis_cst: string | null;
  cofins_cst: string | null;
  codigo_servico: string | null;
  codigo_servico_municipal: string | null;
  nbs: string | null;
  indicador_operacao: string | null;
  ibs_cbs_cst: string;
  ibs_cbs_classe: string;
  atividade_simples: string;
};

const NOVO = {
  peca: { ibs_cbs_cst: "000", ibs_cbs_classe: "000001", atividade_simples: "01" },
  servico: { ibs_cbs_cst: "000", ibs_cbs_classe: "000001", atividade_simples: "7" },
} as const;

function GrupoForm({ grupo, tipo, aoFechar }: { grupo?: Grupo; tipo: "peca" | "servico"; aoFechar: () => void }) {
  const p = `grupo-${grupo?.id ?? `novo-${tipo}`}-`;
  const v = (grupo ?? NOVO[tipo]) as Partial<Grupo>;
  return (
    <FormAcao
      acao={salvarGrupo}
      rotulo="Salvar grupo"
      nome={grupo ? `Editar ${grupo.nome}` : tipo === "peca" ? "Novo grupo de peças" : "Novo grupo de serviços"}
      className="grid gap-3 rounded-md border p-3 sm:grid-cols-4"
      aoConcluir={aoFechar}
    >
      {(erros) => {
        const campo = (nome: keyof Grupo, label: string, hint?: string) => (
          <FormField id={p + nome} label={label} error={erros[nome]} hint={hint}>
            <Input id={p + nome} name={nome} defaultValue={String(v[nome] ?? "")} aria-invalid={!!erros[nome]} />
          </FormField>
        );
        return (
          <>
            <input type="hidden" name="id" value={grupo?.id ?? ""} />
            <input type="hidden" name="tipo" value={tipo} />
            <div className="sm:col-span-4">{campo("nome", "Nome")}</div>
            {tipo === "peca" ? (
              <>
                {campo("cfop", "CFOP", "Dentro do estado")}
                <div className="sm:col-span-3">
                  <FormField id={p + "csosn"} label="CSOSN" error={erros.csosn}>
                    <NativeSelect id={p + "csosn"} name="csosn" defaultValue={v.csosn ?? ""}>
                      <option value="">Escolha</option>
                      {CSOSN.map((c) => (
                        <option key={c} value={c}>
                          {CSOSN_LABEL[c]}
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
                {campo("codigo_servico", "Código nacional", "14.03.01 = motores")}
                {campo("codigo_servico_municipal", "Código municipal", "Só se a cidade usar")}
                {campo("nbs", "NBS")}
                {campo("indicador_operacao", "Indicador da operação")}
              </>
            )}
            {campo("ibs_cbs_cst", "CST do IBS/CBS")}
            {campo("ibs_cbs_classe", "Classificação IBS/CBS")}
            {campo("atividade_simples", "Atividade no Simples")}
            <div className="flex items-end sm:col-span-4">
              <Button type="button" variant="ghost" size="sm" onClick={aoFechar}>
                Fechar sem salvar
              </Button>
            </div>
          </>
        );
      }}
    </FormAcao>
  );
}

export function Grupos({ grupos, podeEditar }: { grupos: Grupo[]; podeEditar: boolean }) {
  const [aberto, setAberto] = useState<string | null>(null);
  const fechar = () => setAberto(null);
  return (
    <div className="grid gap-6">
      {(["peca", "servico"] as const).map((tipo) => (
        <section key={tipo} className="grid gap-2" aria-label={tipo === "peca" ? "Grupos de peças" : "Grupos de serviços"}>
          <h3 className="text-sm font-semibold">{tipo === "peca" ? "Peças (NF-e)" : "Serviços (NFS-e)"}</h3>
          <ul className="grid gap-2">
            {grupos
              .filter((g) => g.tipo === tipo)
              .map((g) =>
                aberto === g.id ? (
                  <li key={g.id}>
                    <GrupoForm grupo={g} tipo={tipo} aoFechar={fechar} />
                  </li>
                ) : (
                  <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                    <div>
                      <span className="font-medium">{g.nome}</span> {g.padrao ? <Badge variant="secondary">Padrão</Badge> : null}
                      <div className="text-xs text-muted-foreground">
                        {tipo === "peca"
                          ? `CFOP ${g.cfop} · CSOSN ${g.csosn} · PIS ${g.pis_cst} · COFINS ${g.cofins_cst}`
                          : `Código ${g.codigo_servico} · NBS ${g.nbs ?? "não informado"}`}
                      </div>
                    </div>
                    {podeEditar ? (
                      <div className="flex gap-2">
                        {!g.padrao ? <BotaoAcao acao={() => tornarPadrao(g.id)}>Tornar padrão</BotaoAcao> : null}
                        <Button type="button" size="sm" variant="outline" aria-label={`Editar ${g.nome}`} onClick={() => setAberto(g.id)}>
                          Editar
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ),
              )}
          </ul>
          {podeEditar ? (
            aberto === tipo ? (
              <GrupoForm tipo={tipo} aoFechar={fechar} />
            ) : (
              <div>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAberto(tipo)}>
                  {tipo === "peca" ? "Novo grupo de peças" : "Novo grupo de serviços"}
                </Button>
              </div>
            )
          ) : null}
        </section>
      ))}
    </div>
  );
}

export function NumeracaoNfe() {
  return (
    <FormAcao acao={salvarNumeracaoNfe} rotulo="Definir numeração" nome="Numeração da NF-e" variante="outline">
      {(erros) => (
        <>
          <FormField id="num-serie" label="Série da NF-e" error={erros.serie}>
            <Input id="num-serie" name="serie" inputMode="numeric" placeholder="1" />
          </FormField>
          <FormField id="num-proximo" label="Próximo número" error={erros.proximo} hint="Um a mais que a última NF-e emitida nesta série">
            <Input id="num-proximo" name="proximo" inputMode="numeric" />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}

export function Inutilizar({ ambiente }: { ambiente: string }) {
  return (
    <FormAcao acao={inutilizar} rotulo="Inutilizar números" enviando="Enviando…" nome="Inutilizar números de NF-e" variante="outline" limpar className="grid gap-3 sm:grid-cols-3">
      {(erros) => (
        <>
          <input type="hidden" name="ambiente" value={ambiente} />
          <FormField id="inu-serie" label="Série" error={erros.serie}>
            <Input id="inu-serie" name="serie" inputMode="numeric" />
          </FormField>
          <FormField id="inu-inicial" label="Do número" error={erros.inicial}>
            <Input id="inu-inicial" name="inicial" inputMode="numeric" />
          </FormField>
          <FormField id="inu-final" label="Até o número" error={erros.final}>
            <Input id="inu-final" name="final" inputMode="numeric" />
          </FormField>
          <div className="sm:col-span-3">
            <FormField id="inu-justificativa" label="Motivo" error={erros.justificativa}>
              <Input id="inu-justificativa" name="justificativa" />
            </FormField>
          </div>
        </>
      )}
    </FormAcao>
  );
}
