"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { empresaSchema, type EmpresaInput } from "@/lib/validation/schemas";
import { criarEmpresa } from "./actions";

export function EmpresaForm() {
  const form = useForm<EmpresaInput>({
    resolver: zodResolver(empresaSchema),
    defaultValues: { nome_fantasia: "", razao_social: "", cnpj: "", telefone: "", email: "" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: EmpresaInput) {
    tratarResultado(await criarEmpresa(values), form.setError);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
      <FormField id="nome_fantasia" label="Nome da retífica" error={errors.nome_fantasia?.message}>
        <Input id="nome_fantasia" aria-invalid={!!errors.nome_fantasia} {...form.register("nome_fantasia")} />
      </FormField>
      <FormField id="razao_social" label="Razão social (opcional)" error={errors.razao_social?.message}>
        <Input id="razao_social" {...form.register("razao_social")} />
      </FormField>
      <FormField id="cnpj" label="CNPJ (opcional)" error={errors.cnpj?.message}>
        <Input id="cnpj" inputMode="numeric" aria-invalid={!!errors.cnpj} {...form.register("cnpj")} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="telefone" label="Telefone (opcional)" error={errors.telefone?.message}>
          <Input id="telefone" type="tel" autoComplete="tel" {...form.register("telefone")} />
        </FormField>
        <FormField id="email" label="E-mail da empresa (opcional)" error={errors.email?.message}>
          <Input id="email" type="email" aria-invalid={!!errors.email} {...form.register("email")} />
        </FormField>
      </div>
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Salvando…" : "Começar a usar"}
      </Button>
    </form>
  );
}
