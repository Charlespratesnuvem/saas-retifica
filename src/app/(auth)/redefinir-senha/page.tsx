"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { redefinirSenhaSchema, type RedefinirSenhaInput } from "@/lib/validation/schemas";
import { redefinirSenha } from "../actions";

export default function RedefinirSenhaPage() {
  const form = useForm<RedefinirSenhaInput>({
    resolver: zodResolver(redefinirSenhaSchema),
    defaultValues: { senha: "", confirmacao: "" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: RedefinirSenhaInput) {
    tratarResultado(await redefinirSenha(values), form.setError);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Nova senha</CardTitle>
        <CardDescription>Escolha a nova senha de acesso.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
          <FormField id="senha" label="Nova senha" hint="Pelo menos 8 caracteres." error={errors.senha?.message}>
            <Input
              id="senha"
              type="password"
              autoComplete="new-password"
              aria-invalid={!!errors.senha}
              {...form.register("senha")}
            />
          </FormField>
          <FormField id="confirmacao" label="Repita a nova senha" error={errors.confirmacao?.message}>
            <Input
              id="confirmacao"
              type="password"
              autoComplete="new-password"
              aria-invalid={!!errors.confirmacao}
              {...form.register("confirmacao")}
            />
          </FormField>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Salvando…" : "Salvar nova senha"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
