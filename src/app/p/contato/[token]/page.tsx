import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ContatoForm } from "./contato-form";

export const metadata: Metadata = { title: "Fale com a retífica", robots: { index: false, follow: false } };

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

export default async function ContatoPage(props: PageProps<"/p/contato/[token]">) {
  const { token } = await props.params;
  if (!/^[0-9a-f]{24}$/.test(token)) notFound();
  const sp = await props.searchParams;
  const utm: Record<string, string> = {};
  for (const k of UTM) {
    const v = Array.isArray(sp[k]) ? sp[k][0] : sp[k];
    if (typeof v === "string" && v.trim()) utm[k] = v.trim().slice(0, 120);
  }

  const supabase = await createClient();
  const { data } = await supabase.rpc("formulario_publico", { p_token: token });
  if (!data) notFound();
  const empresa = data as { empresa: string; telefone: string | null };

  return (
    <main className="mx-auto grid max-w-md gap-6 px-4 py-10">
      <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">{empresa.empresa}</p>
        <h1 className="text-2xl font-semibold">Peça o orçamento do seu motor</h1>
        <p className="text-sm text-muted-foreground">Deixe o seu contato e a gente responde pelo WhatsApp.</p>
      </header>
      <ContatoForm token={token} utm={utm} />
      {empresa.telefone ? (
        <p className="text-sm text-muted-foreground">Prefere ligar? {empresa.telefone}</p>
      ) : null}
    </main>
  );
}
