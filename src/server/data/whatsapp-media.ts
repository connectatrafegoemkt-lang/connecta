import "server-only";
import { requirePerm, type TenantContext } from "../context";
import { badRequest, fromDbError, notFound } from "../errors";
import { extFromMime, safeName } from "@/shared/media-names";
import { listWhatsappNumbers, pickSendingNumber } from "./whatsapp";
import { INTERVAL_MAX, INTERVAL_MIN, parseInterval, rotationPlan, sequenceSlot } from "@/shared/schedule";
import { displayName } from "@/shared/contact-name";
import { fillForContact } from "./placeholders";

export type MediaKind = "audio" | "image" | "video" | "document";
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const DOC_MIMES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "text/csv",
  "application/zip",
]);

/** Classifica o arquivo enviado; recusa tipos não permitidos. */
export function classifyUpload(mime: string, wantAudio = false): MediaKind {
  const base = mime.split(";")[0].trim().toLowerCase();
  if (base.startsWith("audio/")) return "audio";
  if (wantAudio) throw badRequest("Áudio inválido");
  if (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(base)) return "image";
  if (["video/mp4", "video/3gpp", "video/quicktime"].includes(base)) return "video";
  if (DOC_MIMES.has(base)) return "document";
  throw badRequest("Tipo de arquivo não permitido");
}

async function ensureContactWithPhone(ctx: TenantContext, contactId: string) {
  const c = await ctx.db.select("contacts", "id, phone").eq("id", contactId).maybeSingle();
  if (c.error) throw fromDbError(c.error);
  if (!c.data) throw notFound("Contato não encontrado");
  if (!(c.data as unknown as { phone: string | null }).phone) throw badRequest("Contato sem telefone");
}

/** Valida o agendamento e escolhe o número que vai enviar. */
async function ensureCanSend(ctx: TenantContext, contactId: string, scheduledAt: string | null, sessionId?: string | null) {
  if (scheduledAt) {
    const when = new Date(scheduledAt).getTime();
    if (!Number.isFinite(when) || when < Date.now() - 60_000) throw badRequest("Data de agendamento no passado");
    if (when > Date.now() + 366 * 86_400_000) throw badRequest("Agendamento muito distante");
  }
  return pickSendingNumber(ctx, contactId, sessionId, !scheduledAt);
}

/** Envia (ou agenda) uma mensagem com arquivo. O arquivo vai para a pasta do tenant da sessão. */
export async function queueMediaMessage(
  ctx: TenantContext,
  input: { contactId: string; file: File; caption: string; scheduledAt: string | null; asVoice: boolean; sessionId?: string | null },
) {
  if (input.file.size === 0) throw badRequest("Arquivo vazio");
  if (input.file.size > MAX_UPLOAD_BYTES) throw badRequest("Arquivo maior que 20 MB");
  if (input.caption.length > 4096) throw badRequest("Legenda muito longa");
  const mime = input.file.type || "application/octet-stream";
  const kind = classifyUpload(mime, input.asVoice);
  await ensureContactWithPhone(ctx, input.contactId);
  const caption = await fillForContact(ctx, input.contactId, input.caption);
  const session_id = await ensureCanSend(ctx, input.contactId, input.scheduledAt, input.sessionId);

  const original = input.file.name && input.file.name !== "blob" ? input.file.name : `audio.${extFromMime(mime)}`;
  const path = ctx.db.storagePath("whatsapp", input.contactId, `${Date.now()}-${safeName(original)}`);
  const up = await ctx.db.storage.upload(path, input.file, { contentType: mime.split(";")[0], upsert: false });
  if (up.error) throw badRequest("Falha ao enviar o arquivo");

  const { data, error } = await ctx.db
    .insert("whatsapp_outbox", {
      contact_id: input.contactId,
      body: caption,
      media_kind: kind,
      media_path: path,
      media_mime: mime,
      media_filename: kind === "document" ? safeName(original) : null,
      scheduled_at: input.scheduledAt,
      session_id,
    })
    .select("id, status, scheduled_at")
    .single();
  if (error) {
    await ctx.db.storage.remove([path]);
    throw fromDbError(error);
  }
  return data as unknown as { id: string; status: string; scheduled_at: string | null };
}

