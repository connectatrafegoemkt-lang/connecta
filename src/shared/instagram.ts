/**
 * Instagram Direct (API oficial da Meta, "Instagram API com login do Instagram").
 * Funções puras: janela de resposta, leitura do webhook e montagem de URLs.
 *
 * Regras da Meta (não dá para contornar):
 *  - só dá para responder quem mandou mensagem primeiro (sem DM "fria");
 *  - até 24h depois da última mensagem da pessoa: resposta normal;
 *  - de 24h a 7 dias: só com a etiqueta HUMAN_AGENT (resposta de uma pessoa,
 *    nunca automação/IA);
 *  - depois de 7 dias: fechado até a pessoa escrever de novo.
 */
export const IG_GRAPH = "https://graph.instagram.com/v21.0";
export const IG_SCOPES = ["instagram_business_basic", "instagram_business_manage_messages"] as const;

const H = 3_600_000;
export const IG_STANDARD_WINDOW_MS = 24 * H;
export const IG_HUMAN_AGENT_WINDOW_MS = 7 * 24 * H;

export type ReplyWindow =
  | { mode: "normal"; until: Date }
  | { mode: "humano"; until: Date }
  | { mode: "fechada"; until: null };

/** Até quando dá para responder, a partir da última mensagem recebida da pessoa. */
export function replyWindow(lastInboundAt: string | Date | null | undefined, now: Date = new Date()): ReplyWindow {
  if (!lastInboundAt) return { mode: "fechada", until: null };
  const t = new Date(lastInboundAt).getTime();
  if (Number.isNaN(t)) return { mode: "fechada", until: null };
  const n = now.getTime();
  if (n < t + IG_STANDARD_WINDOW_MS) return { mode: "normal", until: new Date(t + IG_STANDARD_WINDOW_MS) };
  if (n < t + IG_HUMAN_AGENT_WINDOW_MS) return { mode: "humano", until: new Date(t + IG_HUMAN_AGENT_WINDOW_MS) };
  return { mode: "fechada", until: null };
}

/** "faltam 3 h", "faltam 2 dias", "faltam 12 min" */
export function timeLeft(until: Date, now: Date = new Date()): string {
  const ms = Math.max(0, until.getTime() - now.getTime());
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} dias`;
}

export interface IgAttachment {
  type: string;
  url: string | null;
}

export interface IgMessageEvent {
  /** Conta profissional que recebeu o webhook (entry.id). */
  accountId: string;
  /** A outra pessoa da conversa (IGSID). */
  peerId: string;
  /** true = mensagem enviada pela conta (pelo app do Instagram ou pelo CRM). */
  outgoing: boolean;
  mid: string;
  text: string;
  attachments: IgAttachment[];
  at: Date;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);
const IG_ID = /^[0-9]{1,30}$/;

/**
 * Extrai as mensagens do corpo do webhook (object = "instagram").
 * Ignora leituras, reações, mensagens apagadas e tudo que não tiver formato válido.
 */
export function parseWebhook(body: unknown): IgMessageEvent[] {
  if (!isObj(body) || body.object !== "instagram" || !Array.isArray(body.entry)) return [];
  const out: IgMessageEvent[] = [];
  for (const entry of body.entry) {
    if (!isObj(entry)) continue;
    const accountId = str(entry.id);
    if (!accountId || !IG_ID.test(accountId) || !Array.isArray(entry.messaging)) continue;
    for (const ev of entry.messaging) {
      if (!isObj(ev) || !isObj(ev.message)) continue;
      const m = ev.message;
      if (m.is_deleted === true || m.is_unsupported === true) continue;
      const mid = str(m.mid);
      const sender = isObj(ev.sender) ? str(ev.sender.id) : null;
      const recipient = isObj(ev.recipient) ? str(ev.recipient.id) : null;
      if (!mid || mid.length > 300 || !sender || !recipient) continue;
      const outgoing = m.is_echo === true;
      const peerId = outgoing ? recipient : sender;
      if (!IG_ID.test(peerId) || peerId === accountId) continue;
      const attachments: IgAttachment[] = Array.isArray(m.attachments)
        ? m.attachments.filter(isObj).map((a) => ({
            type: (str(a.type) ?? "arquivo").slice(0, 30),
            url: isObj(a.payload) ? (str(a.payload.url)?.slice(0, 2000) ?? null) : null,
          }))
        : [];
      const ts = typeof ev.timestamp === "number" ? ev.timestamp : Date.now();
      out.push({
        accountId,
        peerId,
        outgoing,
        mid,
        text: (str(m.text) ?? "").slice(0, 20000),
        attachments: attachments.slice(0, 10),
        at: new Date(ts < 1e12 ? ts * 1000 : ts),
      });
    }
  }
  return out;
}

const ATTACH_LABEL: Record<string, string> = {
  image: "📷 Foto",
  video: "🎬 Vídeo",
  audio: "🎤 Áudio",
  file: "📎 Arquivo",
  share: "🔗 Publicação compartilhada",
  story_mention: "📣 Mencionou você no story",
  ig_reel: "🎬 Reel",
  reel: "🎬 Reel",
};

/** Texto que aparece na conversa (anexos sem texto viram um rótulo). */
export function eventBody(e: Pick<IgMessageEvent, "text" | "attachments">): string {
  if (e.text) return e.text;
  if (e.attachments.length) return e.attachments.map((a) => ATTACH_LABEL[a.type] ?? "📎 Anexo").join(" · ");
  return "(mensagem sem texto)";
}

/** URL de autorização (login do Instagram) para o cliente conectar a conta. */
export function authorizeUrl(appId: string, redirectUri: string, state: string): string {
  const p = new URLSearchParams({
    enable_fb_login: "0",
    force_authentication: "1",
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: IG_SCOPES.join(","),
    state,
  });
  return `https://www.instagram.com/oauth/authorize?${p.toString()}`;
}
