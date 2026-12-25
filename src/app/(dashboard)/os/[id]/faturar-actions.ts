"use server";

import { revalidatePath } from "next/cache";
import { requireEmpresa } from "@/lib/auth";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { enviarCobranca } from "@/lib/cobranca/servico";
import { ErroCobranca } from "@/lib/cobranca/tipos";
import { enviarEmail, escaparHtml } from "@/lib/email";
import { PAPEIS_FINANCEIRO } from "@/lib/financeiro";
import { processarFaturamentos } from "@/lib/fiscal/faturamento";
import { PAPEIS_EMITIR } from "@/lib/notas";
import { dataBr, numeroOs } from "@/lib/os";
import { createClient } from "@/lib/supabase/server";
import { custoOsSchema, faturarSchema } from "@/lib/validation/faturamento";
import { moeda } from "@/lib/vendas";

/** Parcelas, cobranças e notas num comando só. Repetir continua de onde parou. */
export async function faturarOs(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_EMITIR);
  const p = faturarSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return invalido(p.error);
  const d = p.data;
  const supabase = await createClient();
  const cobrarOnline = d.forma !== "prazo";
  const { data, error } = await supabase.rpc("faturar_os", {
    p_os_id: d.os_id,
    p_parcelas: d.parcelas,
    p_vencimento: d.vencimento,
    p_cobrar: cobrarOnline,
    p_notas: d.notas,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };

  const contas = (data ?? []) as string[];
  const falhas: string[] = [];
  let criadas = 0;
  for (const conta of contas) {
    const { data: cobranca, error: erro } = await supabase.rpc("iniciar_cobranca", {
      p_lancamento_id: conta,
      p_metodo: d.forma,
      p_vencimento: null,
    });
    if (erro) {
      falhas.push(mensagemDeErro(erro));
      continue;
    }
    try {
      await enviarCobranca(ctx.empresa.id, cobranca as string);
      criadas++;
    } catch (e) {
      falhas.push(e instanceof ErroCobranca ? e.message : "Falha ao criar a cobrança.");
    }
  }

  if (d.notas) {
    try {
      await processarFaturamentos({ tenantId: ctx.empresa.id, osId: d.os_id });
    } catch (e) {
      console.error("[faturar]", e);
    }
  }
  const email = d.email && criadas ? await enviarCobrancasPorEmail(d.os_id, ctx.empresa.nome_fantasia) : null;

  revalidatePath("/financeiro", "layout");
  revalidatePath("/fiscal", "layout");
  revalidatePath("/os", "layout");

  if (falhas.length) {
    return {
      ok: false,
      error: `${criadas} de ${contas.length} cobrança(s) criada(s). ${falhas[0]} Clique em Faturar de novo para completar.`,
    };
  }
  return {
    ok: true,
    message: [
      "OS faturada.",
      criadas ? `${criadas} ${criadas === 1 ? "cobrança criada" : "cobranças criadas"}.` : "",
      email === true ? "Links enviados por e-mail." : email === false ? "O e-mail ao cliente não foi enviado." : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

async function enviarCobrancasPorEmail(osId: string, empresa: string) {
  const supabase = await createClient();
  const [{ data: os }, { data: contas }] = await Promise.all([
    supabase.from("ordens_servico").select("numero, clientes(nome, email)").eq("id", osId).maybeSingle(),
    supabase
      .from("lancamentos")
      .select("id, cobrancas!cobrancas_tenant_id_lancamento_id_fkey(valor, vencimento, status, link_pagamento)")
      .eq("os_id", osId)
      .eq("status", "aberto")
      .order("vencimento"),
  ]);
  const cliente = os?.clientes as unknown as { nome: string; email: string | null } | null;
  const linhas = (contas ?? [])
    .flatMap((c) => c.cobrancas as unknown as { valor: number; vencimento: string; status: string; link_pagamento: string | null }[])
    .filter((c) => c.status === "pendente" && c.link_pagamento);
  if (!os || !cliente?.email || !linhas.length) return false;
  const titulo = numeroOs(os.numero);
  const envio = await enviarEmail({
    para: cliente.email,
    assunto: `${empresa}: pagamento da ${titulo}`,
    html: `<p>Olá, ${escaparHtml(cliente.nome)}!</p><p>Seguem os links de pagamento da ${titulo}:</p><ul>${linhas
      .map((l) => `<li><a href="${escaparHtml(l.link_pagamento!)}">${moeda(l.valor)}, vencimento em ${dataBr(l.vencimento)}</a></li>`)
      .join("")}</ul><p>${escaparHtml(empresa)}</p>`,
    texto: `Olá, ${cliente.nome}!\n\nPagamento da ${titulo}:\n${linhas
      .map((l) => `${moeda(l.valor)}, vencimento em ${dataBr(l.vencimento)}: ${l.link_pagamento}`)
      .join("\n")}\n\n${empresa}`,
  });
  return envio.ok;
}

export async function lancarCustoOs(f: FormData): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_FINANCEIRO);
  const p = custoOsSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return invalido(p.error);
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("lancar_custo_os", {
    p_os_id: d.os_id,
    p_descricao: d.descricao,
    p_categoria: d.categoria,
    p_valor: d.valor,
    p_vencimento: d.vencimento,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath(`/os/${d.os_id}`);
  revalidatePath("/financeiro", "layout");
  return { ok: true, message: "Custo lançado nas contas a pagar." };
}
