"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { cadastroSchema, type CadastroInput } from "@/lib/validation/schemas";
import { cadastrar } from "../actions";

export function CadastroForm() {
  const next = useSearchParams().get("next") ?? undefined;
  const [enviado, setEnviado] = useState(false);

  const form = useForm<CadastroInput>({
    resolver: zodResolver(cadastroSchema),
    defaultValues: { nome: "", email: "", senha: "", next },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: CadastroInput) {
    if (tratarResultado(await cadastrar(values), form.setError)) setEnviado(true);
  }

  if (enviado) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-md border p-4 text-sm">
        <MailCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
        <p>Enviamos um link de confirmação para {form.getValues("email")}. Abra o e-mail para ativar sua conta.</p>
      </div>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
      <FormField id="nome" label="Seu nome" error={errors.nome?.message}>
        <Input id="nome" autoComplete="name" aria-invalid={!!errors.nome} {...form.register("nome")} />
      </FormField>
      <FormField id="email" label="E-mail" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
      </FormField>
      <FormField id="senha" label="Senha" hint="Pelo menos 8 caracteres." error={errors.senha?.message}>
        <Input
          id="senha"
          type="password"
          autoComplete="new-password"
          aria-invalid={!!errors.senha}
          {...form.register("senha")}
        />
      </FormField>
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Criando conta…" : "Criar conta"}
      </Button>
    </form>
  );
}
