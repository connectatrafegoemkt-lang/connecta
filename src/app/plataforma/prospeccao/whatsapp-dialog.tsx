"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { ScheduleDialog } from "@/components/schedule-dialog";

export interface QuickReplyOpt {
  shortcut: string;
  title: string;
  body: string;
}

/**
 * Balão de WhatsApp da prospecção: abre direto a janela de envio/agendamento
 * (Agendar ou Enviar agora; texto, áudio, imagem ou documento; número;
 * rodízio). As mensagens saem pelo WhatsApp da CONNECTA no CRM.
 */
export function WhatsappDialog({
  id,
  name,
  phone,
  status,
  variant = "icon",
}: {
  id: string;
  name: string;
  phone: string | null;
  /** Etapa atual da lead (para sugerir a próxima ao enviar/agendar). */
  status?: string;
  /** Mantidos por compatibilidade (a janela busca respostas rápidas e números sozinha). */
  quickReplies?: QuickReplyOpt[];
  connected?: boolean | null;
  variant?: "icon" | "button";
}) {
  const [open, setOpen] = useState(false);
  if (!phone) return null;
  return (
    <>
      {variant === "icon" ? (
        <button type="button" onClick={() => setOpen(true)} className="icon-btn h-8 w-8 text-success" title={`WhatsApp para ${name}`} aria-label={`WhatsApp para ${name}`}>
          <MessageCircle className="h-4 w-4" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="btn-primary btn-sm" style={{ background: "#00a884" }}>
          <MessageCircle className="h-4 w-4" /> Mensagem no WhatsApp
        </button>
      )}
      {open && <ScheduleDialog target={{ kind: "prospect", prospectId: id, status }} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}