/** Texto imediato ou agendado. */
export async function queueTextMessage(
  ctx: TenantContext,
  contactId: string,
  body: string,
  scheduledAt: string | null,
  sessionId?: string | null,
) {
  await ensureContactWithPhone(ctx, contactId);
  const session_id = await ensureCanSend(ctx, contactId, scheduledAt, sessionId);
  const text = await fillForContact(ctx, contactId, body);
  const { data, error } = await ctx.db
    .insert("whatsapp_outbox", { contact_id: contactId, body: text, scheduled_at: scheduledAt, session_id })
    .select("id, status, scheduled_at")
    .single();
  if (error) throw fromDbError(error);
  return data as unknown as { id: string; status: string; scheduled_at: string | null };
}

export async function cancelScheduled(ctx: TenantContext, id: string) {
  const { data, error } = await ctx.db.delete("whatsapp_outbox").eq("id", id).select("id, media_path");
  if (error) throw fromDbError(error);
  if (!data?.length) throw notFound("Agendamento não encontrado ou já enviado");
  const path = (data[0] as unknown as { media_path: string | null }).media_path;
  if (path) await ctx.db.storage.remove([path]);
}

/** Exclui um agendamento que deu erro (ex.: número sem WhatsApp). */
export async function deleteFailedScheduled(ctx: TenantContext, id: string) {
  const { data, error } = await ctx.db.delete("whatsapp_outbox").eq("id", id).eq("status", "erro").select("id, media_path");
  if (error) throw fromDbError(error);
  if (!data?.length) throw notFound("Agendamento com erro não encontrado");
  const path = (data[0] as unknown as { media_path: string | null }).media_path;
  if (path) await ctx.db.storage.remove([path]);
}

/**
 * "Apagar número incorreto": tira o telefone do contato do agendamento com
 * erro e apaga os agendamentos dele que iriam falhar do mesmo jeito (com erro
 * e os que ainda esperam envio). Devolve o telefone removido.
 */
export async function clearWrongNumber(ctx: TenantContext, outboxId: string): Promise<{ phone: string | null; removed: number }> {
  requirePerm(ctx, "contatos.editar");
  const { data, error } = await ctx.db.select("whatsapp_outbox", "contact_id, contacts(phone)").eq("id", outboxId).maybeSingle();
  if (error) throw fromDbError(error);
  if (!data) throw notFound("Agendamento não encontrado");
  const row = data as unknown as { contact_id: string; contacts: { phone: string | null } | null };
  const phone = row.contacts?.phone ?? null;
  const upd = await ctx.db.update("contacts", { phone: null }).eq("id", row.contact_id).select("id");
  if (upd.error) throw fromDbError(upd.error);
  if (!upd.data?.length) throw notFound("Contato não encontrado");
  // agendamentos desse contato que falhariam de novo
  const failed = await ctx.db.delete("whatsapp_outbox").eq("contact_id", row.contact_id).eq("status", "erro").select("id, media_path");
  if (failed.error) throw fromDbError(failed.error);
  const paths = ((failed.data as unknown as { media_path: string | null }[]) ?? []).flatMap((r) => (r.media_path ? [r.media_path] : []));
  if (paths.length) await ctx.db.storage.remove(paths);
  const pending = await cancelScheduledForContact(ctx, row.contact_id);
  return { phone, removed: (failed.data?.length ?? 0) + pending };
}

/** Cancela todas as mensagens agendadas (ainda não enviadas) de um contato. Devolve quantas. */
export async function cancelScheduledForContact(ctx: TenantContext, contactId: string): Promise<number> {
  const { data, error } = await ctx.db
    .select("whatsapp_outbox", "id")
    .eq("contact_id", contactId)
    .eq("status", "pendente")
    .not("scheduled_at", "is", null);
  if (error) throw fromDbError(error);
  let n = 0;
  for (const r of (data as unknown as { id: string }[] | null) ?? []) {
    await cancelScheduled(ctx, r.id).then(() => n++, () => undefined);
  }
  return n;
}

