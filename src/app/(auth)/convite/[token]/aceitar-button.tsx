"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { tratarResultado } from "@/lib/form";
import { aceitarConvite } from "./actions";

export function AceitarConviteButton({ token }: { token: string }) {
  const [pendente, startTransition] = useTransition();
  return (
    <Button
      disabled={pendente}
      onClick={() => startTransition(async () => void tratarResultado(await aceitarConvite(token)))}
    >
      {pendente ? "Aceitando…" : "Aceitar convite"}
    </Button>
  );
}
