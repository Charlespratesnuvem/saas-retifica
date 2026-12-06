"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { empresaCompletaSchema, type EmpresaCompletaInput } from "@/lib/validation/schemas";
import { atualizarEmpresa } from "./actions";

type Campo = keyof EmpresaCompletaInput;

const CAMPOS: { nome: Campo; label: string; className?: string; props?: React.ComponentProps<"input"> }[] = [
  { nome: "nome_fantasia", label: "Nome da retífica", className: "sm:col-span-2" },
  { nome: "razao_social", label: "Razão social", className: "sm:col-span-2" },
  { nome: "cnpj", label: "CNPJ", props: { inputMode: "numeric" } },
  { nome: "telefone", label: "Telefone", props: { type: "tel" } },
  { nome: "email", label: "E-mail", className: "sm:col-span-2", props: { type: "email" } },
  { nome: "cep", label: "CEP", props: { inputMode: "numeric" } },
  { nome: "logradouro", label: "Logradouro" },
  { nome: "numero", label: "Número" },
  { nome: "complemento", label: "Complemento" },
  { nome: "bairro", label: "Bairro" },
  { nome: "cidade", label: "Cidade" },
  { nome: "uf", label: "UF", props: { maxLength: 2 } },
  { nome: "codigo_ibge", label: "Código IBGE da cidade", props: { inputMode: "numeric" } },
];

export function EmpresaCompletaForm({
  valores,
  podeEditar,
}: {
  valores: EmpresaCompletaInput;
  podeEditar: boolean;
}) {
  const form = useForm<EmpresaCompletaInput>({
    resolver: zodResolver(empresaCompletaSchema),
    defaultValues: valores,
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  async function onSubmit(values: EmpresaCompletaInput) {
    if (tratarResultado(await atualizarEmpresa(values), form.setError)) form.reset(values);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
      <fieldset disabled={!podeEditar || isSubmitting} className="grid gap-4 sm:grid-cols-2">
        {CAMPOS.map(({ nome, label, className, props }) => (
          <div key={nome} className={className}>
            <FormField id={nome} label={label} error={errors[nome]?.message}>
              <Input id={nome} aria-invalid={!!errors[nome]} {...props} {...form.register(nome)} />
            </FormField>
          </div>
        ))}
      </fieldset>
      {podeEditar ? (
        <div>
          <Button type="submit" disabled={isSubmitting || !isDirty}>
            {isSubmitting ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Somente dono ou administrador podem alterar estes dados.</p>
      )}
    </form>
  );
}
