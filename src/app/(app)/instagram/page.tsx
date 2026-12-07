import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, AtSign, TriangleAlert } from "lucide-react";
import { InstagramIcon as Instagram } from "@/components/instagram-icon";
import { can, getTenantContext } from "@/server/context";
import { idSchema } from "@/server/validation";
import { instagramReady } from "@/server/instagram";
import { getInstagramAccount, getInstagramContact, listInstagramConversations, listInstagramThread } from "@/server/data/instagram";
import { Avatar } from "@/components/avatar";
import { dayLabel, listTime, sameDay, timeOnly } from "@/components/format";
import { replyWindow } from "@/shared/instagram";
import { LiveRefresh } from "../whatsapp/live-refresh";
import { InstagramComposer } from "./composer";
import { DisconnectInstagram } from "./disconnect-button";

export const metadata = { title: "Instagram" };

const IG_GRADIENT = "linear-gradient(45deg, #f9ce34, #ee2a7b 45%, #6228d7)";

export default async function InstagramPage({ searchParams }: PageProps<"/instagram">) {
  const ctx = await getTenantContext();
  if (!can(ctx, "whatsapp.ver")) redirect("/dashboard");
  const sp = await searchParams;
  const selected = idSchema.safeParse(sp.contato).success ? (sp.contato as string) : null;
  const flashOk = sp.conectado === "1";
  const flashErr = typeof sp.erro === "string" ? sp.erro : null;

  const ready = instagramReady();
  const canConnect = can(ctx, "whatsapp.conectar");
  const canSend = can(ctx, "whatsapp.enviar");
  const [account, conversations] = await Promise.all([getInstagramAccount(ctx), listInstagramConversations(ctx)]);

  let contact: Awaited<ReturnType<typeof getInstagramContact>> = null;
  let thread: Awaited<ReturnType<typeof listInstagramThread>> = [];
  if (selected) {
    [contact, thread] = await Promise.all([getInstagramContact(ctx, selected), listInstagramThread(ctx, selected)]);
  }
  const lastInbound = [...thread].reverse().find((m) => m.direction === "entrada")?.occurred_at ?? null;

  return (
    <div className="space-y-4">
      <LiveRefresh tenantId={ctx.tenantId} contactId={contact?.id ?? null} />

      {flashOk && <p className="rounded-xl border border-success/30 bg-success/10 px-4 py-2.5 text-sm text-success">Instagram conectado! As novas mensagens do Direct vão aparecer aqui.</p>}
      {flashErr && (
        <p className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {flashErr === "cancelado"
            ? "Conexão cancelada no Instagram."
            : flashErr === "sessao"
              ? "A conexão expirou ou foi aberta em outra janela. Clique em Conectar de novo."
              : flashErr}
        </p>
      )}

      {/* Conexão */}
      <section className={`card flex-wrap items-center gap-x-4 gap-y-3 p-4 ${contact ? "hidden md:flex" : "flex"}`}>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white" style={{ background: IG_GRADIENT }}>
          <Instagram className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1 basis-56">
          {account ? (
            <>
              <p className="truncate font-semibold">
                @{account.username || "conta"}
                {account.name && <span className="hidden font-normal text-muted sm:inline"> · {account.name}</span>}
              </p>
              {account.status === "erro" ? (
                <p className="flex items-center gap-1 text-sm text-danger">
                  <TriangleAlert className="h-4 w-4" /> {account.last_error ?? "Problema na conexão."} Clique em Reconectar.
                </p>
              ) : (
                <p className="text-sm text-success">Conectado: mensagens do Direct chegam aqui e você responde pelo CRM.</p>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold">Instagram Direct</p>
              <p className="text-sm text-muted">
                {ready
                  ? "Conecte a conta profissional do Instagram para receber e responder os Directs pelo CRM."
                  : "Falta configurar o app da Meta no servidor. Peça à CONNECTA para concluir a configuração."}
              </p>
            </>
          )}
        </div>
        {ready && canConnect && (
          <div className="ml-auto flex items-center gap-2">
            {account && <DisconnectInstagram />}
            {/* link normal (não prefetch): é um redirecionamento para o Instagram */}
            <a href="/api/instagram/connect" className="btn-primary btn-sm" style={{ background: IG_GRADIENT }}>
              {account ? (account.status === "erro" ? "Reconectar" : "Trocar conta") : "Conectar Instagram"}
            </a>
          </div>
        )}
      </section>

      <div className="flex h-[calc(100dvh-9rem)] min-h-[28rem] overflow-hidden md:h-[calc(100dvh-13rem)] rounded-2xl border border-line bg-surface shadow-sm">
        {/* Conversas */}
        <aside className={`w-full flex-col border-r border-line md:flex md:w-[22rem] md:shrink-0 ${contact ? "hidden" : "flex"}`}>
          <header className="flex h-14 items-center px-4">
            <h1 className="text-lg font-semibold">Directs</h1>
          </header>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {conversations.length === 0 && (
              <li className="px-4 py-8 text-center text-sm text-muted">
                {account ? "Nenhuma mensagem ainda. Quando alguém mandar um Direct, ele aparece aqui." : "Conecte o Instagram para ver as conversas."}
              </li>
            )}
            {conversations.map((c) => {
              const open = replyWindow(c.last_inbound_at).mode !== "fechada";
              return (
                <li key={c.contact_id}>
                  <Link
                    href={`/instagram?contato=${c.contact_id}`}
                    className={`flex items-center gap-3 px-4 py-3 transition hover:bg-surface-2 ${selected === c.contact_id ? "bg-surface-2" : ""}`}
                  >
                    <Avatar name={c.name} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-medium">{c.name}</span>
                        <span className="shrink-0 text-xs text-subtle">{listTime(c.last_at)}</span>
                      </span>
                      <span className="flex items-center gap-1.5 text-sm text-muted">
                        {!open && <span className="shrink-0 rounded bg-surface-2 px-1 text-[10px] uppercase text-subtle" title="Prazo para responder encerrado">fechada</span>}
                        <span className="truncate">
                          {c.last_direction === "saida" ? "Você: " : ""}
                          {c.last_body}
                        </span>
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Conversa */}
        <section className={`min-w-0 flex-1 flex-col ${contact ? "flex" : "hidden md:flex"}`}>
          {contact ? (
            <>
              <header className="flex h-14 items-center gap-3 border-b border-line px-4">
                <Link href="/instagram" className="icon-btn md:hidden" aria-label="Voltar para as conversas">
                  <ArrowLeft className="h-5 w-5" />
                </Link>
                <Avatar name={contact.name} size={38} />
                <div className="min-w-0">
                  <Link href={`/contatos/${contact.id}`} className="block truncate font-semibold hover:underline">
                    {contact.name}
                  </Link>
                  {contact.instagram_username && (
                    <a href={`https://instagram.com/${contact.instagram_username}`} target="_blank" rel="noreferrer" className="flex items-center gap-0.5 text-xs text-muted hover:underline">
                      <AtSign className="h-3 w-3" />
                      {contact.instagram_username}
                    </a>
                  )}
                </div>
              </header>
              <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto bg-surface-2/50 px-3 py-4 md:px-6">
                <div className="space-y-1.5">
                  {thread.map((m, i) => {
                    const mine = m.direction === "saida";
                    const img = m.metadata?.attachments?.find((a) => a.type === "image" && a.url);
                    return (
                      <div key={m.id}>
                        {(i === 0 || !sameDay(thread[i - 1]!.occurred_at, m.occurred_at)) && (
                          <p className="my-3 text-center text-xs text-subtle">{dayLabel(m.occurred_at)}</p>
                        )}
                        <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                          <div
                            className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? "text-white" : "border border-line bg-surface"}`}
                            style={mine ? { background: "linear-gradient(135deg, #8a3ab9, #6228d7)" } : undefined}
                          >
                            {img?.url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={img.url} alt="Imagem recebida" className="mb-1 max-h-72 rounded-lg" referrerPolicy="no-referrer" />
                            )}
                            <p className="whitespace-pre-wrap break-words">{m.body}</p>
                            <p className={`mt-0.5 text-right text-[10px] ${mine ? "text-white/70" : "text-subtle"}`}>
                              {m.metadata?.via === "app" ? "pelo app · " : ""}
                              {timeOnly(m.occurred_at)}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              {canSend && account && account.status !== "desconectado" ? (
                <InstagramComposer contactId={contact.id} lastInboundAt={lastInbound} />
              ) : (
                <p className="border-t border-line px-4 py-3 text-sm text-muted">
                  {account ? "Você não tem permissão para responder." : "Conecte o Instagram para responder."}
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted">
              <Instagram className="h-10 w-10 text-subtle" />
              <p className="text-sm">Escolha uma conversa para ver as mensagens.</p>
              <p className="max-w-sm text-xs text-subtle">
                Regras do Instagram: você responde até 24h depois da última mensagem da pessoa (até 7 dias como atendimento humano). Não dá para iniciar conversa com quem nunca escreveu.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
