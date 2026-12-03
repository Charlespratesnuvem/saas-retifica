"use client";

import { useOptimistic, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { tratarResultado } from "@/lib/form";
import { cn } from "@/lib/utils";
import { conferirItem, marcarPendentesRecebidos } from "../actions";

export type ItemChecklist = {
  id: string;
  item: string;
  recebido: boolean | null;
  estado: "bom" | "regular" | "ruim" | null;
  observacao: string | null;
};

export function ChecklistRecepcao({
  osId,
  itens,
  podeEditar,
}: {
  osId: string;
  itens: ItemChecklist[];
  podeEditar: boolean;
}) {
  const [pendente, startTransition] = useTransition();
  const [otimista, aplicar] = useOptimistic(itens, (atual, novo: ItemChecklist) =>
    atual.map((i) => (i.id === novo.id ? novo : i)),
  );
  const faltam = otimista.filter((i) => i.recebido === null).length;

  function salvar(novo: ItemChecklist) {
    startTransition(async () => {
      aplicar(novo);
      tratarResultado(
        await conferirItem({
          id: novo.id,
          os_id: osId,
          recebido: novo.recebido,
          estado: novo.estado,
          observacao: novo.observacao,
        }),
      );
    });
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          Conferência{" "}
          <span className={cn("font-normal", faltam ? "text-destructive" : "text-muted-foreground")}>
            ({faltam ? `faltam ${faltam}` : "completa"})
          </span>
        </h3>
        {podeEditar && faltam ? (
          <Button
            variant="outline"
            size="sm"
            disabled={pendente}
            onClick={() => startTransition(async () => void tratarResultado(await marcarPendentesRecebidos({ os_id: osId })))}
          >
            Marcar pendentes como recebidos
          </Button>
        ) : null}
      </div>
      <ul className="divide-y rounded-md border">
        {otimista.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="min-w-40 font-medium">{i.item}</span>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={i.item}>
              <Button
                size="sm"
                variant={i.recebido === true ? "default" : "outline"}
                disabled={!podeEditar}
                aria-pressed={i.recebido === true}
                onClick={() => salvar({ ...i, recebido: true, estado: i.estado ?? "bom" })}
              >
                Veio
              </Button>
              <Button
                size="sm"
                variant={i.recebido === false ? "secondary" : "outline"}
                disabled={!podeEditar}
                aria-pressed={i.recebido === false}
                onClick={() => salvar({ ...i, recebido: false, estado: null })}
              >
                Não veio
              </Button>
              <NativeSelect
                aria-label={`Estado de ${i.item}`}
                className="h-9 w-32"
                disabled={!podeEditar || i.recebido !== true}
                value={i.estado ?? ""}
                onChange={(e) => salvar({ ...i, estado: (e.target.value || null) as ItemChecklist["estado"] })}
              >
                <option value="">Estado</option>
                <option value="bom">Bom</option>
                <option value="regular">Regular</option>
                <option value="ruim">Ruim</option>
              </NativeSelect>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
