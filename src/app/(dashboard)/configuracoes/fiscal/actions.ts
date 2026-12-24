"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { cifrar, sha256, tokenAleatorio } from "@/lib/cripto";
import { urlPublica } from "@/lib/env";
import { PROVEDOR_PADRAO } from "@/lib/fiscal";
import { sincronizarEmpresa } from "@/lib/fiscal/rotina";
import { conexaoFiscal, empresaFiscal, inutilizarNumeros } from "@/lib/fiscal/servico";
import { ErroFiscal, type EmpresaNoProvedor } from "@/lib/fiscal/tipos";
import { PAPEIS_CONFIG_FISCAL, PAPEIS_CONTA_FISCAL, PAPEIS_CORRIGIR, PAPEIS_EMITIR } from "@/lib/notas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  conectarFiscalSchema,
  configFiscalSchema,
  grupoFiscalSchema,
  inutilizarSchema,
  numeracaoNfeSchema,
  receitasSchema,
  senhaCertificadoSchema,
} from "@/lib/validation/fiscal";

const CAMINHO = "/configuracoes/fiscal";
const CERTIFICADO_MAXIMO = 100 * 1024;
const campos = (f: FormData) => Object.fromEntries(f);

function falha(e: unknown, campo?: string): ActionResult<never> {
  if (e instanceof ErroFiscal) return { ok: false, error: e.message, ...(campo ? { fieldErrors: { [campo]: [e.message] } } : {}) };
  console.error("[fiscal] configuração", e);
  return { ok: false, error: "Erro inesperado. Tente novamente." };
}

async function guardarEmpresa(tenantId: string, e: EmpresaNoProvedor) {
  const admin = createAdminClient();
  const { error } = await admin
    .from("fiscal_config")
    .update({
      provedor: PROVEDOR_PADRAO.id,
      empresa_externa_id: e.externaId,
      ...(e.certificadoValidoAte ? { certificado_valido_ate: e.certificadoValidoAte } : {}),
    })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(`fiscal_config: ${error.message}`);
}

/** Um token de aviso novo a cada ligação; no banco fica só o hash. */
async function ligarAvisos(tenantId: string) {
  const admin = createAdminClient();
  const token = tokenAleatorio();
  try {
    const c = await conexaoFiscal(tenantId);
    const { cnpj } = await empresaFiscal(tenantId);
    const { error } = await admin.from("fiscal_credenciais").update({ webhook_token_hash: sha256(token) }).eq("tenant_id", tenantId);
    if (error) throw new Error(`token de aviso: ${error.message}`);
    const url = urlPublica("/api/webhooks/fiscal").toString();
    for (const ambiente of ["homologacao", "producao"] as const) {
      await c.provedor.ligarAvisos(c.acesso(ambiente), { cnpj, url, tokenAviso: token });
    }
    await admin.from("fiscal_config").update({ webhook_ok: true }).eq("tenant_id", tenantId);
    return true;
  } catch (e) {
    // Sem avisos, a rotina de 5 em 5 minutos continua acompanhando as notas.
    console.error("[fiscal] avisos", e instanceof ErroFiscal ? e.message : e);
    await admin.from("fiscal_config").update({ webhook_ok: false }).eq("tenant_id", tenantId);
    return false;
  }
}

export async function conectarFiscal(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONTA_FISCAL);
  const p = conectarFiscalSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const { token } = p.data;
  const tenant = ctx.empresa.id;
  try {
    const empresa = await empresaFiscal(tenant);
    const existente = await PROVEDOR_PADRAO.buscarEmpresa(token, empresa.cnpj);
    const e = await PROVEDOR_PADRAO.salvarEmpresa(token, empresa, { externaId: existente?.externaId });
    const homologacao = e.tokenHomologacao ?? existente?.tokenHomologacao;
    const producao = e.tokenProducao ?? existente?.tokenProducao;
    if (!homologacao || !producao) {
      throw new ErroFiscal("O serviço não devolveu os tokens da empresa. Confira se este é o token principal da conta.", true);
    }
    const { error } = await createAdminClient()
      .from("fiscal_credenciais")
      .upsert({
        tenant_id: tenant,
        conta_cifrada: cifrar(token, tenant),
        homologacao_cifrada: cifrar(homologacao, tenant),
        producao_cifrada: cifrar(producao, tenant),
        updated_at: new Date().toISOString(),
      });
    if (error) throw new Error(`credenciais: ${error.message}`);
    await guardarEmpresa(tenant, { ...e, certificadoValidoAte: e.certificadoValidoAte ?? existente?.certificadoValidoAte });
  } catch (e) {
    return falha(e, "token");
  } finally {
    revalidatePath(CAMINHO);
  }
  const avisos = await ligarAvisos(tenant);
  revalidatePath(CAMINHO);
  return {
    ok: true,
    message: avisos ? `${PROVEDOR_PADRAO.nome} conectada.` : `${PROVEDOR_PADRAO.nome} conectada. As notas serão conferidas a cada 5 minutos.`,
  };
}

