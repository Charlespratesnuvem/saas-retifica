import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dataBr, numeroOs, STATUS_OS_LABEL, type StatusOs } from "@/lib/os";
import { uuidSchema } from "@/lib/validation/schemas";
import { formatarDocumento } from "@/lib/validation/clientes";
import {
  CANAL_LABEL,
  ETAPA_LEAD_COR,
  ETAPA_LEAD_LABEL,
  formatarTelefone,
  linkWhatsapp,
  type Canal,
  type EtapaLead,
} from "@/lib/vendas";
import { LeadForm } from "../lead-form";
import { AcoesLead, VincularCliente } from "./acoes-lead";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage(props: PageProps<"/vendas/leads/[id]">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa();
  const supabase = await createClient();

  const { data: lead } = await supabase
    .from("leads")
    .select(
      `id, nome, telefone, email, empresa, motor, mensagem, canal, utm_source, utm_medium, utm_campaign, utm_content,
       utm_term, pagina_origem, etapa, etapa_desde, cliente_id, os_id, perda_observacao, created_at,
       motivos_perda(nome), clientes(id, nome, cpf_cnpj), ordens_servico(id, numero, status)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (!lead) notFound();

  const [{ data: historico }, { data: motivos }, { data: equipe }] = await Promise.all([
    supabase.from("lead_historico").select("id, de, para, observacao, user_id, created_at").eq("lead_id", id).order("created_at", { ascending: false }),
    supabase.from("motivos_perda").select("id, nome").eq("ativo", true).order("ordem"),
    supabase.rpc("nomes_equipe"),
  ]);
  const nomes = new Map(((equipe ?? []) as { user_id: string; nome: string }[]).map((e) => [e.user_id, e.nome]));

  const etapa = lead.etapa as EtapaLead;
  const cliente = lead.clientes as unknown as { id: string; nome: string; cpf_cnpj: string } | null;
  const os = lead.ordens_servico as unknown as { id: string; numero: number; status: StatusOs } | null;
  const podeEditar = ["owner", "admin", "atendente"].includes(ctx.papel);
  const wa = linkWhatsapp(lead.telefone, `Olá, ${lead.nome.split(" ")[0]}! Aqui é da ${ctx.empresa.nome_fantasia}.`);
  const utm = [
    ["Origem (utm_source)", lead.utm_source],
    ["Mídia (utm_medium)", lead.utm_medium],
    ["Campanha (utm_campaign)", lead.utm_campaign],
    ["Conteúdo (utm_content)", lead.utm_content],
    ["Termo (utm_term)", lead.utm_term],
    ["Página", lead.pagina_origem],
  ].filter(([, v]) => v);

  return (
    <div className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/vendas" className="text-sm text-muted-foreground hover:underline">
            ← Vendas
          </Link>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold">
            {lead.nome}
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", ETAPA_LEAD_COR[etapa])} data-testid="etapa-lead">
              {ETAPA_LEAD_LABEL[etapa]}
            </span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {CANAL_LABEL[lead.canal as Canal]} · chegou em {dataBr(lead.created_at, true)}
            {lead.telefone ? ` · ${formatarTelefone(lead.telefone)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {wa ? (
            <Button asChild variant="outline">
              <a href={wa} target="_blank" rel="noreferrer">
                Chamar no WhatsApp
              </a>
            </Button>
          ) : null}
          {podeEditar ? (
            <AcoesLead
              leadId={lead.id}
              etapa={etapa}
              temOs={!!lead.os_id}
              motivos={motivos ?? []}
              podeExcluir={["owner", "admin"].includes(ctx.papel) && !lead.os_id}
            />
          ) : null}
        </div>
      </div>

      {etapa === "perdido" ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          Perdido: {[(lead.motivos_perda as unknown as { nome: string } | null)?.nome, lead.perda_observacao].filter(Boolean).join(" · ")}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cliente e motor</CardTitle>
          <CardDescription>
            {os
              ? "O lead acompanha a OS: recepção, orçamento, envio e aprovação."
              : "Para receber o motor, cadastre o cliente (ou escolha um já cadastrado) e abra a OS."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {cliente ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Link href={`/clientes/${cliente.id}`} className="font-medium hover:underline">
                  {cliente.nome}
                </Link>
                <span className="text-muted-foreground"> · {formatarDocumento(cliente.cpf_cnpj)}</span>
              </div>
              {!os && etapa === "novo" ? (
                <Button asChild>
                  <Link href={`/os/nova?cliente=${cliente.id}`}>Receber motor (abrir OS)</Link>
                </Button>
              ) : null}
            </div>
          ) : podeEditar && etapa === "novo" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild>
                <Link href={`/clientes/novo?lead=${lead.id}`}>Cadastrar cliente</Link>
              </Button>
              <VincularCliente leadId={lead.id} />
            </div>
          ) : (
            <p className="text-muted-foreground">Sem cliente vinculado.</p>
          )}
          {os ? (
            <div>
              <Link href={`/os/${os.id}`} className="font-medium hover:underline">
                {numeroOs(os.numero)}
              </Link>
              <span className="text-muted-foreground"> · {STATUS_OS_LABEL[os.status]}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dados do lead</CardTitle>
        </CardHeader>
        <CardContent>
          <LeadForm
            id={lead.id}
            podeEditar={podeEditar}
            valores={{
              nome: lead.nome,
              telefone: lead.telefone ?? "",
              email: lead.email ?? "",
              empresa: lead.empresa ?? "",
              motor: lead.motor ?? "",
              mensagem: lead.mensagem ?? "",
              canal: lead.canal as Canal,
              utm_source: lead.utm_source ?? "",
              utm_medium: lead.utm_medium ?? "",
              utm_campaign: lead.utm_campaign ?? "",
              utm_content: lead.utm_content ?? "",
              utm_term: lead.utm_term ?? "",
            }}
          />
        </CardContent>
      </Card>

      {utm.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Origem</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]">
              {utm.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="break-all">{v}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-2 text-sm">
            {(historico ?? []).map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{dataBr(h.created_at, true)}</span>
                <span>
                  {h.para === null
                    ? "Contato"
                    : h.de
                      ? `${ETAPA_LEAD_LABEL[h.de as EtapaLead]} → ${ETAPA_LEAD_LABEL[h.para as EtapaLead]}`
                      : `Entrou como ${ETAPA_LEAD_LABEL[h.para as EtapaLead]}`}
                </span>
                {h.observacao ? <span className="text-muted-foreground">· {h.observacao}</span> : null}
                {h.user_id && nomes.get(h.user_id) ? (
                  <span className="text-muted-foreground">· {nomes.get(h.user_id)}</span>
                ) : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
