"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Loader2, OctagonX, TriangleAlert, X } from "lucide-react";
import { CLOSE_REASONS } from "@/shared/prospects";
import { closeProspectAction } from "./actions";

/**
 * "Encerrar atendimento": escolhe o motivo; a lead vai para Perdido, sai dos
 * follow-ups, as mensagens agendadas são canceladas e o contato recebe a
 * etiqueta do motivo no WhatsApp.
 */
export function CloseLeadButton({ id, name, compact = false }: { id: string; name: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const [state, action, pending] = useActionState(closeProspectAction, {});

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!state.ok) return;
    const t = setTimeout(() => {
      setOpen(false);
      router.refresh();
    }, 1500);
    return () => clearTimeout(t);
  }, [state, router]);

  return (
    <>
      {compact ? (
        <button type="button" onClick={() => setOpen(true)} className="icon-btn h-8 w-8 hover:text-danger" title={`Encerrar atendimento com ${name}`} aria-label={`Encerrar atendimento com ${name}`}>
          <OctagonX className="h-4 w-4" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="btn-ghost btn-sm text-danger">
          <OctagonX className="h-3.5 w-3.5" /> Encerrar atendimento
        </button>
      )}
      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Encerrar atendimento com ${name}`}>
          <button type="button" className="absolute inset-0 bg-black/40" aria-label="Fechar" onClick={() => setOpen(false)} />
          <form action={action} className="relative w-full max-w-md space-y-3 rounded-t-2xl border border-line bg-surface p-5 shadow-2xl sm:rounded-2xl">
            <input type="hidden" name="id" value={id} />
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger"><OctagonX className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">Encerrar atendimento</h2>
                <p className="truncate text-sm text-muted">{name}</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Fechar" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-muted">Motivo (vira etiqueta no WhatsApp)</legend>
              <div className="flex flex-wrap gap-1.5">
                {CLOSE_REASONS.map((r, i) => (
                  <label key={r} className="cursor-pointer">
                    <input type="radio" name="motivo" value={r} defaultChecked={i === 0} className="peer sr-only" />
                    <span className="chip peer-checked:border-danger peer-checked:bg-danger/10 peer-checked:text-danger">{r}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <textarea name="obs" rows={2} maxLength={2000} placeholder="Observação (opcional)" className="input" aria-label="Observação" />
            <p className="text-xs text-muted">
              A lead vai para <strong>Perdido</strong>, sai da lista de follow-ups e não volta. Mensagens agendadas para ela são canceladas.
            </p>
            {state.error && <p className="flex items-center gap-1.5 text-sm text-danger"><TriangleAlert className="h-4 w-4 shrink-0" /> {state.error}</p>}
            {state.ok && state.message && <p className="flex items-start gap-1.5 text-sm text-success"><CircleCheck className="mt-0.5 h-4 w-4 shrink-0" /> {state.message}</p>}
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Voltar</button>
              <button type="submit" className="btn-danger" disabled={pending || state.ok}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <OctagonX className="h-4 w-4" />} Encerrar
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