/** Reenvia o cadastro ao serviço; com certificado, troca-o. O arquivo não é guardado aqui. */
async function enviarCadastro(
  tenantId: string,
  opcoes: { certificado?: { base64: string; senha: string }; numeracaoNfe?: { serie: number; proximoNumero: number } } = {},
) {
  const c = await conexaoFiscal(tenantId);
  if (!c.tokenConta) throw new ErroFiscal("Conecte o serviço de emissão de novo.", true);
  const e = await c.provedor.salvarEmpresa(c.tokenConta, await empresaFiscal(tenantId), { externaId: c.externaId, ...opcoes });
  await guardarEmpresa(tenantId, e);
  return e;
}

export async function enviarCertificado(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONTA_FISCAL);
  const arquivo = f.get("arquivo");
  const senha = senhaCertificadoSchema.safeParse(f.get("senha"));
  if (!(arquivo instanceof File) || arquivo.size === 0) {
    return { ok: false, error: "Escolha o arquivo do certificado.", fieldErrors: { arquivo: ["Escolha o arquivo .pfx ou .p12"] } };
  }
  if (!/\.(pfx|p12)$/i.test(arquivo.name) || arquivo.size > CERTIFICADO_MAXIMO) {
    return { ok: false, error: "Este não parece um certificado A1.", fieldErrors: { arquivo: ["Envie o arquivo .pfx ou .p12"] } };
  }
  if (!senha.success) return { ok: false, error: "Informe a senha.", fieldErrors: { senha: ["Informe a senha do certificado"] } };
  try {
    const base64 = Buffer.from(await arquivo.arrayBuffer()).toString("base64");
    const e = await enviarCadastro(ctx.empresa.id, { certificado: { base64, senha: senha.data } });
    if (!e.certificadoValidoAte) throw new ErroFiscal("O serviço não confirmou o certificado. Confira o arquivo e a senha.", true);
    return { ok: true, message: "Certificado enviado." };
  } catch (e) {
    return falha(e);
  } finally {
    revalidatePath(CAMINHO);
  }
}

export async function salvarNumeracaoNfe(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  const p = numeracaoNfeSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  try {
    await enviarCadastro(ctx.empresa.id, { numeracaoNfe: { serie: p.data.serie, proximoNumero: p.data.proximo } });
    return { ok: true, message: `A próxima NF-e de produção sai com o número ${p.data.proximo}, série ${p.data.serie}.` };
  } catch (e) {
    return falha(e);
  }
}

export async function reenviarCadastro(): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  try {
    await enviarCadastro(ctx.empresa.id);
  } catch (e) {
    return falha(e);
  }
  const avisos = await ligarAvisos(ctx.empresa.id);
  revalidatePath(CAMINHO);
  return { ok: true, message: avisos ? "Cadastro da empresa atualizado no serviço." : "Cadastro atualizado, mas os avisos automáticos não foram ligados." };
}

export async function sincronizarAgora(): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  const erro = await sincronizarEmpresa(ctx.empresa.id);
  revalidatePath(CAMINHO);
  return erro ? { ok: false, error: erro } : { ok: true, message: "Certificado, notas recebidas e NCM conferidos." };
}

export async function salvarConfigFiscal(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  const p = configFiscalSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fiscal_config")
    .update(p.data)
    .eq("tenant_id", ctx.empresa.id)
    .select("empresa_externa_id")
    .maybeSingle();
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (!data) return { ok: false, error: "Você não tem permissão para alterar a configuração fiscal." };
  revalidatePath(CAMINHO);
  if (data.empresa_externa_id) {
    try {
      await enviarCadastro(ctx.empresa.id);
    } catch (e) {
      const r = falha(e);
      return { ok: true, message: `Salvo aqui, mas o serviço de emissão não aceitou: ${r.ok ? "" : r.error}` };
    }
  }
  return { ok: true, message: "Configuração fiscal salva." };
}

