"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { CANAIS, CANAL_LABEL } from "@/lib/vendas";
import { leadSchema, type LeadInput } from "@/lib/validation/vendas";
import { salvarLead } from "../actions";

export const LEAD_VAZIO: LeadInput = {
  nome: "",
  telefone: "",
  email: "",
  empresa: "",
  motor: "",
  mensagem: "",
  canal: "whatsapp",
  utm_source: "",
  utm_medium: "",
  utm_campaign: "",
  utm_content: "",
  utm_term: "",
};

export function LeadForm({ id, valores, podeEditar = true }: { id?: string; valores?: LeadInput; podeEditar?: boolean }) {
  const router = useRouter();
  const form = useForm<LeadInput, unknown, z.output<typeof leadSchema>>({
    resolver: zodResolver(leadSchema),
    defaultValues: valores ?? LEAD_VAZIO,
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  async function onSubmit() {
    const r = await salvarLead(id ?? null, form.getValues());
    if (tratarResultado(r, form.setError) && r.ok) {
      if (!id && r.data) router.push(`/vendas/leads/${r.data.id}`);
      else form.reset(form.getValues());
    }
  }

  const campo = (nome: keyof LeadInput, label: string, props?: React.ComponentProps<"input">) => (
    <FormField id={nome} label={label} error={errors[nome]?.message}>
      <Input id={nome} aria-invalid={!!errors[nome]} {...props} {...form.register(nome)} />
    </FormField>
  );

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
      <fieldset disabled={isSubmitting || !podeEditar} className="grid gap-4 sm:grid-cols-2">
        {campo("nome", "Nome")}
        {campo("telefone", "Telefone / WhatsApp", { inputMode: "tel", placeholder: "(11) 98888-7777" })}
        {campo("email", "E-mail", { type: "email" })}
        {campo("empresa", "Empresa ou oficina")}
        {campo("motor", "Motor", { placeholder: "Ex.: MWM 4.10 do caminhão" })}
        <FormField id="canal" label="Canal" error={errors.canal?.message}>
          <NativeSelect id="canal" {...form.register("canal")}>
            {CANAIS.map((c) => (
              <option key={c} value={c}>
                {CANAL_LABEL[c]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <div className="sm:col-span-2">
          <FormField id="mensagem" label="O que o cliente pediu" error={errors.mensagem?.message}>
            <Textarea id="mensagem" rows={3} {...form.register("mensagem")} />
          </FormField>
        </div>
        <details className="sm:col-span-2" open={Boolean(valores?.utm_source || valores?.utm_campaign)}>
          <summary className="cursor-pointer text-sm text-muted-foreground">Origem da campanha (UTM)</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            {campo("utm_source", "utm_source")}
            {campo("utm_medium", "utm_medium")}
            {campo("utm_campaign", "utm_campaign")}
            {campo("utm_content", "utm_content")}
            {campo("utm_term", "utm_term")}
          </div>
        </details>
      </fieldset>
      {podeEditar ? (
        <div>
          <Button type="submit" disabled={isSubmitting || (!!id && !isDirty)}>
            {isSubmitting ? "Salvando…" : id ? "Salvar lead" : "Cadastrar lead"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
