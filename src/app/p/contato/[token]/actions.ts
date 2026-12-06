"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { ipDaRequisicao } from "@/lib/ip";

const formSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{24}$/),
  nome: z.string().trim().min(2, { error: "Informe o seu nome" }).max(160),
  telefone: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v.length >= 10 && v.length <= 13, { error: "Informe o WhatsApp com DDD" }),
  motor: z.string().trim().max(200).optional(),
  mensagem: z.string().trim().max(2000).optional(),
  // Campo isca: pessoas não veem; robôs preenchem.
  site: z.string().max(0).optional(),
  utm: z.record(z.string(), z.string().max(120)).optional(),
});

export async function enviarContato(input: z.input<typeof formSchema>): Promise<ActionResult> {
  const parsed = formSchema.safeParse(input);
  if (!parsed.success) {
    if (parsed.error.issues.some((i) => i.path[0] === "site")) return { ok: true, message: "Recebemos o seu contato!" };
    return invalido(parsed.error);
  }
  const d = parsed.data;
  const utm = Object.fromEntries(
    Object.entries(d.utm ?? {}).filter(([k]) => /^utm_(source|medium|campaign|content|term)$/.test(k)),
  );
  const { error } = await createAdminClient().rpc("receber_lead_formulario", {
    p_token: d.token,
    p_dados: {
      nome: d.nome,
      telefone: d.telefone,
      motor: d.motor,
      mensagem: d.mensagem,
      canal: "formulario",
      pagina_origem: (await headers()).get("referer")?.slice(0, 500) ?? undefined,
      ...utm,
    },
    p_ip: (await ipDaRequisicao()) ?? undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  return { ok: true, message: "Recebemos o seu contato!" };
}
