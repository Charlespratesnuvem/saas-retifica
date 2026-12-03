"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { recuperarSenhaSchema, type RecuperarSenhaInput } from "@/lib/validation/schemas";
import { recuperarSenha } from "../actions";

export default function RecuperarSenhaPage() {
  const [enviado, setEnviado] = useState(false);
  const form = useForm<RecuperarSenhaInput>({
    resolver: zodResolver(recuperarSenhaSchema),
    defaultValues: { email: "" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: RecuperarSenhaInput) {
    if (tratarResultado(await recuperarSenha(values), form.setError)) setEnviado(true);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recuperar senha</CardTitle>
        <CardDescription>Enviaremos um link para você criar uma nova senha.</CardDescription>
      </CardHeader>
      <CardContent>
        {enviado ? (
          <p role="status" className="text-sm">
            Se o e-mail estiver cadastrado, o link chega em alguns minutos. Confira também a caixa de spam.
          </p>
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
            <FormField id="email" label="E-mail" error={errors.email?.message}>
              <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
            </FormField>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Enviando…" : "Enviar link"}
            </Button>
          </form>
        )}
      </CardContent>
      <CardFooter className="text-sm">
        <Link href="/login" className="text-muted-foreground underline-offset-4 hover:underline">
          Voltar para o login
        </Link>
      </CardFooter>
    </Card>
  );
}
