/**
 * Agendamento "em sequência" (rodízio): cada nova mensagem vai para X minutos
 * depois da última que já está agendada (ex.: 11:40 → 11:50 → 12:00), sempre
 * entre 08:00 e 18:30 de Brasília, de segunda a sexta. Espaçar os envios evita disparos em rajada
 * (risco de bloqueio no WhatsApp).
 */
export const INTERVAL_PRESETS = [5, 10, 15, 20, 30] as const;
export const INTERVAL_MIN = 1;
export const INTERVAL_MAX = 240;

/** Minutos válidos (inteiro de 1 a 240) ou null. */
export function parseInterval(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= INTERVAL_MIN && n <= INTERVAL_MAX ? n : null;
}

/** Janela do rodízio, no horário de Brasília: das 08:00 às 18:30. */
export const WINDOW_START = { h: 8, m: 0 };
export const WINDOW_END = { h: 18, m: 30 };
export const WINDOW_LABEL = "08:00 às 18:30, de segunda a sexta";

// Brasília não tem horário de verão desde 2019: UTC−3 o ano todo.
const BRT_OFFSET_MS = 3 * 3600_000;
const minuteOfDay = (brt: Date) => brt.getUTCHours() * 60 + brt.getUTCMinutes();

/**
 * Encaixa um horário na janela: antes das 08:00 → 08:00 do mesmo dia; depois
 * das 18:30 → 08:00 do dia seguinte. Sábado e domingo são pulados (vai para
 * segunda-feira às 08:00).
 */
export function fitWindow(t: number): number {
  const brt = new Date(t - BRT_OFFSET_MS); // "relógio de Brasília" lido em UTC
  const m = minuteOfDay(brt) + (brt.getUTCSeconds() || brt.getUTCMilliseconds() ? 1 : 0);
  const start = WINDOW_START.h * 60 + WINDOW_START.m;
  const end = WINDOW_END.h * 60 + WINDOW_END.m;
  const weekend = (d: number) => d === 0 || d === 6;
  if (m >= start && m <= end && !weekend(brt.getUTCDay())) return t;
  // começa no mesmo dia (se ainda não passou das 18:30) ou no seguinte
  let day = Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), brt.getUTCDate() + (m > end ? 1 : 0));
  while (weekend(new Date(day).getUTCDay())) day += 86_400_000;
  return day + start * 60_000 + BRT_OFFSET_MS;
}

/**
 * Próximo horário do rodízio: última agendada + intervalo (sem nenhuma
 * agendada no futuro, conta a partir de agora), arredondado para o minuto
 * cheio e sempre dentro da janela das 08:00 às 18:30 de Brasília, de
 * segunda a sexta: passou das 18:30, continua às 08:00 do próximo dia útil.
 */
export function sequenceSlot(lastIso: string | null, minutes: number, now: number = Date.now()): string {
  const last = lastIso ? Date.parse(lastIso) : NaN;
  const base = Number.isFinite(last) && last > now ? last : now;
  const t = Math.ceil((base + minutes * 60_000) / 60_000) * 60_000;
  return new Date(fitWindow(t)).toISOString();
}

/** "26/11 11:50" no horário de Brasília. */
export function brDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface RotationNumber {
  id: string;
  label: string;
  phone: string | null;
}

export interface RotationSlot extends RotationNumber {
  /** Último agendamento pendente deste número (ou null). */
  last: string | null;
  /** Próximo horário livre deste número no rodízio. */
  next: string;
}

/**
 * Rodízio entre os números de WhatsApp: cada número tem a própria fila
 * (último agendamento dele + intervalo, sempre das 08:00 às 18:30). O
 * próximo envio vai para o número com o horário livre mais cedo; empate fica
 * com a ordem da escala (principal primeiro). Assim os envios se alternam
 * entre os números e nenhum dispara em rajada.
 */
export function rotationPlan(
  numbers: RotationNumber[],
  lastBySession: Record<string, string | null | undefined>,
  minutes: number,
  now: number = Date.now(),
): { slots: RotationSlot[]; pick: RotationSlot | null } {
  const slots = numbers.map((n) => ({ ...n, last: lastBySession[n.id] ?? null, next: sequenceSlot(lastBySession[n.id] ?? null, minutes, now) }));
  let pick: RotationSlot | null = null;
  for (const s of slots) if (!pick || s.next < pick.next) pick = s;
  return { slots, pick };
}

/** "…8506" (final do número, para identificar sem mostrar tudo). */
export const phoneTail = (phone: string | null | undefined) => (phone ? `…${phone.slice(-4)}` : "");
