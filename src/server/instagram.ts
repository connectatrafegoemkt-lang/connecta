import "server-only";
import { validSignature } from "./admin/instagram-crypto";
import { ingestInstagramEvents, instagramConfig } from "./admin/instagram";
import { parseWebhook } from "@/shared/instagram";

/**
 * Instagram Direct. A implementação usa service_role
 * (src/server/admin/instagram.ts): conectar/desconectar/enviar sempre com o
 * tenant da sessão; o webhook só depois de conferir a assinatura da Meta e
 * com o tenant da conta conectada.
 */
export { callbackUrl, connectInstagram, disconnectInstagram, instagramConfig, sendInstagramMessage } from "./admin/instagram";

/** true quando o app da Meta está configurado no servidor. */
export function instagramReady(): boolean {
  try {
    instagramConfig();
    return true;
  } catch {
    return false;
  }
}

/** Confere a assinatura do webhook e grava as mensagens. */
export async function handleInstagramWebhook(rawBody: string, signature: string | null): Promise<{ ok: boolean; saved: number }> {
  const cfg = instagramConfig();
  if (!validSignature(rawBody, signature, cfg.appSecret)) return { ok: false, saved: 0 };
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: true, saved: 0 };
  }
  return { ok: true, saved: await ingestInstagramEvents(parseWebhook(body)) };
}
