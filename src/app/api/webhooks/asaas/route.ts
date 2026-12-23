import { asaas } from "@/lib/cobranca/asaas";
import { receberAviso } from "@/lib/cobranca/webhook";

/** Avisos de pagamento do Asaas (cabeçalho asaas-access-token). */
export async function POST(request: Request) {
  return receberAviso(asaas, request);
}
