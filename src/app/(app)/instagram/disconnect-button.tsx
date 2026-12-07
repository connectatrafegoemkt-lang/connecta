"use client";

import { useTransition } from "react";
import { disconnectInstagramAction } from "./actions";

export function DisconnectInstagram() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="btn-ghost btn-sm text-danger"
      onClick={() => {
        if (confirm("Desconectar o Instagram do CRM? As conversas já salvas continuam aqui.")) start(async () => void (await disconnectInstagramAction()));
      }}
    >
      {pending ? "Desconectando…" : "Desconectar"}
    </button>
  );
}