/** Links temporários (1h) para exibir mídias; o RLS do storage só libera a pasta do tenant. */
export async function signedUrlsFor(ctx: TenantContext, paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p) => p.startsWith(`${ctx.tenantId}/`)))];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const { data } = await ctx.db.storage.createSignedUrls(unique, 3600);
  for (const r of data ?? []) if (r.signedUrl && r.path) out.set(r.path, r.signedUrl);
  return out;
}

// ------------------------------------------------------- mensagens rápidas
export interface QuickReply {
  id: string;
  shortcut: string;
  title: string;
  body: string;
}

export async function listQuickReplies(ctx: TenantContext): Promise<QuickReply[]> {
  const { data, error } = await ctx.db.select("quick_replies", "id, shortcut, title, body").order("shortcut");
  if (error) throw fromDbError(error);
  return data as unknown as QuickReply[];
}

export async function createQuickReply(ctx: TenantContext, input: { shortcut: string; title: string; body: string }) {
  const { error } = await ctx.db.insert("quick_replies", input);
  if (error?.code === "23505") throw badRequest(`Já existe uma mensagem rápida com o atalho /${input.shortcut}.`);
  if (error) throw fromDbError(error);
}

export async function updateQuickReply(ctx: TenantContext, id: string, input: { shortcut: string; title: string; body: string }) {
  const { data, error } = await ctx.db.update("quick_replies", input).eq("id", id).select("id");
  if (error?.code === "23505") throw badRequest(`Já existe uma mensagem rápida com o atalho /${input.shortcut}.`);
  if (error) throw fromDbError(error);
  if (!data?.length) throw notFound("Mensagem rápida não encontrada");
}

export async function deleteQuickReply(ctx: TenantContext, id: string) {
  const { data, error } = await ctx.db.delete("quick_replies").eq("id", id).select("id");
  if (error) throw fromDbError(error);
  if (!data?.length) throw notFound("Mensagem rápida não encontrada");
}

// ------------------------------------------------------- mensagens agendadas
export interface ScheduledMessage {
  id: string;
  body: string;
  scheduled_at: string;
  media_kind: string | null;
  media_filename: string | null;
  session_id: string | null;
  contact_id: string;
  contact_name: string;
  contact_phone: string | null;
}

/** Mensagens agendadas (ainda não enviadas) do tenant da sessão, da mais próxima à mais distante. */
export async function listScheduledMessages(ctx: TenantContext, limit = 200): Promise<ScheduledMessage[]> {
  const { data, error } = await ctx.db
    .select("whatsapp_outbox", "id, body, scheduled_at, media_kind, media_filename, session_id, contact_id, contacts(name, phone)")
    .eq("status", "pendente")
    .not("scheduled_at", "is", null)
    .order("scheduled_at", { ascending: true })
    .limit(limit);
  if (error) throw fromDbError(error);
  return (data as unknown as (Omit<ScheduledMessage, "contact_name" | "contact_phone"> & { contacts: { name: string; phone: string | null } | null })[]).map(
    ({ contacts, ...r }) => ({ ...r, contact_name: contacts?.name ?? "Contato", contact_phone: contacts?.phone ?? null }),
  );
}

/**
 * Dados da janela "Agendar envio": números de WhatsApp, respostas rápidas e
 * a sugestão do rodízio (próximo número e horário, por número, das 08:00 às
 * 18:30). Tudo do tenant da sessão.
 */
export async function getScheduleInfo(ctx: TenantContext, minutes: number) {
  const [numbers, quickReplies, pending] = await Promise.all([
    listWhatsappNumbers(ctx),
    listQuickReplies(ctx).catch(() => []),
    ctx.db
      .select("whatsapp_outbox", "session_id, scheduled_at")
      .eq("status", "pendente")
      .not("scheduled_at", "is", null)
      .order("scheduled_at", { ascending: false })
      .limit(5000),
  ]);
  if (pending.error) throw fromDbError(pending.error);
  const primary = numbers.find((n) => n.is_primary) ?? numbers[0];
  const lastBySession: Record<string, string> = {};
  for (const r of (pending.data as unknown as { session_id: string | null; scheduled_at: string }[]) ?? []) {
    const sid = r.session_id ?? primary?.id;
    if (sid && !lastBySession[sid]) lastBySession[sid] = r.scheduled_at; // já vem do mais tarde ao mais cedo
  }
  // rodízio entre os números conectados (se nenhum estiver, entre todos)
  const connected = numbers.filter((n) => n.status === "conectado");
  const pool = (connected.length ? connected : numbers).map((n) => ({ id: n.id, label: n.label, phone: n.phone }));
  const plan = rotationPlan(pool, lastBySession, minutes);
  return {
    numbers: numbers.map((n) => ({ id: n.id, label: n.label, phone: n.phone, status: n.status, is_primary: n.is_primary })),
    quickReplies: quickReplies.map((q) => ({ id: q.id, shortcut: q.shortcut, title: q.title, body: q.body })),
    plan,
  };
}

