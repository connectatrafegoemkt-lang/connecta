import { describe, expect, it } from "vitest";
import { authorizeUrl, eventBody, parseWebhook, replyWindow, timeLeft } from "../instagram";

const H = 3_600_000;

describe("prazo para responder (regras da Meta)", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  it("até 24h: normal", () => {
    const w = replyWindow(new Date(now.getTime() - 2 * H), now);
    expect(w.mode).toBe("normal");
    expect(timeLeft(w.until!, now)).toBe("22 h");
  });
  it("de 24h a 7 dias: atendimento humano", () => {
    expect(replyWindow(new Date(now.getTime() - 30 * H), now).mode).toBe("humano");
    expect(replyWindow(new Date(now.getTime() - 6.9 * 24 * H), now).mode).toBe("humano");
  });
  it("depois de 7 dias ou sem mensagem da pessoa: fechado", () => {
    expect(replyWindow(new Date(now.getTime() - 8 * 24 * H), now).mode).toBe("fechada");
    expect(replyWindow(null, now).mode).toBe("fechada");
    expect(replyWindow("lixo", now).mode).toBe("fechada");
  });
});

describe("webhook", () => {
  const base = (message: Record<string, unknown>, sender = "900", recipient = "1784") => ({
    object: "instagram",
    entry: [{ id: "1784", time: 1, messaging: [{ sender: { id: sender }, recipient: { id: recipient }, timestamp: 1765108800000, message }] }],
  });

  it("mensagem recebida", () => {
    const [e] = parseWebhook(base({ mid: "m1", text: "Oi, quanto custa?" }));
    expect(e).toMatchObject({ accountId: "1784", peerId: "900", outgoing: false, mid: "m1", text: "Oi, quanto custa?" });
  });
  it("eco (enviada pela conta): a outra pessoa é o destinatário", () => {
    const [e] = parseWebhook(base({ mid: "m2", text: "Olá!", is_echo: true }, "1784", "900"));
    expect(e).toMatchObject({ peerId: "900", outgoing: true });
  });
  it("anexo sem texto vira rótulo", () => {
    const [e] = parseWebhook(base({ mid: "m3", attachments: [{ type: "image", payload: { url: "https://cdn/x.jpg" } }] }));
    expect(e!.attachments).toEqual([{ type: "image", url: "https://cdn/x.jpg" }]);
    expect(eventBody(e!)).toBe("📷 Foto");
  });
  it("ignora apagadas, leituras, outros objetos e ids inválidos", () => {
    expect(parseWebhook(base({ mid: "m4", is_deleted: true }))).toEqual([]);
    expect(parseWebhook({ object: "instagram", entry: [{ id: "1784", messaging: [{ sender: { id: "900" }, recipient: { id: "1784" }, read: { mid: "x" } }] }] })).toEqual([]);
    expect(parseWebhook({ object: "page", entry: [] })).toEqual([]);
    expect(parseWebhook(base({ mid: "m5", text: "x" }, "../etc", "1784"))).toEqual([]);
    expect(parseWebhook(null)).toEqual([]);
  });
});

it("URL de autorização com os escopos de mensagens", () => {
  const u = new URL(authorizeUrl("123", "https://crm.exemplo/api/instagram/callback", "abc"));
  expect(u.host).toBe("www.instagram.com");
  expect(u.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_messages");
  expect(u.searchParams.get("state")).toBe("abc");
});
