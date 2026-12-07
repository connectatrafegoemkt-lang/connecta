/**
 * Instagram Direct:
 *  - cada cliente só vê a PRÓPRIA conta do Instagram;
 *  - usuários não conectam/alteram a conta direto no banco (só o servidor);
 *  - o token cifrado não é legível por ninguém além do servidor;
 *  - o vínculo contato ↔ Instagram só o servidor grava;
 *  - uma conta do Instagram não pode ser ligada a dois clientes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createTenantFixture, expectDbError, pool, raw, type TenantFixture } from "./db-helpers";

let A: TenantFixture;
let B: TenantFixture;
let accountA: string;

beforeAll(async () => {
  A = await createTenantFixture("ig-a");
  B = await createTenantFixture("ig-b");
  const r = await as("service", (q) =>
    q<{ id: string }>(
      "insert into public.instagram_accounts (tenant_id, ig_user_id, username) values ($1, '1784000000000001', 'clientea') returning id",
      [A.tenantId],
    ),
  );
  accountA = r.rows[0].id;
  await as("service", (q) =>
    q("insert into public.instagram_tokens (tenant_id, account_id, token_enc) values ($1, $2, 'v1:segredo')", [A.tenantId, accountA]),
  );
});

afterAll(async () => {
  await raw("delete from public.tenants where id = any($1)", [[A?.tenantId, B?.tenantId].filter(Boolean)]);
  await raw("delete from auth.users where id = any($1)", [[A?.adminId, A?.atendenteId, B?.adminId, B?.atendenteId].filter(Boolean)]);
  await pool.end();
});

describe("conta do Instagram", () => {
  it("cada cliente só vê a própria conta", async () => {
    const a = await as({ userId: A.atendenteId }, (q) => q("select id from public.instagram_accounts"));
    expect(a.rows.map((x) => x.id)).toEqual([accountA]);
    const b = await as({ userId: B.adminId }, (q) => q("select id from public.instagram_accounts"));
    expect(b.rows).toHaveLength(0);
  });

  it("usuários não conectam, alteram nem apagam a conta direto no banco", async () => {
    await expectDbError(
      as({ userId: B.adminId }, (q) => q("insert into public.instagram_accounts (ig_user_id, username) values ('1784000000000002', 'x')")),
    );
    await expectDbError(as({ userId: A.adminId }, (q) => q("update public.instagram_accounts set username = 'outra' where id = $1", [accountA])));
    await expectDbError(as({ userId: A.adminId }, (q) => q("delete from public.instagram_accounts where id = $1", [accountA])));
    // B tentando tomar a conta de A
    await expectDbError(
      as({ userId: B.adminId }, (q) => q("update public.instagram_accounts set tenant_id = $1 where id = $2", [B.tenantId, accountA])),
    );
    const [row] = await raw<{ tenant_id: string; username: string }>("select tenant_id, username from public.instagram_accounts where id = $1", [accountA]);
    expect(row).toEqual({ tenant_id: A.tenantId, username: "clientea" });
  });

  it("o token não é legível nem gravável por usuários (nem do próprio cliente)", async () => {
    await expectDbError(as({ userId: A.adminId }, (q) => q("select token_enc from public.instagram_tokens")));
    await expectDbError(as({ userId: B.adminId }, (q) => q("select token_enc from public.instagram_tokens")));
    await expectDbError(
      as({ userId: B.adminId }, (q) => q("insert into public.instagram_tokens (account_id, token_enc) values ($1, 'x')", [accountA])),
    );
    await expectDbError(as("anon", (q) => q("select * from public.instagram_tokens")));
  });

  it("a mesma conta do Instagram não pode ser ligada a outro cliente", async () => {
    await expectDbError(
      as("service", (q) =>
        q("insert into public.instagram_accounts (tenant_id, ig_user_id, username) values ($1, '1784000000000001', 'clientea')", [B.tenantId]),
      ),
    );
  });

  it("token não pode apontar para a conta de outro cliente", async () => {
    await expectDbError(
      as("service", (q) => q("insert into public.instagram_tokens (tenant_id, account_id, token_enc) values ($1, $2, 'x')", [B.tenantId, accountA])),
    );
  });
});

describe("contatos do Instagram", () => {
  it("usuário não forja nem altera o vínculo com o Instagram", async () => {
    await expectDbError(as({ userId: A.adminId }, (q) => q("update public.contacts set instagram_id = '123' where id = $1", [A.contactId])));
    const c = await as({ userId: A.adminId }, (q) =>
      q<{ instagram_id: string | null }>("insert into public.contacts (name, instagram_id, instagram_username) values ('X', '999', 'x') returning instagram_id"),
    );
    expect(c.rows[0].instagram_id).toBeNull();
  });

  it("servidor grava o vínculo e a mensagem 'instagram' fica só no tenant", async () => {
    await as("service", (q) => q("update public.contacts set instagram_id = '555', instagram_username = 'fulano' where id = $1", [A.contactId]));
    await as("service", (q) =>
      q("insert into public.interactions (tenant_id, contact_id, type, direction, body, external_id) values ($1, $2, 'instagram', 'entrada', 'oi', 'mid.1')", [
        A.tenantId,
        A.contactId,
      ]),
    );
    const a = await as({ userId: A.adminId }, (q) => q("select body from public.interactions where type = 'instagram'"));
    expect(a.rows.map((x) => x.body)).toEqual(["oi"]);
    const b = await as({ userId: B.adminId }, (q) => q("select body from public.interactions where type = 'instagram'"));
    expect(b.rows).toHaveLength(0);
    const bc = await as({ userId: B.adminId }, (q) => q("select id from public.contacts where instagram_id = '555'"));
    expect(bc.rows).toHaveLength(0);
  });
});
