import { Suspense } from "react";
import type { Metadata } from "next";
import { Wrench } from "lucide-react";
import { requireUsuario } from "@/lib/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmpresaForm } from "./empresa-form";

export const metadata: Metadata = { title: "Dados da retífica" };

export default function OnboardingPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-muted/40 px-4 py-12">
      <div className="flex items-center gap-2 text-lg font-semibold">
        <Wrench aria-hidden className="size-5" />
        Gestão de Retífica
      </div>
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>Cadastre sua retífica</CardTitle>
          <Suspense fallback={<CardDescription>Só mais um passo.</CardDescription>}>
            <Saudacao />
          </Suspense>
        </CardHeader>
        <CardContent>
          <EmpresaForm />
        </CardContent>
      </Card>
    </main>
  );
}

async function Saudacao() {
  const ctx = await requireUsuario();
  const primeiroNome = ctx.nome.split(" ")[0];
  return (
    <CardDescription>
      {primeiroNome ? `Olá, ${primeiroNome}. ` : ""}Informe os dados da empresa. Você poderá completar o endereço depois.
    </CardDescription>
  );
}
