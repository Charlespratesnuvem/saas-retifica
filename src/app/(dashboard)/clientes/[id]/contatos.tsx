import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ContatoForm, RemoverContatoButton } from "./contatos-client";

export async function Contatos({ clienteId, podeEditar }: { clienteId: string; podeEditar: boolean }) {
  const supabase = await createClient();
  const { data: contatos } = await supabase
    .from("cliente_contatos")
    .select("id, nome, cargo, telefone, email")
    .eq("cliente_id", clienteId)
    .order("nome");

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Pessoas de contato</CardTitle>
        </CardHeader>
        <CardContent>
          {contatos?.length ? (
            <ul className="divide-y">
              {contatos.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="text-sm">
                    <div className="font-medium">
                      {p.nome}
                      {p.cargo ? <span className="font-normal text-muted-foreground"> · {p.cargo}</span> : null}
                    </div>
                    <div className="text-muted-foreground">
                      {[p.telefone, p.email].filter(Boolean).join(" · ") || "Sem telefone ou e-mail"}
                    </div>
                  </div>
                  {podeEditar ? <RemoverContatoButton id={p.id} clienteId={clienteId} nome={p.nome} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum contato cadastrado.</p>
          )}
        </CardContent>
      </Card>
      {podeEditar ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Adicionar contato</CardTitle>
          </CardHeader>
          <CardContent>
            <ContatoForm clienteId={clienteId} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
