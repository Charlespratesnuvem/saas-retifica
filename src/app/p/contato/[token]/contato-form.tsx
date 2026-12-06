"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { tratarResultado } from "@/lib/form";
import { enviarContato } from "./actions";

export function ContatoForm({ token, utm }: { token: string; utm: Record<string, string> }) {
  const [enviado, setEnviado] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pendente, startTransition] = useTransition();

  if (enviado) {
    return (
      <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm" role="status">
        Recebemos o seu contato! Em breve falamos com você pelo WhatsApp.
      </p>
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        startTransition(async () => {
          const r = await enviarContato({
            token,
            nome: String(f.get("nome") ?? ""),
            telefone: String(f.get("telefone") ?? ""),
            motor: String(f.get("motor") ?? ""),
            mensagem: String(f.get("mensagem") ?? ""),
            site: String(f.get("site") ?? ""),
            utm,
          });
          if (!r.ok && r.fieldErrors) {
            setErros(Object.fromEntries(Object.entries(r.fieldErrors).map(([k, v]) => [k, v?.[0] ?? ""])));
          }
          if (tratarResultado(r)) setEnviado(true);
        });
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="nome">Nome</Label>
        <Input id="nome" name="nome" autoComplete="name" required aria-invalid={!!erros.nome} />
        {erros.nome ? <p className="text-sm text-destructive">{erros.nome}</p> : null}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="telefone">WhatsApp</Label>
        <Input id="telefone" name="telefone" inputMode="tel" autoComplete="tel" placeholder="(11) 98888-7777" required aria-invalid={!!erros.telefone} />
        {erros.telefone ? <p className="text-sm text-destructive">{erros.telefone}</p> : null}
      </div>
      <div className="grid gap-2">
        <Label htmlFor="motor">Qual motor?</Label>
        <Input id="motor" name="motor" placeholder="Ex.: MWM 4.10, Fire 1.0, OM 366" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="mensagem">O que está acontecendo?</Label>
        <Textarea id="mensagem" name="mensagem" rows={3} />
      </div>
      <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
        <label htmlFor="site">Não preencha</label>
        <input id="site" name="site" tabIndex={-1} autoComplete="off" />
      </div>
      <Button type="submit" size="lg" disabled={pendente}>
        {pendente ? "Enviando…" : "Quero um orçamento"}
      </Button>
    </form>
  );
}
