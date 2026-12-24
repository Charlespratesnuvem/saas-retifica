export type EventoResposta =
  | { tipo: "andamento"; texto: string }
  | { tipo: "vivo" }
  | { tipo: "fim"; conversa: string }
  | { tipo: "erro"; texto: string };
