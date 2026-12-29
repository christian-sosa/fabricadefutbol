import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { syntheticBootstrap } from "../../scripts/lib/postgres-concurrency.mjs";
import { buildSchemaSources } from "../../scripts/lib/schema-sql.mjs";
import { readUpgradeSources } from "../../scripts/lib/sql-upgrade-artifact.mjs";
import { executePrivateSql, privateSqlAvailable } from "../helpers/private-sql";

const upgrades = privateSqlAvailable("supabase/upgrade-artifacts/admin-invites-baseline/schema.sql")
  ? readUpgradeSources() : undefined;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const group = id(10);
const owner = id(1);
const first = { user: id(4), invite: id(40), token: id(41) };
const second = { user: id(5), invite: id(50), token: id(51) };

describe.skipIf(!upgrades).each(["app_dev", "app_prod"])("%s actualización de invitaciones de administradores", (schema) => {
  it("conserva los enlaces anteriores y permite usar el último cupo una sola vez", async () => {
    const db = new PGlite();
    try {
      await db.exec(syntheticBootstrap);
      const baseline = Object.fromEntries(["schema.sql", "policies.sql", "group-match-workflow.sql"].map((name) =>
        [name, upgrades![`admin-invites-baseline/${name}`]]
      ));
      for (const [name, source] of Object.entries(buildSchemaSources(baseline, schema))) {
        await executePrivateSql(db, source.replace("create extension if not exists pgcrypto;", ""), `admin-invites previous release/${name}`);
      }

      // Caso histórico permitido antes de la migración. El creador conserva acceso
      // sin fila propia y dos invitaciones vigentes compiten por el cuarto lugar.
      await db.exec(`
        insert into auth.users(id,email) values
          ('${owner}','owner@example.test'),('${id(2)}','two@example.test'),('${id(3)}','three@example.test'),
          ('${first.user}','first@example.test'),('${second.user}','second@example.test');
        insert into ${schema}.admins(id,display_name) select id,email from auth.users;
        insert into ${schema}.organizations(id,name,slug,created_by)
          values('${group}','Grupo histórico','grupo-historico','${owner}');
        insert into ${schema}.organization_admins(organization_id,admin_id,created_by) values
          ('${group}','${id(2)}','${owner}'),('${group}','${id(3)}','${owner}');
        insert into ${schema}.organization_invites(id,organization_id,email,invite_token,invited_by) values
          ('${first.invite}','${group}','first@example.test','${first.token}','${owner}'),
          ('${second.invite}','${group}','second@example.test','${second.token}','${owner}');`);

      const members = async () => (await db.query<{ admin_id: string }>(
        `select * from ${schema}.organization_admins where organization_id=$1 order by admin_id`, [group]
      )).rows;
      const invites = async () => (await db.query(
        `select *, accepted_at is not null as dated from ${schema}.organization_invites where organization_id=$1 order by id`, [group]
      )).rows;
      const accept = async ({ invite, token, user }: typeof first) => (await db.query<{ status: string }>(
        `select ${schema}.accept_organization_invite(p_organization_id=>$1,p_invite_id=>$2,p_invite_token=>$3,p_user_id=>$4) as status`,
        [group, invite, token, user]
      )).rows[0].status;
      const previousMembers = await members();
      const previousInvites = await invites();
      expect(previousMembers.map((member) => member.admin_id)).toEqual([id(2), id(3)]);
      expect(previousInvites).toMatchObject([
        { id: first.invite, invite_token: first.token, status: "pending" },
        { id: second.invite, invite_token: second.token, status: "pending" }
      ]);

      const filename = `admin-invites-migrations/${schema}.sql`;
      for (const attempt of [1, 2]) {
        await executePrivateSql(db, upgrades![filename], `recorded ${filename}/${attempt}`);
        expect(await members()).toEqual(previousMembers);
        expect(await invites()).toEqual(previousInvites);
      }
      await db.exec(`select set_config('test.uid','${first.user}',false); set role authenticated;`);
      await expect(accept(first)).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role; select set_config('test.uid','',false); set role service_role;");
      await expect(db.query(`insert into ${schema}.organization_invites(organization_id,email,invited_by)
        values($1,'extra@example.test',$2)`, [group, owner])).rejects.toMatchObject({ code: "23514" });
      expect(await accept(first)).toBe("accepted");
      const afterAcceptance = await invites();
      expect(afterAcceptance[0]).toMatchObject({
        id: first.invite, invite_token: first.token, email: "first@example.test", invited_by: owner,
        status: "accepted", accepted_by: first.user, dated: true
      });
      expect(afterAcceptance[1]).toEqual(previousInvites[1]);
      expect(await accept(first)).toBe("unavailable");
      expect(await accept(second)).toBe("full");
      await expect(db.query(`insert into ${schema}.organization_admins(organization_id,admin_id,created_by)
        values($1,$2,$3)`, [group, second.user, owner])).rejects.toMatchObject({ code: "23514" });
      expect(await invites()).toEqual(afterAcceptance);
      expect(await members()).toEqual([...previousMembers, expect.objectContaining({ admin_id: first.user, created_by: first.user })]);
    } finally {
      await db.close();
    }
  }, 30_000);
});
