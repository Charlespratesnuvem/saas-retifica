import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dataBr } from "@/lib/os";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { uuidSchema } from "@/lib/validation/schemas";
import { Conversa, type AcaoTela, type MensagemTela } from "./conversa";

export const metadata: Metadata = { title: "Assistente" };

export default async function AssistentePage(props: PageProps<"/assistente">) {
  await requireEmpresa(PAPEIS_ASSISTENTE);
  const pedida = uuidSchema.safeParse((await props.searchParams).c);
  const supabase = await createClient();
  const [{ data: config }, { data: conversas }] = await Promise.all([
    supabase.from("assistente_config").select("conectado").maybeSingle(),
    supabase.from("assistente_conversas").select("id, titulo, updated_at").order("updated_at", { ascending: false }).limit(20),
  ]);

  if (!config?.conectado) {
    return (
      <div className="grid max-w-3xl gap-6">
        <h1 className="text-2xl font-semibold">Assistente</h1>
        <Card>
          <CardContent className="grid gap-4 pt-6 text-sm">
            <p>
              Pergunte como está a empresa e peça para lançar uma conta, dar baixa ou mudar uma previsão. Ele prepara e você confirma. Falta só
              conectar a conta da Anthropic, que é quem fornece a inteligência.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/configuracoes/assistente">Conectar o assistente</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/relatorios">Ver relatórios</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  let id = pedida.success ? pedida.data : null;
  let mensagens: MensagemTela[] = [];
  let acoes: AcaoTela[] = [];
  if (id) {
    const [conversa, m, a] = await Promise.all([
      supabase.from("assistente_conversas").select("id").eq("id", id).maybeSingle(),
      supabase.from("assistente_mensagens").select("id, papel, texto, created_at").eq("conversa_id", id).not("texto", "is", null).order("id"),
      supabase.from("assistente_acoes").select("id, resumo, status, erro, created_at").eq("conversa_id", id).order("created_at"),
    ]);
    if (!conversa.data) id = null;
    mensagens = (m.data ?? []) as MensagemTela[];
    acoes = (a.data ?? []) as AcaoTela[];
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="grid content-start gap-4">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Assistente</h1>
          {id ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/assistente">
                <Plus aria-hidden className="size-4" />
                Nova conversa
              </Link>
            </Button>
          ) : null}
        </div>
        <Conversa key={id ?? "nova"} id={id} mensagens={mensagens} acoes={acoes} />
      </div>
      {conversas?.length ? (
        <nav aria-label="Conversas anteriores" className="grid content-start gap-1 border-t pt-4 lg:border-t-0 lg:pt-12">
          <h2 className="px-2 text-sm font-medium text-muted-foreground">Conversas anteriores</h2>
          {conversas.map((c) => (
            <Link
              key={c.id}
              href={`/assistente?c=${c.id}`}
              aria-current={c.id === id ? "page" : undefined}
              className={cn("rounded-md px-2 py-1.5 text-sm hover:bg-accent", c.id === id && "bg-accent font-medium")}
            >
              <span className="line-clamp-1">{c.titulo}</span>
              <span className="text-xs text-muted-foreground">{dataBr(c.updated_at)}</span>
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
