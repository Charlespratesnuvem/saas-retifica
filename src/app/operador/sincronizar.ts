import { LANCAMENTO_LABEL, type ListaOperador } from "@/lib/operador";
import { numeroOs } from "@/lib/os";
import { alterar, confirmarEnvio, descartar, lerFila, salvarLista, type Guardado } from "./armazem";

export type Conexao = "ok" | "sem_internet" | "sistema_fora" | "sem_sessao" | "outra_pessoa" | "sem_permissao";

type Resposta = { conexao: Conexao; status: number; corpo: Record<string, unknown> };

async function chamar(url: string, init: RequestInit, limiteMs: number): Promise<Resposta> {
  let r: Response;
  try {
    // Sem sessão, o sistema redireciona para o login: não seguir.
    r = await fetch(url, { ...init, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(limiteMs) });
  } catch {
    return { conexao: "sem_internet", status: 0, corpo: {} };
  }
  const corpo = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  const conexao: Conexao =
    r.type === "opaqueredirect" || r.status === 401
      ? "sem_sessao"
      : r.status === 403
        ? "sem_permissao"
        : r.status === 409
          ? "outra_pessoa"
          : r.ok || r.status === 422
            ? "ok"
            : "sistema_fora";
  return { conexao, status: r.status, corpo };
}

const textoErro = (r: Resposta) => (typeof r.corpo.erro === "string" ? r.corpo.erro : "O sistema recusou este lançamento.");

async function enviarUm(l: Guardado, avisar: (texto: string) => void): Promise<Conexao> {
  if (!l.lancado) {
    const r = await chamar(
      "/api/operador/lancamentos",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: l.id,
          user_id: l.userId,
          empresa_id: l.empresaId,
          os_id: l.os_id,
          tipo: l.tipo,
          etapa: l.etapa,
          segundos_atras: Math.max(0, (Date.now() - l.feitoEm) / 1000),
          medida: l.medida,
          nota: l.nota,
        }),
      },
      20_000,
    );
    if (r.conexao !== "ok") return r.conexao;
    if (r.status === 422) {
      await alterar({ ...l, erro: textoErro(r) });
      return "ok";
    }
    // Resposta que não é do sistema (ex.: página de login de Wi-Fi): não dá como enviado.
    if (r.corpo.ok !== true) return "sistema_fora";
    const aplicado = r.corpo.situacao === "aplicado";
    await confirmarEnvio(l, aplicado);
    if (r.corpo.situacao === "conferir") {
      avisar(`${numeroOs(l.numero)}, "${LANCAMENTO_LABEL[l.tipo]}": a oficina vai conferir. ${String(r.corpo.motivo ?? "")}.`);
    }
  }
  if (l.foto) {
    const f = new FormData();
    f.set("id", l.id);
    f.set("user_id", l.userId);
    f.set("empresa_id", l.empresaId);
    f.set("os_id", l.os_id);
    f.set("etapa", l.etapa);
    f.set("arquivo", new File([l.foto], `${l.id}.jpg`, { type: "image/jpeg" }));
    const r = await chamar("/api/operador/fotos", { method: "POST", body: f }, 90_000);
    if (r.conexao !== "ok") return r.conexao;
    if (r.status === 422) await alterar({ ...l, lancado: true, erro: textoErro(r) });
    else if (r.corpo.ok === true) await descartar(l);
    else return "sistema_fora";
  }
  return "ok";
}

/** Envia a fila na ordem em que foi lançada e baixa a lista nova. */
export async function enviarEBaixar(
  userId: string,
  empresaId: string,
  avisar: (texto: string) => void,
  aoAvancar: () => Promise<void>,
): Promise<Conexao> {
  for (const l of await lerFila(userId, empresaId)) {
    if (l.erro) continue;
    const c = await enviarUm(l, avisar);
    await aoAvancar();
    if (c !== "ok") return c;
  }
  const r = await chamar("/api/operador", {}, 20_000);
  if (r.conexao !== "ok") return r.conexao;
  if (r.corpo.ok !== true) return "sistema_fora";
  if (r.corpo.user_id !== userId || r.corpo.empresa_id !== empresaId) return "outra_pessoa";
  await salvarLista(userId, empresaId, r.corpo.lista as ListaOperador);
  return "ok";
}
