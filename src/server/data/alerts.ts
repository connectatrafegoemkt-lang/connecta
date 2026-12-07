import type { TenantContext } from "../context";
import { can } from "../context";
import { fromDbError } from "../errors";
import { listWhatsappNumbers } from "./whatsapp";
import { displayName } from "@/shared/contact-name";

export interface AlertsPayload {
  numbers: { id: string; label: string; status: string; desired_state: string; last_error: string | null }[];
  lastInbound: { id: string; channel: "whatsapp" | "instagram"; at: string; contact_id: string; contact: string; preview: string } | null;
}

/**
 * Avisos do CRM (consultados a cada poucos segundos por todas as telas):
 * situação dos números de WhatsApp e a última mensagem RECEBIDA que o
 * usuário pode ver (o RLS limita ao tenant e aos setores dele).
 */
export async function getAlerts(ctx: TenantContext): Promise<AlertsPayload> {
  if (!can(ctx, "whatsapp.ver")) return { numbers: [], lastInbound: null };
  const [nums, last] = await Promise.all([
    listWhatsappNumbers(ctx),
    ctx.db
      .select("interactions", "id, type, occurred_at, body, contact_id, contacts(name, phone, whatsapp_name)")
      .in("type", ["whatsapp", "instagram"])
      .eq("direction", "entrada")
      .order("occurred_at", { ascending: false })
      .limit(1),
  ]);
  if (last.error) throw fromDbError(last.error);
  const row = (last.data as unknown as { id: string; type: string; occurred_at: string; body: string; contact_id: string; contacts: { name: string; phone: string | null; whatsapp_name: string | null } | null }[] | null)?.[0];
  return {
    numbers: nums.map((n) => ({ id: n.id, label: n.label, status: n.status, desired_state: n.desired_state, last_error: n.last_error })),
    lastInbound: row
      ? { id: row.id, channel: row.type === "instagram" ? ("instagram" as const) : ("whatsapp" as const), at: row.occurred_at, contact_id: row.contact_id, contact: row.contacts ? displayName(row.contacts) : "Contato", preview: (row.body || "Nova mensagem").slice(0, 120) }
      : null,
  };
}
