import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { numeroOs } from "@/lib/os";
import { RESULTADO_CONTATO_LABEL, type LigarHoje } from "@/lib/quadro";
import { formatarTelefone, hojeSp, linkWhatsapp, moeda } from "@/lib/vendas";
import { ContatoForm } from "../contato-form";

export const metadata: Metadata = { title: "Ligar hoje" };

export default async function LigarHojePage() {
  const ctx = await requireEmpresa(["owner", "admin", "atendente"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ligar_hoje");
  const lista = (data ?? []) as LigarHoje[];
  const amanha = hojeSp(1);

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/producao" className="text-sm text-muted-foreground hover:underline">
          ← Quadro de produção
        </Link>
        <h1 className="text-2xl font-semibold">Ligar hoje</h1>
        <p className="text-sm text-muted-foreground">
          Orçamentos sem resposta. Primeiro os que pedem decisão, depois os de maior valor.
        </p>
      </div>
      {error ? (
        <p className="text-sm text-destructive">Não foi possível carregar a lista.</p>
      ) : lista.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Ninguém para ligar hoje.</CardContent>
        </Card>
      ) : (
        <ul className="grid gap-4">
          {lista.map((l) => {
            const nome = numeroOs(l.numero);
            const zap = linkWhatsapp(
              l.telefone,
              `Olá! Aqui é da ${ctx.empresa.nome_fantasia}. Conseguiu ver o orçamento do seu motor (${nome})?`,
            );
            return (
              <li key={l.os_id}>
                <Card aria-label={nome} role="group">
                  <CardContent className="grid gap-4 pt-6 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link href={`/os/${l.os_id}`} className="font-medium hover:underline">
                          {nome} · {l.cliente}
                        </Link>
                        <p className="text-muted-foreground">
                          {l.motor}
                          {l.numero_externo ? ` · Master Key ${l.numero_externo}` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">{moeda(l.total)}</p>
                        <p className="text-muted-foreground">
                          {l.dias === 0 ? "enviado hoje" : `enviado há ${l.dias} ${l.dias === 1 ? "dia" : "dias"}`}
                        </p>
                      </div>
                    </div>
                    {l.decidir ? (
                      <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2">
                        {l.recusado_motivo
                          ? `Cliente não autorizou: ${l.recusado_motivo}. `
                          : "Muito tempo sem resposta. É hora de decidir se encerra. "}
                        <Link href={`/os/${l.os_id}#autorizacao`} className="font-medium underline">
                          Encerrar e cobrar lavação e análise
                        </Link>
                      </p>
                    ) : null}
                    {l.ultimo_resultado ? (
                      <p className="text-muted-foreground">
                        Última ligação: {RESULTADO_CONTATO_LABEL[l.ultimo_resultado]}
                        {l.ultima_observacao ? `, ${l.ultima_observacao}` : ""} ({l.contatos} no total)
                      </p>
                    ) : null}
                    {l.telefone ? (
                      <div className="flex flex-wrap gap-2">
                        <Button asChild size="sm">
                          <a href={`tel:${l.telefone.replace(/[^\d+]/g, "")}`}>Ligar {formatarTelefone(l.telefone)}</a>
                        </Button>
                        {zap ? (
                          <Button asChild size="sm" variant="outline">
                            <a href={zap} target="_blank" rel="noreferrer">
                              Abrir WhatsApp
                            </a>
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-muted-foreground">Cliente sem telefone cadastrado.</p>
                    )}
                    <ContatoForm osId={l.os_id} numero={nome} amanha={amanha} recusado={l.recusado_motivo !== null} />
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
