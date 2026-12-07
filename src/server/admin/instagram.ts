import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "./supabase-admin";
import { env } from "../env";
import type { TenantContext } from "../context";
import { badRequest, fromDbError, HttpError, notFound } from "../errors";
import { IG_GRAPH, eventBody, replyWindow, type IgMessageEvent } from "@/shared/instagram";
import { decryptToken, encryptToken } from "./instagram-crypto";

/**
 * Instagram Direct (service_role). Regras de isolamento:
 *  - conectar/desconectar/enviar: tenant SEMPRE da sessão (ctx.tenantId);
 *    o contato é lido antes com o cliente do usuário (RLS + setores).
 *  - webhook: o tenant vem da conta conectada (instagram_accounts.ig_user_id
 *    = entry.id), depois de conferida a assinatura da Meta. Nada do conteúdo
 *    da mensagem decide o tenant.
 */

export function instagramConfig() {
  const c = env.instagram;
  if (!c) throw new HttpError(503, "Instagram ainda não configurado no servidor (deploy/configurar-instagram.sh).");
  return c;
}

/** Endereço de retorno do login do Instagram (tem que ser igual ao cadastrado na Meta). */
export function callbackUrl(origin: string): string {
  const base = env.crmDomain ? `https://${env.crmDomain}` : origin;
  return `${base.replace(/\/$/, "")}/api/instagram/callback`;
}

class GraphError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
  ) {
    super(message);
  }
}

async function graph<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || json.error) {
    const err = (json.error ?? {}) as { message?: string; code?: number; error_user_msg?: string };
    const msg = err.error_user_msg || err.message || (typeof json.error_message === "string" ? json.error_message : `HTTP ${res.status}`);
    throw new GraphError(String(msg).slice(0, 300), typeof err.code === "number" ? err.code : null);
  }
  return json as T;
}

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

// ---------------------------------------------------------------------
// Conectar / desconectar (tenant da sessão)
// ---------------------------------------------------------------------

export async function connectInstagram(ctx: TenantContext, code: string, redirectUri: string): Promise<{ username: string }> {
  const cfg = instagramConfig();
  // 1) código → token curto
  const short = await graph<{ access_token: string }>("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: qs({ client_id: cfg.appId, client_secret: cfg.appSecret, grant_type: "authorization_code", redirect_uri: redirectUri, code }),
  }).catch((e: Error) => {
    throw badRequest(`O Instagram recusou a conexão: ${e.message}`);
  });
  // 2) token curto → token de 60 dias
  const long = await graph<{ access_token: string; expires_in?: number }>(
    `https://graph.instagram.com/access_token?${qs({ grant_type: "ig_exchange_token", client_secret: cfg.appSecret, access_token: short.access_token })}`,
  );
  // 3) dados da conta profissional (user_id = id que chega no webhook)
  const me = await graph<{ user_id?: string | number; id: string; username?: string; name?: string; profile_picture_url?: string; account_type?: string }>(
    `${IG_GRAPH}/me?${qs({ fields: "user_id,username,name,profile_picture_url,account_type", access_token: long.access_token })}`,
  );
  const igUserId = String(me.user_id ?? me.id);
  if (!/^[0-9]{1,30}$/.test(igUserId)) throw badRequest("Resposta inesperada do Instagram.");
  // 4) passa a receber as mensagens desta conta no webhook
  await graph(`${IG_GRAPH}/me/subscribed_apps?${qs({ subscribed_fields: "messages", access_token: long.access_token })}`, { method: "POST" });

  const admin = supabaseAdmin();
  const { data: owner } = await admin.from("instagram_accounts").select("tenant_id").eq("ig_user_id", igUserId).maybeSingle();
  if (owner && owner.tenant_id !== ctx.tenantId) {
    throw badRequest("Esta conta do Instagram já está conectada a outra empresa no CRM.");
  }
  // uma conta por cliente: trocar de conta remove a anterior
  await admin.from("instagram_accounts").delete().eq("tenant_id", ctx.tenantId).neq("ig_user_id", igUserId);

  const row = {
    tenant_id: ctx.tenantId,
    ig_user_id: igUserId,
    username: (me.username ?? "").slice(0, 100),
    name: me.name?.slice(0, 200) ?? null,
    profile_pic: me.profile_picture_url?.slice(0, 2000) ?? null,
    status: "conectado",
    last_error: null,
    token_expires_at: new Date(Date.now() + (long.expires_in ?? 60 * 86400) * 1000).toISOString(),
    connected_by: ctx.userId,
    connected_at: new Date().toISOString(),
  };
  const { data: acc, error } = await admin
    .from("instagram_accounts")
    .upsert(row, { onConflict: "ig_user_id" })
    .select("id, tenant_id")
    .single();
  if (error) throw fromDbError(error);
  if (acc.tenant_id !== ctx.tenantId) throw badRequest("Conta do Instagram pertence a outra empresa.");
  const { error: tErr } = await admin.from("instagram_tokens").upsert({
    tenant_id: ctx.tenantId,
    account_id: acc.id,
    token_enc: encryptToken(cfg.tokenKey, ctx.tenantId, acc.id, long.access_token),
  });
  if (tErr) throw fromDbError(tErr);
  return { username: row.username };
}

