import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { dataBr, numeroOs, STATUS_OS, STATUS_OS_COR, STATUS_OS_LABEL, type StatusOs } from "@/lib/os";

export const metadata: Metadata = { title: "Ordens de Serviço" };

const POR_PAGINA = 30;
const ABERTAS: StatusOs[] = ["recebida", "em_analise", "aguardando_aprovacao", "aprovada", "em_execucao", "pronta"];

export default async function OsListaPage(props: PageProps<"/os">) {
  const sp = await props.searchParams;
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const statusParam = um(sp.status);
  const status = statusParam === "todas" || (STATUS_OS as readonly string[]).includes(statusParam) ? statusParam : "abertas";
  const q = um(sp.q).trim().slice(0, 60);
  const paginaNum = Number.parseInt(um(sp.pagina), 10);
  const pagina = Number.isFinite(paginaNum) && paginaNum > 1 ? paginaNum : 1;

  const ctx = await requireEmpresa();
  const podeAbrir = ctx.papel !== null && ["owner", "admin", "atendente", "tecnico"].includes(ctx.papel);
  const supabase = await createClient();

  let query = supabase
    .from("ordens_servico")
    .select(
      "id, numero, numero_externo, status, data_entrada, previsao_entrega, clientes!inner(nome, busca), motores(descricao, modelos_motor(fabricante, modelo))",
      { count: "exact" },
    )
    .order("numero", { ascending: false })
    .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1);

  if (status === "abertas") query = query.in("status", ABERTAS);
  else if (status !== "todas") query = query.eq("status", status);

  if (q) {
    const numero = Number.parseInt(q.replace(/\D/g, ""), 10);
    if (/^\s*(os\s*)?\d+\s*$/i.test(q) && Number.isFinite(numero)) {
      // O mesmo campo acha o número daqui e o do Master Key.
      query = query.or(`numero.eq.${numero},numero_externo.eq.${q.replace(/\D/g, "")}`);
    } else {
      const termo = q.replace(/[,()*%\\:"]/g, " ").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
      if (termo) query = query.like("clientes.busca", `%${termo}%`);
    }
  }

  const { data: lista, count, error } = await query;
  const total = count ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const link = (p: number) => {
    const s = new URLSearchParams();
    if (status !== "abertas") s.set("status", status);
    if (q) s.set("q", q);
    if (p > 1) s.set("pagina", String(p));
    const t = s.toString();
    return t ? `/os?${t}` : "/os";
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Ordens de Serviço</h1>
        {podeAbrir ? (
          <Button asChild>
            <Link href="/os/nova">
              <Plus aria-hidden className="size-4" />
              Nova OS
            </Link>
          </Button>
        ) : null}
      </div>

      <form className="grid gap-3 sm:grid-cols-[1fr_auto_auto]" role="search">
        <Input name="q" defaultValue={q} placeholder="Número da OS (aqui ou no Master Key) ou nome do cliente" aria-label="Buscar OS" />
        <NativeSelect name="status" defaultValue={status} aria-label="Situação" className="sm:w-56">
          <option value="abertas">Em aberto</option>
          <option value="todas">Todas</option>
          {STATUS_OS.map((s) => (
            <option key={s} value={s}>
              {STATUS_OS_LABEL[s]}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>

      {error ? (
        <p className="text-sm text-destructive">Não foi possível carregar as OS.</p>
      ) : !lista?.length ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {q || status !== "abertas" ? "Nenhuma OS encontrada com esses filtros." : "Nenhuma OS em aberto."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">OS</th>
                  <th className="px-3 py-2 font-medium">Cliente</th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell">Motor</th>
                  <th className="px-3 py-2 font-medium">Situação</th>
                  <th className="hidden px-3 py-2 font-medium lg:table-cell">Entrada</th>
                  <th className="hidden px-3 py-2 font-medium lg:table-cell">Previsão</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((o) => {
                  const cliente = o.clientes as unknown as { nome: string };
                  const motor = o.motores as unknown as {
                    descricao: string | null;
                    modelos_motor: { fabricante: string; modelo: string } | null;
                  };
                  const st = o.status as StatusOs;
                  return (
                    <tr key={o.id} className="border-t hover:bg-muted/30">
                      <td className="whitespace-nowrap px-3 py-2">
                        <Link href={`/os/${o.id}`} className="font-medium hover:underline">
                          {numeroOs(o.numero)}
                        </Link>
                        {o.numero_externo ? (
                          <div className="text-xs text-muted-foreground">Master Key {o.numero_externo}</div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">{cliente.nome}</td>
                      <td className="hidden px-3 py-2 md:table-cell">
                        {motor.modelos_motor
                          ? `${motor.modelos_motor.fabricante} ${motor.modelos_motor.modelo}`
                          : (motor.descricao ?? "—")}
                      </td>
                      <td className="px-3 py-2">
                        <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_OS_COR[st])}>
                          {STATUS_OS_LABEL[st]}
                        </span>
                      </td>
                      <td className="hidden px-3 py-2 lg:table-cell">{dataBr(o.data_entrada)}</td>
                      <td className="hidden px-3 py-2 lg:table-cell">{dataBr(o.previsao_entrega)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {total} OS
            </span>
            {paginas > 1 ? (
              <nav aria-label="Paginação" className="flex items-center gap-2">
                {pagina > 1 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={link(pagina - 1)}>Anterior</Link>
                  </Button>
                ) : null}
                <span>
                  Página {pagina} de {paginas}
                </span>
                {pagina < paginas ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={link(pagina + 1)}>Próxima</Link>
                  </Button>
                ) : null}
              </nav>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
