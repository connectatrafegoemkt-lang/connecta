import { describe, expect, it } from "vitest";
import { brDateTime, fitWindow, parseInterval, rotationPlan, sequenceSlot } from "../schedule";

const at = (s: string) => Date.parse(s);

describe("sequenceSlot", () => {
  it("vai para X minutos depois da última agendada (11:40 → 11:50)", () => {
    const now = at("2026-11-26T12:00:00Z"); // 09:00 em Brasília
    expect(sequenceSlot("2026-11-26T14:40:00Z", 10, now)).toBe("2026-11-26T14:50:00.000Z");
    expect(sequenceSlot("2026-11-26T14:40:00Z", 15, now)).toBe("2026-11-26T14:55:00.000Z");
  });
  it("sem nenhuma agendada no futuro, conta a partir de agora", () => {
    const now = at("2026-11-26T12:00:00Z"); // 09:00 em Brasília
    expect(sequenceSlot(null, 5, now)).toBe("2026-11-26T12:05:00.000Z");
    expect(sequenceSlot("2026-11-26T10:00:00Z", 5, now)).toBe("2026-11-26T12:05:00.000Z");
  });
  it("arredonda para o minuto cheio seguinte", () => {
    expect(sequenceSlot(null, 5, at("2026-11-26T12:00:20Z"))).toBe("2026-11-26T12:06:00.000Z");
  });
  it("passou das 18:30 de Brasília: continua às 08:00 do dia seguinte", () => {
    const now = at("2026-11-26T12:00:00Z");
    // última 18:25 (21:25Z) + 10 min = 18:35 → 27/11 08:00 (11:00Z)
    expect(sequenceSlot("2026-11-26T21:25:00Z", 10, now)).toBe("2026-11-27T11:00:00.000Z");
    // 18:30 em ponto ainda vale
    expect(sequenceSlot("2026-11-26T21:20:00Z", 10, now)).toBe("2026-11-26T21:30:00.000Z");
    // a seguinte continua a partir das 08:00: 08:10
    expect(sequenceSlot("2026-11-27T11:00:00Z", 10, now)).toBe("2026-11-27T11:10:00.000Z");
  });
  it("antes das 08:00 começa às 08:00 do mesmo dia; à noite, às 08:00 do dia seguinte", () => {
    expect(sequenceSlot(null, 10, at("2026-11-26T09:00:00Z"))).toBe("2026-11-26T11:00:00.000Z"); // 06:00 → 08:00
    expect(sequenceSlot(null, 10, at("2026-11-26T23:00:00Z"))).toBe("2026-11-27T11:00:00.000Z"); // 20:00 → 08:00 do dia 27
    expect(sequenceSlot(null, 10, at("2026-11-27T02:30:00Z"))).toBe("2026-11-27T11:00:00.000Z"); // 23:30 do dia 26 → 08:00 do 27
  });
  it("fitWindow vira o mês e o ano", () => {
    // qui 31/12/2026 19:00 → sex 01/01/2027 08:00
    expect(new Date(fitWindow(at("2026-12-31T22:00:00Z"))).toISOString()).toBe("2027-01-01T11:00:00.000Z");
  });
  it("pula sábado e domingo: sexta depois das 18:30 vai para segunda 08:00", () => {
    // sex 04/12/2026 18:25 + 10 min → seg 07/12 08:00
    expect(sequenceSlot("2026-12-04T21:25:00Z", 10, at("2026-12-04T12:00:00Z"))).toBe("2026-12-07T11:00:00.000Z");
    // sábado ao meio-dia → segunda 08:00
    expect(new Date(fitWindow(at("2026-12-05T15:00:00Z"))).toISOString()).toBe("2026-12-07T11:00:00.000Z");
    // domingo de madrugada → segunda 08:00
    expect(new Date(fitWindow(at("2026-12-06T05:00:00Z"))).toISOString()).toBe("2026-12-07T11:00:00.000Z");
    // segunda 10:00 fica como está
    expect(fitWindow(at("2026-12-07T13:00:00Z"))).toBe(at("2026-12-07T13:00:00Z"));
  });
});

describe("parseInterval", () => {
  it("aceita 1 a 240 minutos inteiros", () => {
    expect(parseInterval("10")).toBe(10);
    expect(parseInterval(240)).toBe(240);
    for (const bad of ["0", "241", "2.5", "abc", "", null, undefined, "-5"]) expect(parseInterval(bad)).toBeNull();
  });
});

describe("brDateTime", () => {
  it("mostra no horário de Brasília", () => {
    expect(brDateTime("2026-11-26T14:50:00Z")).toBe("26/11, 11:50");
  });
});

describe("rotationPlan (rodízio entre números)", () => {
  const nums = [
    { id: "a", label: "Principal", phone: "5551900006017" },
    { id: "b", label: "Comercial", phone: "5551900008506" },
  ];
  const now = Date.parse("2026-12-03T11:00:00Z"); // 08:00 em Brasília

  it("vai para o número com o horário livre mais cedo, na fila dele", () => {
    const r = rotationPlan(nums, { a: "2026-12-03T12:00:00Z", b: "2026-12-03T11:45:00Z" }, 20, now);
    expect(r.pick?.id).toBe("b");
    expect(r.pick?.next).toBe("2026-12-03T12:05:00.000Z"); // 08:45 + 20 = 09:05
    expect(r.slots.find((s) => s.id === "a")?.next).toBe("2026-12-03T12:20:00.000Z");
  });
  it("empate: segue a ordem da escala", () => {
    expect(rotationPlan(nums, {}, 10, now).pick?.id).toBe("a");
  });
  it("respeita a janela das 08:00 às 18:30", () => {
    const r = rotationPlan(nums, { a: "2026-12-03T21:25:00Z", b: "2026-12-03T21:28:00Z" }, 10, now);
    expect(r.pick?.next).toBe("2026-12-04T11:00:00.000Z"); // 08:00 do dia seguinte
  });
  it("sem números, nenhuma sugestão", () => {
    expect(rotationPlan([], {}, 10, now).pick).toBeNull();
  });
});
