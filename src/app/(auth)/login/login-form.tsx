"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { loginSchema, type LoginInput } from "@/lib/validation/schemas";
import { entrar } from "../actions";

const ERROS: Record<string, string> = {
  "link-invalido": "O link expirou ou já foi usado. Tente novamente.",
};

export function LoginForm() {
  const params = useSearchParams();
  const next = params.get("next") ?? undefined;
  const erro = params.get("erro");

  useEffect(() => {
    if (erro && ERROS[erro]) toast.error(ERROS[erro]);
  }, [erro]);

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", senha: "", next },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: LoginInput) {
    tratarResultado(await entrar(values), form.setError);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
      <FormField id="email" label="E-mail" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
      </FormField>
      <FormField id="senha" label="Senha" error={errors.senha?.message}>
        <Input
          id="senha"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.senha}
          {...form.register("senha")}
        />
      </FormField>
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  );
}
