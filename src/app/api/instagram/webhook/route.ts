import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { handleInstagramWebhook, instagramConfig, instagramReady } from "@/server/instagram";

export const dynamic = "force-dynamic";

/**
 * Webhook da Meta (público, sem sessão).
 * GET: verificação do endereço (hub.verify_token).
 * POST: mensagens novas. Só é aceito com assinatura válida
 * (X-Hub-Signature-256 com o segredo do app); o cliente (tenant) é o dono
 * da conta do Instagram que recebeu a mensagem.
 */
export async function GET(req: NextRequest) {
  if (!instagramReady()) return new Response("não configurado", { status: 503 });
  const sp = req.nextUrl.searchParams;
  const token = sp.get("hub.verify_token") ?? "";
  const want = instagramConfig().verifyToken;
  const ok = sp.get("hub.mode") === "subscribe" && token.length === want.length && timingSafeEqual(Buffer.from(token), Buffer.from(want));
  if (!ok) return new Response("token inválido", { status: 403 });
  return new Response(sp.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(req: NextRequest) {
  if (!instagramReady()) return new Response("não configurado", { status: 503 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return new Response("grande demais", { status: 413 });
  try {
    const r = await handleInstagramWebhook(raw, req.headers.get("x-hub-signature-256"));
    if (!r.ok) return new Response("assinatura inválida", { status: 401 });
    return new Response("ok", { status: 200 });
  } catch (e) {
    console.error("[instagram] webhook", e);
    // 500 => a Meta tenta de novo mais tarde (mensagens duplicadas são ignoradas)
    return new Response("erro", { status: 500 });
  }
}
