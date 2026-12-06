import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { Card, CardContent } from "@/components/ui/card";
import { LeadForm } from "../lead-form";

export const metadata: Metadata = { title: "Novo lead" };

export default async function NovoLeadPage() {
  await requireEmpresa(["owner", "admin", "atendente"]);
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/vendas" className="text-sm text-muted-foreground hover:underline">
          ← Vendas
        </Link>
        <h1 className="text-2xl font-semibold">Novo lead</h1>
        <p className="text-sm text-muted-foreground">
          Quem entrou em contato e ainda não trouxe o motor. Leads do site e dos anúncios chegam sozinhos.
        </p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <LeadForm />
        </CardContent>
      </Card>
    </div>
  );
}
