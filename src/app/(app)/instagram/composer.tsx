"use client";

import { useActionState, useEffect, useRef } from "react";
import { Send } from "lucide-react";
import { sendInstagramAction } from "./actions";
import { replyWindow, timeLeft } from "@/shared/instagram";

/** Caixa de resposta do Instagram, com o prazo da Meta para responder. */
export function InstagramComposer({ contactId, lastInboundAt }: { contactId: string; lastInboundAt: string | null }) {
  const [state, action, pending] = useActionState(sendInstagramAction, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) form.current?.reset();
  }, [state]);

  const win = replyWindow(lastInboundAt);
  if (win.mode === "fechada") {
    return (
      <div className="border-t border-line bg-surface-2 px-4 py-3 text-sm text-muted">
        {lastInboundAt
          ? "Prazo para responder encerrado (7 dias sem mensagem da pessoa). Você poderá responder assim que ela escrever de novo."
          : "Aguarde a pessoa mandar a primeira mensagem: o Instagram só permite responder quem escreveu antes."}
      </div>
    );
  }
  return (
    <form ref={form} action={action} className="border-t border-line bg-surface px-3 py-2.5">
      <input type="hidden" name="contact_id" value={contactId} />
      <p className={`mb-1.5 px-1 text-xs ${win.mode === "humano" ? "text-warning" : "text-subtle"}`}>
        {win.mode === "normal"
          ? `Prazo para responder: faltam ${timeLeft(win.until)} (24h após a última mensagem da pessoa).`
          : `Mais de 24h: resposta como atendimento humano. Faltam ${timeLeft(win.until)} (até 7 dias).`}
      </p>
      <div className="flex items-end gap-2">
        <textarea
          name="body"
          required
          rows={1}
          maxLength={1000}
          placeholder="Escreva uma mensagem"
          className="input max-h-40 min-h-[2.75rem] flex-1 resize-y text-base md:text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button type="submit" disabled={pending} className="btn-primary h-11 w-11 shrink-0 justify-center p-0" aria-label="Enviar" title="Enviar">
          <Send className="h-5 w-5" />
        </button>
      </div>
      {state.error && <p className="mt-1.5 px-1 text-xs text-danger">{state.error}</p>}
    </form>
  );
}
