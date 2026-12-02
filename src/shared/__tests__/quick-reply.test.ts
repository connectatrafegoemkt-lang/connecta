import { describe, expect, it } from "vitest";
import { fillPlaceholders, fillQuickReply, looksLikeCompany, prettyName } from "../quick-reply";

describe("marcadores", () => {
  it("{{nome}} = primeiro nome da pessoa; {{nome_completo}} = nome inteiro", () => {
    expect(fillPlaceholders("Olá, {{nome}}! Tudo bem?", { name: "Mariana Alves" })).toBe("Olá, Mariana! Tudo bem?");
    expect(fillPlaceholders("Cadastro de {{nome_completo}}", { name: "Mariana Alves" })).toBe("Cadastro de Mariana Alves");
  });
  it("título fica junto do primeiro nome", () => {
    expect(fillPlaceholders("Olá, {{nome}}!", { name: "Dra. Fernanda Prado" })).toBe("Olá, Dra. Fernanda!");
    expect(fillPlaceholders("Olá, {{nome}}!", { name: "Dr Ricardo Menezes" })).toBe("Olá, Dr Ricardo!");
  });
  it("aceita uma chave, maiúsculas, espaços e acento", () => {
    expect(fillPlaceholders("Oi {NOME}", { name: "joão silva" })).toBe("Oi joão");
    expect(fillPlaceholders("Oi {{ Nome }}", { name: "Ana" })).toBe("Oi Ana");
    expect(fillPlaceholders("Empresa: {{ Razão Social }}", { name: "Ana", company: "Ana Ltda" })).toBe("Empresa: Ana Ltda");
  });
  it("{{empresa}} / {{razao_social}} = razão social; sem empresa, o nome", () => {
    expect(fillPlaceholders("Vi a {{empresa}}", { name: "Dra. Fernanda", company: "Prado Advocacia" })).toBe("Vi a Prado Advocacia");
    expect(fillPlaceholders("Vi a {{razao_social}}", { name: "Studio Forma" })).toBe("Vi a Studio Forma");
  });
  it("empresa como nome: {{nome}} usa o nome inteiro, formatado (listas da Receita)", () => {
    expect(fillPlaceholders("Olá, {{nome}}!", { name: "LESSA E ASSAD RUPP ADVOGADOS ASSOCIADOS" })).toBe(
      "Olá, Lessa e Assad Rupp Advogados Associados!",
    );
    expect(fillPlaceholders("{{empresa}}", { name: "x", company: "NOVA FORMA CENTRO DE ESTETICA LTDA" })).toBe("Nova Forma Centro de Estetica LTDA");
  });
  it("sem nome (ou só telefone), o marcador some sem sobrar espaço ou vírgula", () => {
    expect(fillPlaceholders("Olá, {{nome}}! Tudo bem?", { name: null })).toBe("Olá! Tudo bem?");
    expect(fillPlaceholders("Olá {nome}, tudo bem?", { name: "+5511988887777" })).toBe("Olá, tudo bem?");
  });
  it("marcador desconhecido fica como está", () => {
    expect(fillPlaceholders("Código {{protocolo}} e {x}", { name: "Ana" })).toBe("Código {{protocolo}} e {x}");
  });
  it("fillQuickReply continua aceitando só o nome", () => {
    expect(fillQuickReply("Olá, {nome}!", "Mariana Alves")).toBe("Olá, Mariana!");
    expect(fillQuickReply("Olá, {nome}!", { name: "Mariana Alves", company: "MA Ltda" })).toBe("Olá, Mariana!");
  });
});

describe("apoio", () => {
  it("reconhece nome de empresa", () => {
    expect(looksLikeCompany("Kuster Machado Advogados")).toBe(true);
    expect(looksLikeCompany("Pimentel & Rohenkohl")).toBe(true);
    expect(looksLikeCompany("Mariana Alves")).toBe(false);
  });
  it("formata só quando está tudo em maiúsculas", () => {
    expect(prettyName("ROSA MIRACI DOS SANTOS")).toBe("Rosa Miraci dos Santos");
    expect(prettyName("Dra. Fernanda Prado")).toBe("Dra. Fernanda Prado");
  });
});
