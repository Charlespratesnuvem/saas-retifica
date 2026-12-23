"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions";
import { tratarResultado } from "@/lib/form";

type Erros = Record<string, string | undefined>;

/**
 * Formulário curto ligado a uma Server Action: envia os campos, mostra o toast
 * e entrega os erros por campo. A validação fica toda no servidor.
 */
export function FormAcao({
  acao,
  rotulo,
  enviando = "Salvando…",
  nome,
  className = "grid gap-3 sm:grid-cols-2",
  variante,
  limpar = false,
  desativado = false,
  aoConcluir,
  children,
}: {
  acao: (dados: FormData) => Promise<ActionResult<unknown>>;
  rotulo: string;
  enviando?: string;
  /** Nome acessível do formulário. */
  nome: string;
  className?: string;
  variante?: React.ComponentProps<typeof Button>["variant"];
  limpar?: boolean;
  desativado?: boolean;
  aoConcluir?: (dados: unknown) => void;
  children: (erros: Erros) => React.ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [erros, setErros] = useState<Erros>({});
  const [pendente, startTransition] = useTransition();

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const dados = new FormData(e.currentTarget);
    startTransition(async () => {
      const r = await acao(dados);
      setErros(r.ok ? {} : Object.fromEntries(Object.entries(r.fieldErrors ?? {}).map(([k, v]) => [k, v?.[0]])));
      if (!tratarResultado(r) || !r.ok) return;
      if (limpar) ref.current?.reset();
      aoConcluir?.(r.data);
    });
  }

  return (
    <form ref={ref} onSubmit={enviar} className={className} aria-label={nome} noValidate>
      <fieldset disabled={pendente || desativado} className="contents">
        {children(erros)}
      </fieldset>
      {desativado ? null : (
        <div className="col-span-full">
          <Button type="submit" variant={variante} disabled={pendente}>
            {pendente ? enviando : rotulo}
          </Button>
        </div>
      )}
    </form>
  );
}

/** Botão ligado a uma Server Action, com confirmação opcional na própria tela. */
export function BotaoAcao({
  acao,
  children,
  confirmar,
  variante = "outline",
  tamanho = "sm",
  aoConcluir,
}: {
  acao: () => Promise<ActionResult<unknown>>;
  children: React.ReactNode;
  confirmar?: string;
  variante?: React.ComponentProps<typeof Button>["variant"];
  tamanho?: React.ComponentProps<typeof Button>["size"];
  aoConcluir?: (dados: unknown) => void;
}) {
  const [perguntando, setPerguntando] = useState(false);
  const [pendente, startTransition] = useTransition();
  const executar = () =>
    startTransition(async () => {
      const r = await acao();
      setPerguntando(false);
      if (tratarResultado(r) && r.ok) aoConcluir?.(r.data);
    });
  if (perguntando) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-sm">
        {confirmar}
        <Button type="button" size={tamanho} variant={variante === "outline" ? "default" : variante} disabled={pendente} onClick={executar}>
          {pendente ? "Aguarde…" : "Confirmar"}
        </Button>
        <Button type="button" size={tamanho} variant="ghost" disabled={pendente} onClick={() => setPerguntando(false)}>
          Voltar
        </Button>
      </span>
    );
  }
  return (
    <Button
      type="button"
      size={tamanho}
      variant={variante}
      disabled={pendente}
      onClick={() => (confirmar ? setPerguntando(true) : executar())}
    >
      {pendente ? "Aguarde…" : children}
    </Button>
  );
}
