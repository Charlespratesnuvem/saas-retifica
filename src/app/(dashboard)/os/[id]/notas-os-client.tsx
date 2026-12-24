"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { BotaoAcao, FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { gerarNotaConserto, gerarNotasDaOs } from "../../fiscal/actions";

export function GerarNotas({ osId }: { osId: string }) {
  return (
    <BotaoAcao acao={() => gerarNotasDaOs(osId)} variante="default">
      Gerar notas da OS
    </BotaoAcao>
  );
}

export function NotaConserto({ osId }: { osId: string }) {
  const router = useRouter();
  return (
    <FormAcao
      acao={gerarNotaConserto}
      rotulo="Criar rascunho"
      nome="Nota do motor"
      variante="outline"
      aoConcluir={(d) => router.push(`/fiscal/${(d as { id: string }).id}`)}
    >
      {(erros) => (
        <>
          <input type="hidden" name="os_id" value={osId} />
          <FormField id="con-finalidade" label="Tipo" error={erros.finalidade} hint="A entrada é para cliente que não emite nota de remessa.">
            <NativeSelect id="con-finalidade" name="finalidade">
              <option value="retorno_conserto">Retorno do motor ao cliente</option>
              <option value="entrada_conserto">Entrada do motor</option>
            </NativeSelect>
          </FormField>
          <FormField id="con-valor" label="Valor do motor (R$)" error={erros.valor} hint="O mesmo da nota de remessa, se houver">
            <Input id="con-valor" name="valor" inputMode="decimal" />
          </FormField>
          <FormField id="con-ncm" label="NCM do motor" error={erros.ncm} hint="8408 diesel, 8407 gasolina ou álcool; confira com o contador">
            <Input id="con-ncm" name="ncm" inputMode="numeric" />
          </FormField>
          <FormField id="con-chave" label="Chave da nota de remessa" error={erros.chave} hint="Só no retorno">
            <Input id="con-chave" name="chave" />
          </FormField>
        </>
      )}
    </FormAcao>
  );
}