export async function disconnectInstagram(ctx: TenantContext): Promise<void> {
  const admin = supabaseAdmin();
  const acc = await loadAccount(ctx.tenantId).catch(() => null);
  if (acc?.token) {
    // para de receber webhooks desta conta (melhor esforço)
    await graph(`${IG_GRAPH}/me/subscribed_apps?${qs({ access_token: acc.token })}`, { method: "DELETE" }).catch(() => undefined);
  }
  const { error } = await admin.from("instagram_accounts").delete().eq("tenant_id", ctx.tenantId);
  if (error) throw fromDbError(error);
}

// ---------------------------------------------------------------------
// Token (só dentro deste arquivo)
// ---------------------------------------------------------------------

interface LoadedAccount {
  id: string;
  tenantId: string;
  igUserId: string;
  token: string;
}

async function loadAccount(tenantId: string): Promise<LoadedAccount> {
  const cfg = instagramConfig();
  const admin = supabaseAdmin();
  const { data: acc, error } = await admin
    .from("instagram_accounts")
    .select("id, tenant_id, ig_user_id, token_expires_at, instagram_tokens(token_enc)")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw fromDbError(error);
  const enc = (acc?.instagram_tokens as unknown as { token_enc: string } | { token_enc: string }[] | null) ?? null;
  const tokenEnc = Array.isArray(enc) ? enc[0]?.token_enc : enc?.token_enc;
  if (!acc || !tokenEnc) throw badRequest("Conecte o Instagram primeiro.");
  let token = decryptToken(cfg.tokenKey, tenantId, acc.id, tokenEnc);

  // Renova o token de 60 dias quando faltar menos de 10 dias.
  const exp = acc.token_expires_at ? new Date(acc.token_expires_at).getTime() : 0;
  if (exp && exp - Date.now() < 10 * 86400_000 && exp > Date.now()) {
    try {
      const r = await graph<{ access_token: string; expires_in?: number }>(
        `https://graph.instagram.com/refresh_access_token?${qs({ grant_type: "ig_refresh_token", access_token: token })}`,
      );
      token = r.access_token;
      await admin
        .from("instagram_tokens")
        .update({ token_enc: encryptToken(cfg.tokenKey, tenantId, acc.id, token) })
        .eq("tenant_id", tenantId)
        .eq("account_id", acc.id);
      await admin
        .from("instagram_accounts")
        .update({ token_expires_at: new Date(Date.now() + (r.expires_in ?? 60 * 86400) * 1000).toISOString() })
        .eq("tenant_id", tenantId)
        .eq("id", acc.id);
    } catch {
      // segue com o token atual; se ele vencer, a tela pede para reconectar
    }
  }
  return { id: acc.id, tenantId, igUserId: acc.ig_user_id, token };
}

async function markError(tenantId: string, accountId: string, message: string) {
  await supabaseAdmin()
    .from("instagram_accounts")
    .update({ status: "erro", last_error: message.slice(0, 500) })
    .eq("tenant_id", tenantId)
    .eq("id", accountId);
}

// ---------------------------------------------------------------------
// Enviar (tenant da sessão; contato visível ao usuário)
// ---------------------------------------------------------------------

export async function sendInstagramMessage(ctx: TenantContext, contactId: string, text: string): Promise<void> {
  // Leitura com o cliente do USUÁRIO: RLS do tenant + setores.
  const { data: contact, error } = await ctx.db.select("contacts", "id, instagram_id").eq("id", contactId).maybeSingle();
  if (error) throw fromDbError(error);
  const c = contact as unknown as { id: string; instagram_id: string | null } | null;
  if (!c) throw notFound("Contato não encontrado");
  if (!c.instagram_id) throw badRequest("Este contato não tem conversa no Instagram.");

  const last = await ctx.db
    .select("interactions", "occurred_at")
    .eq("contact_id", c.id)
    .eq("type", "instagram")
    .eq("direction", "entrada")
    .order("occurred_at", { ascending: false })
    .limit(1);
  if (last.error) throw fromDbError(last.error);
  const lastAt = (last.data as unknown as { occurred_at: string }[])[0]?.occurred_at ?? null;
  const win = replyWindow(lastAt);
  if (win.mode === "fechada") {
    throw badRequest("Prazo de resposta do Instagram encerrado (7 dias). Só dá para responder quando a pessoa mandar uma nova mensagem.");
  }

  const acc = await loadAccount(ctx.tenantId);
  const payload: Record<string, unknown> = { recipient: { id: c.instagram_id }, message: { text } };
  if (win.mode === "humano") {
    payload.messaging_type = "MESSAGE_TAG";
    payload.tag = "HUMAN_AGENT";
  }
  let sent: { message_id?: string };
  try {
    sent = await graph<{ message_id?: string }>(`${IG_GRAPH}/${acc.igUserId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${acc.token}` },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    const ge = e as GraphError;
    if (ge.code === 190) {
      await markError(ctx.tenantId, acc.id, "Acesso ao Instagram expirou. Conecte de novo.");
      throw badRequest("O acesso ao Instagram expirou. Clique em Reconectar.");
    }
    throw badRequest(`O Instagram não aceitou a mensagem: ${ge.message}`);
  }

  const { error: insErr } = await supabaseAdmin()
    .from("interactions")
    .insert({
      tenant_id: ctx.tenantId,
      contact_id: c.id,
      type: "instagram",
      direction: "saida",
      body: text,
      status: "enviado",
      external_id: sent.message_id ?? `crm-${randomUUID()}`,
      created_by: ctx.userId,
      metadata: { account_id: acc.id, ...(win.mode === "humano" ? { tag: "HUMAN_AGENT" } : {}) },
    });
  if (insErr && insErr.code !== "23505") throw fromDbError(insErr);
}

