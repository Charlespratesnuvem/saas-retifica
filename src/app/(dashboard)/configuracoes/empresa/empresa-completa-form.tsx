"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { BuscaPorRua, DICA_CEP, DICA_CNPJ, useCep, useCnpj, type CampoEndereco } from "@/components/busca-cadastro";
import { tratarResultado } from "@/lib/form";
import { empresaCompletaSchema, type EmpresaCompletaInput } from "@/lib/validation/schemas";
import { atualizarEmpresa } from "./actions";

type Campo = keyof EmpresaCompletaInput;

const CAMPOS: { nome: Campo; label: string; className?: string; props?: React.ComponentProps<"input"> }[] = [
  { nome: "nome_fantasia", label: "Nome da retífica", className: "sm:col-span-2" },
  { nome: "razao_social", label: "Razão social", className: "sm:col-span-2" },
  { nome: "cnpj", label: "CNPJ" },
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

  const acesso = {
    ler: (campo: CampoEndereco) => String(form.getValues(campo) ?? ""),
    gravar: (campo: CampoEndereco, valor: string) =>
      form.setValue(campo, valor, { shouldDirty: true, shouldValidate: true }),
  };
  const cep = useCep(acesso, valores.cep ?? "");
  const cnpj = useCnpj(valores.cnpj ?? "", (d) => {
    const vazio = (campo: Campo) => !String(form.getValues(campo) ?? "").trim();
    const completar = (campo: Campo, valor: string) => {
      if (valor && vazio(campo)) form.setValue(campo, valor, { shouldDirty: true, shouldValidate: true });
    };
    completar("razao_social", d.razao_social);
    completar("email", d.email);
    completar("telefone", d.telefone);
    if (vazio("cep") && vazio("logradouro") && d.cep) {
      for (const c of ["cep", "logradouro", "numero", "complemento", "bairro", "cidade", "uf", "codigo_ibge"] as const) completar(c, d[c]);
      cep.aceitar(d.cep);
    }
  });
  const dica: Partial<Record<Campo, string | undefined>> = {
    cep: cep.aviso ?? DICA_CEP,
    cnpj: cnpj.aviso ?? DICA_CNPJ,
  };

  async function onSubmit(values: EmpresaCompletaInput) {
    if (tratarResultado(await atualizarEmpresa(values), form.setError)) form.reset(values);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
      <fieldset disabled={!podeEditar || isSubmitting} className="grid gap-4 sm:grid-cols-2">
        {CAMPOS.map(({ nome, label, className, props }) => (
          <div key={nome} className={className}>
            <FormField id={nome} label={label} error={errors[nome]?.message} hint={dica[nome]}>
              <Input
                id={nome}
                aria-invalid={!!errors[nome]}
                {...props}
                {...form.register(nome, {
                  onBlur: (e) => {
                    if (nome === "cep") void cep.aoSair();
                    if (nome === "cnpj") void cnpj.aoSair(String(e.target.value));
                  },
                })}
              />
            </FormField>
          </div>
        ))}
        <BuscaPorRua acesso={acesso} aoEscolher={(c) => cep.aceitar(c, "Endereço preenchido. Falta o número.")} />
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
