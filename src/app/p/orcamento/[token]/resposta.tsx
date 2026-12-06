"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { tratarResultado } from "@/lib/form";
import { aprovarOrcamento, recusarOrcamento } from "./actions";

export function Resposta({ token, total, podeRecusar }: { token: string; total: string; podeRecusar: boolean }) {
  const router = useRouter();
  const [nome, setNome] = useState("");
  const [aceite, setAceite] = useState(false);
  const [recusando, setRecusando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [pendente, startTransition] = useTransition();

  if (recusando) {
    return (
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            if (tratarResultado(await recusarOrcamento({ token, motivo }))) router.refresh();
          });
        }}
      >
        <Label htmlFor="motivo">Se puder, conte o motivo (ajuda a retífica a melhorar a proposta)</Label>
        <Textarea id="motivo" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="destructive" disabled={pendente}>
            Confirmar recusa
          </Button>
          <Button type="button" variant="ghost" onClick={() => setRecusando(false)}>
            Voltar
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          if (tratarResultado(await aprovarOrcamento({ token, nome, aceite: aceite as true }))) router.refresh();
        });
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="nome-aprovacao">Seu nome completo</Label>
        <Input id="nome-aprovacao" autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={aceite} onChange={(e) => setAceite(e.target.checked)} />
        <span>
          Li o orçamento e autorizo a execução dos serviços no valor total de <strong>{total}</strong>. Ao aprovar, ficam
          registrados a data, a hora e o endereço IP desta aprovação.
        </span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={pendente || !aceite || nome.trim().length < 3}>
          Aprovar orçamento
        </Button>
        {podeRecusar ? (
          <Button type="button" variant="ghost" onClick={() => setRecusando(true)}>
            Não quero fazer agora
          </Button>
        ) : null}
      </div>
    </form>
  );
}
