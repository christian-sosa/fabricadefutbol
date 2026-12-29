import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { resolveFixtureUser } from "../helpers/e2e-fixture-identity";
import { expect, test } from "./disposable-fixture";

// Esta prueba usa el admin compartido y debe seguir en el proyecto que lo ejecuta en serie.
test.use({ trace: "off", video: "off", screenshot: "off" });

test("acepta una sola vez el acceso reservado al grupo después de iniciar sesión", async ({ page, baseURL, disposableAdmin }) => {
  test.setTimeout(120_000);
  const { client, userId: ownerId, assertSafe } = disposableAdmin;
  await assertSafe();
  const token = process.env.E2E_RUN_TOKEN;
  const email = process.env.E2E_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!baseURL || !token || !email || !password) throw new Error("Falta la configuración del fixture reservado.");
  const identity = JSON.parse(await readFile(`tmp/e2e/identity-${token}.json`, "utf8"));
  if (identity?.token !== token || typeof identity.userId !== "string" || !/^[0-9a-f-]{36}$/i.test(identity.userId)
    || identity.userId === ownerId || (process.env.E2E_ADMIN_USER_ID && process.env.E2E_ADMIN_USER_ID !== identity.userId)) {
    throw new Error("El admin acreditado no coincide con la reserva de esta ejecución.");
  }
  const invited = await resolveFixtureUser(client, {
    ...process.env, E2E_ADMIN_USER_ID: identity.userId, E2E_CREATE_FIXTURE_USER: "0"
  });

  const group = await disposableAdmin.seedGroup();
  // El creador y las tres reservas ocupan los cuatro lugares. Aceptar reemplaza una reserva.
  const inviteId = randomUUID();
  const inviteToken = randomUUID();
  const remaining = [randomUUID(), randomUUID()];
  await assertSafe();
  await client.from("organization_invites").insert([
    ...remaining.map((id) => ({ id, email: `e2e-${id}@example.test`, invite_token: randomUUID() })),
    { id: inviteId, email, invite_token: inviteToken }
  ].map((invite) => ({ ...invite, organization_id: group.id, invited_by: ownerId }))).throwOnError();

  const origin = new URL(baseURL).origin;
  const invitePath = `/invite/${inviteToken}`;
  await page.goto(invitePath);
  await expect(page).toHaveURL((url) => url.origin === origin && url.pathname === "/admin/login"
    && url.searchParams.get("next") === invitePath);
  const submit = page.getByRole("button", { name: "Ingresar con email", exact: true });
  await expect(submit).toBeVisible();
  // Los títulos de los pasos fill/insertText incluyen el valor en el informe de Playwright.
  for (const [label, value] of [["Email", email], ["Contraseña", password]]) {
    const field = page.getByLabel(label, { exact: true });
    await expect(field).toBeEditable();
    await field.evaluate((input, secret) => {
      if (!(input instanceof HTMLInputElement) || location.origin !== secret.origin) throw new Error("Login inesperado.");
      input.value = secret.value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, { origin, value });
  }
  await submit.click();
  await expect(page).toHaveURL((url) => url.origin === origin && url.pathname === invitePath);
  await expect(page.getByRole("heading", { level: 1, name: `Aceptar acceso a ${group.slug}`, exact: true })).toBeVisible();

  const memberships = async () => {
    const { data } = await client.from("organization_admins").select("admin_id")
      .eq("organization_id", group.id).throwOnError();
    return data?.map((row) => row.admin_id).sort();
  };
  expect(await memberships()).toEqual([ownerId]);
  const pending = await client.from("organization_invites").select("status, accepted_by")
    .eq("organization_id", group.id).throwOnError();
  expect(pending.data).toEqual(Array(3).fill({ status: "pending", accepted_by: null }));

  await assertSafe();
  await page.getByRole("button", { name: "Aceptar invitación", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin" && url.searchParams.get("org") === group.slug);
  await expect(page.getByRole("heading", { level: 1, name: group.slug, exact: true })).toBeVisible();

  await page.goto(invitePath);
  await expect(page.getByRole("heading", { level: 1, name: "Invitación inválida" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Aceptar invitación" })).toHaveCount(0);
  await assertSafe();
  expect(await memberships()).toEqual([ownerId, invited.id].sort());
  const invitations = await client.from("organization_invites").select("id, status, invited_by, accepted_by, accepted_at")
    .eq("organization_id", group.id).throwOnError();
  expect(invitations.data).toHaveLength(3);
  expect(invitations.data).toEqual(expect.arrayContaining([
    { id: inviteId, status: "accepted", invited_by: ownerId, accepted_by: invited.id, accepted_at: expect.any(String) },
    ...remaining.map((id) => ({ id, status: "pending", invited_by: ownerId, accepted_by: null, accepted_at: null }))
  ]));
  const audit = await client.from("organization_audit_events").select("actor_admin_id, target_admin_id, entity_type, entity_id")
    .eq("organization_id", group.id).eq("event_type", "organization.admin_invite.accepted").throwOnError();
  expect(audit.data).toEqual([{
    actor_admin_id: invited.id, target_admin_id: invited.id, entity_type: "organization_invite", entity_id: inviteId
  }]);
});
