"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CircleCheck, FileText, Image as ImageIcon, Loader2, Mic, PhoneOff, Smartphone, Trash2, TriangleAlert, Video, X } from "lucide-react";
import { dayKeyOf, phoneFmt, timeOnly, weekdayLabel } from "@/components/format";

export interface ScheduledTableRow {
  id: string;
  body: string;
  scheduled_at: string;
  media_kind: string | null;
  media_filename: string | null;
  contact_id: string;
  contact_name: string;
  contact_phone: string | null;
  from_label: string | null;
  from_phone: string | null;
  status: string;
  error: string | null;
  updated_at: string;
}

const MEDIA = { audio: Mic, image: ImageIcon, video: Video, document: FileText } as const;
const MEDIA_LABEL: Record<string, string> = { audio: "Áudio", image: "Imagem", video: "Vídeo", document: "Documento" };

function Body({ r }: { r: ScheduledTableRow }) {
  const Icon = r.media_kind ? MEDIA[r.media_kind as keyof typeof MEDIA] : null;
  return (
    <span className="block min-w-0">
      {Icon && (
        <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-accent-strong">
          <Icon className="h-3.5 w-3.5" /> {r.media_kind === "document" ? r.media_filename ?? "Documento" : MEDIA_LABEL[r.media_kind!]}
        </span>
      )}
      <span className="line-clamp-2 whitespace-pre-wrap">{r.body}</span>
    </span>
  );
}

