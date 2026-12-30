"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { BuscaPorRua, DICA_CEP, DICA_CNPJ, useCep, useCnpj, type CampoEndereco } from "@/components/busca-cadastro";
import {
  clienteSchema,
  INDICADORES_IE,
  INDICADOR_IE_LABEL,
  TIPOS_CLIENTE,
  TIPO_CLIENTE_LABEL,
  type ClienteInput,
} from "@/lib/validation/clientes";
import { atualizarCliente, criarCliente } from "./actions";

type Campo = keyof ClienteInput;

export const CLIENTE_VAZIO: ClienteInput = {
  tipo: "pf",
  nome: "",
  razao_social: "",
  cpf_cnpj: "",
  ie: "",
  indicador_ie: "9",
  im: "",
  email: "",
  telefone: "",
  whatsapp: "",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
  codigo_ibge: "",
  observacoes: "",
};

export function ClienteForm({
  id,
  valores,
  podeEditar = true,
  leadId,
  aoCriar,
}: {
  id?: string;
  valores?: ClienteInput;
  podeEditar?: boolean;
  /** Ao cadastrar a partir de um lead, o cliente já fica ligado a ele. */
  leadId?: string;
  /** Cadastro dentro de outra tela (abertura da OS): segue nela em vez de ir para o cliente. */
  aoCriar?: (cliente: { id: string; nome: string; tipo: ClienteInput["tipo"] }) => void;
}) {
  const router = useRouter();
  const form = useForm<ClienteInput>({
    resolver: zodResolver(clienteSchema),
    defaultValues: valores ?? CLIENTE_VAZIO,
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  const tipo = useWatch({ control: form.control, name: "tipo" });
  const pj = tipo !== "pf";
  const acesso = {
    ler: (campo: CampoEndereco) => String(form.getValues(campo) ?? ""),
    gravar: (campo: CampoEndereco, valor: string) =>
      form.setValue(campo, valor, { shouldDirty: true, shouldValidate: true }),
  };
  const cep = useCep(acesso, valores?.cep ?? "");
  const cnpj = useCnpj(id ? (valores?.cpf_cnpj ?? "") : "", (d) => {
    // Só completa o que está vazio: o que já foi digitado fica.
    const vazio = (campo: Campo) => !String(form.getValues(campo) ?? "").trim();
    const completar = (campo: Campo, valor: string) => {
      if (valor && vazio(campo)) form.setValue(campo, valor, { shouldDirty: true, shouldValidate: true });
    };
    completar("nome", d.nome_fantasia || d.razao_social);
    completar("razao_social", d.razao_social);
    completar("email", d.email);
    completar("telefone", d.telefone);
    // O endereço entra inteiro ou não entra, para não misturar dois lugares.
    if (vazio("cep") && vazio("logradouro") && d.cep) {
      for (const c of ["cep", "logradouro", "numero", "complemento", "bairro", "cidade", "uf", "codigo_ibge"] as const) completar(c, d[c]);
      cep.aceitar(d.cep);
    }
  });
  // CNPJ que já veio digitado da busca da OS.
  const cnpjInicial = useRef(id || valores?.tipo === "pf" ? "" : (valores?.cpf_cnpj ?? ""));
  const buscarInicial = useEffectEvent(() => {
    if (cnpjInicial.current) void cnpj.aoSair(cnpjInicial.current);
  });
  useEffect(() => buscarInicial(), []);
  const contribuinte = useWatch({ control: form.control, name: "indicador_ie" }) === "1";

  async function onSubmit(values: ClienteInput) {
    if (id) {
      if (tratarResultado(await atualizarCliente(id, values), form.setError)) {
        form.reset(values);
        router.refresh();
      }
      return;
    }
    const resultado = await criarCliente(values, leadId);
    if (tratarResultado(resultado, form.setError) && resultado.ok && resultado.data) {
      if (aoCriar) return aoCriar({ id: resultado.data.id, nome: values.nome.trim(), tipo: values.tipo });
      router.push(`/clientes/${resultado.data.id}?aba=motores`);
    }
  }

  const dica: Partial<Record<Campo, string | undefined>> = {
    cep: cep.aviso ?? DICA_CEP,
    cpf_cnpj: pj ? (cnpj.aviso ?? DICA_CNPJ) : undefined,
  };
  const aoSairDoCampo = (nome: Campo, valor: string) => {
    if (nome === "cep") void cep.aoSair();
    if (nome === "cpf_cnpj" && pj) void cnpj.aoSair(valor);
  };

  const campo = (nome: Campo, label: string, props?: React.ComponentProps<"input">, className?: string) => (
    <div className={className}>
      <FormField id={nome} label={label} error={errors[nome]?.message} hint={dica[nome]}>
        <Input
          id={nome}
          aria-invalid={!!errors[nome]}
          {...props}
          {...form.register(nome, { onBlur: (e) => aoSairDoCampo(nome, String(e.target.value)) })}
        />
      </FormField>
    </div>
  );

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-6" noValidate>
      <fieldset disabled={!podeEditar || isSubmitting} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <FormField id="tipo" label="Tipo de cliente" error={errors.tipo?.message}>
            <NativeSelect id="tipo" {...form.register("tipo")}>
              {TIPOS_CLIENTE.map((t) => (
                <option key={t} value={t}>
                  {TIPO_CLIENTE_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        {campo("nome", pj ? "Nome fantasia" : "Nome completo", { autoComplete: "off" }, "sm:col-span-2")}
        {pj ? campo("razao_social", "Razão social", undefined, "sm:col-span-2") : null}
        {campo("cpf_cnpj", pj ? "CNPJ" : "CPF", { inputMode: pj ? "text" : "numeric" })}
        <FormField id="indicador_ie" label="ICMS" error={errors.indicador_ie?.message}>
          <NativeSelect id="indicador_ie" {...form.register("indicador_ie")}>
            {INDICADORES_IE.map((i) => (
              <option key={i} value={i}>
                {INDICADOR_IE_LABEL[i]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {pj || contribuinte ? campo("ie", "Inscrição estadual") : null}
        {pj ? campo("im", "Inscrição municipal") : null}
        {campo("telefone", "Telefone", { type: "tel" })}
        {campo("whatsapp", "WhatsApp", { type: "tel" })}
        {campo("email", "E-mail", { type: "email" }, "sm:col-span-2")}
      </fieldset>

      <fieldset disabled={!podeEditar || isSubmitting} className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Endereço</legend>
        {campo("cep", "CEP", { inputMode: "numeric" }, undefined)}
        <BuscaPorRua acesso={acesso} aoEscolher={(c) => cep.aceitar(c, "Endereço preenchido. Falta o número.")} />
        {campo("logradouro", "Logradouro", undefined, "sm:col-span-2")}
        {campo("numero", "Número")}
        {campo("complemento", "Complemento")}
        {campo("bairro", "Bairro")}
        {campo("cidade", "Cidade")}
        {campo("uf", "UF", { maxLength: 2 })}
        {campo("codigo_ibge", "Código IBGE da cidade", { inputMode: "numeric" })}
      </fieldset>

      <fieldset disabled={!podeEditar || isSubmitting}>
        <FormField id="observacoes" label="Observações" error={errors.observacoes?.message}>
          <Textarea id="observacoes" {...form.register("observacoes")} />
        </FormField>
      </fieldset>

      {podeEditar ? (
        <div>
          <Button type="submit" disabled={isSubmitting || (!!id && !isDirty)}>
            {isSubmitting ? "Salvando…" : id ? "Salvar" : "Cadastrar cliente"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
