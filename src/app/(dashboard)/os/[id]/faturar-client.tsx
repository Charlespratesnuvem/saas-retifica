"use client";

import { useState } from "react";
import { FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { CATEGORIAS, METODO_LABEL, METODOS_COBRANCA } from "@/lib/financeiro";
import { faturarOs, lancarCustoOs } from "./faturar-actions";

export function FaturarOs({
  osId,
  hoje,
  vencimento,
  conectado,
  jaParcelada,
  emailCliente,
}: {
  osId: string;
  hoje: string;
  vencimento: string;
  conectado: boolean;
  jaParcelada: boolean;
  emailCliente: string | null;
}) {
  const [forma, setForma] = useState<string>(conectado ? "boleto" : "prazo");
  return (
    <FormAcao acao={faturarOs} rotulo="Faturar OS" enviando="Faturando…" nome="Faturar OS">
      {(erros) => (
        <>
          <input type="hidden" name="os_id" value={osId} />
          <FormField
            id="fat-forma"
            label="Cobrança"
            error={erros.forma}
            hint={conectado ? undefined : "Conecte o Asaas em Configurações, Cobrança, para gerar boleto e Pix aqui."}
          >
            <NativeSelect id="fat-forma" name="forma" value={forma} onChange={(e) => setForma(e.target.value)}>
              {conectado
                ? METODOS_COBRANCA.map((m) => (
                    <option key={m} value={m}>
                      {METODO_LABEL[m]}
                    </option>
                  ))
                : null}
              <option value="prazo">A prazo, sem gerar cobrança</option>
            </NativeSelect>
          </FormField>
          {jaParcelada ? (
            <>
              <input type="hidden" name="parcelas" value="1" />
              <input type="hidden" name="vencimento" value={hoje} />
              <p className="self-end text-sm text-muted-foreground">As parcelas e os vencimentos já combinados são mantidos.</p>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <FormField id="fat-parcelas" label="Parcelas" error={erros.parcelas}>
                <Input id="fat-parcelas" name="parcelas" type="number" min={1} max={60} defaultValue={1} />
              </FormField>
              <FormField id="fat-vencimento" label="1º vencimento" error={erros.vencimento}>
                <Input id="fat-vencimento" name="vencimento" type="date" min={hoje} defaultValue={vencimento} />
              </FormField>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="notas" defaultChecked />
            Emitir as notas fiscais agora
          </label>
          {forma !== "prazo" && emailCliente ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="email" />
              Enviar os links para {emailCliente}
            </label>
          ) : null}
        </>
      )}
    </FormAcao>
  );
}

export function NovoCusto({ osId, hoje }: { osId: string; hoje: string }) {
  return (
    <FormAcao acao={lancarCustoOs} rotulo="Lançar custo" nome="Lançar custo da OS" variante="outline" limpar>
      {(erros) => (
        <>
          <input type="hidden" name="os_id" value={osId} />
          <FormField id="custo-descricao" label="Descrição" error={erros.descricao}>
            <Input id="custo-descricao" name="descricao" placeholder="Ex.: solda do bloco em terceiro" />
          </FormField>
          <FormField id="custo-categoria" label="Categoria" error={erros.categoria}>
            <NativeSelect id="custo-categoria" name="categoria" defaultValue="servicos_terceiros">
              {Object.entries(CATEGORIAS.pagar).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="custo-valor" label="Valor (R$)" error={erros.valor}>
            <Input id="custo-valor" name="valor" inputMode="decimal" />
          </FormField>
          <FormField id="custo-vencimento" label="Vencimento" error={erros.vencimento}>
            <Input id="custo-vencimento" name="vencimento" type="date" defaultValue={hoje} />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}
