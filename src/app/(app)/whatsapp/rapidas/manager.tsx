"use client";

import { useActionState, useMemo, useState } from "react";
import { Check, CircleCheck, Copy, Loader2, Pencil, Plus, Search, Trash2, TriangleAlert, X, Zap } from "lucide-react";
import { createQuickReplyAction, deleteQuickReplyAction, updateQuickReplyAction } from "../../actions";
import { fillQuickReply, QUICK_REPLY_VARS } from "@/shared/quick-reply";

interface Item {
  id: string;
  shortcut: string;
  title: string;
  body: string;
}

function Fields({ item }: { item?: Item }) {
  const [body, setBody] = useState(item?.body ?? "");
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-[11rem_1fr]">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Atalho</span>
          <span className="relative block">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-subtle">/</span>
            <input name="shortcut" required maxLength={30} defaultValue={item?.shortcut ?? ""} placeholder="boasvindas" className="input pl-6 font-mono" />
          </span>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Título</span>
          <input name="title" required maxLength={80} defaultValue={item?.title ?? ""} placeholder="Ex.: Boas-vindas" className="input" />
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Mensagem</span>
        <textarea name="body" required rows={4} maxLength={4096} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Olá, {{nome}}! Aqui é da …" className="input" />
      </label>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <span>Inserir:</span>
        {QUICK_REPLY_VARS.map((v) => (
          <button key={v.key} type="button" className="chip font-mono" title={v.label} onClick={() => setBody((b) => `${b}${b && !b.endsWith(" ") ? " " : ""}${v.key}`)}>
            {v.key}
          </button>
        ))}
      </div>
      {body.includes("{") && (
        <p className="rounded-lg bg-surface-2 p-2 text-xs text-muted">
          <span className="font-medium text-fg">Prévia:</span> {fillQuickReply(body, { name: "Dra. Mariana Alves", company: "ALVES & ROCHA ADVOGADOS" })}
        </p>
      )}
    </>
  );
}

function Feedback({ state }: { state: { ok?: boolean; error?: string | null; message?: string | null } }) {
  if (state.error) return <p className="flex items-center gap-1.5 text-sm text-danger"><TriangleAlert className="h-4 w-4 shrink-0" /> {state.error}</p>;
  if (state.ok && state.message) return <p className="flex items-center gap-1.5 text-sm text-success"><CircleCheck className="h-4 w-4 shrink-0" /> {state.message}</p>;
  return null;
}

function NewForm() {
  const [key, setKey] = useState(0);
  const [state, action, pending] = useActionState(async (prev: Awaited<ReturnType<typeof createQuickReplyAction>>, fd: FormData) => {
    const r = await createQuickReplyAction(prev, fd);
    if (r.ok) setKey((k) => k + 1); // limpa o formulário
    return r;
  }, {});
  return (
    <form key={key} action={action} className="card space-y-3">
      <h2 className="section-title"><Plus className="h-4 w-4 text-accent" /> Nova mensagem rápida</h2>
      <Fields />
      <Feedback state={state} />
      <button className="btn-primary" disabled={pending}>{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Criar</button>
    </form>
  );
}

function Row({ item, canEdit }: { item: Item; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [state, action, pending] = useActionState(async (prev: Awaited<ReturnType<typeof updateQuickReplyAction>>, fd: FormData) => {
    const r = await updateQuickReplyAction(prev, fd);
    if (r.ok) setEditing(false);
    return r;
  }, {});

  if (editing) {
    return (
      <li className="py-4">
        <form action={action} className="space-y-3">
          <input type="hidden" name="id" value={item.id} />
          <Fields item={item} />
          <Feedback state={state} />
          <div className="flex gap-2">
            <button className="btn-primary btn-sm" disabled={pending}>{pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Salvar</button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(false)}><X className="h-3.5 w-3.5" /> Cancelar</button>
          </div>
        </form>
      </li>
    );
  }
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <span className="chip shrink-0 font-mono text-accent-strong">/{item.shortcut}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{item.title}</span>
        <span className="block whitespace-pre-wrap text-muted">{item.body}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          className="icon-btn"
          title="Copiar texto"
          aria-label={`Copiar /${item.shortcut}`}
          onClick={() => {
            void navigator.clipboard?.writeText(item.body).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
        </button>
        {canEdit && (
          <>
            <button type="button" className="icon-btn" title="Editar" aria-label={`Editar /${item.shortcut}`} onClick={() => setEditing(true)}><Pencil className="h-4 w-4" /></button>
            <form action={deleteQuickReplyAction} onSubmit={(e) => { if (!confirm(`Excluir a mensagem rápida /${item.shortcut}?`)) e.preventDefault(); }}>
              <input type="hidden" name="id" value={item.id} />
              <button className="icon-btn hover:text-danger" title="Excluir" aria-label={`Excluir /${item.shortcut}`}><Trash2 className="h-4 w-4" /></button>
            </form>
          </>
        )}
      </span>
    </li>
  );
}

export function QuickRepliesManager({ items, canEdit }: { items: Item[]; canEdit: boolean }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^\//, "");
    if (!t) return items;
    return items.filter((i) => i.shortcut.includes(t) || i.title.toLowerCase().includes(t) || i.body.toLowerCase().includes(t));
  }, [q, items]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <section className="card">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por atalho, título ou texto" className="input pl-10" aria-label="Buscar mensagens rápidas" />
        </label>
        <ul className="mt-3 divide-y divide-line">
          {list.map((i) => <Row key={i.id} item={i} canEdit={canEdit} />)}
          {list.length === 0 && (
            <li className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted">
              <Zap className="h-8 w-8 text-subtle" />
              {q ? "Nenhuma mensagem encontrada." : "Nenhuma mensagem rápida ainda. Crie a primeira ao lado."}
            </li>
          )}
        </ul>
      </section>
      {canEdit ? (
        <NewForm />
      ) : (
        <p className="card text-sm text-muted">Só quem pode gerenciar as configurações cria ou edita mensagens rápidas. Você pode usá-las no chat.</p>
      )}
    </div>
  );
}
