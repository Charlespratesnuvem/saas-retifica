"use client";

import { useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { contatoSchema, type ContatoInput } from "@/lib/validation/clientes";
import { adicionarContato, removerContato } from "../actions";

export function ContatoForm({ clienteId }: { clienteId: string }) {
  const vazio: ContatoInput = { cliente_id: clienteId, nome: "", cargo: "", telefone: "", email: "" };
  const form = useForm<ContatoInput>({ resolver: zodResolver(contatoSchema), defaultValues: vazio });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: ContatoInput) {
    if (tratarResultado(await adicionarContato(values), form.setError)) form.reset(vazio);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <FormField id="contato-nome" label="Nome" error={errors.nome?.message}>
        <Input id="contato-nome" aria-invalid={!!errors.nome} {...form.register("nome")} />
      </FormField>
      <FormField id="contato-cargo" label="Cargo" error={errors.cargo?.message}>
        <Input id="contato-cargo" {...form.register("cargo")} />
      </FormField>
      <FormField id="contato-telefone" label="Telefone" error={errors.telefone?.message}>
        <Input id="contato-telefone" type="tel" {...form.register("telefone")} />
      </FormField>
      <FormField id="contato-email" label="E-mail" error={errors.email?.message}>
        <Input id="contato-email" type="email" aria-invalid={!!errors.email} {...form.register("email")} />
      </FormField>
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Salvando…" : "Adicionar contato"}
        </Button>
      </div>
    </form>
  );
}

export function RemoverContatoButton({ id, clienteId, nome }: { id: string; clienteId: string; nome: string }) {
  const [pendente, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`Remover ${nome}`}
      disabled={pendente}
      onClick={() =>
        startTransition(async () => void tratarResultado(await removerContato({ id, cliente_id: clienteId })))
      }
    >
      Remover
    </Button>
  );
}
