import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getTenantContext, requirePerm } from "@/server/context";
import { HttpError } from "@/server/errors";
import { callbackUrl, connectInstagram } from "@/server/instagram";

export const dynamic = "force-dynamic";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Volta do login do Instagram. O tenant é o da SESSÃO (e precisa ser o
 * mesmo que pediu a conexão, guardado no cookie junto com o "state").
 */
export async function GET(req: NextRequest) {
  const back = (q: string) => {
    const url = new URL("/instagram", req.nextUrl.origin);
    url.search = q;
    const res = NextResponse.redirect(url);
    res.cookies.delete({ name: "ig_oauth_state", path: "/api/instagram/callback" });
    return res;
  };
  try {
    const sp = req.nextUrl.searchParams;
    if (sp.get("error")) return back("erro=cancelado");
    const code = sp.get("code")?.replace(/#_$/, "") ?? "";
    const state = sp.get("state") ?? "";
    const [cookieState, cookieTenant] = (req.cookies.get("ig_oauth_state")?.value ?? "").split(".");
    if (!code || code.length > 2000 || !state || !cookieState || !same(state, cookieState)) return back("erro=sessao");

    const ctx = await getTenantContext();
    requirePerm(ctx, "whatsapp.conectar");
    if (cookieTenant !== ctx.tenantId) return back("erro=sessao");
    await connectInstagram(ctx, code, callbackUrl(req.nextUrl.origin));
    return back("conectado=1");
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : "Não foi possível conectar o Instagram.";
    if (!(e instanceof HttpError)) console.error("[instagram] callback", e);
    return back(`erro=${encodeURIComponent(msg.slice(0, 200))}`);
  }
}
