import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "@/lib/utils";
import { dataBr, ETAPAS, ETAPA_LABEL, numeroOs, STATUS_OS_LABEL, type EntradaOs, type Etapa, type StatusOs } from "@/lib/os";
import { AtualizarAutomatico } from "./atualizar";

export const metadata: Metadata = {
  title: "Acompanhamento do motor",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Portal = {
  numero: number;
  status: StatusOs;
  etapa_atual: Etapa | null;
  entrada: EntradaOs;
  aguardando_pecas: boolean;
  nao_autorizada: boolean;
  etapas_ligadas: { desmontagem: boolean; montagem: boolean } | null;
  data_entrada: string;
  previsao_entrega: string | null;
  data_entrega: string | null;
  empresa: { nome: string; telefone: string | null; email: string | null };
  cliente: string;
  motor: string;
  etapas: { etapa: Etapa; iniciada_em: string; finalizada_em: string | null }[];
  historico: { para: StatusOs; em: string }[];
  fotos: { id: string; etapa: Etapa | "recepcao"; legenda: string | null; path: string }[];
};

const MENSAGEM: Record<StatusOs, string> = {
  recebida: "Recebemos o seu motor e estamos fazendo a conferência de entrada.",
  em_analise: "O motor está sendo lavado e medido para a Análise Dimensional e Diagnóstico.",
  aguardando_aprovacao: "A análise terminou. Estamos aguardando a sua aprovação do orçamento.",
  aprovada: "Orçamento aprovado. O motor entra na usinagem em breve.",
  em_execucao: "O motor está em execução na oficina.",
  pronta: "Seu motor está pronto para retirada.",
  entregue: "Motor entregue. Obrigado pela confiança!",
  cancelada: "",
};

async function urlsAssinadas(caminhos: string[]) {
  if (!caminhos.length) return new Map<string, string>();
  try {
    const { data } = await createAdminClient().storage.from("os-fotos").createSignedUrls(caminhos, 3600);
    return new Map((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path ?? "", d.signedUrl]));
  } catch (e) {
    console.error("[portal] fotos indisponíveis", e);
    return new Map<string, string>();
  }
}

export default async function PortalOsPage(props: PageProps<"/p/os/[token]">) {
  const { token } = await props.params;
  if (!/^[0-9a-f]{48}$/.test(token)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("portal_os", { p_token: token });
  if (error) console.error("[portal]", error);
  if (!data) notFound();
  const os = data as Portal;

  const urls = await urlsAssinadas(os.fotos.map((f) => f.path));
  const passouPor = new Set(os.etapas.map((e) => e.etapa));
  // Serviço que entrou autorizado não passa por lavação e diagnóstico. Etapa
  // desligada só aparece se a OS já passou por ela.
  const etapas = ETAPAS.filter((e) => {
    if (passouPor.has(e)) return true;
    if (os.nao_autorizada && ["usinagem", "montagem", "controle_qualidade"].includes(e)) return false;
    if (e === "desmontagem" || e === "montagem") return os.etapas_ligadas?.[e] ?? false;
    return os.entrada !== "autorizada" || !["lavagem_quimica", "analise_dimensional"].includes(e);
  });
  const idxAtual = os.etapa_atual ? etapas.indexOf(os.etapa_atual) : -1;
  const mensagem = os.nao_autorizada && os.status === "pronta"
    ? "O serviço não foi autorizado. O motor está liberado para retirada."
    : os.aguardando_pecas
      ? "Estamos aguardando a chegada de peças para continuar o serviço."
      : MENSAGEM[os.status];
  const recebida = os.status === "recebida";

  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-4 py-8">
      <AtualizarAutomatico segundos={60} />
      <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">{os.empresa.nome}</p>
        <h1 className="text-2xl font-semibold">
          Olá, {os.cliente}! Acompanhe o seu motor
        </h1>
        <p className="text-sm text-muted-foreground">
          {numeroOs(os.numero)} · {os.motor} · entrada em {dataBr(os.data_entrada)}
        </p>
      </header>

      <section className="grid gap-2 rounded-lg border p-4" aria-label="Situação atual">
        <p className="text-sm text-muted-foreground">Situação atual</p>
        <p className="text-xl font-semibold" data-testid="situacao">
          {STATUS_OS_LABEL[os.status]}
          {os.etapa_atual && !["entregue", "aguardando_aprovacao"].includes(os.status)
            ? ` · ${ETAPA_LABEL[os.etapa_atual]}`
            : ""}
        </p>
        <p className="text-sm">{mensagem}</p>
        {os.previsao_entrega && !os.data_entrega ? (
          <p className="text-sm text-muted-foreground">Previsão de entrega: {dataBr(os.previsao_entrega)}</p>
        ) : null}
      </section>

      <section aria-label="Etapas" className="grid gap-2">
        <h2 className="text-base font-medium">Etapas</h2>
        <ol className="grid gap-2">
          <li className="flex items-center gap-3 text-sm">
            <span className="size-3 rounded-full bg-primary" aria-hidden />
            Recepção {recebida ? "(em andamento)" : ""}
          </li>
          {etapas.map((e, i) => {
            const feita = os.status === "entregue" || (passouPor.has(e) && i < idxAtual);
            const atual = !recebida && os.status !== "entregue" && i === idxAtual;
            return (
              <li key={e} className={cn("flex items-center gap-3 text-sm", !feita && !atual && "text-muted-foreground")}>
                <span
                  aria-hidden
                  className={cn(
                    "size-3 rounded-full border",
                    feita && "border-primary bg-primary",
                    atual && "border-primary bg-primary/30 ring-2 ring-primary/40",
                  )}
                />
                {ETAPA_LABEL[e]}
                {atual ? " (agora)" : ""}
              </li>
            );
          })}
        </ol>
      </section>

      {os.fotos.length ? (
        <section aria-label="Fotos" className="grid gap-2">
          <h2 className="text-base font-medium">Fotos do processo</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {os.fotos.map((f) => {
              const url = urls.get(f.path);
              return (
                <li key={f.id} className="grid gap-1 text-xs text-muted-foreground">
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={url} alt={f.legenda ?? ETAPA_LABEL[f.etapa]} className="aspect-square w-full rounded object-cover" />
                  ) : (
                    <div className="grid aspect-square place-items-center rounded bg-muted">Foto indisponível</div>
                  )}
                  {f.legenda ?? ETAPA_LABEL[f.etapa]}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <footer className="border-t pt-4 text-sm text-muted-foreground">
        Dúvidas? Fale com {os.empresa.nome}
        {os.empresa.telefone ? ` pelo ${os.empresa.telefone}` : ""}
        {os.empresa.email ? ` ou ${os.empresa.email}` : ""}. Esta página atualiza sozinha a cada minuto.
      </footer>
    </main>
  );
}
