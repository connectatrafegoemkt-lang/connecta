"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlarmClock,
  CircleCheck,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  ListOrdered,
  Loader2,
  Mic,
  Paperclip,
  Send,
  Square,
  Timer,
  Trash2,
  TriangleAlert,
  Type,
  X,
  Zap,
} from "lucide-react";
import { whatsappSendAction } from "@/app/(app)/actions";
import { openProspectChatAction, scheduleProspectAction } from "@/app/plataforma/prospeccao/actions";
import { brDateTime, INTERVAL_PRESETS, phoneTail, WINDOW_LABEL, type RotationSlot } from "@/shared/schedule";
import { hasPlaceholders } from "@/shared/quick-reply";
import { PROSPECT_STATUS, STATUS_LABEL, type ProspectStatus } from "@/shared/prospects";
import { phoneFmt } from "./format";
import { useRememberedInterval } from "./use-remembered-interval";
import { useVoiceRecorder } from "./use-voice-recorder";

export type ScheduleTarget = { kind: "contact"; contactId: string } | { kind: "prospect"; prospectId: string; status?: string };
type Kind = "texto" | "audio" | "imagem" | "documento";

interface Info {
  numbers: { id: string; label: string; phone: string | null; status: string; is_primary: boolean }[];
  quickReplies: { id: string; shortcut: string; title: string; body: string }[];
  plan: { slots: RotationSlot[]; pick: RotationSlot | null };
}

const KINDS: { id: Kind; label: string; icon: typeof Type }[] = [
  { id: "texto", label: "Texto", icon: Type },
  { id: "audio", label: "Áudio", icon: Mic },
  { id: "imagem", label: "Imagem", icon: ImageIcon },
  { id: "documento", label: "Documento", icon: FileText },
];
const DOC_ACCEPT = "application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip";
const RODIZIO_KEY = "connecta:rodizio-ligado";

// Brasília: UTC−3 o ano todo (sem horário de verão desde 2019)
const BRT = 3 * 3600_000;
const toBrt = (iso: string) => {
  const d = new Date(Date.parse(iso) - BRT).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
};
const fromBrt = (date: string, time: string) => (date && time ? new Date(`${date}T${time}:00-03:00`).toISOString() : "");
const weekday = (date: string) => {
  if (!date) return "";
  const w = new Date(`${date}T12:00:00-03:00`).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "America/Sao_Paulo" });
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Agora + 1h, arredondado para 5 min (horário de Brasília). */
const defaultSlot = () => toBrt(new Date(Math.ceil((Date.now() + 3600_000) / 300_000) * 300_000).toISOString());

