"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import type { AutorizacaoInput } from "@/lib/validation/quadro";
import type { TipoCliente } from "@/lib/validation/clientes";
import { precoPorPerfil, type PrecosServico } from "@/lib/vendas";

export type ServicoOpcao = PrecosServico & { id: string; descricao: string };
export const SERVICO_VAZIO: AutorizacaoInput["itens"][number] = { servico_id: "", descricao: "", quantidade: "1", valor_unitario: "" };
export const AUTORIZACAO_VAZIA = { autorizado_por: "", canal: "" as AutorizacaoInput["canal"], itens: [SERVICO_VAZIO] };

/** O que o cliente já autorizou, quem autorizou e as fotos da peça. */
export function ServicosAutorizados({
  valor,
  aoMudar,
  servicos,
  tipoCliente,
  erros,
  aoEscolherFotos,
}: {
  valor: AutorizacaoInput;
  aoMudar: (v: AutorizacaoInput) => void;
  servicos: ServicoOpcao[];
  tipoCliente: TipoCliente;
  erros: Record<string, string | undefined>;
  aoEscolherFotos: (f: File[]) => void;
}) {
  const mudarItem = (n: number, novo: Partial<AutorizacaoInput["itens"][number]>) =>
    aoMudar({ ...valor, itens: valor.itens.map((x, i) => (i === n ? { ...x, ...novo } : x)) });

  function escolher(n: number, id: string) {
    const s = servicos.find((x) => x.id === id);
    const preco = s ? precoPorPerfil(s, tipoCliente) : null;
    mudarItem(n, {
      servico_id: id,
      ...(s ? { descricao: s.descricao } : {}),
      ...(preco !== null ? { valor_unitario: preco.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) } : {}),
    });
  }

  return (
    <section aria-label="Serviço autorizado" className="grid gap-4 rounded-md border p-4">
      {valor.itens.map((item, n) => {
        const e = (c: string) => erros[`itens.${n}.${c}`];
        return (
          <div key={n} className="grid gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <FormField id={`aut-servico-${n}`} label="Serviço da tabela">
                <NativeSelect id={`aut-servico-${n}`} value={item.servico_id} onChange={(ev) => escolher(n, ev.target.value)}>
                  <option value="">Outro (descrever)</option>
                  {servicos.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.descricao}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </div>
            <div className="sm:col-span-2">
              <FormField id={`aut-descricao-${n}`} label="Serviço a fazer" error={e("descricao")}>
                <Input id={`aut-descricao-${n}`} value={item.descricao} onChange={(ev) => mudarItem(n, { descricao: ev.target.value })} />
              </FormField>
            </div>
            <FormField id={`aut-qtd-${n}`} label="Qtd." error={e("quantidade")}>
              <Input id={`aut-qtd-${n}`} inputMode="decimal" value={item.quantidade} onChange={(ev) => mudarItem(n, { quantidade: ev.target.value })} />
            </FormField>
            <FormField id={`aut-valor-${n}`} label="Valor unit. (R$)" error={e("valor_unitario")}>
              <Input id={`aut-valor-${n}`} inputMode="decimal" value={item.valor_unitario} onChange={(ev) => mudarItem(n, { valor_unitario: ev.target.value })} />
            </FormField>
          </div>
        );
      })}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => aoMudar({ ...valor, itens: [...valor.itens, SERVICO_VAZIO] })}>
          Mais um serviço
        </Button>
        {valor.itens.length > 1 ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => aoMudar({ ...valor, itens: valor.itens.slice(0, -1) })}>
            Remover o último
          </Button>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="aut-nome" label="Quem autorizou" error={erros.autorizado_por}>
          <Input id="aut-nome" value={valor.autorizado_por} onChange={(e) => aoMudar({ ...valor, autorizado_por: e.target.value })} />
        </FormField>
        <FormField id="aut-canal" label="Como autorizou" error={erros.canal}>
          <NativeSelect
            id="aut-canal"
            value={valor.canal}
            onChange={(e) => aoMudar({ ...valor, canal: e.target.value as AutorizacaoInput["canal"] })}
          >
            <option value="">Escolha</option>
            <option value="balcao">No balcão</option>
            <option value="telefone">Por telefone</option>
            <option value="whatsapp">Pelo WhatsApp</option>
          </NativeSelect>
        </FormField>
      </div>
      <FormField id="aut-fotos" label="Foto da peça (pelo menos 1)" error={erros.fotos}>
        <Input id="aut-fotos" type="file" accept="image/*" multiple onChange={(e) => aoEscolherFotos(Array.from(e.target.files ?? []))} />
      </FormField>
    </section>
  );
}
