import Link from "next/link";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dataBr, numeroOs, STATUS_OS_COR, STATUS_OS_LABEL, type StatusOs } from "@/lib/os";

/** Histórico de OS do cliente, agrupado por motor. */
export async function OrdensDoCliente({ clienteId, podeAbrir }: { clienteId: string; podeAbrir: boolean }) {
  const supabase = await createClient();
  const [{ data: motores }, { data: ordens }] = await Promise.all([
    supabase
      .from("motores")
      .select("id, descricao, numero_motor, modelos_motor(fabricante, modelo)")
      .eq("cliente_id", clienteId)
      .order("created_at", { ascending: false }),
    supabase
      .from("ordens_servico")
      .select("id, numero, status, data_entrada, motor_id, tipo")
      .eq("cliente_id", clienteId)
      .order("numero", { ascending: false }),
  ]);

  if (!motores?.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Cadastre um motor na aba Motores para abrir uma OS.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      {motores.map((m) => {
        const modelo = m.modelos_motor as unknown as { fabricante: string; modelo: string } | null;
        const nome = modelo ? `${modelo.fabricante} ${modelo.modelo}` : (m.descricao ?? "Motor");
        const doMotor = (ordens ?? []).filter((o) => o.motor_id === m.id);
        return (
          <Card key={m.id}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">
                {nome}
                {m.numero_motor ? <span className="font-normal text-muted-foreground"> · nº {m.numero_motor}</span> : null}
              </CardTitle>
              {podeAbrir ? (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/os/nova?cliente=${clienteId}&motor=${m.id}`} aria-label={`Nova OS para ${nome}`}>
                    <Plus aria-hidden className="size-4" />
                    Nova OS
                  </Link>
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {doMotor.length ? (
                <ul className="divide-y text-sm">
                  {doMotor.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <Link href={`/os/${o.id}`} className="font-medium hover:underline">
                        {numeroOs(o.numero)}
                        {o.tipo === "garantia" ? " (garantia)" : ""}
                      </Link>
                      <span className="text-muted-foreground">{dataBr(o.data_entrada)}</span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-semibold",
                          STATUS_OS_COR[o.status as StatusOs],
                        )}
                      >
                        {STATUS_OS_LABEL[o.status as StatusOs]}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nenhuma OS para este motor.</p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
