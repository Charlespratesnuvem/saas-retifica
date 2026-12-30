import { aplicarPendentes, type LancamentoLocal, type ListaOperador } from "@/lib/operador";

/** IndexedDB do aparelho: a última lista e os lançamentos ainda não enviados. */
type Guardado = LancamentoLocal & { seq: number };

let conexao: Promise<IDBDatabase> | null = null;

function abrir() {
  conexao ??= new Promise<IDBDatabase>((ok, erro) => {
    const r = indexedDB.open("operador", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("fila", { keyPath: "seq", autoIncrement: true });
      r.result.createObjectStore("listas");
    };
    r.onsuccess = () => {
      // O iPhone fecha o banco com o app parado: a próxima chamada abre de novo.
      r.result.onclose = () => (conexao = null);
      ok(r.result);
    };
    r.onerror = () => {
      conexao = null;
      erro(r.error);
    };
  });
  return conexao;
}

const pedido = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((ok, erro) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });

const fim = (t: IDBTransaction) =>
  new Promise<void>((ok, erro) => {
    t.oncomplete = () => ok();
    t.onerror = t.onabort = () => erro(t.error);
  });

const chave = (userId: string, empresaId: string) => `${empresaId}:${userId}`;

/** Identidade e hora do toque. O id evita repetir; a hora vale mesmo se o envio demorar. */
export const novaMarca = () => ({ id: crypto.randomUUID() as string, feitoEm: Date.now() });

export async function lerFila(userId: string, empresaId: string): Promise<Guardado[]> {
  const t = (await abrir()).transaction("fila");
  const todos = await pedido<Guardado[]>(t.objectStore("fila").getAll());
  return todos.filter((l) => l.userId === userId && l.empresaId === empresaId);
}

export async function lerLista(userId: string, empresaId: string): Promise<ListaOperador | null> {
  const t = (await abrir()).transaction("listas");
  return (await pedido<ListaOperador | undefined>(t.objectStore("listas").get(chave(userId, empresaId)))) ?? null;
}

export async function salvarLista(userId: string, empresaId: string, lista: ListaOperador) {
  const t = (await abrir()).transaction("listas", "readwrite");
  t.objectStore("listas").put(lista, chave(userId, empresaId));
  await fim(t);
}

export async function guardar(l: LancamentoLocal) {
  const t = (await abrir()).transaction("fila", "readwrite");
  t.objectStore("fila").add(l);
  await fim(t);
}

export async function alterar(l: Guardado) {
  const t = (await abrir()).transaction("fila", "readwrite");
  t.objectStore("fila").put(l);
  await fim(t);
}

export async function descartar(l: Guardado) {
  const t = (await abrir()).transaction("fila", "readwrite");
  t.objectStore("fila").delete(l.seq);
  await fim(t);
}

/**
 * O servidor aceitou. Tira da fila (ou deixa só a foto) e já reflete na lista
 * guardada, para a peça não voltar atrás se a internet cair antes de recarregar.
 */
export async function confirmarEnvio(l: Guardado, aplicado: boolean) {
  const t = (await abrir()).transaction(["fila", "listas"], "readwrite");
  if (l.foto) t.objectStore("fila").put({ ...l, lancado: true });
  else t.objectStore("fila").delete(l.seq);
  if (aplicado) {
    const listas = t.objectStore("listas");
    const k = chave(l.userId, l.empresaId);
    const lista = await pedido<ListaOperador | undefined>(listas.get(k));
    if (lista) {
      const nova = aplicarPendentes(lista, [{ ...l, lancado: false }]);
      listas.put(
        {
          pecas: nova.pecas.map((p) => ({ ...p, aguardandoEnvio: undefined })),
          terminadas: nova.terminadas.map((x) => ({ ...x, aguardandoEnvio: undefined })),
        },
        k,
      );
    }
  }
  await fim(t);
}

export type { Guardado };
