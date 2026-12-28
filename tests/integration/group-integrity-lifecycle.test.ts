import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { executePrivateSql, privateSqlAvailable } from "../helpers/private-sql";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe.skipIf(!privateSqlAvailable("supabase/generated/schema.app_prod.sql")).each(["app_dev", "app_prod"])("%s real baseline integrity and lifecycle", (schema) => {
  let db: PGlite;
  const bucket = schema === "app_dev" ? "player-photos-dev" : "player-photos";
  const photo = `${schema}/${id(10)}/${id(20)}/${id(90)}.webp`;
  const sql = (query: string) => db.exec(query.replaceAll("APP_PRIVATE", `${schema}_private`).replaceAll("APP", schema));
  const rows = async (query: string) => (await db.query<Record<string, unknown>>(query.replaceAll("APP_PRIVATE", `${schema}_private`).replaceAll("APP", schema))).rows;
  const login = async (user = 1, aal = "aal1") => sql(`reset role; select set_config('test.uid','${id(user)}',false); select set_config('test.aal','${aal}',false); set role authenticated;`);
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text);
      create table auth.mfa_factors(user_id uuid,status text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('aal',current_setting('test.aal',true)) $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,updated_at timestamptz,created_at timestamptz,owner uuid);
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to anon,authenticated,service_role;
      grant select on storage.objects to anon,authenticated;`);
    await db.exec("grant insert on storage.objects to authenticated;");
    for (const file of [`schema.${schema}.sql`, `policies.${schema}.sql`, "policies.storage.sql"]) {
      const source = readFileSync(`supabase/generated/${file}`, "utf8").replace("create extension if not exists pgcrypto;", "");
      await executePrivateSql(db, source, file);
      await executePrivateSql(db, source, file);
    }
  }, 30_000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await sql(`reset role; truncate APP.organizations cascade; truncate APP.admins cascade; truncate auth.users cascade;
      truncate auth.mfa_factors; truncate APP.super_admin_emails; truncate APP_PRIVATE.media_cleanup_jobs; truncate APP_PRIVATE.shared_rate_limits;
      select set_config('test.uid','',false); select set_config('test.aal','aal1',false);
      insert into auth.users values('${id(1)}','owner@example.test'),('${id(2)}','other@example.test'),('${id(3)}','super@example.test');
      insert into APP.admins(id,display_name) values('${id(1)}','Owner'),('${id(2)}','Other'),('${id(3)}','Super');
      insert into APP.super_admin_emails(email) values('super@example.test');
      insert into APP.organizations(id,name,slug,created_by) values('${id(10)}','One','one','${id(1)}'),('${id(11)}','Two','two','${id(2)}');
      insert into APP.players(id,organization_id,full_name,initial_rank) values ${Array.from({ length: 10 }, (_, n) => `('${id(20 + n)}','${id(10)}','Player ${n}',${n + 1})`).join(",")};
      insert into APP.matches(id,organization_id,created_by,modality,scheduled_at) values('${id(40)}','${id(10)}','${id(1)}','5v5','2026-09-01');
      insert into APP.team_options(id,match_id,option_number,rating_sum_a,rating_sum_b,rating_diff,created_by) values('${id(50)}','${id(40)}',1,5000,5000,0,'${id(1)}');
      insert into APP.match_players(match_id,player_id) select '${id(40)}',id from APP.players where organization_id='${id(10)}';
      insert into APP.team_option_players(team_option_id,player_id,team) select '${id(50)}',id,case when initial_rank<=5 then 'A'::APP.team_side else 'B'::APP.team_side end from APP.players where organization_id='${id(10)}';`);
  });
  const confirm = async () => { await login(); await sql(`select APP.confirm_group_match_option('${id(40)}','${id(10)}','${id(50)}')`); };
  const finish = async () => { await confirm(); await sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',1,'{"scoreA":2,"scoreB":1}')`); };

  it("guarda la planilla completa con RLS sin alterar lesiones, fotos, puntos ni otro grupo", async () => {
    await sql(`update APP.players set current_rating=1175, is_injured=true, photo_path='${photo}' where id='${id(20)}';
      update APP.players set preferred_position='FWD',secondary_position='MID' where id='${id(21)}';
      insert into APP.players(id,organization_id,full_name,initial_rank) values('${id(31)}','${id(11)}','Otro grupo',1);`);
    const input = await rows(`select id, full_name, skill_level, preferred_position, secondary_position,
      updated_at::text as expected_updated_at from APP.players where organization_id='${id(10)}' order by id`);
    Object.assign(input[0], { full_name: "Ana Pérez", skill_level: 6, preferred_position: "DEF", secondary_position: "MID", current_rating: 0, is_injured: false, photo_path: null });
    Object.assign(input[1], { preferred_position: null, secondary_position: null });
    const save = () => db.query(`select ${schema}.save_group_roster($1,$2::jsonb) as changed`, [id(10), JSON.stringify(input)]);
    await login(2);
    await expect(save()).rejects.toMatchObject({ code: "42501" });
    await login();
    expect((await save()).rows).toEqual([{ changed: 2 }]);
    expect(await rows(`select full_name,skill_level,current_rating::integer,is_injured,photo_path,preferred_position,secondary_position
      from APP.players where id='${id(20)}'`)).toEqual([{ full_name: "Ana Pérez", skill_level: 6, current_rating: 1175,
      is_injured: true, photo_path: photo, preferred_position: "DEF", secondary_position: "MID" }]);
    expect(await rows(`select preferred_position,secondary_position from APP.players where id='${id(21)}'`))
      .toEqual([{ preferred_position: null, secondary_position: null }]);
    await login(2);
    expect(await rows(`select full_name from APP.players where id='${id(31)}'`)).toEqual([{ full_name: "Otro grupo" }]);
  });

  it("keeps scorer history private to group admins and writes it only through the atomic result RPC", async () => {
    await sql(`update APP.matches set modality='9v9';
      insert into APP.players(id,organization_id,full_name,initial_rank) values ${Array.from({length:8},(_,n)=>`('${id(30+n)}','${id(10)}','Extra ${n}',${n+11})`).join(",")};
      insert into APP.match_players(match_id,player_id) select '${id(40)}',id from APP.players where initial_rank>10;
      update APP.team_option_players set team='A' where player_id in (select id from APP.players where initial_rank<=9);
      insert into APP.team_option_players(team_option_id,player_id,team) select '${id(50)}',id,'B' from APP.players where initial_rank>10;`);
    await confirm();
    await sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',1,'{"scoreA":2,"scoreB":1,"scorers":[{"participantId":"player:${id(20)}","goals":2}]}')`);
    expect(await rows("select participant_id,goals from APP.match_goal_scorers")).toEqual([{participant_id:`player:${id(20)}`,goals:2}]);
    for (const mutation of [
      `update APP.match_goal_scorers set goals=9`,
      `delete from APP.match_goal_scorers`,
      `insert into APP.match_goal_scorers(match_id,participant_id,player_id,team,goals,display_name) values('${id(40)}','player:${id(21)}','${id(21)}','A',1,'Forged')`
    ]) await expect(sql(mutation)).rejects.toThrow(/permission denied/);
    await login(2);
    expect(await rows("select * from APP.match_goal_scorers")).toEqual([]);
    await expect(sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',2,'{"scoreA":2,"scoreB":1,"scorers":[]}')`)).rejects.toThrow(/No autorizado/);
    await login(3,"aal2");
    expect(await rows("select goals from APP.match_goal_scorers")).toEqual([{goals:2}]);
    await sql("reset role; select set_config('test.uid','',false); set role anon");
    await expect(rows("select * from APP.match_goal_scorers")).rejects.toThrow(/permission denied/);
    expect(await rows("select id from APP.matches where status='finished'")).toHaveLength(1);
    await sql("reset role; set role service_role");
    await expect(rows("select * from APP.match_goal_scorers")).rejects.toThrow(/permission denied/);
  });

  it("limits bench call-ups to larger modalities and excludes them from starting options", async () => {
    await login();
    await expect(sql(`update APP.match_players set is_substitute=true where player_id='${id(20)}'`)).rejects.toThrow(/F9/);
    await sql(`update APP.matches set modality='9v9'; update APP.match_players set is_substitute=true,substitute_team='A' where player_id='${id(20)}'`);
    await expect(sql(`update APP.matches set modality='5v5'`)).rejects.toThrow(/F9/);
    await expect(sql(`update APP.match_players set is_substitute=false where player_id='${id(20)}'`)).rejects.toThrow(/substitute_team_check/);
    await expect(sql(`select APP.confirm_group_match_option('${id(40)}','${id(10)}','${id(50)}')`)).rejects.toThrow(/convocatoria/);
    expect(await rows("select status,result_version from APP.matches")).toEqual([{status:"draft",result_version:0}]);
  });

  it("creates group, membership, season and audit atomically; stable form IDs make retries idempotent", async () => {
    await login(3, "aal2");
    const first = (await rows(`select APP.create_group_organization('${id(70)}','New group','one') result`))[0].result;
    expect(first).toEqual({ organizationId: id(70), slug: "one-2", created: true });
    expect((await rows(`select APP.create_group_organization('${id(70)}','New group','one') result`))[0].result)
      .toEqual({ organizationId: id(70), slug: "one-2", created: false });
    expect(await rows(`select id from APP.organization_admins where organization_id='${id(70)}'`)).toHaveLength(1);
    expect(await rows(`select id from APP.organization_seasons where organization_id='${id(70)}'`)).toHaveLength(1);
    expect(await rows(`select id from APP.organization_audit_events where organization_id='${id(70)}'`)).toHaveLength(1);
    // The legitimate superadmin can still create an additional distinct group.
    await sql(`select APP.create_group_organization('${id(71)}','Another group','another-group')`);
    await login(1);
    await expect(sql(`select APP.create_group_organization('${id(70)}','New group','one')`)).rejects.toThrow(/en uso/);
    await expect(sql(`insert into APP.organizations(id,name,slug,created_by) values('${id(72)}','Direct','direct','${id(1)}')`)).rejects.toThrow();
  });
  it("rolls back a group creation failure after membership insertion and permits the same form retry", async () => {
    await sql(`insert into auth.users values('${id(4)}','new-owner@example.test'); insert into APP.admins(id,display_name) values('${id(4)}','New');
      create function APP.test_fail_season() returns trigger language plpgsql as $$ begin raise exception 'forced season failure'; end $$;
      create trigger test_fail_season before insert on APP.organization_seasons for each row execute function APP.test_fail_season();`);
    await login(4);
    await expect(sql(`select APP.create_group_organization('${id(70)}','New group','new-group')`)).rejects.toThrow(/forced season failure/);
    await sql("reset role; drop trigger test_fail_season on APP.organization_seasons; drop function APP.test_fail_season()");
    expect(await rows(`select id from APP.organizations where id='${id(70)}'`)).toEqual([]);
    expect(await rows(`select id from APP.organization_admins where organization_id='${id(70)}'`)).toEqual([]);
    await login(4);
    await sql(`select APP.create_group_organization('${id(70)}','New group','new-group'); select APP.create_group_organization('${id(70)}','New group','new-group')`);
    await expect(sql(`select APP.create_group_organization('${id(71)}','Second group','second-group')`)).rejects.toThrow(/Ya tenes un grupo/);
  });

  it("allows draft creation and label edits while rejecting direct points and forged results", async () => {
    await login();
    await sql(`update APP.players set full_name='Renamed' where id='${id(20)}'; update APP.matches set location='Cancha',team_a_label='Verdes' where id='${id(40)}'`);
    for (const query of [
      `update APP.players set current_rating=9999 where id='${id(20)}'`,
      `insert into APP.players(organization_id,full_name,initial_rank,current_rating) values('${id(10)}','Bad',20,9999)`,
      `update APP.matches set status='finished' where id='${id(40)}'`,
      `update APP.matches set organization_id='${id(11)}' where id='${id(40)}'`,
      `update APP.matches set result_version=99 where id='${id(40)}'`,
      `update APP.matches set lineup_snapshot='[{}]' where id='${id(40)}'`,
      `insert into APP.match_result(match_id,score_a,score_b,winner_team,created_by) values('${id(40)}',9,0,'A','${id(1)}')`,
      `insert into APP.rating_history(match_id,player_id,rating_before,rating_after,delta,reason) values('${id(40)}','${id(20)}',1000,9999,8999,'match_result')`
    ]) await expect(sql(query)).rejects.toThrow();
    await sql(`delete from APP.matches where id='${id(40)}'`);
    expect(await rows("select * from APP.matches")).toEqual([]);
  });
  it("keeps unused player and group IDs immutable before foreign keys could protect them", async () => {
    await sql(`insert into APP.players(id,organization_id,full_name,initial_rank) values('${id(70)}','${id(10)}','Unused',11)`);
    await login();
    await expect(sql(`update APP.players set id='${id(71)}' where id='${id(70)}'`)).rejects.toThrow();
    await login(2);
    await expect(sql(`update APP.organizations set id='${id(12)}' where id='${id(11)}'`)).rejects.toThrow();
  });
  it("keeps confirmation and result RPCs functional under real RLS, and rejects confirmed membership edits", async () => {
    await finish();
    expect((await rows(`select current_rating from APP.players where id='${id(20)}'`))[0]).toEqual({ current_rating: "1010.00" });
    for (const query of [
      `delete from APP.matches where id='${id(40)}'`,
      `delete from APP.organization_seasons`,
      `update APP.organization_season_player_ratings set current_rating=9999`,
      `update APP.team_option_players set team='B' where player_id='${id(20)}'`,
      `delete from APP.match_players where player_id='${id(20)}'`,
      `delete from APP.team_options where id='${id(50)}'`,
      `update APP.matches set scheduled_at='2027-01-01' where id='${id(40)}'`
    ]) await expect(sql(query)).rejects.toThrow();
    await sql(`update APP.matches set scheduled_at='2026-09-02',team_a_label='Azules' where id='${id(40)}'`);
  });
  it("rejects stale versions and cross-group RPCs without altering totals", async () => {
    await finish();
    const previousLedger = await rows("select * from APP.rating_history order by id");
    const previousMatch = await rows(`select * from APP.matches where id='${id(40)}'`);
    await expect(sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',1,'{"scoreA":0,"scoreB":2}')`)).rejects.toMatchObject({ code: "PT409" });
    expect(await rows("select * from APP.rating_history order by id")).toEqual(previousLedger);
    expect(await rows(`select * from APP.matches where id='${id(40)}'`)).toEqual(previousMatch);
    await login(2);
    await expect(sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',2,'{"scoreA":0,"scoreB":2}')`)).rejects.toThrow();
    await sql("reset role");
    expect((await rows(`select current_rating from APP.players where id='${id(20)}'`))[0]).toEqual({ current_rating: "1010.00" });
  });
  it("returns a non-retrying HTTP conflict code for stale option replacement without mutation", async () => {
    await login();
    const previousOptions = await rows("select * from APP.team_options order by id");
    const previousMembers = await rows("select * from APP.team_option_players order by player_id");
    await expect(sql(`select APP.replace_group_match_options('${id(40)}','${id(10)}',99,'[]')`)).rejects.toMatchObject({ code: "PT409" });
    expect(await rows("select * from APP.team_options order by id")).toEqual(previousOptions);
    expect(await rows("select * from APP.team_option_players order by player_id")).toEqual(previousMembers);
  });
  const seedSecondMatch = async (date: string, score = { scoreA: 3, scoreB: 1 }) => {
    await sql(`reset role;
      insert into APP.matches(id,organization_id,created_by,modality,scheduled_at) values('${id(41)}','${id(10)}','${id(1)}','5v5','${date}');
      insert into APP.team_options(id,match_id,option_number,rating_sum_a,rating_sum_b,rating_diff,created_by) values('${id(51)}','${id(41)}',1,5000,5000,0,'${id(1)}');
      insert into APP.match_players(match_id,player_id) select '${id(41)}',id from APP.players where organization_id='${id(10)}';
      insert into APP.team_option_players(team_option_id,player_id,team) select '${id(51)}',id,case when initial_rank<=5 then 'A'::APP.team_side else 'B'::APP.team_side end from APP.players where organization_id='${id(10)}';`);
    await login();
    await sql(`select APP.confirm_group_match_option('${id(41)}','${id(10)}','${id(51)}'); select APP.save_group_match_result('${id(41)}','${id(10)}',1,'${JSON.stringify(score)}')`);
  };
  it("deletes only the selected finished match and its points after checking group and version", async () => {
    await finish();
    await seedSecondMatch("2026-09-01");
    await sql(`select APP.write_group_public_snapshot(id,sporting_revision,'{"summary":{},"standings":[],"matchHistory":[{},{}]}')
      from APP.organizations where id='${id(10)}'`);
    const deleteMatch = (version: number, group = id(10)) => rows(`select APP.delete_group_match('${id(40)}','${group}',${version}) result`);
    const ledger = () => rows("select * from APP.rating_history order by id");
    const previous = await ledger();
    const retained = previous.filter((row) => row.match_id === id(41));
    await expect(deleteMatch(1)).rejects.toMatchObject({ code: "PT409" });
    await login(2);
    await expect(deleteMatch(2)).rejects.toMatchObject({ code: "42501" });
    await expect(deleteMatch(2, id(11))).rejects.toMatchObject({ code: "PT409" });
    await login();
    expect(await ledger()).toEqual(previous);
    expect(await rows("select id from APP.matches order by id")).toEqual([{ id: id(40) }, { id: id(41) }]);
    expect(await rows("select organization_id from APP.organization_public_snapshots")).toEqual([{ organization_id: id(10) }]);

    expect(await deleteMatch(2)).toEqual([{ result: { deleted_match_id: id(40) } }]);
    await expect(deleteMatch(2)).rejects.toMatchObject({ code: "PT409" });
    expect(await rows("select id from APP.matches order by id")).toEqual([{ id: id(41) }]);
    expect(await rows("select match_id,score_a,score_b from APP.match_result")).toEqual([{ match_id: id(41), score_a: 3, score_b: 1 }]);
    expect(await rows("select distinct match_id from APP.match_players")).toEqual([{ match_id: id(41) }]);
    expect(await rows("select match_id from APP.team_options")).toEqual([{ match_id: id(41) }]);
    expect(await rows("select organization_id from APP.organization_public_snapshots")).toEqual([]);
    expect(await ledger()).toEqual(retained);
    for (const table of ["players", "organization_season_player_ratings"]) {
      const playerKey = table === "players" ? "id" : "player_id";
      expect(await rows(`select current_rating from APP.${table} where ${playerKey} in ('${id(20)}','${id(25)}') order by ${playerKey}`))
        .toEqual([{ current_rating: "1010.00" }, { current_rating: "990.00" }]);
    }
  });
  it("caps only the affected account at the floor without creating points on a later deletion", async () => {
    await sql(`update APP.players set current_rating=1 where id='${id(20)}'`);
    await finish();
    await seedSecondMatch("2026-09-02", { scoreA: 1, scoreB: 3 });
    const ratings = () => rows(`select p.current_rating global_rating,r.current_rating season_rating
      from APP.players p join APP.organization_season_player_ratings r on r.player_id=p.id where p.id='${id(20)}'`);
    expect(await ratings()).toEqual([{ global_rating: "1.00", season_rating: "1000.00" }]);

    await sql(`select APP.delete_group_match('${id(40)}','${id(10)}',2)`);
    expect(await ratings()).toEqual([{ global_rating: "1.00", season_rating: "990.00" }]);
    expect(await rows(`select rating_before,rating_after,delta,season_delta from APP.rating_history where player_id='${id(20)}'`))
      .toEqual([{ rating_before: "1.00", rating_after: "1.00", delta: "0.00", season_delta: "-10.00" }]);

    await sql(`select APP.delete_group_match('${id(41)}','${id(10)}',2)`);
    expect(await ratings()).toEqual([{ global_rating: "1.00", season_rating: "1000.00" }]);
  });
  it("corrects an older score while preserving later contributions and metadata-only ledger identity", async () => {
    await finish();
    await seedSecondMatch("2026-10-01");
    const later = await rows(`select * from APP.rating_history where match_id='${id(41)}' order by player_id`);
    await sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',2,'{"scoreA":0,"scoreB":1}')`);
    expect((await rows(`select current_rating from APP.players where id='${id(20)}'`))[0]).toEqual({ current_rating: "1000.00" });
    expect(await rows(`select * from APP.rating_history where match_id='${id(41)}' order by player_id`)).toEqual(later);
    const ledger = await rows("select * from APP.rating_history order by id");
    await sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',3,'{"scoreA":0,"scoreB":1,"notes":"Nota corregida","mvpParticipantId":"player:${id(20)}"}')`);
    expect(await rows("select * from APP.rating_history order by id")).toEqual(ledger);
  });
  it("keeps each sporting year when correcting a previous-year match after the rollover", async () => {
    await sql(`update APP.matches set scheduled_at='2025-12-31 20:00Z' where id='${id(40)}'`);
    await finish();
    await seedSecondMatch("2026-01-01 20:00Z");
    const seasonId = (await rows(`select season_id from APP.matches where id='${id(41)}'`))[0].season_id;
    const current = await rows(`select * from APP.organization_season_player_ratings where season_id='${seasonId}' order by player_id`);
    await sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',2,'{"scoreA":0,"scoreB":1}')`);
    expect(await rows(`select * from APP.organization_season_player_ratings where season_id='${seasonId}' order by player_id`)).toEqual(current);
    expect((await rows(`select s.starts_at::text starts_at from APP.matches m join APP.organization_seasons s on s.id=m.season_id where m.id='${id(40)}'`))[0]).toEqual({ starts_at: "2025-01-01" });
    expect((await rows(`select current_rating from APP.players where id='${id(20)}'`))[0]).toEqual({ current_rating: "1000.00" });
  });
  it("archives and restores data and photos; anonymous old IDs cannot bypass archival", async () => {
    await sql(`update APP.players set photo_path='${photo}' where id='${id(20)}'`);
    await login();
    await expect(sql(`select APP.set_group_archived('${id(10)}',true)`)).rejects.toThrow();
    await login(3);
    await sql(`select APP.set_group_archived('${id(10)}',true); set role anon; select set_config('test.uid','',false)`);
    expect(await rows(`select id from APP.organizations where id='${id(10)}'`)).toEqual([]);
    expect(await rows(`select id from APP.players where organization_id='${id(10)}'`)).toEqual([]);
    expect((await db.query("select public.can_read_player_photo_object($1) allowed", [photo])).rows[0]).toEqual({ allowed: false });
    await login(1);
    await expect(sql(`select APP.ensure_group_current_season('${id(10)}')`)).rejects.toThrow();
    await login(3);
    await sql(`select APP.set_group_archived('${id(10)}',false); reset role;`);
    expect((await rows(`select photo_path from APP.players where id='${id(20)}'`))[0]).toEqual({ photo_path: photo });
    expect(await rows("select * from APP_PRIVATE.media_cleanup_jobs")).toEqual([]);
  });
  it("requires MFA after verified enrollment and always for permanent purge", async () => {
    await login(3);
    expect((await rows("select APP.is_super_admin() allowed"))[0]).toEqual({ allowed: true });
    await sql(`select APP.set_group_archived('${id(10)}',true)`);
    await expect(sql(`select APP.purge_group('${id(10)}')`)).rejects.toThrow(/dos pasos/);
    await sql(`reset role; insert into auth.mfa_factors values('${id(3)}','verified')`);
    await login(3);
    expect((await rows("select APP.is_super_admin() allowed"))[0]).toEqual({ allowed: false });
    await login(3, "aal2");
    expect((await rows("select APP.is_super_admin() allowed"))[0]).toEqual({ allowed: true });
  });
  it("purges atomically, preserves other groups and queues actual, cover and legacy paths", async () => {
    await finish();
    await sql(`reset role; update APP.players set photo_path='${photo}' where id='${id(20)}'; update APP.organizations set image_path='${schema}/organizations/${id(10)}.webp' where id='${id(10)}'`);
    await login(3, "aal2");
    await expect(sql(`select APP.purge_group('${id(10)}')`)).rejects.toThrow(/Primero archiva/);
    await sql(`select APP.set_group_archived('${id(10)}',true); select APP.purge_group('${id(10)}'); select APP.purge_group('${id(10)}'); reset role`);
    expect(await rows("select id from APP.organizations")).toEqual([{ id: id(11) }]);
    expect(await rows("select * from APP.rating_history")).toEqual([]);
    const paths = (await rows("select object_path from APP_PRIVATE.media_cleanup_jobs")).map((row) => row.object_path);
    expect(paths).toEqual(expect.arrayContaining([photo, `${schema}/${id(10)}/${id(20)}.webp`, `${id(10)}/${id(20)}.webp`, `${schema}/organizations/${id(10)}.webp`]));
  });
  it("rolls back every deletion and queued file when a late database operation fails", async () => {
    await finish();
    await login(3, "aal2");
    await sql(`select APP.set_group_archived('${id(10)}',true); reset role;
      create function APP.test_fail_purge() returns trigger language plpgsql as $$ begin raise exception 'forced late failure'; end $$;
      create trigger test_fail_purge before delete on APP.organizations for each row execute function APP.test_fail_purge();`);
    await login(3, "aal2");
    await expect(sql(`select APP.purge_group('${id(10)}')`)).rejects.toThrow(/forced late failure/);
    await sql("reset role; drop trigger test_fail_purge on APP.organizations; drop function APP.test_fail_purge()");
    expect(await rows("select id from APP.matches")).toHaveLength(1);
    expect(await rows("select id from APP.rating_history")).toHaveLength(10);
    expect(await rows("select id from APP.players")).toHaveLength(10);
    expect(await rows("select id from APP_PRIVATE.media_cleanup_jobs")).toHaveLength(0);
  });
  // Una persona sin debut también debe poder volver con el mismo ID. Solo el
  // grupo habilitado y su administrador pueden cambiar el estado, incluso por API.
  const archive = (player: number, archived: boolean, org = 10, version?: string) => rows(`select APP.set_group_player_archived(
    '${id(org)}','${id(player)}',${archived},${version ? `'${version}'::timestamptz` : `(select updated_at from APP.players where id='${id(player)}')`}) as changed`);
  const enableArchive = async () => sql(`reset role; update APP_PRIVATE.organization_player_limits set player_archive_enabled=true where organization_id='${id(10)}'`);

  it("reserva el archivo al grupo habilitado y bloquea escrituras directas y versiones obsoletas", async () => {
    await sql(`update APP.organizations set name='Renamed', slug='renamed' where id='${id(10)}';
      update APP.organizations set name='One', slug='one' where id='${id(11)}';
      insert into APP.players(id,organization_id,full_name,initial_rank) values
      ('${id(70)}','${id(10)}','Sin debut',11), ('${id(71)}','${id(11)}','Sin debut',1)`);
    await login();
    expect(await rows(`select APP.can_archive_group_players('${id(10)}') enabled`)).toEqual([{ enabled: false }]);
    await expect(archive(70, true)).rejects.toMatchObject({ code: "42501" });
    await expect(sql(`update APP.players set active=false where id='${id(70)}'`)).rejects.toMatchObject({ code: "42501" });
    await enableArchive();
    await login(2);
    for (const group of [10,11]) {
      expect(await rows(`select APP.can_archive_group_players('${id(group)}') enabled`)).toEqual([{ enabled: false }]);
      await expect(archive(group === 10 ? 70 : 71, true, group)).rejects.toMatchObject({ code: "42501" });
    }
    await login();
    expect(await rows(`select APP.can_archive_group_players('${id(10)}') enabled`)).toEqual([{ enabled: true }]);
    await expect(archive(71, true)).rejects.toMatchObject({ code: "42501" });
    const [prior] = await rows(`select updated_at::text as v from APP.players where id='${id(70)}'`);
    expect(await archive(70, true)).toEqual([{ changed: true }]);
    // An old tab must not physically delete a newly archived player without history.
    await sql(`select APP.delete_group_player('${id(70)}','${id(10)}')`);
    expect(await archive(70, true, 10, String(prior.v))).toEqual([{ changed: false }]);
    await expect(archive(70, false, 10, String(prior.v))).rejects.toMatchObject({ code: "40001" });
    await expect(sql(`update APP.players set active=true where id='${id(70)}'`)).rejects.toMatchObject({ code: "42501" });
    expect(await rows(`select active,full_name from APP.players where id='${id(70)}'`)).toEqual([{ active: false, full_name: "Sin debut" }]);
    expect(await archive(70, false)).toEqual([{ changed: true }]);
    expect(await rows(`select id from APP.players where active and full_name='Sin debut' and organization_id='${id(10)}'`)).toEqual([{id:id(70)}]);
    await sql('reset role; set role anon');
    await expect(archive(70, true)).rejects.toMatchObject({ code: "42501" });
  });

  it("impide romper una convocatoria y permite editar al resto sin perder los datos históricos del archivado", async () => {
    await enableArchive();
    await sql(`update APP.players set is_injured=true, photo_path='${photo}' where id='${id(20)}'`);
    await login();
    await expect(archive(20, true)).rejects.toMatchObject({ code: "PT409" });
    await confirm();
    await expect(archive(20, true)).rejects.toMatchObject({ code: "PT409" });
    await sql(`select APP.save_group_match_result('${id(40)}','${id(10)}',1,'{"scoreA":2,"scoreB":1,"mvpParticipantId":"player:${id(20)}"}')`);
    const data = async () => rows(`select to_jsonb(p)-'updated_at'-'active' as player,
      (select jsonb_agg(h order by h.id) from APP.rating_history h where h.player_id=p.id) as ledger,
      (select jsonb_agg(mp) from APP.match_players mp where mp.player_id=p.id) as appearances,
      (select jsonb_agg(s) from APP.organization_season_player_ratings s where s.player_id=p.id) as seasons,
      (select mvp_player_id from APP.match_result where match_id='${id(40)}') as mvp
      from APP.players p where p.id='${id(20)}'`);
    const original = await data();
    expect(original[0]).toMatchObject({ player: { photo_path: photo }, mvp: id(20), ledger: expect.any(Array), appearances: expect.any(Array), seasons: expect.any(Array) });
    const before = await rows(`select id, full_name, skill_level, updated_at::text as expected_updated_at from APP.players order by id`);
    const save = (input: unknown[]) => db.query(`select ${schema}.save_group_roster($1,$2::jsonb) as changed`, [id(10), JSON.stringify(input)]);
    await archive(20, true);
    await expect(save(before)).rejects.toMatchObject({ code: "40001" });
    const active = before.filter((p) => p.id !== id(20));
    active[0].full_name = "Renombrado";
    expect((await save(active)).rows).toEqual([{changed:1}]);
    expect(await data()).toEqual(original);
    await archive(20, false);
    expect(await data()).toEqual(original);
    await expect(save(active)).rejects.toMatchObject({ code: "40001" });
  });

  it("archives players with history and atomically queues deletion of an unused player's photo", async () => {
    await finish();
    const history = await rows("select * from APP.rating_history order by id");
    const appearances = await rows("select * from APP.match_players order by player_id");
    expect(await rows(`select APP.delete_group_player('${id(20)}','${id(10)}') result`)).toEqual([{result:{disposition:"archived",playerId:id(20),alreadyRemoved:false}}]);
    expect(await rows(`select active from APP.players where id='${id(20)}'`)).toEqual([{active:false}]);
    expect(await rows("select * from APP.rating_history order by id")).toEqual(history);
    expect(await rows("select * from APP.match_players order by player_id")).toEqual(appearances);
    expect(await rows(`select APP.delete_group_player('${id(20)}','${id(10)}') result`)).toEqual([{result:{disposition:"archived",playerId:id(20),alreadyRemoved:true}}]);
    await sql(`reset role; insert into APP.players(id,organization_id,full_name,initial_rank,photo_path) values('${id(70)}','${id(10)}','Unused',11,'${schema}/${id(10)}/${id(70)}/${id(90)}.webp')`);
    await login();
    await sql(`select APP.delete_group_player('${id(70)}','${id(10)}'); reset role`);
    expect(await rows(`select id from APP.players where id='${id(70)}'`)).toEqual([]);
    expect(await rows(`select id from APP_PRIVATE.media_cleanup_jobs where object_path='${schema}/${id(10)}/${id(70)}/${id(90)}.webp'`)).toHaveLength(1);
  });
  it("reserves orphan cleanup before upload and refuses reattachment after retirement", async () => {
    await login();
    const reservation = (await rows(`select APP.reserve_group_player_photo('${id(10)}','${id(20)}','${id(90)}') result`))[0].result as {reservation_id:string;path:string};
    expect(reservation.path).toBe(photo);
    await sql("reset role;");
    expect(await rows(`select object_path from APP_PRIVATE.media_cleanup_jobs where object_path='${photo}'`)).toEqual([{object_path:photo}]);
    await login();
    await sql(`insert into storage.objects(bucket_id,name,owner) values('${bucket}','${photo}','${id(1)}');
      select APP.finalize_group_player_photo('${id(10)}','${id(20)}','${reservation.reservation_id}'); reset role; set role service_role`);
    expect((await rows("select APP.claim_media_cleanup() jobs"))[0]).toEqual({ jobs: [] });
    await sql(`reset role; update APP.players set photo_path=null where id='${id(20)}'; set role service_role;`);
    const jobs = (await rows("select APP.claim_media_cleanup() jobs"))[0].jobs as unknown[];
    expect(jobs).toHaveLength(1);
    await login();
    await expect(sql(`select APP.reserve_group_player_photo('${id(10)}','${id(20)}','${id(90)}')`)).rejects.toThrow(/La reserva ya no esta vigente/);
    await expect(sql(`update APP.players set photo_path='${photo}' where id='${id(20)}'`)).rejects.toThrow(/reserva/);
    expect(await rows(`select photo_path from APP.players where id='${id(20)}'`)).toEqual([{photo_path:null}]);
  });
  it("ignores stale retention versions and retains archived media", async () => {
    await sql(`update APP.players set photo_path='${photo}' where id='${id(20)}'; set role service_role`);
    expect((await rows(`select APP.retire_group_player_photo('${id(20)}','${id(10)}','old.webp',now()) retired`))[0]).toEqual({ retired: false });
    await login(3);
    await sql(`select APP.set_group_archived('${id(10)}',true); reset role; set role service_role`);
    expect((await rows(`select APP.retire_group_player_photo('${id(20)}','${id(10)}','${photo}',now()) retired`))[0]).toEqual({ retired: false });
  });
  it("retires several old photos without treating its own cleanup as new activity", async () => {
    const secondPhoto = `${schema}/${id(10)}/${id(21)}/${id(90)}.webp`;
    await sql(`update APP.players set photo_path='${photo}' where id='${id(20)}'; update APP.players set photo_path='${secondPhoto}' where id='${id(21)}'`);
    const cutoff = ((await rows("select max(greatest(created_at,updated_at,photo_updated_at))::text cutoff from APP.players"))[0].cutoff as string);
    await sql("set role service_role");
    expect(await rows(`select APP.retire_group_player_photo('${id(20)}','${id(10)}','${photo}',
      '${cutoff}'::timestamptz - interval '1 microsecond') retired`)).toEqual([{ retired: false }]);
    for (const [player, path] of [[20, photo], [21, secondPhoto]] as const) {
      expect((await rows(`select APP.retire_group_player_photo('${id(player)}','${id(10)}','${path}','${cutoff}') retired`))[0]).toEqual({ retired: true });
    }
  });
  it("blocks cross-owner media metadata and requires enrolled normal admins to use MFA", async () => {
    await login();
    await expect(sql(`update APP.players set photo_path='${schema}/${id(11)}/${id(21)}/${id(90)}.webp' where id='${id(20)}'`)).rejects.toThrow(/no pertenece/);
    await expect(sql(`update APP.organizations set image_path='${schema}/organizations/${id(11)}.webp' where id='${id(10)}'`)).rejects.toThrow(/no pertenece/);
    await sql(`reset role; insert into auth.mfa_factors values('${id(1)}','verified')`);
    await login();
    await expect(sql(`select APP.confirm_group_match_option('${id(40)}','${id(10)}','${id(50)}')`)).rejects.toThrow();
    await login(1, "aal2");
    await sql(`select APP.confirm_group_match_option('${id(40)}','${id(10)}','${id(50)}')`);
  });
  it("serializes fixture leases only in development and enforces ownership on heartbeat/release", async () => {
    await login();
    await expect(sql(`select APP.acquire_e2e_fixture_lease('${id(80)}')`)).rejects.toThrow();
    await sql("reset role; set role service_role");
    if (schema === "app_prod") {
      await expect(sql(`select APP.acquire_e2e_fixture_lease('${id(80)}')`)).rejects.toThrow(/solo esta disponible/);
      return;
    }
    expect((await rows(`select APP.acquire_e2e_fixture_lease('${id(80)}') acquired`))[0]).toEqual({ acquired: true });
    expect((await rows(`select APP.acquire_e2e_fixture_lease('${id(81)}') acquired`))[0]).toEqual({ acquired: false });
    expect((await rows(`select APP.heartbeat_e2e_fixture_lease('${id(81)}') renewed`))[0]).toEqual({ renewed: false });
    await sql(`select APP.release_e2e_fixture_lease('${id(81)}')`);
    expect((await rows(`select APP.heartbeat_e2e_fixture_lease('${id(80)}') renewed`))[0]).toEqual({ renewed: true });
    await sql(`select APP.release_e2e_fixture_lease('${id(80)}')`);
    expect((await rows(`select APP.acquire_e2e_fixture_lease('${id(81)}') acquired`))[0]).toEqual({ acquired: true });
    await sql("reset role; update APP_PRIVATE.e2e_fixture_lease set expires_at=now()-interval '1 minute'; set role service_role");
    expect((await rows(`select APP.heartbeat_e2e_fixture_lease('${id(81)}') renewed`))[0]).toEqual({ renewed: false });
    expect((await rows(`select APP.acquire_e2e_fixture_lease('${id(80)}') acquired`))[0]).toEqual({ acquired: true });
  });
  it("keeps rate limits atomic and private, and retries claimed cleanup after failure", async () => {
    await login();
    await expect(sql(`select APP.consume_shared_rate_limit('${"a".repeat(64)}',2,10000)`)).rejects.toThrow();
    await expect(sql("select * from APP_PRIVATE.shared_rate_limits")).rejects.toThrow();
    await sql("reset role; set role service_role");
    for (const expected of [true, true, false]) expect((await rows(`select APP.consume_shared_rate_limit('${"a".repeat(64)}',2,10000) value`))[0].value).toMatchObject({ allowed: expected });
    await sql("reset role; update APP_PRIVATE.shared_rate_limits set expires_at=now()-interval '1 minute'; set role service_role");
    expect((await rows(`select APP.consume_shared_rate_limit('${"a".repeat(64)}',2,10000) value`))[0].value).toMatchObject({ allowed: true, remaining: 1 });
    await expect(sql("select * from APP_PRIVATE.shared_rate_limits")).rejects.toThrow();
    await sql(`select APP.enqueue_media_cleanup('${bucket}','${photo}')`);
    const job = ((await rows("select APP.claim_media_cleanup() jobs"))[0].jobs as Array<{ id: string; leaseToken: string }>)[0];
    await sql(`select APP.complete_media_cleanup('${job.id}','${job.leaseToken}','storage unavailable'); reset role; update APP_PRIVATE.media_cleanup_jobs set available_at=now()-interval '1 minute'; set role service_role`);
    expect(((await rows("select APP.claim_media_cleanup() jobs"))[0].jobs as unknown[])).toHaveLength(1);
  });
});
