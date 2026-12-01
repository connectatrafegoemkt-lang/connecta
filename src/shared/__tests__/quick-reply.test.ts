import { describe, expect, it } from "vitest";
import { fillQuickReply } from "../quick-reply";

describe("fillQuickReply", () => {
  it("troca {nome} pelo primeiro nome e {nome_completo} pelo nome inteiro", () => {
    expect(fillQuickReply("Olá, {nome}! Tudo bem?", "Mariana Alves")).toBe("Olá, Mariana! Tudo bem?");
    expect(fillQuickReply("Cadastro de {nome_completo}", "Mariana Alves")).toBe("Cadastro de Mariana Alves");
    expect(fillQuickReply("Oi {NOME}", "joão")).toBe("Oi joão");
  });
  it("sem nome (ou só telefone), a variável some sem deixar espaço sobrando", () => {
    expect(fillQuickReply("Olá, {nome}! Tudo bem?", null)).toBe("Olá! Tudo bem?");
    expect(fillQuickReply("Olá {nome}, tudo bem?", "+5511988887777")).toBe("Olá, tudo bem?");
  });
});
