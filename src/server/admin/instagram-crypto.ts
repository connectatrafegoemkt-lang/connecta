import "server-only";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Token do Instagram cifrado com AES-256-GCM.
 *  - Chave mestra: INSTAGRAM_TOKEN_KEY (32 bytes, base64), só no servidor.
 *  - Chave por tenant: HKDF(mestra, salt = tenant_id).
 *  - AAD = "<tenant_id>:<account_id>": o valor cifrado só abre na linha e no
 *    tenant onde foi gravado.
 */
const VERSION = "v1";
const INFO = "connecta-instagram-token-v1";

function keyFor(masterB64: string, tenantId: string): Buffer {
  const master = Buffer.from(masterB64, "base64");
  if (master.length !== 32) throw new Error("INSTAGRAM_TOKEN_KEY deve ter 32 bytes em base64");
  return Buffer.from(hkdfSync("sha256", master, Buffer.from(tenantId, "utf8"), INFO, 32));
}

export function encryptToken(masterB64: string, tenantId: string, accountId: string, token: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFor(masterB64, tenantId), iv);
  c.setAAD(Buffer.from(`${tenantId}:${accountId}`, "utf8"));
  const ct = Buffer.concat([c.update(token, "utf8"), c.final()]);
  return `${VERSION}:${Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64")}`;
}

export function decryptToken(masterB64: string, tenantId: string, accountId: string, payload: string): string {
  const [version, data] = payload.split(":", 2);
  if (version !== VERSION || !data) throw new Error("Formato de token inválido");
  const raw = Buffer.from(data, "base64");
  const d = createDecipheriv("aes-256-gcm", keyFor(masterB64, tenantId), raw.subarray(0, 12));
  d.setAAD(Buffer.from(`${tenantId}:${accountId}`, "utf8"));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

/** Confere o cabeçalho X-Hub-Signature-256 ("sha256=<hex>") com o segredo do app. */
export function validSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const got = Buffer.from(header.slice(7), "hex");
  const want = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return got.length === want.length && timingSafeEqual(got, want);
}