export type ScheduledFilter = "pendentes" | "enviadas" | "erro";

export interface ScheduledRow extends ScheduledMessage {
  status: string;
  error: string | null;
  updated_at: string;
}

/**
 * Todas as mensagens agendadas do tenant da sessão: a enviar (da mais
 * próxima à mais distante), já enviadas ou com erro (das mais recentes).
 */
export async function listScheduledAll(ctx: TenantContext, filter: ScheduledFilter, limit = 300): Promise<ScheduledRow[]> {
  const status = filter === "pendentes" ? ["pendente", "enviando"] : filter === "enviadas" ? ["enviado"] : ["erro"];
  const { data, error } = await ctx.db
    .select(
      "whatsapp_outbox",
      "id, body, scheduled_at, media_kind, media_filename, session_id, contact_id, status, error, updated_at, contacts(name, phone, whatsapp_name)",
    )
    .in("status", status)
    .not("scheduled_at", "is", null)
    .order("scheduled_at", { ascending: filter === "pendentes" })
    .limit(limit);
  if (error) throw fromDbError(error);
  return (
    data as unknown as (Omit<ScheduledRow, "contact_name" | "contact_phone"> & {
      contacts: { name: string; phone: string | null; whatsapp_name: string | null } | null;
    })[]
  ).map(({ contacts, ...r }) => ({
    ...r,
    contact_name: contacts ? displayName(contacts) : "Contato",
    contact_phone: contacts?.phone ?? null,
  }));
}

/** Quantas mensagens agendadas há em cada situação (para as abas). */
export async function countScheduledByStatus(ctx: TenantContext): Promise<Record<ScheduledFilter, number>> {
  const count = async (st: string[]) => {
    const { count: n } = await ctx.db
      .select("whatsapp_outbox", "id", { count: "exact", head: true })
      .in("status", st)
      .not("scheduled_at", "is", null);
    return n ?? 0;
  };
  const [pendentes, enviadas, erro] = await Promise.all([count(["pendente", "enviando"]), count(["enviado"]), count(["erro"])]);
  return { pendentes, enviadas, erro };
}

/**
 * Horário do agendamento a partir do formulário: data/hora escolhida, ou
 * "em sequência" (intervalo em minutos depois da última mensagem agendada
 * do cliente). Devolve null para envio imediato.
 */
export async function resolveSchedule(
  ctx: TenantContext,
  input: { scheduledAt: string | null; interval: unknown },
): Promise<string | null> {
  if (input.interval !== null && input.interval !== undefined && input.interval !== "") {
    const minutes = parseInterval(input.interval);
    if (!minutes) throw badRequest(`Intervalo inválido (de ${INTERVAL_MIN} a ${INTERVAL_MAX} minutos)`);
    const { data, error } = await ctx.db
      .select("whatsapp_outbox", "scheduled_at")
      .eq("status", "pendente")
      .not("scheduled_at", "is", null)
      .order("scheduled_at", { ascending: false })
      .limit(1);
    if (error) throw fromDbError(error);
    const last = (data as unknown as { scheduled_at: string | null }[] | null)?.[0]?.scheduled_at ?? null;
    return sequenceSlot(last, minutes);
  }
  return input.scheduledAt;
}

export async function countScheduledMessages(ctx: TenantContext): Promise<number> {
  const { count, error } = await ctx.db
    .select("whatsapp_outbox", "id", { count: "exact", head: true })
    .eq("status", "pendente")
    .not("scheduled_at", "is", null);
  if (error) return 0;
  return count ?? 0;
}
