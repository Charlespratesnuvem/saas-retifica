"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function Imprimir() {
  return (
    <Button type="button" variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}>
      <Printer aria-hidden className="size-4" />
      Imprimir
    </Button>
  );
}
