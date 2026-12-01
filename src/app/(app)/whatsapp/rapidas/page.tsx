import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Zap } from "lucide-react";
import { can, getTenantContext } from "@/server/context";
import { listQuickReplies } from "@/server/data/whatsapp-media";
import { PageHeader } from "@/components/page-header";
import { QuickRepliesManager } from "./manager";

export const metadata = { title: "Mensagens rápidas" };

/** Mensagens rápidas do WhatsApp (como no WhatsApp Business): criar, editar, buscar e excluir. */
export default async function MensagensRapidasPage() {
  const ctx = await getTenantContext();
  if (!can(ctx, "whatsapp.ver")) redirect("/dashboard");
  const items = await listQuickReplies(ctx);
  return (
    <div className="space-y-6">
      <Link href="/whatsapp" className="btn-ghost btn-sm"><ArrowLeft className="h-4 w-4" /> Conversas</Link>
      <PageHeader
        icon={Zap}
        title="Mensagens rápidas"
        subtitle="Textos prontos para enviar com um clique. No chat, digite / ou toque no raio ⚡ para escolher."
      />
      <QuickRepliesManager items={items} canEdit={can(ctx, "configuracoes.gerenciar")} />
    </div>
  );
}
