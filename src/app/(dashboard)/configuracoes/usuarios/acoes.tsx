"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { tratarResultado } from "@/lib/form";
import { PAPEIS, PAPEL_LABEL, type Papel } from "@/lib/validation/schemas";
import { alterarPapel, definirMembroAtivo, revogarConvite } from "./actions";

export function AcoesMembro({
  membershipId,
  role,
  ativo,
  podeDarDono,
}: {
  membershipId: string;
  role: Papel;
  ativo: boolean;
  podeDarDono: boolean;
}) {
  const [pendente, startTransition] = useTransition();
  const papeis = PAPEIS.filter((p) => podeDarDono || p !== "owner");

  return (
    <div className="flex items-center justify-end gap-2">
      <NativeSelect
        aria-label="Papel"
        className="h-9 w-auto"
        defaultValue={role}
        disabled={pendente || !ativo}
        onChange={(e) => {
          const novo = e.target.value;
          const select = e.currentTarget;
          startTransition(async () => {
            const ok = tratarResultado(await alterarPapel({ membershipId, role: novo }));
            if (!ok) select.value = role;
          });
        }}
      >
        {papeis.map((p) => (
          <option key={p} value={p}>
            {PAPEL_LABEL[p]}
          </option>
        ))}
      </NativeSelect>
      <Button
        size="sm"
        variant={ativo ? "outline" : "secondary"}
        disabled={pendente}
        onClick={() =>
          startTransition(async () => void tratarResultado(await definirMembroAtivo({ membershipId, ativo: !ativo })))
        }
      >
        {ativo ? "Desativar" : "Reativar"}
      </Button>
    </div>
  );
}

export function RevogarConviteButton({ conviteId }: { conviteId: string }) {
  const [pendente, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pendente}
      onClick={() => startTransition(async () => void tratarResultado(await revogarConvite(conviteId)))}
    >
      Cancelar convite
    </Button>
  );
}
