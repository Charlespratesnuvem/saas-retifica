"use client";

import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { CATEGORIAS, FORMA_LABEL, FORMAS_PAGAMENTO, type TipoLancamento } from "@/lib/financeiro";
import { moeda, numeroBrLivre } from "@/lib/vendas";
import {
  baixaSchema,
  editarSchema,
  parcelarSchema,
  type BaixaInput,
  type EditarInput,
  type ParcelarInput,
} from "@/lib/validation/financeiro";
import { baixarLancamento, cancelarLancamento, desfazerBaixa, editarLancamento, parcelarLancamento } from "../actions";

export function RegistrarPagamento({ id, valor, hoje }: { id: string; valor: number; hoje: string }) {
  const form = useForm<BaixaInput, unknown, z.output<typeof baixaSchema>>({
    resolver: zodResolver(baixaSchema),
    defaultValues: { id, valor: valor.toFixed(2).replace(".", ","), data: hoje, forma: "pix", restante: undefined },
  });
  const { errors, isSubmitting } = form.formState;
  const digitado = numeroBrLivre(String(useWatch({ control: form.control, name: "valor" }) ?? ""));
  const falta = digitado !== null && digitado > 0 && digitado < valor ? valor - digitado : 0;

  async function onSubmit() {
    const v = form.getValues();
    if (falta > 0 && !v.restante) {
      form.setError("restante", { message: "Escolha o que fazer com o restante" });
      return;
    }
    tratarResultado(await baixarLancamento({ ...v, restante: falta > 0 ? v.restante : undefined }), form.setError);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-3 sm:grid-cols-3" noValidate aria-label="Registrar pagamento">
      <FormField id="baixa-valor" label="Valor (R$)" error={errors.valor?.message}>
        <Input id="baixa-valor" inputMode="decimal" {...form.register("valor")} />
      </FormField>
      <FormField id="baixa-data" label="Data" error={errors.data?.message}>
        <Input id="baixa-data" type="date" max={hoje} {...form.register("data")} />
      </FormField>
      <FormField id="baixa-forma" label="Forma" error={errors.forma?.message}>
        <NativeSelect id="baixa-forma" {...form.register("forma")}>
          {FORMAS_PAGAMENTO.map((f) => (
            <option key={f} value={f}>
              {FORMA_LABEL[f]}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {falta > 0 ? (
        <fieldset className="grid gap-2 text-sm sm:col-span-3">
          <legend className="mb-1 font-medium">Faltam {moeda(falta)}. O que fazer com o restante?</legend>
          <label className="flex items-center gap-2">
            <input type="radio" value="aberto" {...form.register("restante")} />
            Continua em aberto
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" value="desconto" {...form.register("restante")} />
            Foi desconto
          </label>
          {errors.restante?.message ? (
            <p role="alert" className="text-destructive">
              {errors.restante.message}
            </p>
          ) : null}
        </fieldset>
      ) : null}
      <div className="sm:col-span-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Registrando…" : "Confirmar pagamento"}
        </Button>
      </div>
    </form>
  );
}

export function Parcelar({ id, vencimento }: { id: string; vencimento: string }) {
  const form = useForm<ParcelarInput, unknown, z.output<typeof parcelarSchema>>({
    resolver: zodResolver(parcelarSchema),
    defaultValues: { id, entrada: "", quantidade: 2, primeiro_vencimento: vencimento },
  });
  const { errors, isSubmitting } = form.formState;
  return (
    <form
      onSubmit={form.handleSubmit(async () => void tratarResultado(await parcelarLancamento(form.getValues()), form.setError))}
      className="grid gap-3 sm:grid-cols-3"
      noValidate
      aria-label="Parcelar conta"
    >
      <FormField id="parc-entrada" label="Entrada hoje (R$)" error={errors.entrada?.message} hint="Deixe vazio se não houver">
        <Input id="parc-entrada" inputMode="decimal" {...form.register("entrada")} />
      </FormField>
      <FormField id="parc-quantidade" label="Parcelas" error={errors.quantidade?.message}>
        <Input id="parc-quantidade" type="number" min={1} max={60} {...form.register("quantidade")} />
      </FormField>
      <FormField id="parc-primeiro" label="Primeira parcela em" error={errors.primeiro_vencimento?.message}>
        <Input id="parc-primeiro" type="date" {...form.register("primeiro_vencimento")} />
      </FormField>
      <div className="sm:col-span-3">
        <Button type="submit" variant="outline" disabled={isSubmitting}>
          {isSubmitting ? "Parcelando…" : "Parcelar"}
        </Button>
      </div>
    </form>
  );
}

export function Editar({ tipo, valores, valorFixo }: { tipo: TipoLancamento; valores: EditarInput; valorFixo: boolean }) {
  const form = useForm<EditarInput, unknown, z.output<typeof editarSchema>>({
    resolver: zodResolver(editarSchema),
    defaultValues: valores,
  });
  const { errors, isSubmitting } = form.formState;
  return (
    <form
      onSubmit={form.handleSubmit(async () => void tratarResultado(await editarLancamento(form.getValues()), form.setError))}
      className="grid gap-3 sm:grid-cols-2"
      noValidate
      aria-label="Editar conta"
    >
      <FormField id="edit-descricao" label="Descrição" error={errors.descricao?.message}>
        <Input id="edit-descricao" {...form.register("descricao")} />
      </FormField>
      <FormField id="edit-categoria" label="Categoria" error={errors.categoria?.message}>
        <NativeSelect id="edit-categoria" {...form.register("categoria")}>
          {Object.entries(CATEGORIAS[tipo]).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField id="edit-valor" label="Valor (R$)" error={errors.valor?.message}>
        <Input id="edit-valor" inputMode="decimal" readOnly={valorFixo} className={valorFixo ? "bg-muted" : undefined} {...form.register("valor")} />
      </FormField>
      <FormField id="edit-vencimento" label="Vencimento" error={errors.vencimento?.message}>
        <Input id="edit-vencimento" type="date" {...form.register("vencimento")} />
      </FormField>
      <div className="sm:col-span-2">
        <FormField id="edit-observacao" label="Observação" error={errors.observacao?.message}>
          <Textarea id="edit-observacao" rows={2} {...form.register("observacao")} />
        </FormField>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" variant="outline" disabled={isSubmitting}>
          {isSubmitting ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </form>
  );
}

const TEXTOS = {
  cancelar: { abrir: "Cancelar conta", rotulo: "Motivo do cancelamento", confirmar: "Confirmar cancelamento" },
  desfazer: { abrir: "Desfazer pagamento", rotulo: "Motivo para desfazer", confirmar: "Confirmar" },
} as const;

export function ComMotivo({ id, acao }: { id: string; acao: keyof typeof TEXTOS }) {
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [pendente, startTransition] = useTransition();
  const t = TEXTOS[acao];
  if (!aberto) {
    return (
      <div>
        <Button variant="ghost" size="sm" onClick={() => setAberto(true)}>
          {t.abrir}
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const r = await (acao === "cancelar" ? cancelarLancamento : desfazerBaixa)({ id, motivo });
          if (tratarResultado(r)) setAberto(false);
        });
      }}
    >
      <Input aria-label={t.rotulo} placeholder={t.rotulo} value={motivo} onChange={(e) => setMotivo(e.target.value)} className="w-64" autoFocus />
      <Button type="submit" variant="destructive" size="sm" disabled={pendente || motivo.trim().length < 3}>
        {t.confirmar}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setAberto(false)}>
        Voltar
      </Button>
    </form>
  );
}