/** Botões "Agendar" e "Rodízio" de um contato (abrem a janela "Agendar envio"). */
export function ScheduleButtons({ contactId, name, compact = false }: { contactId: string; name: string; compact?: boolean }) {
  const [open, setOpen] = useState<null | "agendar" | "rodizio">(null);
  const size = compact ? "h-8 w-8" : "h-9 w-9";
  return (
    <>
      <span className="flex shrink-0 items-center gap-1">
        <button type="button" className={`icon-btn ${size}`} title={`Agendar mensagem para ${name}`} aria-label={`Agendar mensagem para ${name}`} onClick={() => setOpen("agendar")}>
          <AlarmClock className="h-4 w-4" />
        </button>
        <button type="button" className={`icon-btn ${size}`} title={`Rodízio: agendar para ${name} no próximo número e horário livre`} aria-label={`Rodízio para ${name}`} onClick={() => setOpen("rodizio")}>
          <ListOrdered className="h-4 w-4" />
        </button>
      </span>
      {open && <ScheduleDialog target={{ kind: "contact", contactId }} name={name} rodizio={open === "rodizio"} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * Janela "Agendar envio": texto, áudio, imagem ou documento; número que
 * envia; data e horário; rodízio (próximo número e horário livre, das 08:00
 * às 18:30) com intervalo; atalhos de data. O servidor só envia na data e
 * hora escolhidas.
 */
export function ScheduleDialog({
  target,
  name,
  rodizio: rodizioInitial,
  initialText = "",
  initialWhen = "agendar",
  onClose,
  onDone,
}: {
  target: ScheduleTarget;
  name: string;
  /** Abrir em "Agendar" (padrão) ou "Enviar agora". */
  initialWhen?: "agendar" | "agora";
  /** Abrir com o rodízio ligado (padrão: o último usado). */
  rodizio?: boolean;
  initialText?: string;
  onClose: () => void;
  onDone?: (message: string) => void;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("texto");
  const [when, setWhen] = useState<"agendar" | "agora">(initialWhen);
  const now = when === "agora";
  const [text, setText] = useState(initialText);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [date, setDate] = useState(() => defaultSlot().date);
  const [time, setTime] = useState(() => defaultSlot().time);
  const [rodizio, setRodizioState] = useState(rodizioInitial ?? false);
  const [interval, setIntervalMin] = useRememberedInterval();
  const [etapa, setEtapa] = useState(target.kind === "prospect" && target.status === "novo" ? "contatado" : "");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const rec = useVoiceRecorder();
  const fileInput = useRef<HTMLInputElement>(null);

  // rodízio: lembra se estava ligado (quando a janela não veio já decidida)
  useEffect(() => {
    if (rodizioInitial !== undefined) return;
    const restore = () => {
      try {
        if (localStorage.getItem(RODIZIO_KEY) === "1") setRodizioState(true);
      } catch {
        /* sem armazenamento */
      }
    };
    restore();
  }, [rodizioInitial]);
  const setRodizio = (on: boolean) => {
    setRodizioState(on);
    try {
      localStorage.setItem(RODIZIO_KEY, on ? "1" : "0");
    } catch {
      /* sem armazenamento */
    }
  };

  const applySlot = useCallback((slot: RotationSlot | null | undefined) => {
    if (!slot) return;
    setSessionId(slot.id);
    const b = toBrt(slot.next);
    setDate(b.date);
    setTime(b.time);
  }, []);

  // carrega números, respostas rápidas e a sugestão do rodízio
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/whatsapp/agendar?intervalo=${encodeURIComponent(interval)}`, { cache: "no-store" });
        const j = await res.json();
        if (!alive) return;
        if (!res.ok) return setLoadError(j.error ?? "Não foi possível carregar os números do WhatsApp.");
        setInfo(j as Info);
        setLoadError(null);
      } catch {
        if (alive) setLoadError("Sem conexão. Tente de novo.");
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [interval]);

  // número padrão (principal conectado) quando não está no rodízio
  useEffect(() => {
    if (!info || sessionId) return;
    const pickDefault = () => {
      const def = info.numbers.find((n) => n.status === "conectado" && n.is_primary) ?? info.numbers.find((n) => n.status === "conectado") ?? info.numbers[0];
      if (def) setSessionId(def.id);
    };
    pickDefault();
  }, [info, sessionId]);

  // rodízio ligado (ou intervalo trocado): próximo número e horário livre
  useEffect(() => {
    if (!rodizio || !info) return;
    const follow = () => applySlot(info.plan.pick);
    follow();
  }, [rodizio, info, applySlot]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const [opening, startOpening] = useTransition();
  function openChat() {
    if (target.kind !== "prospect") return;
    const fd = new FormData();
    fd.set("id", target.prospectId);
    startOpening(async () => {
      const r = await openProspectChatAction({}, fd); // redireciona para a conversa
      if (r?.error) setError(r.error);
    });
  }

  function chooseNumber(id: string) {
    setSessionId(id);
    if (rodizio) applySlot(info?.plan.slots.find((s) => s.id === id));
  }

  function pickFile(f: File | null) {
    setFile(f);
    setPreview(f && (f.type.startsWith("image/") || f.type.startsWith("audio/")) ? URL.createObjectURL(f) : null);
  }

  function changeKind(k: Kind) {
    setKind(k);
    pickFile(null);
    rec.discard();
    if (fileInput.current) fileInput.current.value = "";
  }

  const slot = info?.plan.slots.find((s) => s.id === sessionId);
  const number = info?.numbers.find((n) => n.id === sessionId);
  const iso = fromBrt(date, time);
  const audio = rec.audio ? new File([rec.audio], "audio.webm", { type: rec.audio.type || "audio/webm" }) : kind === "audio" ? file : null;
  const media = kind === "audio" ? audio : kind === "texto" ? null : file;
  const ready = !pending && !rec.recording && (now || !!iso) && (kind === "texto" ? !!text.trim() : !!media);

  function submit() {
    setError(null);
    setDone(null);
    if (!now && !iso) return setError("Escolha a data e o horário.");
    if (!now && Date.parse(iso) < Date.now() - 60_000) return setError("Esse horário já passou. Escolha um horário no futuro.");
    if (now && number && number.status !== "conectado") return setError(`O número "${number.label}" não está conectado. Agende ou escolha outro número.`);
    const caption = kind === "audio" ? "" : text.trim();
    start(async () => {
      let message = "";
      if (target.kind === "prospect") {
        const fd = new FormData();
        fd.set("id", target.prospectId);
        if (now) fd.set("agora", "1");
        else fd.set("scheduled_at", iso);
        if (sessionId) fd.set("session_id", sessionId);
        fd.set("body", caption);
        if (media) fd.set("file", media);
        if (kind === "audio") fd.set("voice", "1");
        if (etapa) fd.set("etapa", etapa);
        const r = await scheduleProspectAction(fd);
        if (r.error) return setError(r.error);
        message = r.message ?? "Agendado.";
      } else if (media) {
        const fd = new FormData();
        fd.set("contact_id", target.contactId);
        fd.set("caption", caption);
        if (!now) fd.set("scheduled_at", iso);
        if (sessionId) fd.set("session_id", sessionId);
        if (kind === "audio") fd.set("voice", "1");
        fd.set("file", media);
        const res = await fetch("/api/whatsapp/media", { method: "POST", body: fd });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) return setError(j.error ?? "Falha ao agendar");
        message = j.scheduled_at ? `Agendado para ${brDateTime(j.scheduled_at)}.` : "Enviado para a fila do WhatsApp.";
      } else {
        const fd = new FormData();
        fd.set("contact_id", target.contactId);
        fd.set("body", caption);
        if (!now) fd.set("scheduled_at", iso);
        if (sessionId) fd.set("session_id", sessionId);
        const r = await whatsappSendAction({}, fd);
        if (r.error) return setError(r.error);
        message = r.message ?? (now ? "Mensagem enviada para a fila do WhatsApp." : "Mensagem agendada.");
      }
      setDone(message);
      onDone?.(message);
      router.refresh();
      setTimeout(onClose, 1400);
    });
  }

  const label = "mb-0.5 block text-[11px] font-medium uppercase tracking-wide text-subtle";
  const today = toBrt(new Date().toISOString()).date;
  const slotName = slot ? phoneTail(slot.phone) || slot.label : "";

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`${now ? "Enviar" : "Agendar"} mensagem para ${name}`}>
      <button type="button" className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" aria-label="Fechar" onClick={onClose} />
      <div className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-2xl sm:rounded-2xl">
        <header className="flex flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-line px-4 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-accent">
            {now ? <Send className="h-4 w-4" /> : <AlarmClock className="h-4 w-4" />}
          </span>
          <h2 className="min-w-0 flex-1 truncate font-semibold">
            {now ? "Enviar mensagem" : "Agendar envio"} <span className="font-normal text-muted">· {name}</span>
          </h2>
          <div className="order-last flex w-full shrink-0 rounded-lg bg-surface-2 p-0.5 text-sm sm:order-none sm:w-auto sm:text-xs" role="group" aria-label="Quando enviar">
            {(["agendar", "agora"] as const).map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={when === w}
                onClick={() => setWhen(w)}
                className={`flex-1 rounded-md px-2.5 py-1.5 sm:flex-none sm:py-1 ${when === w ? "bg-surface font-medium text-accent-strong shadow-sm" : "text-muted hover:text-fg"}`}
              >
                {w === "agendar" ? "Agendar" : "Enviar agora"}
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn h-8 w-8" aria-label="Fechar" onClick={onClose}><X className="h-4 w-4" /></button>
        </header>

        <div className="space-y-2.5 overflow-y-auto px-4 py-3">
          {/* tipo do conteúdo */}
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-surface-2 p-0.5" role="tablist" aria-label="Tipo de mensagem">
            {KINDS.map(({ id, label: l, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={kind === id}
                onClick={() => changeKind(id)}
                className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-sm transition ${kind === id ? "bg-surface font-medium text-accent-strong shadow-sm" : "text-muted hover:text-fg"}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" /> {l === "Documento" ? "Doc." : l}
              </button>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block min-w-0">
              <span className={label}>Enviar pelo número</span>
              <select value={sessionId} onChange={(e) => chooseNumber(e.target.value)} className="input py-1.5 text-base sm:text-sm" disabled={!info}>
                {!info && <option>Carregando…</option>}
                {info?.numbers.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}{n.phone ? ` (${phoneFmt(n.phone)})` : ""}{n.status !== "conectado" ? " · desconectado" : ""}
                  </option>
                ))}
              </select>
            </label>
            {kind !== "audio" && (info?.quickReplies.length ?? 0) > 0 && (
              <label className="block min-w-0">
                <span className={`${label} flex items-center gap-1`}><Zap className="h-3 w-3 text-accent" /> Resposta rápida</span>
                <select
                  className="input py-1.5 text-base sm:text-sm"
                  defaultValue=""
                  onChange={(e) => {
                    const q = info?.quickReplies.find((x) => x.id === e.target.value);
                    if (q) setText(q.body);
                    e.target.value = "";
                  }}
                >
                  <option value="">— escolher —</option>
                  {info?.quickReplies.map((q) => <option key={q.id} value={q.id}>/{q.shortcut} · {q.title}</option>)}
                </select>
              </label>
            )}
          </div>
          {number && number.status !== "conectado" && (
            <p className="text-xs text-warning">Este número está desconectado{now ? ": para enviar agora, escolha um número conectado." : ": a mensagem sai quando ele reconectar."}</p>
          )}

          {/* conteúdo */}
          {kind === "audio" ? (
            rec.recording ? (
              <div className="flex items-center gap-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" />
                <span className="text-sm font-medium tabular-nums text-danger">Gravando {rec.mmss}</span>
                <button type="button" onClick={rec.stop} className="btn-secondary btn-sm ml-auto"><Square className="h-3.5 w-3.5" /> Parar</button>
              </div>
            ) : audio ? (
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2 py-1.5">
                <audio controls src={rec.audioSrc ?? preview ?? undefined} className="h-9 flex-1" />
                <button type="button" className="icon-btn hover:text-danger" aria-label="Apagar áudio" onClick={() => { rec.discard(); pickFile(null); }}><Trash2 className="h-4 w-4" /></button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={rec.start} className="btn-primary btn-sm" style={{ background: "#00a884" }}><Mic className="h-4 w-4" /> Gravar áudio</button>
                <label className="btn-secondary btn-sm cursor-pointer">
                  <Paperclip className="h-4 w-4" /> Arquivo de áudio
                  <input type="file" accept="audio/*" className="hidden" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
                </label>
              </div>
            )
          ) : (
            <>
              {kind !== "texto" &&
                (file ? (
                  <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 p-1.5">
                    {preview && file.type.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={preview} alt="Prévia" className="h-10 w-10 rounded object-cover" />
                    ) : (
                      <FileText className="h-6 w-6 text-accent" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm">{file.name} <span className="text-xs text-subtle">({(file.size / 1024 / 1024).toFixed(1)} MB)</span></span>
                    <button type="button" className="icon-btn h-8 w-8 hover:text-danger" aria-label="Remover arquivo" onClick={() => { pickFile(null); if (fileInput.current) fileInput.current.value = ""; }}><Trash2 className="h-4 w-4" /></button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line px-3 py-2.5 text-sm text-muted hover:border-brand-500 hover:text-accent-strong">
                    <Paperclip className="h-4 w-4" /> Escolher {kind === "imagem" ? "imagem" : "documento"} (até 20 MB)
                    <input
                      ref={fileInput}
                      type="file"
                      accept={kind === "imagem" ? "image/jpeg,image/png,image/webp,image/gif" : DOC_ACCEPT}
                      className="hidden"
                      onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                ))}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={kind === "texto" ? 3 : 2}
                maxLength={4096}
                className="input text-base sm:text-sm"
                aria-label={kind === "texto" ? "Mensagem" : "Legenda"}
                placeholder={kind === "texto" ? "Mensagem… use {{nome}} ou {{empresa}}" : "Legenda (opcional)"}
              />
              {hasPlaceholders(text) && (
                <p className="text-[11px] text-muted">{"{{nome}}"} e {"{{empresa}}"} são trocados pelo nome da lead e pela razão social no envio.</p>
              )}
            </>
          )}

          {/* quando */}
          {!now && (
            <div className="space-y-2 rounded-lg border border-line p-2.5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <label className="block min-w-0">
                  <span className={label}>Data · {weekday(date)}</span>
                  <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} className="input py-1.5 text-base sm:text-sm" />
                </label>
                <label className="block min-w-0">
                  <span className={label}>Horário</span>
                  <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="input py-1.5 text-base sm:text-sm" />
                </label>
                <label className="col-span-2 flex items-center gap-2 sm:col-span-1 sm:block">
                  <span className={`${label} flex items-center gap-1`}><Timer className="h-3 w-3" /> Intervalo</span>
                  <select value={interval} onChange={(e) => setIntervalMin(e.target.value)} className="input py-1.5 text-base sm:text-sm" aria-label="Intervalo entre as mensagens de cada número">
                    {INTERVAL_PRESETS.map((n) => <option key={n} value={n}>{n} min</option>)}
                    <option value="45">45 min</option>
                    <option value="60">1 hora</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <label className="flex cursor-pointer items-center gap-1.5 text-sm font-medium">
                  <input type="checkbox" checked={rodizio} onChange={(e) => setRodizio(e.target.checked)} className="h-4 w-4 accent-brand-500" />
                  <ListOrdered className="h-4 w-4 text-accent" /> Rodízio
                </label>
                <span className="flex flex-wrap gap-1">
                  {([["Amanhã", 1], ["3d", 3], ["7d", 7], ["15d", 15], ["30d", 30]] as const).map(([l, n]) => (
                    <button key={l} type="button" className="chip px-2 py-0.5 text-xs" onClick={() => { setRodizio(false); setDate(addDays(today, n)); }}>
                      {l}
                    </button>
                  ))}
                </span>
              </div>
              {rodizio && slot && (
                <p className="text-[11px] leading-snug text-muted">
                  Próximo número e horário livre: fila do {slotName}
                  {slot.last ? <>, último às {brDateTime(slot.last)} + {interval} min</> : <>, sem agendamentos ainda</>}
                  {info && info.plan.slots.length > 1 && <> · escala: {info.plan.slots.map((x) => phoneTail(x.phone) || x.label).join(", ")}</>}
                  {" "}· {WINDOW_LABEL}.
                </p>
              )}
              {loadError && <p className="text-xs text-danger">{loadError}</p>}
            </div>
          )}

          {target.kind === "prospect" && (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">Mover lead para</span>
              <select value={etapa} onChange={(e) => setEtapa(e.target.value)} className="input w-auto py-1 text-base sm:text-sm">
                <option value="">Manter{target.status ? `: ${STATUS_LABEL[target.status as ProspectStatus] ?? target.status}` : ""}</option>
                {PROSPECT_STATUS.filter((s2) => s2 !== target.status).map((s2) => <option key={s2} value={s2}>{STATUS_LABEL[s2]}</option>)}
              </select>
            </label>
          )}

          {(error || rec.error) && <p className="flex items-center gap-1.5 text-sm text-danger"><TriangleAlert className="h-4 w-4 shrink-0" /> {error ?? rec.error}</p>}
          {done && <p className="flex items-center gap-1.5 text-sm text-success"><CircleCheck className="h-4 w-4 shrink-0" /> {done}</p>}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-4 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5">
          <button type="button" className="btn-secondary btn-sm" onClick={onClose}>Cancelar</button>
          {target.kind === "prospect" && (
            <button type="button" className="btn-ghost btn-sm" onClick={openChat} disabled={opening} title="Abrir a conversa completa na tela de WhatsApp">
              {opening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />} Conversa
            </button>
          )}
          <button type="button" className="btn-primary ml-auto" disabled={!ready} onClick={submit} style={now ? { background: "#00a884" } : undefined}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : now ? <Send className="h-4 w-4" /> : <AlarmClock className="h-4 w-4" />} {now ? "Enviar" : "Agendar"}
          </button>
        </footer>
      </div>
    </div>
  );
}
