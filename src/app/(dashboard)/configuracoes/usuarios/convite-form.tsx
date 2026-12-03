"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { conviteSchema, PAPEIS_CONVIDAVEIS, PAPEL_LABEL, type ConviteInput } from "@/lib/validation/schemas";
import { convidarUsuario } from "./actions";

export function ConviteForm() {
  const form = useForm<ConviteInput>({
    resolver: zodResolver(conviteSchema),
    defaultValues: { email: "", role: "atendente" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: ConviteInput) {
    if (tratarResultado(await convidarUsuario(values), form.setError)) form.reset();
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-[1fr_220px_auto] sm:items-end" noValidate>
      <FormField id="convite-email" label="E-mail" error={errors.email?.message}>
        <Input id="convite-email" type="email" aria-invalid={!!errors.email} {...form.register("email")} />
      </FormField>
      <FormField id="convite-role" label="Papel" error={errors.role?.message}>
        <NativeSelect id="convite-role" {...form.register("role")}>
          {PAPEIS_CONVIDAVEIS.map((p) => (
            <option key={p} value={p}>
              {PAPEL_LABEL[p]}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Enviando…" : "Enviar convite"}
      </Button>
    </form>
  );
}
