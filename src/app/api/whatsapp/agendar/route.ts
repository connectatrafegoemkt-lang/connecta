import { withTenant } from "@/server/http";
import { badRequest } from "@/server/errors";
import { requirePerm } from "@/server/context";
import { getScheduleInfo } from "@/server/data/whatsapp-media";
import { parseInterval } from "@/shared/schedule";

/**
 * Dados da janela "Agendar envio" (números, respostas rápidas e sugestão do
 * rodízio). GET ?intervalo=<minutos>.
 */
export const GET = withTenant(async (req, ctx) => {
  requirePerm(ctx, "whatsapp.enviar");
  for (const key of req.nextUrl.searchParams.keys()) if (key !== "intervalo") throw badRequest("Parâmetro não permitido");
  const minutes = parseInterval(req.nextUrl.searchParams.get("intervalo") ?? "10");
  if (!minutes) throw badRequest("Intervalo inválido");
  return getScheduleInfo(ctx, minutes);
});
