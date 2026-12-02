import "server-only";
import type { TenantContext } from "../context";
import { fromDbError } from "../errors";
import { displayName } from "@/shared/contact-name";
import { fillPlaceholders } from "@/shared/quick-reply";

/**
 * Troca os marcadores ({{nome}}, {{empresa}}…) pelos dados do contato do
 * tenant da sessão, na hora de colocar a mensagem na fila de envio.
 */
export async function fillForContact(ctx: TenantContext, contactId: string, text: string): Promise<string> {
  if (!text.includes("{")) return text;
  const { data, error } = await ctx.db.select("contacts", "name, phone, whatsapp_name, company").eq("id", contactId).maybeSingle();
  if (error) throw fromDbError(error);
  if (!data) return text;
  const c = data as unknown as { name: string; phone: string | null; whatsapp_name: string | null; company: string | null };
  return fillPlaceholders(text, { name: displayName(c), company: c.company });
}