/** Tabela de agendadas agrupada por dia (vira cartões no celular). */
export function ScheduledTable({
  rows,
  filter,
  cancel,
  canCancel,
  deleteFailed,
  clearNumber,
  canEditContacts = false,
}: {
  rows: ScheduledTableRow[];
  filter: "pendentes" | "enviadas" | "erro";
  cancel: (id: string) => Promise<{ ok?: boolean; error?: string | null }>;
  canCancel: boolean;
  /** Excluir agendamento com erro. */
  deleteFailed?: (id: string) => Promise<{ ok?: boolean; error?: string | null; message?: string | null }>;
  /** Apagar o número incorreto do contato (e os agendamentos dele que falhariam). */
  clearNumber?: (id: string) => Promise<{ ok?: boolean; error?: string | null; message?: string | null }>;
  canEditContacts?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function run(id: string, question: string, fn?: (id: string) => Promise<{ ok?: boolean; error?: string | null; message?: string | null }>) {
    if (!fn || !confirm(question)) return;
    setBusy(id);
    setErr(null);
    setInfo(null);
    start(async () => {
      const res = await fn(id);
      setBusy(null);
      if (res.error) setErr(res.error);
      else if (res.message) setInfo(res.message);
      router.refresh();
    });
  }
  const [, start] = useTransition();

  const groups: { key: string; label: string; items: ScheduledTableRow[] }[] = [];
  for (const r of rows) {
    const key = dayKeyOf(r.scheduled_at);
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, label: weekdayLabel(r.scheduled_at), items: [] }));
    g.items.push(r);
  }

  function doCancel(id: string) {
    if (!confirm("Cancelar esta mensagem agendada?")) return;
    setBusy(id);
    setErr(null);
    start(async () => {
      const res = await cancel(id);
      setBusy(null);
      if (res.error) setErr(res.error);
      router.refresh();
    });
  }

  if (rows.length === 0) {
    return (
      <div className="card flex flex-col items-center gap-2 py-12 text-center text-sm text-muted">
        <CalendarClock className="h-8 w-8 text-subtle" />
        {filter === "pendentes"
          ? "Nenhuma mensagem esperando envio. Para agendar, use o relógio (Agendar) ou o Rodízio no chat, nos contatos ou na Prospecção."
          : filter === "enviadas"
            ? "Nenhuma mensagem agendada foi enviada ainda."
            : "Nenhuma mensagem agendada com erro."}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {err && <p className="flex items-center gap-1.5 text-sm text-danger"><TriangleAlert className="h-4 w-4" /> {err}</p>}
      {info && <p className="flex items-center gap-1.5 text-sm text-success"><CircleCheck className="h-4 w-4" /> {info}</p>}
      {groups.map((g) => (
        <section key={g.key} className="card overflow-hidden p-0">
          <h2 className="flex items-center justify-between border-b border-line bg-surface-2/60 px-5 py-2.5 text-sm font-semibold">
            {g.label}
            <span className="text-xs font-normal text-muted">{g.items.length} mensagem(ns)</span>
          </h2>
          <table className="w-full text-sm">
            <thead className="hidden text-left text-xs text-muted md:table-header-group">
              <tr>
                <th className="w-20 px-5 py-2 font-medium">Horário</th>
                <th className="px-3 py-2 font-medium">Para</th>
                <th className="px-3 py-2 font-medium">Enviada por</th>
                <th className="px-3 py-2 font-medium">Mensagem</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {g.items.map((r) => {
                const late = r.status === "pendente" && new Date(r.scheduled_at).getTime() < Date.now() - 60_000;
                return (
                  <tr key={r.id} className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1 px-4 py-3 align-top md:table-row md:p-0">
                    <td className="row-span-3 text-base font-semibold tabular-nums md:px-5 md:py-3 md:text-sm">{timeOnly(r.scheduled_at)}</td>
                    <td className="md:px-3 md:py-3">
                      <Link href={`/whatsapp?contato=${r.contact_id}`} className="font-medium text-accent hover:underline">{r.contact_name}</Link>
                      {r.contact_phone && <span className="block text-xs text-muted">{phoneFmt(r.contact_phone)}</span>}
                    </td>
                    <td className="text-xs text-muted md:px-3 md:py-3">
                      <span className="inline-flex items-center gap-1">
                        <Smartphone className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {r.from_label ?? "WhatsApp"}
                          {r.from_phone && <span className="block">{phoneFmt(r.from_phone)}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="col-start-2 md:px-3 md:py-3">
                      <Body r={r} />
                      {late && <span className="mt-1 block text-xs text-warning">Atrasada: sai assim que o WhatsApp estiver conectado.</span>}
                      {r.status === "erro" && r.error && <span className="mt-1 block text-xs text-danger">Erro: {r.error}</span>}
                    </td>
                    <td className="col-start-2 md:px-5 md:py-3 md:text-right">
                      {r.status === "pendente" && canCancel && (
                        <button type="button" onClick={() => doCancel(r.id)} disabled={busy === r.id} className="btn-ghost btn-sm hover:text-danger">
                          {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />} Cancelar
                        </button>
                      )}
                      {r.status === "erro" && (
                        <span className="flex flex-wrap gap-1 md:justify-end">
                          {canCancel && (
                            <button type="button" disabled={busy === r.id} onClick={() => run(r.id, "Excluir este agendamento com erro?", deleteFailed)} className="btn-ghost btn-sm hover:text-danger">
                              {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Excluir
                            </button>
                          )}
                          {canEditContacts && r.contact_phone && (
                            <button
                              type="button"
                              disabled={busy === r.id}
                              onClick={() =>
                                run(
                                  r.id,
                                  `Apagar o número ${phoneFmt(r.contact_phone)} de ${r.contact_name}? Os agendamentos desse contato que iriam falhar também serão removidos.`,
                                  clearNumber,
                                )
                              }
                              className="btn-ghost btn-sm text-danger"
                              title="Tira o telefone do contato (e da lead da prospecção)"
                            >
                              <PhoneOff className="h-3.5 w-3.5" /> Apagar número
                            </button>
                          )}
                        </span>
                      )}
                      {r.status === "enviando" && <span className="text-xs text-muted">Enviando…</span>}
                      {r.status === "enviado" && (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-success"><CircleCheck className="h-3.5 w-3.5" /> Enviada {timeOnly(r.updated_at)}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
