import { describe, expect, it } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import { decryptToken, encryptToken, validSignature } from "../admin/instagram-crypto";

const key = randomBytes(32).toString("base64");

describe("token do Instagram cifrado", () => {
  it("abre só no mesmo tenant e na mesma conta", () => {
    const enc = encryptToken(key, "tenant-a", "conta-1", "IGAA-token");
    expect(enc).not.toContain("IGAA");
    expect(decryptToken(key, "tenant-a", "conta-1", enc)).toBe("IGAA-token");
    expect(() => decryptToken(key, "tenant-b", "conta-1", enc)).toThrow();
    expect(() => decryptToken(key, "tenant-a", "conta-2", enc)).toThrow();
  });
});

describe("assinatura do webhook", () => {
  it("aceita só com o segredo certo", () => {
    const body = '{"object":"instagram"}';
    const sig = "sha256=" + createHmac("sha256", "segredo").update(body).digest("hex");
    expect(validSignature(body, sig, "segredo")).toBe(true);
    expect(validSignature(body, sig, "outro")).toBe(false);
    expect(validSignature(body + " ", sig, "segredo")).toBe(false);
    expect(validSignature(body, null, "segredo")).toBe(false);
    expect(validSignature(body, "sha256=zz", "segredo")).toBe(false);
  });
});
