import { Suspense } from "react";
import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PAPEL_LABEL, type Papel } from "@/lib/validation/schemas";
import { ConviteForm } from "./convite-form";
import { AcoesMembro, RevogarConviteButton } from "./acoes";

export const metadata: Metadata = { title: "Usuários" };

export default function UsuariosPage() {
  return (
    <div className="grid max-w-4xl gap-6">
      <h1 className="text-2xl font-semibold">Usuários</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando…</p>}>
        <Conteudo />
      </Suspense>
    </div>
  );
}

type Membro = {
  membership_id: string;
  user_id: string;
  nome: string | null;
  email: string;
  role: string;
  ativo: boolean;
};

const dataBR = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });

async function Conteudo() {
  const ctx = await requireEmpresa(["owner", "admin"]);
  const supabase = await createClient();

  const [{ data: membros, error }, { data: convites }] = await Promise.all([
    supabase.rpc("listar_membros"),
    supabase
      .from("convites")
      .select("id, email, role, expira_em")
      .is("aceito_em", null)
      .order("created_at", { ascending: false }),
  ]);

  if (error) return <p className="text-sm text-destructive">Não foi possível carregar os usuários.</p>;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Convidar usuário</CardTitle>
          <CardDescription>A pessoa recebe um link por e-mail, válido por 7 dias.</CardDescription>
        </CardHeader>
        <CardContent>
          <ConviteForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Equipe</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th className="py-2 pr-4 font-medium">Nome</th>
                <th className="py-2 pr-4 font-medium">E-mail</th>
                <th className="py-2 pr-4 font-medium">Papel</th>
                <th className="py-2 font-medium">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {((membros ?? []) as Membro[]).map((m) => (
                <tr key={m.membership_id} className="border-b last:border-0">
                  <td className="py-2 pr-4">
                    {m.nome || "Sem nome"}
                    {m.user_id === ctx.userId ? <span className="text-muted-foreground"> (você)</span> : null}
                    {!m.ativo ? (
                      <Badge variant="outline" className="ml-2">
                        Desativado
                      </Badge>
                    ) : null}
                  </td>
                  <td className="py-2 pr-4">{m.email}</td>
                  <td className="py-2 pr-4">{PAPEL_LABEL[m.role as Papel] ?? m.role}</td>
                  <td className="py-2 text-right">
                    {m.user_id !== ctx.userId &&
                    (ctx.papel === "owner" || m.role !== "owner") ? (
                      <AcoesMembro
                        membershipId={m.membership_id}
                        role={m.role as Papel}
                        ativo={m.ativo}
                        podeDarDono={ctx.papel === "owner"}
                      />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {convites && convites.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Convites pendentes</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {convites.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {c.email} · {PAPEL_LABEL[c.role as Papel] ?? c.role} · expira em{" "}
                    {dataBR.format(new Date(c.expira_em))}
                  </span>
                  <RevogarConviteButton conviteId={c.id} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
