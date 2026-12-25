"use client";

import { FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { Input } from "@/components/ui/input";
import type { QuadroConfig } from "@/lib/quadro";
import { salvarQuadro } from "./actions";

function Opcao({ nome, marcado, valor, children }: { nome: string; marcado: boolean; valor?: string; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={nome} value={valor} defaultChecked={marcado} className="mt-1" />
      <span>{children}</span>
    </label>
  );
}

export function QuadroForm({
  config,
  servicos,
  podeEditar,
}: {
  config: QuadroConfig;
  servicos: { id: string; descricao: string; preco: string }[];
  podeEditar: boolean;
}) {
  return (
    <FormAcao acao={salvarQuadro} rotulo="Salvar" nome="Configurar quadro" className="grid gap-6" desativado={!podeEditar}>
      {(erros) => (
        <>
          <div role="group" aria-label="Etapas opcionais" className="grid gap-2">
            <h2 className="font-medium">Etapas opcionais</h2>
            <Opcao nome="usa_desmontagem" marcado={config.usa_desmontagem}>
              Desmontagem, antes da Lavação
            </Opcao>
            <Opcao nome="usa_montagem" marcado={config.usa_montagem}>
              Montagem, entre a Usinagem e a Conferência
            </Opcao>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <h2 className="col-span-full font-medium">Orçamento sem resposta</h2>
            <FormField id="dias_contato" label="Ligar depois de quantos dias" error={erros.dias_contato} hint="Fim de semana passa para segunda">
              <Input id="dias_contato" name="dias_contato" defaultValue={config.dias_contato.join(", ")} />
            </FormField>
            <FormField id="dias_decisao" label="Decidir se encerra depois de" error={erros.dias_decisao} hint="Em dias">
              <Input id="dias_decisao" name="dias_decisao" type="number" min={2} max={180} defaultValue={config.dias_decisao} />
            </FormField>
          </div>
          <div role="group" aria-label="Cobrados sem autorização" className="grid gap-2">
            <h2 className="font-medium">Cobrados mesmo sem autorização</h2>
            <p className="text-sm text-muted-foreground">
              O cliente vê estes serviços no link do orçamento. O preço vem de Serviços e preços.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {servicos.map((s) => (
                <Opcao key={s.id} nome="servicos" valor={s.id} marcado={config.servicos_sem_autorizacao.includes(s.id)}>
                  {s.descricao} <span className="text-muted-foreground">({s.preco})</span>
                </Opcao>
              ))}
            </div>
          </div>
          <div role="group" aria-label="Master Key" className="grid gap-2">
            <h2 className="font-medium">Master Key</h2>
            <Opcao nome="usa_numero_externo" marcado={config.usa_numero_externo}>
              Mostrar o campo do número da OS no Master Key
            </Opcao>
          </div>
        </>
      )}
    </FormAcao>
  );
}