// ---------------------------------------------------------------------
// Webhook (tenant da conta conectada)
// ---------------------------------------------------------------------

async function fetchProfile(token: string, igsid: string): Promise<{ name: string | null; username: string | null }> {
  try {
    const p = await graph<{ name?: string; username?: string }>(`${IG_GRAPH}/${igsid}?${qs({ fields: "name,username", access_token: token })}`);
    return { name: p.name?.trim().slice(0, 200) || null, username: p.username?.slice(0, 100) || null };
  } catch {
    return { name: null, username: null };
  }
}

async function contactFor(tenantId: string, peerId: string, token: string | null): Promise<string> {
  const admin = supabaseAdmin();
  const found = await admin.from("contacts").select("id").eq("tenant_id", tenantId).eq("instagram_id", peerId).maybeSingle();
  if (found.data) return found.data.id as string;
  const prof = token ? await fetchProfile(token, peerId) : { name: null, username: null };
  const name = prof.name || (prof.username ? `@${prof.username}` : "Contato do Instagram");
  const ins = await admin
    .from("contacts")
    .insert({ tenant_id: tenantId, name, instagram_id: peerId, instagram_username: prof.username, source: "Instagram" })
    .select("id")
    .single();
  if (ins.error) {
    if (ins.error.code === "23505") {
      const again = await admin.from("contacts").select("id").eq("tenant_id", tenantId).eq("instagram_id", peerId).single();
      if (again.data) return again.data.id as string;
    }
    throw fromDbError(ins.error);
  }
  return ins.data.id as string;
}

/** Grava as mensagens recebidas (e as enviadas pelo app do Instagram). Devolve quantas entraram. */
export async function ingestInstagramEvents(events: IgMessageEvent[]): Promise<number> {
  if (!events.length) return 0;
  const admin = supabaseAdmin();
  let saved = 0;
  const accounts = new Map<string, LoadedAccount | null>();
  for (const ev of events) {
    if (!accounts.has(ev.accountId)) {
      const { data } = await admin
        .from("instagram_accounts")
        .select("tenant_id, tenants(suspended_at)")
        .eq("ig_user_id", ev.accountId)
        .neq("status", "desconectado")
        .maybeSingle();
      // cliente suspenso pela CONNECTA: não recebe nada (como o worker do WhatsApp)
      const suspended = !!(data?.tenants as unknown as { suspended_at: string | null } | null)?.suspended_at;
      accounts.set(ev.accountId, data && !suspended ? await loadAccount(data.tenant_id as string).catch(() => null) : null);
    }
    const acc = accounts.get(ev.accountId);
    if (!acc || acc.igUserId !== ev.accountId) continue; // conta não conectada em nenhum cliente

    const exists = await admin.from("interactions").select("id").eq("tenant_id", acc.tenantId).eq("external_id", ev.mid).maybeSingle();
    if (exists.data) continue; // eco do que o CRM enviou, ou reenvio do webhook

    const contactId = await contactFor(acc.tenantId, ev.peerId, acc.token);
    const { error } = await admin.from("interactions").insert({
      tenant_id: acc.tenantId,
      contact_id: contactId,
      type: "instagram",
      direction: ev.outgoing ? "saida" : "entrada",
      body: eventBody(ev),
      status: ev.outgoing ? "enviado" : null,
      external_id: ev.mid,
      occurred_at: ev.at.toISOString(),
      metadata: { account_id: acc.id, ...(ev.attachments.length ? { attachments: ev.attachments } : {}), ...(ev.outgoing ? { via: "app" } : {}) },
    });
    if (error && error.code !== "23505") throw fromDbError(error);
    if (!error) saved++;
  }
  return saved;
}
