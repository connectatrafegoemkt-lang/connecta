import "server-only";
import { getTenantContext } from "@/server/context";
import { getWhatsappSession } from "@/server/data/whatsapp";
import { listQuickReplies, listScheduledAll, listScheduledMessages, type ScheduledMessage } from "@/server/data/whatsapp-media";
import type { QuickReplyOpt } from "./whatsapp-dialog";

/**
 * WhatsApp da empresa de quem está logado (a CONNECTA no CRM): situação da
 * conexão e mensagens rápidas, para enviar às leads da prospecção.
 * connected = null quando o usuário não está ligado a nenhuma empresa.
 */
export async function ownWhatsappInfo(): Promise<{
  connected: boolean | null;
  quickReplies: QuickReplyOpt[];
  scheduled: ScheduledMessage[];
  /** Telefones que já receberam uma mensagem agendada (enviada). */
  scheduledSentPhones: string[];
}> {
  try {
    const ctx = await getTenantContext();
    const [session, qr, scheduled, sent] = await Promise.all([
      getWhatsappSession(ctx),
      listQuickReplies(ctx).catch(() => []),
      listScheduledMessages(ctx, 2000).catch(() => []),
      listScheduledAll(ctx, "enviadas", 5000).catch(() => []),
    ]);
    return {
      connected: session.status === "conectado",
      quickReplies: qr.map((q) => ({ shortcut: q.shortcut, title: q.title, body: q.body })),
      scheduled,
      scheduledSentPhones: [...new Set(sent.flatMap((m) => (m.contact_phone ? [m.contact_phone] : [])))],
    };
  } catch {
    return { connected: null, quickReplies: [], scheduled: [], scheduledSentPhones: [] };
  }
}
