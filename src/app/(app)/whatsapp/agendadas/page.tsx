import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarClock } from "lucide-react";
import { can, getTenantContext } from "@/server/context";
import { countScheduledByStatus, listScheduledAll, type ScheduledFilter } from "@/server/data/whatsapp-media";
import { listWhatsappNumbers } from "@/server/data/whatsapp";
import { PageHeader } from "@/components/page-header";
import { cancelScheduledAction, clearWrongNumberAction, deleteFailedScheduledAction } from "../../actions";
import { ScheduledTable, type ScheduledTableRow } from "./table";

export const metadata = { title: "Mensagens agendadas" };

const TABS: { id: ScheduledFilter; label: string }[] = [
  { id: "pendentes", label: "A enviar" },
  { id: "enviadas", label: "Enviadas" },
  { id: "erro", label: "Com erro" },
];

/**
 * Todas as mensagens de WhatsApp agendadas da empresa, por dia: horário,
 * contato e número dele, e por qual número nosso a mensagem sai.
 */
export default async function AgendadasPage({ searchParams }: PageProps<"/whatsapp/agendadas">) {
  const ctx = await getTenantContext();
  if (!can(ctx, "whatsapp.ver")) redirect("/dashboard");
  const sp = await searchParams;
  const filtro: ScheduledFilter = sp.filtro === "enviadas" || sp.filtro === "erro" ? sp.filtro : "pendentes";
  const [items, counts, numbers] = await Promise.all([listScheduledAll(ctx, filtro), countScheduledByStatus(ctx), listWhatsappNumbers(ctx)]);
  const byId = new Map(numbers.map((n) => [n.id, n]));
  const primary = numbers.find((n) => n.is_primary) ?? numbers[0];

  const rows: ScheduledTableRow[] = items.map((m) => {
    const from = (m.session_id ? byId.get(m.session_id) : undefined) ?? primary;
    return {
      id: m.id,
      body: m.body,
      scheduled_at: m.scheduled_at,
      media_kind: m.media_kind,
      media_filename: m.media_filename,
      contact_id: m.contact_id,
      contact_name: m.contact_name,
      contact_phone: m.contact_phone,
      from_label: from?.label ?? null,
      from_phone: from?.phone ?? null,
      status: m.status,
      error: m.error,
      updated_at: m.updated_at,
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CalendarClock}
        title="Mensagens agendadas"
        subtitle="Todas as mensagens agendadas, por dia: horário, para quem vai e por qual número nosso sai."
      />
      <nav className="flex flex-wrap gap-2" aria-label="Situação">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "pendentes" ? "/whatsapp/agendadas" : `/whatsapp/agendadas?filtro=${t.id}`}
            aria-current={filtro === t.id ? "page" : undefined}
            className={`chip gap-1.5 px-3 py-1.5 text-sm ${filtro === t.id ? "border-brand-500 bg-brand-500/10 font-medium text-accent-strong" : ""}`}
          >
            {t.label}
            <span className={`rounded-full px-1.5 text-xs ${t.id === "erro" && counts.erro > 0 ? "bg-danger/15 text-danger" : "bg-surface-2 text-muted"}`}>{counts[t.id]}</span>
          </Link>
        ))}
      </nav>
      <ScheduledTable
        rows={rows}
        filter={filtro}
        cancel={cancelScheduledAction}
        canCancel={can(ctx, "whatsapp.enviar")}
        deleteFailed={deleteFailedScheduledAction}
        clearNumber={clearWrongNumberAction}
        canEditContacts={can(ctx, "contatos.editar")}
      />
    </div>
  );
}
