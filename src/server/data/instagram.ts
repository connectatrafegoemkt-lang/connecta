import "server-only";
import type { TenantContext } from "../context";
import { fromDbError } from "../errors";

/** Leituras do Instagram com o cliente do USUÁRIO (RLS do tenant + setores). */

export interface InstagramAccount {
  id: string;
  username: string;
  name: string | null;
  profile_pic: string | null;
  status: "conectado" | "erro" | "desconectado";
  last_error: string | null;
  token_expires_at: string | null;
  connected_at: string;
}

export async function getInstagramAccount(ctx: TenantContext): Promise<InstagramAccount | null> {
  const { data, error } = await ctx.db
    .select("instagram_accounts", "id, username, name, profile_pic, status, last_error, token_expires_at, connected_at")
    .maybeSingle();
  if (error) throw fromDbError(error);
  return (data as unknown as InstagramAccount | null) ?? null;
}

export interface IgConversation {
  contact_id: string;
  name: string;
  username: string | null;
  last_at: string;
  last_body: string;
  last_direction: string;
  last_inbound_at: string | null;
}

/** Conversas do Instagram, mais recentes primeiro. */
export async function listInstagramConversations(ctx: TenantContext): Promise<IgConversation[]> {
  const { data, error } = await ctx.db
    .select("interactions", "contact_id, body, direction, occurred_at, contacts(name, instagram_username)")
    .eq("type", "instagram")
    .order("occurred_at", { ascending: false })
    .limit(1000);
  if (error) throw fromDbError(error);
  const seen = new Map<string, IgConversation>();
  for (const r of data as unknown as {
    contact_id: string;
    body: string;
    direction: string;
    occurred_at: string;
    contacts: { name: string; instagram_username: string | null } | null;
  }[]) {
    const cur = seen.get(r.contact_id);
    if (cur) {
      if (!cur.last_inbound_at && r.direction === "entrada") cur.last_inbound_at = r.occurred_at;
      continue;
    }
    if (!r.contacts) continue; // contato de setor que o usuário não vê
    seen.set(r.contact_id, {
      contact_id: r.contact_id,
      name: r.contacts.name,
      username: r.contacts.instagram_username,
      last_at: r.occurred_at,
      last_body: r.body,
      last_direction: r.direction,
      last_inbound_at: r.direction === "entrada" ? r.occurred_at : null,
    });
  }
  return [...seen.values()].slice(0, 100);
}

export interface IgMessage {
  id: string;
  direction: string;
  body: string;
  status: string | null;
  occurred_at: string;
  metadata: { attachments?: { type: string; url: string | null }[]; via?: string; tag?: string } | null;
}

export async function listInstagramThread(ctx: TenantContext, contactId: string): Promise<IgMessage[]> {
  const { data, error } = await ctx.db
    .select("interactions", "id, direction, body, status, occurred_at, metadata")
    .eq("contact_id", contactId)
    .eq("type", "instagram")
    .order("occurred_at", { ascending: true })
    .limit(500);
  if (error) throw fromDbError(error);
  return data as unknown as IgMessage[];
}

export async function getInstagramContact(ctx: TenantContext, contactId: string) {
  const { data, error } = await ctx.db.select("contacts", "id, name, instagram_id, instagram_username").eq("id", contactId).maybeSingle();
  if (error) throw fromDbError(error);
  return data as unknown as { id: string; name: string; instagram_id: string | null; instagram_username: string | null } | null;
}
