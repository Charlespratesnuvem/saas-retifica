"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { PAPEIS_FINANCEIRO } from "@/lib/financeiro";
import { sincronizarExtratos } from "@/lib/cobranca/extrato";
import { faturarDepois } from "@/lib/fiscal/faturamento";
import { ExtratoInvalido, lerOfx, textoDoArquivo } from "@/lib/ofx";
import {
  buscarContasSchema,
  conciliarSchema,
  ignorarLinhaSchema,
  lancarLinhaSchema,
  type ConciliarInput,
  type IgnorarLinhaInput,
} from "@/lib/validation/financeiro";
import type { ContaOpcao } from "./tipos";

const TAMANHO_MAXIMO = 3 * 1024 * 1024;

function atualizar() {
  revalidatePath("/financeiro", "layout");
  revalidatePath("/os", "layout");
  revalidatePath("/painel");
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export async function enviarExtrato(formData: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_FINANCEIRO);
  const arquivo = formData.get("ofx");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false, error: "Escolha o arquivo OFX do extrato." };
  if (arquivo.size > TAMANHO_MAXIMO) return { ok: false, error: "O arquivo passa de 3 MB. Exporte um período menor." };
  let extratos;
  try {
    extratos = lerOfx(textoDoArquivo(await arquivo.arrayBuffer()));
  } catch (e) {
    if (e instanceof ExtratoInvalido) return { ok: false, error: e.message };
    console.error("[ofx]", e);
    return { ok: false, error: "Não foi possível ler o arquivo." };
  }

  const supabase = await createClient();
  // 461 é o Asaas: com a conta conectada, o mesmo movimento entraria duas vezes.
  if (extratos.some((e) => e.conta.identificacao.startsWith("461-"))) {
    const { count } = await supabase
      .from("integracoes_cobranca")
      .select("id", { count: "exact", head: true })
      .eq("provedor", "asaas")
      .eq("ativo", true);
    if (count) return { ok: false, error: "O extrato do Asaas já é lido sozinho. Use \"Atualizar agora\"." };
  }
  let novas = 0;
  let conciliadas = 0;
  let pendentes = 0;
  try {
    for (const e of extratos) {
      const { data, error } = await supabase.rpc("importar_extrato", { p_conta: e.conta, p_linhas: e.linhas });
      if (error) return { ok: false, error: mensagemDeErro(error) };
      const r = data as { novas: number; conciliadas: number; pendentes: number };
      novas += r.novas;
      conciliadas += r.conciliadas;
      pendentes = r.pendentes;
    }
  } finally {
    faturarDepois(ctx.empresa.id);
    atualizar();
  }
  if (!novas) return { ok: true, message: "Nada novo: todos os movimentos deste arquivo já estavam aqui." };
  return {
    ok: true,
    message: `${plural(novas, "movimento novo", "movimentos novos")}. ${plural(conciliadas, "conferido sozinho", "conferidos sozinhos")}, ${pendentes} para você conferir.`,
  };
}

export async function atualizarExtrato(): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_FINANCEIRO);
  try {
    const { lidas, erros } = await sincronizarExtratos(ctx.empresa.id);
    if (erros.length) return { ok: false, error: erros[0] };
    faturarDepois(ctx.empresa.id);
    return { ok: true, message: lidas ? "Extrato atualizado." : "O extrato acabou de ser atualizado." };
  } catch (e) {
    console.error("[extrato]", e);
    return { ok: false, error: "Não foi possível ler o extrato. Tente de novo." };
  } finally {
    atualizar();
  }
}

export async function conciliarLinha(input: ConciliarInput): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_FINANCEIRO);
  const parsed = conciliarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("conciliar_linha", {
    p_linha: d.linha_id,
    p_lancamentos: d.lancamentos,
    p_diferenca: d.diferenca ?? null,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  faturarDepois(ctx.empresa.id);
  atualizar();
  return { ok: true, message: "Movimento conferido." };
}

export async function lancarDaLinha(formData: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FINANCEIRO);
  const parsed = lancarLinhaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("lancar_da_linha", {
    p_linha: d.linha_id,
    p_descricao: d.descricao,
    p_categoria: d.categoria,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return { ok: true, message: "Lançado no Financeiro." };
}

export async function ignorarLinha(input: IgnorarLinhaInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FINANCEIRO);
  const parsed = ignorarLinhaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("ignorar_linha", {
    p_linha: d.linha_id,
    p_motivo: d.motivo,
    p_observacao: d.observacao ?? null,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return { ok: true, message: d.motivo === "transferencia" ? "Marcado como transferência entre contas." : "Movimento ignorado." };
}

const idSchema = z.object({ id: z.uuid() });

export async function desfazerConciliacao(input: z.input<typeof idSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FINANCEIRO);
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("desfazer_conciliacao", { p_linha: parsed.data.id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  atualizar();
  return { ok: true, message: "Desfeito. O movimento voltou para a conferência." };
}

/** Contas que ainda podem ser ligadas ao movimento: abertas, ou pagas perto da data. */
export async function buscarContas(input: z.input<typeof buscarContasSchema>): Promise<ActionResult<ContaOpcao[]>> {
  await requireEmpresa(PAPEIS_FINANCEIRO);
  const parsed = buscarContasSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { data: linha } = await supabase.from("extrato_linhas").select("data, valor").eq("id", parsed.data.linha_id).maybeSingle();
  if (!linha) return { ok: false, error: "Movimento não encontrado." };
  const dia = (n: number) => new Date(Date.parse(`${linha.data}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  let query = supabase
    .from("lancamentos")
    .select("id, descricao, parcela, parcelas, valor, valor_pago, vencimento, pago_em, status, clientes(nome), fornecedores(nome, nome_fantasia), extrato_vinculos(id)")
    .eq("tipo", Number(linha.valor) > 0 ? "receber" : "pagar")
    .or(`status.eq.aberto,and(status.eq.pago,pago_em.gte.${dia(-45)},pago_em.lte.${dia(45)})`)
    .is("extrato_vinculos", null)
    .order("status")
    .order("vencimento")
    .limit(30);
  const termo = parsed.data.q
    .replace(/[,()*%_\\:"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  if (termo) query = query.like("busca", `%${termo}%`);
  const { data, error } = await query;
  if (error) return { ok: false, error: mensagemDeErro(error) };
  return {
    ok: true,
    data: (data ?? []).map((c) => {
      const f = c.fornecedores as unknown as { nome: string; nome_fantasia: string | null } | null;
      return {
        id: c.id,
        descricao: c.descricao,
        parcela: c.parcela,
        parcelas: c.parcelas,
        quem: (c.clientes as unknown as { nome: string } | null)?.nome ?? f?.nome_fantasia ?? f?.nome ?? null,
        valor: Number(c.valor_pago ?? c.valor),
        vencimento: c.vencimento,
        pago_em: c.pago_em,
      };
    }),
  };
}
