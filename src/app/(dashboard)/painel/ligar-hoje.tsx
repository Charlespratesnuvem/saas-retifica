import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { numeroOs } from "@/lib/os";
import type { LigarHoje as Linha } from "@/lib/quadro";
import { moeda } from "@/lib/vendas";

/** Orçamentos sem resposta. Sem ninguém para ligar, não aparece. */
export async function LigarHoje() {
  const { papel } = await requireEmpresa();
  if (!["owner", "admin", "atendente"].includes(papel)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("ligar_hoje");
  const lista = (data ?? []) as Linha[];
  if (!lista.length) return null;
  const total = lista.reduce((s, l) => s + Number(l.total), 0);
  return (
    <Card data-testid="ligar-hoje">
      <CardHeader>
        <CardTitle className="text-base">
          <Link href="/producao/ligar" className="hover:underline">
            Ligar hoje ({lista.length})
          </Link>
        </CardTitle>
        <CardDescription>{moeda(total)} em orçamentos esperando resposta.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-1 text-sm">
          {lista.slice(0, 5).map((l) => (
            <li key={l.os_id} className="flex justify-between gap-3">
              <span className="truncate">
                {numeroOs(l.numero)} · {l.cliente}
                {l.decidir ? <span className="text-amber-700 dark:text-amber-300"> · decidir</span> : null}
              </span>
              <span className="whitespace-nowrap">{moeda(l.total)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
