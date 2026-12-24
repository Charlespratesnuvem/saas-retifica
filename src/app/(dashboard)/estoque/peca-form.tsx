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
import { CONDICOES, CONDICAO_LABEL, ORIGENS_FISCAIS } from "@/lib/estoque";
import { pecaSchema, type PecaInput } from "@/lib/validation/estoque";
import { salvarPeca } from "./actions";

export const PECA_VAZIA: PecaInput = {
  codigo: "",
  descricao: "",
  fabricante: "",
  codigo_fabricante: "",
  aplicacao: "",
  unidade: "un",
  localizacao: "",
  estoque_minimo: "",
  preco_venda: "",
  preco_oficina: "",
  preco_frotista: "",
  ncm: "",
  cest: "",
  origem: "",
  cfop: "",
  csosn_cst: "",
  grupo_fiscal_id: "",
  gtin: "",
  condicao: "novo",
  peso_kg: "",
  altura_cm: "",
  largura_cm: "",
  comprimento_cm: "",
  modelos: [],
};

export type ModeloOpcao = { id: string; nome: string };
export type GrupoOpcao = { id: string; nome: string; padrao: boolean };

export function PecaForm({
  id,
  valores,
  modelos,
  grupos,
  podeEditar = true,
}: {
  id?: string;
  valores?: PecaInput;
  modelos: ModeloOpcao[];
  /** Grupos fiscais de peça ativos. */
  grupos: GrupoOpcao[];
  podeEditar?: boolean;
}) {
  const router = useRouter();
  const form = useForm<PecaInput, unknown, z.output<typeof pecaSchema>>({
    resolver: zodResolver(pecaSchema),
    defaultValues: valores ?? PECA_VAZIA,
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  async function onSubmit() {
    const valoresAtuais = form.getValues();
    const r = await salvarPeca(id ?? null, valoresAtuais);
    if (!tratarResultado(r, form.setError)) return;
    if (!id && r.ok && r.data) {
      router.push(`/estoque/pecas/${r.data.id}`);
    } else {
      form.reset(valoresAtuais);
      router.refresh();
    }
  }

  const campo = (
    nome: Exclude<keyof PecaInput, "modelos" | "condicao" | "origem" | "aplicacao" | "grupo_fiscal_id">,
    label: string,
    props?: React.ComponentProps<"input">,
    hint?: string,
  ) => (
    <FormField id={`peca-${nome}`} label={label} error={errors[nome]?.message} hint={hint}>
      <Input id={`peca-${nome}`} aria-invalid={!!errors[nome]} {...props} {...form.register(nome)} />
    </FormField>
  );

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-6" noValidate>
      <fieldset disabled={!podeEditar || isSubmitting} className="grid gap-6">
        <section className="grid gap-4 sm:grid-cols-6" aria-labelledby="peca-sec-id">
          <h2 id="peca-sec-id" className="text-sm font-semibold sm:col-span-6">
            Identificação
          </h2>
          <div className="sm:col-span-4">{campo("descricao", "Descrição")}</div>
          <div className="sm:col-span-2">
            {campo("codigo", "Código interno", undefined, id ? undefined : "Vazio = gerado automaticamente")}
          </div>
          <div className="sm:col-span-2">{campo("fabricante", "Fabricante / marca")}</div>
          <div className="sm:col-span-2">{campo("codigo_fabricante", "Referência do fabricante")}</div>
          <div className="sm:col-span-2">{campo("gtin", "Código de barras (EAN)", { inputMode: "numeric" })}</div>
          <div className="sm:col-span-6">
            <FormField id="peca-aplicacao" label="Aplicação (texto livre)" error={errors.aplicacao?.message}>
              <Textarea id="peca-aplicacao" rows={2} {...form.register("aplicacao")} placeholder="Ex.: MWM 6.10 e 6.12, OM 366 turbo" />
            </FormField>
          </div>
          {modelos.length ? (
            <fieldset className="grid gap-2 sm:col-span-6">
              <legend className="mb-1 text-sm font-medium">Motores compatíveis</legend>
              <div className="grid max-h-48 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
                {modelos.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" value={m.id} {...form.register("modelos")} />
                    {m.nome}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">A peça aparece primeiro no orçamento de OS desses motores.</p>
            </fieldset>
          ) : null}
        </section>

        <section className="grid gap-4 sm:grid-cols-6" aria-labelledby="peca-sec-estoque">
          <h2 id="peca-sec-estoque" className="text-sm font-semibold sm:col-span-6">
            Estoque e preço
          </h2>
          {campo("unidade", "Unidade", undefined, "un, jg, cx, l, kg…")}
          {campo("estoque_minimo", "Estoque mínimo", { inputMode: "decimal" })}
          <div className="sm:col-span-2">{campo("localizacao", "Localização", undefined, "Prateleira, gaveta…")}</div>
          <div className="sm:col-span-2">
            <FormField id="peca-condicao" label="Condição" error={errors.condicao?.message}>
              <NativeSelect id="peca-condicao" {...form.register("condicao")}>
                {CONDICOES.map((c) => (
                  <option key={c} value={c}>
                    {CONDICAO_LABEL[c]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <div className="sm:col-span-2">{campo("preco_venda", "Preço cliente final (R$)", { inputMode: "decimal" })}</div>
          <div className="sm:col-span-2">
            {campo("preco_oficina", "Oficina parceira (R$)", { inputMode: "decimal" }, "Vazio = preço do cliente final")}
          </div>
          <div className="sm:col-span-2">
            {campo("preco_frotista", "Frotista / Indústria (R$)", { inputMode: "decimal" }, "Vazio = preço do cliente final")}
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-6" aria-labelledby="peca-sec-fiscal">
          <h2 id="peca-sec-fiscal" className="text-sm font-semibold sm:col-span-6">
            Dados fiscais
          </h2>
          <div className="sm:col-span-6">
            <FormField
              id="peca-grupo_fiscal_id"
              label="Grupo fiscal"
              error={errors.grupo_fiscal_id?.message}
              hint="Define a tributação na nota. Na dúvida, deixe o padrão e peça ao contador para conferir."
            >
              <NativeSelect id="peca-grupo_fiscal_id" {...form.register("grupo_fiscal_id")}>
                <option value="">Padrão ({grupos.find((g) => g.padrao)?.nome ?? "nenhum"})</option>
                {grupos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.nome}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <div className="sm:col-span-2">{campo("ncm", "NCM", { inputMode: "numeric" })}</div>
          <div className="sm:col-span-2">{campo("cest", "CEST", { inputMode: "numeric" })}</div>
          {campo("cfop", "CFOP de venda", { inputMode: "numeric" }, "Vazio = do grupo")}
          {campo("csosn_cst", "CST / CSOSN", { inputMode: "numeric" }, "Vazio = do grupo")}
          <div className="sm:col-span-6">
            <FormField id="peca-origem" label="Origem da mercadoria" error={errors.origem?.message}>
              <NativeSelect id="peca-origem" {...form.register("origem")}>
                <option value="">Não informada</option>
                {ORIGENS_FISCAIS.map((o) => (
                  <option key={o.valor} value={String(o.valor)}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-4" aria-labelledby="peca-sec-mkt">
          <div className="sm:col-span-4">
            <h2 id="peca-sec-mkt" className="text-sm font-semibold">
              Para anunciar em marketplace (opcional)
            </h2>
            <p className="text-xs text-muted-foreground">Peso e medidas da embalagem, usados no frete do Mercado Livre e outros.</p>
          </div>
          {campo("peso_kg", "Peso (kg)", { inputMode: "decimal" })}
          {campo("altura_cm", "Altura (cm)", { inputMode: "decimal" })}
          {campo("largura_cm", "Largura (cm)", { inputMode: "decimal" })}
          {campo("comprimento_cm", "Comprimento (cm)", { inputMode: "decimal" })}
        </section>
      </fieldset>

      {podeEditar ? (
        <div>
          <Button type="submit" disabled={isSubmitting || (!!id && !isDirty)}>
            {isSubmitting ? "Salvando…" : id ? "Salvar alterações" : "Cadastrar peça"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
