"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import {
  dadosOrcamentoSchema,
  itemOrcamentoSchema,
  type DadosOrcamentoInput,
  type ItemOrcamentoInput,
} from "@/lib/validation/vendas";

const PAPEIS_ORCAMENTO = ["owner", "admin", "atendente", "tecnico"] as const;
const TRAVADO = "O orçamento só pode ser alterado com a OS na recepção ou em análise.";

function atualizar(osId: string) {
  revalidatePath(`/os/${osId}`);
  revalidatePath("/vendas");
}

export async function adicionarItem(input: ItemOrcamentoInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ORCAMENTO);
  const parsed = itemOrcamentoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const doCliente = d.tipo === "peca" && d.origem_peca === "cliente";

  const supabase = await createClient();
  const { data: ultimo } = await supabase
    .from("os_itens")
    .select("ordem")
    .eq("os_id", d.os_id)
    .order("ordem", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("os_itens").insert({
    os_id: d.os_id,
    ordem: (ultimo?.ordem ?? 0) + 1,
    tipo: d.tipo,
    servico_id: d.tipo === "servico" ? (d.servico_id ?? null) : null,
    peca_id: d.tipo === "peca" && d.origem_peca === "retifica" ? (d.peca_id ?? null) : null,
    descricao: d.descricao,
    quantidade: d.quantidade,
    unidade: d.unidade,
    valor_unitario: doCliente ? 0 : (d.valor_unitario ?? 0),
    origem_peca: d.tipo === "peca" ? d.origem_peca : null,
  });
  if (error) return { ok: false, error: error.code === "42501" ? TRAVADO : mensagemDeErro(error) };
  atualizar(d.os_id);
  return { ok: true, message: d.tipo === "servico" ? "Serviço incluído." : "Peça incluída." };
}

const removerSchema = z.object({ id: z.uuid(), os_id: z.uuid() });

export async function removerItem(input: z.input<typeof removerSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ORCAMENTO);
  const parsed = removerSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("os_itens")
    .delete({ count: "exact" })
    .eq("id", parsed.data.id)
    .eq("os_id", parsed.data.os_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: TRAVADO };
  atualizar(parsed.data.os_id);
  return { ok: true, message: "Item removido." };
}

export async function salvarDadosOrcamento(input: DadosOrcamentoInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ORCAMENTO);
  const parsed = dadosOrcamentoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("ordens_servico")
    .update(
      {
        orcamento_desconto: d.desconto ?? 0,
        orcamento_prazo_dias: d.prazo_dias,
        orcamento_validade: d.validade,
        orcamento_condicoes: d.condicoes ?? null,
      },
      { count: "exact" },
    )
    .eq("id", d.os_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: TRAVADO };
  atualizar(d.os_id);
  return { ok: true, message: "Condições do orçamento salvas." };
}
