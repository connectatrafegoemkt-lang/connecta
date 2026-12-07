import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getTenantContext, requirePerm } from "@/server/context";
import { errorResponse } from "@/server/http";
import { callbackUrl, instagramConfig } from "@/server/instagram";
import { authorizeUrl } from "@/shared/instagram";

export const dynamic = "force-dynamic";

/** Leva o cliente para o login do Instagram (OAuth oficial da Meta). */
export async function GET(req: NextRequest) {
  try {
    const ctx = await getTenantContext();
    requirePerm(ctx, "whatsapp.conectar");
    const cfg = instagramConfig();
    const state = randomBytes(24).toString("base64url");
    const res = NextResponse.redirect(authorizeUrl(cfg.appId, callbackUrl(req.nextUrl.origin), state));
    // "state" amarra o retorno a este navegador (contra CSRF no login)
    res.cookies.set("ig_oauth_state", `${state}.${ctx.tenantId}`, {
      httpOnly: true,
      secure: req.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/api/instagram/callback",
      maxAge: 600,
    });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
