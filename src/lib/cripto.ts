import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { serverEnv } from "@/lib/env.server";

/** Chave AES de 32 bytes, em base64, na variável CREDENCIAIS_CHAVE. */
function chave() {
  const bruta = serverEnv().CREDENCIAIS_CHAVE;
  const bytes = bruta ? Buffer.from(bruta, "base64") : null;
  if (bytes?.length !== 32) throw new Error("CREDENCIAIS_CHAVE ausente ou inválida (esperado: 32 bytes em base64)");
  return bytes;
}

/**
 * Cifra uma credencial (AES-256-GCM). O contexto (id da empresa) entra na
 * autenticação: o texto cifrado de uma empresa não abre em outra.
 */
export function cifrar(texto: string, contexto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(), iv).setAAD(Buffer.from(contexto));
  const corpo = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), corpo.toString("base64")].join(".");
}

export function decifrar(cifrado: string, contexto: string) {
  const [versao, iv, tag, corpo] = cifrado.split(".");
  if (versao !== "v1" || !iv || !tag || !corpo) throw new Error("Credencial em formato desconhecido");
  const d = createDecipheriv("aes-256-gcm", chave(), Buffer.from(iv, "base64"), { authTagLength: 16 })
    .setAAD(Buffer.from(contexto))
    .setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(corpo, "base64")), d.final()]).toString("utf8");
}

export function sha256(texto: string) {
  return createHash("sha256").update(texto).digest("hex");
}

export function tokenAleatorio(bytes = 32) {
  return randomBytes(bytes).toString("hex");
}

/** Assinatura HMAC (base64url) com chave derivada, separada por contexto. */
export function assinar(texto: string, contexto: string) {
  const derivada = Buffer.from(hkdfSync("sha256", chave(), "", `assinatura:${contexto}`, 32));
  return createHmac("sha256", derivada).update(texto).digest("base64url");
}
