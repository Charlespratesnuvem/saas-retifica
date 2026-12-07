"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { tratarResultado } from "@/lib/form";
import { moeda, quantidadeBr } from "@/lib/vendas";
import { criarPecaDoItem, estornarNota, excluirNota, lancarNota, vincularItem } from "../../actions";

export type ItemNota = {
  id: string;
  numero_item: number;
  codigo_produto: string;
  descricao: string;
  ncm: string | null;
  unidade: string;
  quantidade: number;
  custo_total: number;
  peca_id: string | null;
  fator_conversao: number;
  acao: "estoque" | "ignorar";
};

export type PecaOpcao = { id: string; nome: string; unidade: string };

function ItemLinha({ notaId, item, pecas, editavel }: { notaId: string; item: ItemNota; pecas: PecaOpcao[]; editavel: boolean }) {
  const [pendente, startTransition] = useTransition();
  const [fator, setFator] = useState(String(item.fator_conversao).replace(".", ","));
  const peca = pecas.find((p) => p.id === item.peca_id);
  const qtdEstoque = item.quantidade * item.fator_conversao;
  const custoUn = qtdEstoque > 0 ? item.custo_total / qtdEstoque : 0;

  const salvar = (mudanca: { peca_id?: string | null; acao?: "estoque" | "ignorar"; fator?: string }) =>
    startTransition(async () => {
      tratarResultado(
        await vincularItem({
          item_id: item.id,
          nota_id: notaId,
          peca_id: mudanca.peca_id !== undefined ? mudanca.peca_id : item.peca_id,
          acao: mudanca.acao ?? (mudanca.peca_id ? "estoque" : item.acao),
          fator_conversao: mudanca.fator ?? fator,
        }),
      );
    });

  const pendenteVinculo = item.acao === "estoque" && !item.peca_id;

  return (
    <li className={`grid gap-2 rounded-md border p-3 ${pendenteVinculo ? "border-amber-500" : ""}`} data-testid={`item-nota-${item.numero_item}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            {item.numero_item}. {item.descricao}
          </div>
          <div className="text-xs text-muted-foreground">
            Código do fornecedor {item.codigo_produto}
            {item.ncm ? ` · NCM ${item.ncm}` : ""}
          </div>
        </div>
        <div className="text-right text-sm">
          <div>
            {quantidadeBr(item.quantidade)} {item.unidade} · {moeda(item.custo_total)}
          </div>
          {item.acao === "estoque" && item.peca_id ? (
            <div className="text-xs text-muted-foreground">
              Entra {quantidadeBr(qtdEstoque)} {peca?.unidade ?? ""} a {moeda(custoUn)}
            </div>
          ) : null}
        </div>
      </div>

      {editavel ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
          <NativeSelect
            aria-label={`Peça do item ${item.numero_item}`}
            value={item.acao === "ignorar" ? "__ignorar" : (item.peca_id ?? "")}
            disabled={pendente}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "__ignorar") salvar({ peca_id: null, acao: "ignorar" });
              else if (v) salvar({ peca_id: v, acao: "estoque" });
              else salvar({ peca_id: null, acao: "estoque" });
            }}
          >
            <option value="">Escolha a peça…</option>
            <option value="__ignorar">Não entra no estoque (consumo, frete…)</option>
            {pecas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </NativeSelect>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Unidades por {item.unidade}
            <Input
              inputMode="decimal"
              value={fator}
              disabled={pendente || item.acao === "ignorar"}
              aria-label={`Fator de conversão do item ${item.numero_item}`}
              onChange={(e) => setFator(e.target.value)}
              onBlur={() => {
                if (fator !== String(item.fator_conversao).replace(".", ",")) salvar({ fator });
              }}
            />
          </label>
          {!item.peca_id && item.acao === "estoque" ? (
            <Button
              type="button"
              variant="outline"
              disabled={pendente}
              onClick={() =>
                startTransition(async () => void tratarResultado(await criarPecaDoItem({ item_id: item.id, nota_id: notaId })))
              }
            >
              Criar peça
            </Button>
          ) : (
            <span />
          )}
        </div>
      ) : (
        <div className="text-sm">
          {item.acao === "ignorar" ? (
            <span className="text-muted-foreground">Não entrou no estoque</span>
          ) : (
            <span>→ {peca?.nome ?? "Peça"}</span>
          )}
        </div>
      )}
    </li>
  );
}

export function ItensNota({
  notaId,
  itens,
  pecas,
  editavel,
}: {
  notaId: string;
  itens: ItemNota[];
  pecas: PecaOpcao[];
  editavel: boolean;
}) {
  return (
    <ul className="grid gap-2" aria-label="Itens da nota">
      {itens.map((i) => (
        <ItemLinha key={i.id} notaId={notaId} item={i} pecas={pecas} editavel={editavel} />
      ))}
    </ul>
  );
}

export function AcoesNota({
  notaId,
  status,
  pendentes,
  podeEstornar,
  podeLancar,
}: {
  notaId: string;
  status: "conferencia" | "lancada";
  pendentes: number;
  podeEstornar: boolean;
  podeLancar: boolean;
}) {
  const router = useRouter();
  const [pendente, startTransition] = useTransition();
  const [estornando, setEstornando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [excluindo, setExcluindo] = useState(false);

  if (status === "lancada") {
    if (!podeEstornar) return null;
    return estornando ? (
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Motivo do estorno"
          placeholder="Motivo do estorno"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className="w-64"
        />
        <Button
          variant="destructive"
          disabled={pendente}
          onClick={() =>
            startTransition(async () => {
              if (tratarResultado(await estornarNota({ nota_id: notaId, motivo }))) setEstornando(false);
            })
          }
        >
          Confirmar estorno
        </Button>
        <Button variant="ghost" onClick={() => setEstornando(false)}>
          Cancelar
        </Button>
      </div>
    ) : (
      <Button variant="outline" onClick={() => setEstornando(true)}>
        Estornar entrada
      </Button>
    );
  }

  if (!podeLancar) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        disabled={pendente || pendentes > 0}
        onClick={() => startTransition(async () => void tratarResultado(await lancarNota({ nota_id: notaId })))}
      >
        {pendentes > 0 ? `Faltam ${pendentes} ${pendentes === 1 ? "item" : "itens"}` : "Lançar no estoque"}
      </Button>
      {excluindo ? (
        <>
          <Button
            variant="destructive"
            disabled={pendente}
            onClick={() =>
              startTransition(async () => {
                if (tratarResultado(await excluirNota({ nota_id: notaId }))) router.push("/estoque/notas");
              })
            }
          >
            Confirmar exclusão
          </Button>
          <Button variant="ghost" onClick={() => setExcluindo(false)}>
            Cancelar
          </Button>
        </>
      ) : (
        <Button variant="ghost" onClick={() => setExcluindo(true)}>
          Excluir nota
        </Button>
      )}
    </div>
  );
}
