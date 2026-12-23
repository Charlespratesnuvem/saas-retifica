"use client";

import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { CATEGORIAS, type TipoLancamento } from "@/lib/financeiro";
import { lancamentoSchema, type LancamentoInput } from "@/lib/validation/financeiro";
import { criarLancamento } from "../actions";

export function LancamentoForm({
  tipo,
  pessoas,
  hoje,
}: {
  tipo: TipoLancamento;
  pessoas: { id: string; nome: string }[];
  hoje: string;
}) {
  const router = useRouter();
  const form = useForm<LancamentoInput, unknown, z.output<typeof lancamentoSchema>>({
    resolver: zodResolver(lancamentoSchema),
    defaultValues: {
      tipo,
      descricao: "",
      categoria: tipo === "receber" ? "venda_avulsa" : "",
      valor: "",
      vencimento: hoje,
      modo: "unico",
      quantidade: 2,
      cliente_id: "",
      fornecedor_id: "",
      observacao: "",
    },
  });
  const { errors, isSubmitting } = form.formState;
  const modo = useWatch({ control: form.control, name: "modo" });
  const campoPessoa = tipo === "receber" ? "cliente_id" : "fornecedor_id";

  async function onSubmit() {
    const r = await criarLancamento(form.getValues());
    if (tratarResultado(r, form.setError) && r.ok) {
      router.push(form.getValues("modo") === "unico" ? `/financeiro/${r.data!.id}` : `/financeiro${tipo === "pagar" ? "?tipo=pagar" : ""}`);
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate aria-label="Nova conta">
      <div className="sm:col-span-2">
        <FormField id="conta-descricao" label="Descrição" error={errors.descricao?.message}>
          <Input id="conta-descricao" placeholder={tipo === "receber" ? "Ex.: venda de bloco usado" : "Ex.: aluguel do galpão"} {...form.register("descricao")} />
        </FormField>
      </div>
      <FormField id="conta-categoria" label="Categoria" error={errors.categoria?.message}>
        <NativeSelect id="conta-categoria" {...form.register("categoria")}>
          <option value="">Escolha</option>
          {Object.entries(CATEGORIAS[tipo]).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField
        id="conta-pessoa"
        label={tipo === "receber" ? "Cliente" : "Fornecedor"}
        error={errors[campoPessoa]?.message}
        hint={tipo === "receber" ? "Necessário para cobrar online" : undefined}
      >
        <NativeSelect id="conta-pessoa" {...form.register(campoPessoa)}>
          <option value="">Não informado</option>
          {pessoas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField id="conta-modo" label="Pagamento" error={errors.modo?.message}>
        <NativeSelect id="conta-modo" {...form.register("modo")}>
          <option value="unico">Uma vez só</option>
          <option value="parcelado">Parcelado (divide o valor)</option>
          <option value="repetir">Repete todo mês (mesmo valor)</option>
        </NativeSelect>
      </FormField>
      {modo !== "unico" ? (
        <FormField id="conta-quantidade" label={modo === "parcelado" ? "Parcelas" : "Por quantos meses"} error={errors.quantidade?.message}>
          <Input id="conta-quantidade" type="number" min={2} max={60} {...form.register("quantidade")} />
        </FormField>
      ) : (
        <div className="hidden sm:block" />
      )}
      <FormField id="conta-valor" label={modo === "parcelado" ? "Valor total (R$)" : "Valor (R$)"} error={errors.valor?.message}>
        <Input id="conta-valor" inputMode="decimal" {...form.register("valor")} />
      </FormField>
      <FormField id="conta-vencimento" label={modo === "unico" ? "Vencimento" : "Primeiro vencimento"} error={errors.vencimento?.message}>
        <Input id="conta-vencimento" type="date" {...form.register("vencimento")} />
      </FormField>
      <div className="sm:col-span-2">
        <FormField id="conta-observacao" label="Observação" error={errors.observacao?.message}>
          <Textarea id="conta-observacao" rows={2} {...form.register("observacao")} />
        </FormField>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Salvando…" : "Lançar conta"}
        </Button>
      </div>
    </form>
  );
}