export async function salvarReceitas(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CORRIGIR);
  const p = receitasSchema.safeParse([...f].filter(([k]) => /^20/.test(k)).map(([mes, valor]) => ({ mes, valor })));
  if (!p.success) {
    return { ok: false, error: "Confira os valores destacados.", fieldErrors: { valores: ["Use o formato 85.000,00"] } };
  }
  const supabase = await createClient();
  const cheios = p.data.filter((r) => r.valor !== null).map((r) => ({ tenant_id: ctx.empresa.id, ...r }));
  const vazios = p.data.filter((r) => r.valor === null).map((r) => r.mes);
  for (const r of cheios) {
    // Uma linha por vez: a chave primária inclui a empresa, que o usuário não grava.
    const { count, error } = await supabase
      .from("fiscal_receitas")
      .update({ valor: r.valor }, { count: "exact" })
      .eq("tenant_id", r.tenant_id)
      .eq("mes", r.mes);
    if (error) return { ok: false, error: mensagemDeErro(error) };
    if (count === 0) {
      const { error: e } = await supabase.from("fiscal_receitas").insert({ mes: r.mes, valor: r.valor });
      if (e) return { ok: false, error: mensagemDeErro(e) };
    }
  }
  if (vazios.length) {
    const { error } = await supabase.from("fiscal_receitas").delete().eq("tenant_id", ctx.empresa.id).in("mes", vazios);
    if (error) return { ok: false, error: mensagemDeErro(error) };
  }
  revalidatePath(CAMINHO);
  return { ok: true, message: "Receita dos últimos 12 meses salva." };
}

export async function salvarGrupo(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  const p = grupoFiscalSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  const { id, tipo, ...linha } = p.data;
  const supabase = await createClient();
  const { error, count } = id
    ? await supabase.from("grupos_fiscais").update(linha, { count: "exact" }).eq("id", id).eq("tenant_id", ctx.empresa.id)
    : await supabase.from("grupos_fiscais").insert({ tipo, ...linha }, { count: "exact" });
  if (error) {
    if (error.code === "23505") return { ok: false, error: "Já existe um grupo com esse nome.", fieldErrors: { nome: ["Nome já usado"] } };
    return { ok: false, error: mensagemDeErro(error) };
  }
  if (count === 0) return { ok: false, error: "Grupo não encontrado ou sem permissão." };
  revalidatePath(CAMINHO);
  return { ok: true, message: id ? "Grupo fiscal salvo." : "Grupo fiscal criado." };
}

export async function tornarPadrao(id: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Grupo inválido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("definir_grupo_fiscal_padrao", { p_grupo_id: id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath(CAMINHO);
  return { ok: true, message: "Grupo padrão alterado." };
}

export async function marcarConferido(): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  const supabase = await createClient();
  const { error } = await supabase.rpc("conferir_dados_fiscais");
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath(CAMINHO);
  return { ok: true, message: "Dados fiscais marcados como conferidos." };
}

export async function definirEmissaoAutomatica(ligada: boolean): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_CONFIG_FISCAL);
  if (typeof ligada !== "boolean") return { ok: false, error: "Opção inválida." };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("fiscal_config")
    .update({ emissao_automatica: ligada }, { count: "exact" })
    .eq("tenant_id", ctx.empresa.id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Você não tem permissão para alterar a configuração fiscal." };
  revalidatePath(CAMINHO);
  return { ok: true, message: ligada ? "Emissão automática ligada." : "Emissão automática desligada. As notas saem só pelo botão." };
}

export async function definirAmbiente(ambiente: "homologacao" | "producao"): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CONTA_FISCAL);
  const supabase = await createClient();
  const { error } = await supabase.rpc("definir_ambiente_fiscal", { p_ambiente: ambiente });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath(CAMINHO);
  revalidatePath("/fiscal", "layout");
  return {
    ok: true,
    message: ambiente === "producao" ? "Produção ligada: as próximas notas têm valor fiscal." : "Modo de teste ligado: as próximas notas não têm valor fiscal.",
  };
}

export async function inutilizar(f: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_EMITIR);
  const p = inutilizarSchema.safeParse(campos(f));
  if (!p.success) return invalido(p.error);
  try {
    await inutilizarNumeros(ctx.empresa.id, p.data, ctx.userId);
    revalidatePath(CAMINHO);
    return { ok: true, message: "Numeração inutilizada na SEFAZ." };
  } catch (e) {
    return falha(e);
  }
}
