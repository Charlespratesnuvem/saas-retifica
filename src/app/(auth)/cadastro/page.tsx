import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { CadastroForm } from "./cadastro-form";

export const metadata: Metadata = { title: "Cadastro" };

export default function CadastroPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Criar conta</CardTitle>
        <CardDescription>Depois do cadastro você informa os dados da sua retífica.</CardDescription>
      </CardHeader>
      <CardContent>
        <Suspense>
          <CadastroForm />
        </Suspense>
      </CardContent>
      <CardFooter className="text-sm text-muted-foreground">
        Já tem conta?&nbsp;
        <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
          Entrar
        </Link>
      </CardFooter>
    </Card>
  );
}
