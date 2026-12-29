import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { assertPrivateSqlSources } from "./check-private-sql.mjs";
import { buildSchemaSources } from "./lib/schema-sql.mjs";
import {
  localConcurrencyDatabase, PrivatePostgresError, privateQuery, connectPrivate, claimEmptyDatabase,
  syntheticBootstrap, authenticate, observeQuery, waitForDatabaseLock,
  cleanupSyntheticDatabase, rollbackThenReset, preserveFailureDuringCleanup
} from "./lib/postgres-concurrency.mjs";

const id = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const owner = id(1), member = id(2), sportingGroup = id(10), photoGroup = id(11);
const matchId = id(40), optionId = id(50), photoPlayer = id(60);
const oldPhoto = `app_dev/${photoGroup}/${photoPlayer}/${id(90)}.webp`;
const bucket = "player-photos-dev";
const CLEANUP_SENTINEL = "Sentinela cleanup despues de schema";

async function seedFixtures(controller) {
  await privateQuery(controller, `
    insert into auth.users(id,email) values($1,'owner@example.test'),($2,'member@example.test');
  `, [owner, member], "Crear identidades sinteticas");
  await privateQuery(controller, "insert into app_dev.admins(id,display_name) values($1,'Owner'),($2,'Member')", [owner, member]);
  await privateQuery(controller, `insert into app_dev.organizations(id,name,slug,created_by,created_at,updated_at)
    values($1,'Sporting concurrency','synthetic-sporting',$3,'2000-01-01','2000-01-01'),
          ($2,'Photo concurrency','synthetic-photo',$3,'2000-01-01','2000-01-01')`, [sportingGroup, photoGroup, owner]);
  await privateQuery(controller, "insert into app_dev.organization_admins(organization_id,admin_id,created_by) values($1,$2,$3)", [sportingGroup, member, owner]);
  for (let index = 0; index < 10; index++) {
    await privateQuery(controller, "insert into app_dev.players(id,organization_id,full_name,initial_rank) values($1,$2,$3,$4)",
      [id(20 + index), sportingGroup, `Synthetic player ${index + 1}`, index + 1]);
  }
  await privateQuery(controller, `insert into app_dev.players(id,organization_id,full_name,initial_rank,photo_path,photo_updated_at,created_at,updated_at)
    values($1,$2,'Synthetic photo player',1,$3,'2000-01-01','2000-01-01','2000-01-01')`, [photoPlayer, photoGroup, oldPhoto]);
  // Legacy metadata is restored by Storage's trusted maintenance role. Keep
  // reservation enforcement on; only the subsequent user upload consumes quota.
  await authenticate(controller, null, "service_role");
  await privateQuery(controller, "insert into storage.objects(bucket_id,name,owner,created_at,updated_at) values($1,$2,$3,'2000-01-01','2000-01-01')", [bucket, oldPhoto, owner], "Restaurar metadata legacy sintetica con rol confiable");
  await privateQuery(controller, "reset role");
  await privateQuery(controller, "insert into app_dev.matches(id,organization_id,created_by,modality,scheduled_at) values($1,$2,$3,'5v5','2026-09-01T20:00:00Z')", [matchId, sportingGroup, owner]);
  await privateQuery(controller, `insert into app_dev.team_options(id,match_id,option_number,rating_sum_a,rating_sum_b,rating_diff,created_by)
    values($1,$2,1,5000,5000,0,$3)`, [optionId, matchId, owner]);
  await privateQuery(controller, "insert into app_dev.match_players(match_id,player_id) select $1,id from app_dev.players where organization_id=$2", [matchId, sportingGroup]);
  await privateQuery(controller, `insert into app_dev.team_option_players(team_option_id,player_id,team)
    select $1,id,case when initial_rank<=5 then 'A'::app_dev.team_side else 'B'::app_dev.team_side end
    from app_dev.players where organization_id=$2`, [optionId, sportingGroup]);
  await authenticate(controller, owner);
  await privateQuery(controller, "select app_dev.confirm_group_match_option($1,$2,$3)", [matchId, sportingGroup, optionId], "Confirmar equipos sinteticos");
  await privateQuery(controller, "reset role; select app_dev_private.activate_group_security_controls()");
  const settings = await privateQuery(controller,
    "select enforce_reservations from app_dev_private.photo_upload_settings", [], "Acreditar controles activos antes de las carreras");
  assert.deepEqual(settings.rows, [{ enforce_reservations: true }],
    "Las carreras deben empezar con reservas de foto obligatorias.");
}

async function sportingState(controller) {
  const rows = async (query, values = []) => (await privateQuery(controller, query, values)).rows;
  return {
    match: await rows("select status,result_version,confirmed_option_id,lineup_snapshot from app_dev.matches where id=$1", [matchId]),
    players: await rows("select id,current_rating from app_dev.players where organization_id=$1 order by id", [sportingGroup]),
    history: await rows("select player_id,rating_before,rating_after,delta,reason,season_id,season_delta from app_dev.rating_history where match_id=$1 order by player_id", [matchId]),
    result: await rows("select score_a,score_b,mvp_player_id,created_by from app_dev.match_result where match_id=$1", [matchId]),
    seasonRatings: await rows(`select player_id,current_rating from app_dev.organization_season_player_ratings
      where organization_id=$1 order by season_id,player_id`, [sportingGroup])
  };
}

async function holdGroup(controller, group) {
  await privateQuery(controller, "reset role; begin");
  const held = await privateQuery(controller, "select id from app_dev.organizations where id=$1 for update", [group]);
  assert.equal(held.rowCount, 1, "La carrera debe retener el lock del grupo sintetico.");
}

async function saveRosterWhileWaiting(controller, worker, pids) {
  const readRoster = async () => (await privateQuery(controller, `
    select id, full_name, skill_level, preferred_position, secondary_position, updated_at::text as expected_updated_at
    from app_dev.players where organization_id=$1 order by id`, [sportingGroup])).rows;
  const save = (connection, rows) => privateQuery(connection,
    "select app_dev.save_group_roster($1,$2::jsonb) as changed", [sportingGroup, JSON.stringify(rows)], "Guardar planilla");
  const before = await readRoster();
  const sportingBefore = await sportingState(controller);
  assert.equal(before.length, 10);
  const edits = structuredClone(before);
  Object.assign(edits[0], { full_name: "Titular nuevo", preferred_position: "MID", secondary_position: "FWD", skill_level: 2 });
  edits[9].full_name = "Otro titular";
  await authenticate(worker, member);
  for (const [last, code] of [
    [{ full_name: before[8].full_name }, "23505"],
    [{ id: photoPlayer }, "40001"],
    [{ id: before[0].id }, "40001"]
  ]) {
    const invalid = structuredClone(edits);
    Object.assign(invalid[9], last);
    await assert.rejects(save(worker, invalid), { code });
    assert.deepEqual(await readRoster(), before, "No puede quedar aplicada ni siquiera la primera fila.");
  }
  await assert.rejects(save(worker, edits.slice(0, -1)), { code: "40001" });
  await privateQuery(worker, "reset role; set role anon");
  await assert.rejects(save(worker, edits), { code: "42501" });
  await authenticate(worker, member);
  let waiting;
  await preserveFailureDuringCleanup(async () => {
    await holdGroup(controller, sportingGroup);
    waiting = observeQuery(save(worker, edits));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, waiting);
    await authenticate(controller, owner);
    const removed = await privateQuery(controller,
      "delete from app_dev.organization_admins where organization_id=$1 and admin_id=$2", [sportingGroup, member]);
    assert.equal(removed.rowCount, 1);
    await privateQuery(controller, "reset role; commit");
    const denied = await waiting.promise;
    assert.equal(denied.ok, false);
    assert.equal(denied.error.code, "42501");
    assert.deepEqual(await readRoster(), before);
    await privateQuery(controller,
      "insert into app_dev.organization_admins(organization_id,admin_id,created_by) values($1,$2,$3)", [sportingGroup, member, owner]);

    await holdGroup(controller, sportingGroup);
    const competing = structuredClone(edits);
    competing[0].full_name = "Edición anterior";
    competing[1].skill_level = 7;
    waiting = observeQuery(save(worker, competing));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, waiting);
    await authenticate(controller, owner);
    assert.equal((await save(controller, edits)).rows[0].changed, 2);
    await privateQuery(controller, "reset role; commit");
    const stale = await waiting.promise;
    assert.equal(stale.ok, false, "La segunda edición debe detectar la versión anterior.");
    assert.equal(stale.error.code, "40001");
    const after = await readRoster();
    assert.deepEqual(after.slice(1, 9), before.slice(1, 9), "Las filas intactas conservan su fecha de actividad.");
    assert.equal(after[0].full_name, "Titular nuevo");
    assert.equal(after[0].skill_level, 2);
    assert.equal(after[0].preferred_position, "MID");
    assert.equal(after[0].secondary_position, "FWD");
    assert.equal(after[9].full_name, "Otro titular");
    const legacy = after.map(({ id, full_name, skill_level, expected_updated_at }) =>
      ({ id, full_name, skill_level, expected_updated_at }));
    legacy[0].skill_level = 4;
    assert.equal((await save(worker, legacy)).rows[0].changed, 1);
    const latest = await readRoster();
    assert.equal(latest[0].preferred_position, "MID");
    assert.equal(latest[0].secondary_position, "FWD");
    latest[0].preferred_position = latest[0].secondary_position = null;
    assert.equal((await save(worker, latest)).rows[0].changed, 1);
    const cleared = await readRoster();
    assert.equal(cleared[0].preferred_position, null);
    assert.equal(cleared[0].secondary_position, null);
    assert.equal((await save(worker, cleared)).rows[0].changed, 0);
    assert.deepEqual(await readRoster(), cleared, "Reenviar la misma planilla no debe crear actividad.");
    assert.deepEqual(await sportingState(controller), sportingBefore);
  }, async () => {
    await rollbackThenReset(controller);
    if (waiting) await waiting.promise;
    await rollbackThenReset(worker);
  });
  console.log("PostgreSQL 17: planilla atómica, permisos, concurrencia y posiciones verificados.");
}

async function revokeWhileWaiting(controller, worker, pids) {
  const baseline = await sportingState(controller);
  assert.equal(baseline.match[0].status, "confirmed");
  const version = baseline.match[0].result_version;
  assert.equal(version, 1);
  assert.equal(baseline.history.length, 0);
  assert.equal(baseline.result.length, 0);
  assert.deepEqual(baseline.players.map((player) => Number(player.current_rating)), Array(10).fill(1000));
  await authenticate(worker, member);
  assert.equal((await privateQuery(worker, "select app_dev.can_write_org($1) as allowed", [sportingGroup])).rows[0].allowed, true,
    "El miembro debe poder guardar antes de la revocacion.");
  const input = JSON.stringify({ scoreA: 2, scoreB: 0, mvpParticipantId: `player:${id(20)}` });
  let pending;
  await preserveFailureDuringCleanup(async () => {
    await holdGroup(controller, sportingGroup);
    pending = observeQuery(privateQuery(worker, "select app_dev.save_group_match_result($1,$2,$3,$4::jsonb) as result",
      [matchId, sportingGroup, version, input], "Guardar resultado durante revocacion"));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, pending);
    await authenticate(controller, owner);
    const removed = await privateQuery(controller, "delete from app_dev.organization_admins where organization_id=$1 and admin_id=$2 returning admin_id", [sportingGroup, member]);
    assert.equal(removed.rowCount, 1, "El propietario debe revocar al miembro durante el lock observado.");
    await privateQuery(controller, "reset role; commit");
    const outcome = await pending.promise;
    assert.equal(outcome.ok, false, "Un permiso revocado mientras espera no puede guardar el resultado.");
    assert.equal(outcome.error.code, "42501", "La operacion debe rechazar por autorizacion, no por un error incidental.");
    assert.equal((await privateQuery(worker, "select app_dev.can_write_org($1) as allowed", [sportingGroup])).rows[0].allowed, false);
    assert.deepEqual(await sportingState(controller), baseline, "La revocacion no debe dejar resultado, puntos o version parciales.");
    // Positive control: the very same valid payload and version can be saved by
    // the owner. A malformed fixture must not make the rejection pass vacuously.
    await authenticate(controller, owner);
    const saved = (await privateQuery(controller, "select app_dev.save_group_match_result($1,$2,$3,$4::jsonb) as result",
      [matchId, sportingGroup, version, input], "Control positivo del resultado")).rows[0].result;
    assert.equal(saved.first_finished, true);
    assert.equal(saved.result_version, version + 1);
    await privateQuery(controller, "reset role");
    const finished = await sportingState(controller);
    assert.equal(finished.history.length, 10);
    assert.deepEqual(finished.players.map((player) => Number(player.current_rating)), [...Array(5).fill(1010), ...Array(5).fill(990)]);
    assert.equal(finished.result.length, 1);
    assert.equal(finished.result[0].mvp_player_id, id(20));
  }, async () => {
    await rollbackThenReset(controller);
    if (pending) await pending.promise;
    await rollbackThenReset(worker);
  });
  console.log("PostgreSQL 17: permiso revocado durante lock real rechazado sin escrituras parciales; control positivo valido.");
}

async function revokeWhileArchivingPlayer(controller, worker, pids) {
  const playerId = id(20);
  const enabled = await privateQuery(controller,
    "update app_dev_private.organization_player_limits set player_archive_enabled=true where organization_id=$1 and not player_archive_enabled",
    [sportingGroup], "Habilitar archivo en el grupo sintetico");
  assert.equal(enabled.rowCount, 1);
  await privateQuery(controller, "insert into app_dev.organization_admins(organization_id,admin_id,created_by) values($1,$2,$3)",
    [sportingGroup, member, owner]);
  // JSON preserves the full timestamp used by the optimistic version check.
  const readPlayer = async (client) => (await privateQuery(client,
    "select to_jsonb(p) as player from app_dev.players p where organization_id=$1 and id=$2",
    [sportingGroup, playerId])).rows[0].player;
  const before = await readPlayer(controller);
  assert.equal(before.active, true);
  const archive = () => privateQuery(worker,
    "select app_dev.set_group_player_archived($1,$2,true,$3::timestamptz) as changed",
    [sportingGroup, playerId, before.updated_at], "Archivar jugador con historial");
  let pending;
  await preserveFailureDuringCleanup(async () => {
    // The same member, player and version must work before the revocation.
    await authenticate(worker, member);
    await privateQuery(worker, "begin");
    assert.equal((await archive()).rows[0].changed, true);
    assert.equal((await readPlayer(worker)).active, false);
    await privateQuery(worker, "rollback");

    await holdGroup(controller, sportingGroup);
    pending = observeQuery(archive());
    await waitForDatabaseLock(controller, pids.controller, pids.worker, pending);
    await authenticate(controller, owner);
    const removed = await privateQuery(controller,
      "delete from app_dev.organization_admins where organization_id=$1 and admin_id=$2", [sportingGroup, member]);
    assert.equal(removed.rowCount, 1);
    await privateQuery(controller, "reset role; commit");
    const outcome = await pending.promise;
    assert.equal(outcome.ok, false, "La revocación durante el bloqueo debe impedir el archivado.");
    assert.equal(outcome.error.code, "42501");
    assert.deepEqual(await readPlayer(controller), before, "El archivado rechazado debe conservar al jugador activo y sin cambios.");
  }, async () => {
    await rollbackThenReset(controller);
    if (pending) await pending.promise;
    await rollbackThenReset(worker);
  });
  console.log("PostgreSQL 17: archivado autorizado y revocación durante el bloqueo verificados.");
}

async function newPhotoWhileRetiring(controller, worker, pids) {
  await authenticate(controller, owner);
  const reservation = (await privateQuery(controller, "select app_dev.reserve_group_player_photo($1,$2,$3) as result",
    [photoGroup, photoPlayer, id(91)], "Reservar foto sintetica")).rows[0].result;
  assert.equal(reservation.path, `app_dev/${photoGroup}/${photoPlayer}/${id(91)}.webp`);
  await privateQuery(controller, "insert into storage.objects(bucket_id,name,owner) values($1,$2,$3)", [bucket, reservation.path, owner], "Aceptar metadata de upload sintetico");
  await privateQuery(controller, "reset role");
  const cutoff = "2001-01-01T00:00:00.000Z";
  const candidate = (await privateQuery(controller, `select photo_path,
    not exists(select 1 from app_dev.players where organization_id=$1 and greatest(created_at,updated_at,photo_updated_at)>$2::timestamptz)
    and not exists(select 1 from app_dev.matches where organization_id=$1 and greatest(created_at,updated_at)>$2::timestamptz) as inactive
    from app_dev.players where id=$3`, [photoGroup, cutoff, photoPlayer])).rows[0];
  assert.deepEqual(candidate, { photo_path: oldPhoto, inactive: true }, "La foto vieja debe ser elegible antes de la carrera.");
  await authenticate(worker, null, "service_role");
  let pending;
  await preserveFailureDuringCleanup(async () => {
    await holdGroup(controller, photoGroup);
    pending = observeQuery(privateQuery(worker, "select app_dev.retire_group_player_photo($1,$2,$3,$4::timestamptz) as retired",
      [photoPlayer, photoGroup, oldPhoto, cutoff], "Retirar foto durante finalizacion"));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, pending);
    await authenticate(controller, owner);
    const finalized = (await privateQuery(controller, "select app_dev.finalize_group_player_photo($1,$2,$3) as result",
      [photoGroup, photoPlayer, reservation.reservation_id], "Finalizar foto durante lock observado")).rows[0].result;
    assert.equal(finalized.path, reservation.path);
    assert.equal(finalized.previous_path, oldPhoto);
    await privateQuery(controller, "reset role; commit");
    const outcome = await pending.promise;
    assert.equal(outcome.ok, true, "La retencion debe completar con un CAS perdido, sin error incidental.");
    assert.equal(outcome.result.rows[0].retired, false, "La retencion obsoleta debe perder contra la foto nueva.");
    const player = (await privateQuery(controller, "select photo_path,photo_updated_at=$2::timestamptz as exact_timestamp from app_dev.players where id=$1", [photoPlayer, finalized.updated_at])).rows[0];
    assert.equal(player.photo_path, reservation.path);
    assert.equal(player.exact_timestamp, true);
    assert.deepEqual((await privateQuery(controller, "select status from app_dev_private.photo_upload_reservations where id=$1", [reservation.reservation_id])).rows, [{ status: "linked" }]);
    const jobs = (await privateQuery(controller, `select object_path,completed_at is not null as completed,last_error,lease_token
      from app_dev_private.media_cleanup_jobs where object_path=any($1::text[]) order by object_path`, [[oldPhoto, reservation.path]])).rows;
    assert.deepEqual(jobs, [
      { object_path: oldPhoto, completed: false, last_error: null, lease_token: null },
      { object_path: reservation.path, completed: true, last_error: "linked", lease_token: null }
    ], "Solo la foto vieja puede quedar en la cola; la nueva debe seguir vinculada.");
    assert.equal((await privateQuery(controller, "select count(*)::int as count from storage.objects where bucket_id=$1 and name=any($2::text[])", [bucket, [oldPhoto, reservation.path]])).rows[0].count, 2);
    assert.equal((await privateQuery(controller, "select count(*)::int as count from app_dev.player_photo_upload_events where target_player_id=$1", [photoPlayer])).rows[0].count, 1,
      "La retencion obsoleta debe conservar el consumo del upload nuevo.");
    // Positive control: once the caller supplies the current path and an
    // eligible activity cutoff, retirement really clears and queues that path.
    const control = await privateQuery(worker, "select app_dev.retire_group_player_photo($1,$2,$3,clock_timestamp()) as retired", [photoPlayer, photoGroup, reservation.path]);
    assert.equal(control.rows[0].retired, true);
    assert.equal((await privateQuery(controller, "select photo_path from app_dev.players where id=$1", [photoPlayer])).rows[0].photo_path, null);
    assert.deepEqual((await privateQuery(controller, "select completed_at is not null as completed,last_error from app_dev_private.media_cleanup_jobs where object_path=$1", [reservation.path])).rows,
      [{ completed: false, last_error: null }]);
  }, async () => {
    await rollbackThenReset(controller);
    if (pending) await pending.promise;
    await rollbackThenReset(worker);
  });
  console.log("PostgreSQL 17: foto finalizada durante lock real conserva metadata, reserva y cuota; retencion obsoleta pierde y control positivo retira.");
}

async function venuesRespectGroupAndCapacity(controller, worker, pids) {
  const addVenue = (client, group, name) => privateQuery(client,
    "insert into app_dev.organization_venues(organization_id,name) values($1,$2) returning id,name", [group, name], "Crear cancha sintetica");
  const updateVenue = (query, values) => privateQuery(controller, query, values, "Editar cancha sintetica");
  const matchVenue = async () => (await privateQuery(controller,
    "select venue_id,location from app_dev.matches where id=$1", [matchId])).rows[0];
  await authenticate(controller, owner);
  const historic = (await addVenue(controller, sportingGroup, "  Cancha\t Norte  ")).rows[0];
  const other = (await addVenue(controller, photoGroup, "Cancha Norte")).rows[0];
  assert.equal(historic.name, "Cancha Norte");
  await assert.rejects(addVenue(controller, sportingGroup, "CANCHA  NORTE"), { code: "23505" });

  const changeMatchVenue = (venue) => privateQuery(controller,
    "update app_dev.matches set venue_id=$2,location=null where id=$1", [matchId, venue], "Seleccionar cancha del partido");
  await assert.rejects(changeMatchVenue(other.id), { code: "23514" });
  const baseline = await sportingState(controller);
  await privateQuery(controller, "update app_dev.matches set location='Nombre histórico' where id=$1", [matchId]);
  await privateQuery(controller, "update app_dev.matches set venue_id=$2 where id=$1", [matchId, historic.id]);
  await updateVenue("update app_dev.organization_venues set name='Cancha Nueva',archived_at=now() where id=$1", [historic.id]);
  assert.deepEqual(await matchVenue(), { venue_id: historic.id, location: "Nombre histórico" });
  await assert.rejects(addVenue(controller, sportingGroup, "cancha nueva"), { code: "23505" });
  await changeMatchVenue(null);
  await assert.rejects(changeMatchVenue(historic.id), { code: "23514" });
  assert.deepEqual(await matchVenue(), { venue_id: null, location: null });
  await updateVenue("update app_dev.organization_venues set archived_at=null where id=$1", [historic.id]);
  await changeMatchVenue(historic.id);
  assert.deepEqual(await matchVenue(), { venue_id: historic.id, location: "Cancha Nueva" });
  assert.deepEqual(await sportingState(controller), baseline, "Cambiar la cancha conserva el acta, la version y los puntos.");

  const archiving = (await addVenue(controller, sportingGroup, "Cancha a archivar")).rows[0];
  await authenticate(worker, owner);
  let assignment;
  await preserveFailureDuringCleanup(async () => {
    await privateQuery(controller, "begin");
    await updateVenue("update app_dev.organization_venues set archived_at=now() where id=$1", [archiving.id]);
    await privateQuery(controller, "reset role");
    assignment = observeQuery(privateQuery(worker,
      "update app_dev.matches set venue_id=$2,location=null where id=$1", [matchId, archiving.id], "Asignar cancha durante archivado"));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, assignment);
    await privateQuery(controller, "commit");
    const outcome = await assignment.promise;
    assert.equal(outcome.ok, false, "Una cancha archivada durante la asignacion no puede quedar elegida.");
    assert.equal(outcome.error.code, "23514");
    assert.deepEqual(await matchVenue(), { venue_id: historic.id, location: "Cancha Nueva" });
  }, async () => {
    await rollbackThenReset(controller);
    if (assignment) await assignment.promise;
    await rollbackThenReset(worker);
  });

  for (const { hold, write } of [
    {
      hold: () => addVenue(controller, sportingGroup, "Cancha que toma el cupo"),
      write: () => addVenue(worker, sportingGroup, "Cancha de admin revocado")
    },
    {
      hold: () => updateVenue("update app_dev.organization_venues set name='Cancha renombrada' where id=$1", [historic.id]),
      write: () => privateQuery(worker, "update app_dev.matches set venue_id=$2,location=null where id=$1", [matchId, historic.id], "Elegir cancha durante revocacion")
    }
  ]) {
    await privateQuery(controller, "update app_dev.matches set venue_id=null,location=null where id=$1", [matchId]);
    await privateQuery(controller, "insert into app_dev.organization_admins(organization_id,admin_id,created_by) values($1,$2,$3)", [sportingGroup, member, owner]);
    await authenticate(worker, member);
    let waiting;
    await preserveFailureDuringCleanup(async () => {
      await privateQuery(controller, "begin");
      await hold();
      waiting = observeQuery(write());
      await waitForDatabaseLock(controller, pids.controller, pids.worker, waiting);
      await privateQuery(controller, "delete from app_dev.organization_admins where organization_id=$1 and admin_id=$2", [sportingGroup, member]);
      await privateQuery(controller, "commit");
      const outcome = await waiting.promise;
      assert.equal(outcome.ok, false, "Un permiso revocado durante el lock no puede escribir canchas.");
      assert.equal(outcome.error.code, "42501");
    }, async () => {
      await rollbackThenReset(controller);
      if (waiting) await waiting.promise;
      await rollbackThenReset(worker);
    });
  }

  await authenticate(controller, member);
  assert.equal((await privateQuery(controller, "select id from app_dev.organization_venues")).rowCount, 0);
  await assert.rejects(addVenue(controller, photoGroup, "Cancha ajena"), { code: "42501" });
  await authenticate(controller, owner);
  for (let index = 2; index <= 9; index++) await addVenue(controller, photoGroup, `Cancha ${index}`);
  await authenticate(worker, owner);
  let pending;
  await preserveFailureDuringCleanup(async () => {
    await privateQuery(controller, "begin");
    await addVenue(controller, photoGroup, "Cancha 10");
    await privateQuery(controller, "reset role");
    pending = observeQuery(addVenue(worker, photoGroup, "Cancha 11"));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, pending);
    await privateQuery(controller, "commit");
    const outcome = await pending.promise;
    assert.equal(outcome.ok, false, "Dos altas simultaneas no pueden superar el cupo.");
    assert.equal(outcome.error.code, "23514");
    await authenticate(controller, owner);
    await updateVenue("update app_dev.organization_venues set archived_at=now() where id=$1", [other.id]);
    await addVenue(controller, photoGroup, "Cancha 11");
    await assert.rejects(updateVenue("update app_dev.organization_venues set archived_at=null where id=$1", [other.id]), { code: "23514" });
    assert.equal((await privateQuery(controller,
      "select id from app_dev.organization_venues where organization_id=$1 and archived_at is null", [photoGroup])).rowCount, 10);
  }, async () => {
    await rollbackThenReset(controller);
    if (pending) await pending.promise;
    await rollbackThenReset(worker);
  });
  console.log("PostgreSQL 17: cupo de canchas bajo concurrencia, archivado, aislamiento por grupo e historial deportivo verificados.");
}

async function deleteFinishedMatchWhileWaiting(controller, worker, pids) {
  const baseline = await sportingState(controller);
  assert.equal(baseline.match[0].status, "finished");
  assert.equal(baseline.history.length, 10);
  const version = baseline.match[0].result_version;
  const remove = (client) => privateQuery(client, "select app_dev.delete_group_match($1,$2,$3) as deleted",
    [matchId, sportingGroup, version], "Borrar partido finalizado");

  await authenticate(controller, owner);
  await privateQuery(controller, "insert into app_dev.organization_admins(organization_id,admin_id,created_by) values($1,$2,$3)",
    [sportingGroup, member, owner]);
  await authenticate(worker, member);
  assert.equal((await privateQuery(worker, "select app_dev.can_write_org($1) as allowed", [sportingGroup])).rows[0].allowed, true);
  let pending;
  await preserveFailureDuringCleanup(async () => {
    await holdGroup(controller, sportingGroup);
    pending = observeQuery(remove(worker));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, pending);
    await authenticate(controller, owner);
    const removed = await privateQuery(controller, "delete from app_dev.organization_admins where organization_id=$1 and admin_id=$2 returning admin_id",
      [sportingGroup, member]);
    assert.equal(removed.rowCount, 1);
    await privateQuery(controller, "reset role; commit");
    const denied = await pending.promise;
    assert.equal(denied.ok, false, "La revocacion durante el lock debe impedir el borrado.");
    assert.equal(denied.error.code, "42501");
    assert.deepEqual(await sportingState(controller), baseline, "El borrado rechazado conserva el acta y los puntos.");
  }, async () => {
    await rollbackThenReset(controller);
    if (pending) await pending.promise;
    await rollbackThenReset(worker);
  });

  await authenticate(worker, owner);
  pending = undefined;
  await preserveFailureDuringCleanup(async () => {
    await holdGroup(controller, sportingGroup);
    pending = observeQuery(remove(worker));
    await waitForDatabaseLock(controller, pids.controller, pids.worker, pending);
    await authenticate(controller, owner);
    const removed = await remove(controller);
    assert.deepEqual(removed.rows[0].deleted, { deleted_match_id: matchId });
    await privateQuery(controller, "reset role; commit");
    const retry = await pending.promise;
    assert.equal(retry.ok, false, "Solo uno de dos borrados concurrentes puede completar.");
    assert.equal(retry.error.code, "PT409");
    const state = await sportingState(controller);
    assert.deepEqual(state.match, []);
    assert.deepEqual(state.result, []);
    assert.deepEqual(state.history, []);
    assert.deepEqual(state.players.map((player) => Number(player.current_rating)), Array(10).fill(1000));
    assert.deepEqual(state.seasonRatings.map((player) => Number(player.current_rating)), Array(10).fill(1000));
  }, async () => {
    await rollbackThenReset(controller);
    if (pending) await pending.promise;
    await rollbackThenReset(worker);
  });
  console.log("PostgreSQL 17: permiso revocado durante el borrado rechazado y dos borrados concurrentes revierten los puntos una sola vez.");
}

const thirdAdmin = id(101), firstCandidate = id(102), secondCandidate = id(103), withoutProfile = id(104);

async function seedAdminCandidates(controller) {
  await privateQuery(controller, "reset role");
  await privateQuery(controller, `insert into auth.users(id,email) values
    ($1,'third@example.test'),($2,'first@example.test'),($3,'second@example.test'),($4,'missing@example.test')`,
    [thirdAdmin, firstCandidate, secondCandidate, withoutProfile], "Crear identidades para probar el cupo");
  await privateQuery(controller, `insert into app_dev.admins(id,display_name) values
    ($1,'Third'),($2,'First'),($3,'Second')`, [thirdAdmin, firstCandidate, secondCandidate]);
}

function addAdmin(client, group, user, createdBy = owner) {
  return privateQuery(client,
    "insert into app_dev.organization_admins(organization_id,admin_id,created_by) values($1,$2,$3)",
    [group, user, createdBy], "Agregar administrador al grupo sintetico");
}

async function seedAdminGroup(controller, group, { ownerRow = true } = {}) {
  await authenticate(controller, null, "service_role");
  await privateQuery(controller, `insert into app_dev.organizations(id,name,slug,created_by)
    values($1,$2,$2,$3)`, [group, `synthetic-capacity-${group.slice(-3)}`, owner], "Crear grupo para el cupo");
  if (ownerRow) await addAdmin(controller, group, owner);
  await addAdmin(controller, group, member);
}

async function adminIds(controller, group) {
  const members = await privateQuery(controller,
    "select admin_id from app_dev.organization_admins where organization_id=$1 order by admin_id", [group]);
  return members.rows.map((row) => row.admin_id);
}

async function raceAdminWrites(controller, worker, pids, { first, second, whileWaiting, rollback = false }) {
  let pending;
  return preserveFailureDuringCleanup(async () => {
    await privateQuery(controller, "begin");
    await first();
    await privateQuery(controller, "reset role");
    pending = observeQuery(second());
    await waitForDatabaseLock(controller, pids.controller, pids.worker, pending);
    if (whileWaiting) await whileWaiting();
    await privateQuery(controller, rollback ? "rollback" : "commit");
    return pending.promise;
  }, async () => {
    await rollbackThenReset(controller);
    if (pending) await pending.promise;
    await rollbackThenReset(worker);
  });
}

async function directAdminCapacity(controller, worker, pids) {
  const group = id(110);
  await seedAdminGroup(controller, group);
  await addAdmin(controller, group, thirdAdmin);
  assert.deepEqual(await adminIds(controller, group), [owner, member, thirdAdmin]);
  await authenticate(worker, null, "service_role");
  const outcome = await raceAdminWrites(controller, worker, pids, {
    first: async () => {
      // With an unlocked BEFORE trigger, the FK check waits here only AFTER
      // counting three admins. A correct trigger locks before counting.
      await privateQuery(controller, "select id from app_dev.organizations where id=$1 for update", [group]);
      await addAdmin(controller, group, firstCandidate);
    },
    second: () => addAdmin(worker, group, secondCandidate)
  });
  const members = await adminIds(controller, group);
  assert.equal(members.length, 4, "Dos altas concurrentes no pueden confirmar un quinto administrador.");
  assert.deepEqual(members, [owner, member, thirdAdmin, firstCandidate]);
  assert.equal(outcome.ok, false, "El segundo administrador debe recibir un rechazo de cupo.");
  assert.equal(outcome.error.code, "23514");
  console.log("PostgreSQL 17: dos altas directas de administradores respetan el ultimo cupo.");
}

function invitationPair(group, start) {
  return [
    { group, invite: id(start), token: id(start + 1), email: "first@example.test", user: firstCandidate },
    { group, invite: id(start + 2), token: id(start + 3), email: "second@example.test", user: secondCandidate }
  ];
}

function sendInvite(client, { group, invite, token, email }) {
  return privateQuery(client, `insert into app_dev.organization_invites(id,organization_id,invite_token,email,invited_by)
    values($1,$2,$3,$4,auth.uid())`, [invite, group, token, email], "Reservar un lugar para la invitacion");
}

async function acceptInvite(client, { group, invite, token, user }) {
  const result = await privateQuery(client, `select app_dev.accept_organization_invite(
    p_organization_id=>$1,p_invite_id=>$2,p_invite_token=>$3,p_user_id=>$4) as status`,
    [group, invite, token, user], "Aceptar invitacion sintetica");
  return result.rows[0].status;
}

async function assertInvite(client, { group, invite, token }, status, acceptedBy = null) {
  const result = await privateQuery(client, `select status,accepted_by,accepted_at is not null as dated
    from app_dev.organization_invites where organization_id=$1 and id=$2 and invite_token=$3`,
    [group, invite, token], "Verificar estado de la invitacion original");
  assert.deepEqual(result.rows, [{ status, accepted_by: acceptedBy, dated: status === "accepted" }]);
}

async function reserveLastAdminSlot(controller, worker, pids) {
  const group = id(111);
  const [first, second] = invitationPair(group, 120);
  // The creator is still an admin in historical groups lacking a membership row.
  await seedAdminGroup(controller, group, { ownerRow: false });
  await addAdmin(controller, group, thirdAdmin);
  await authenticate(controller, owner);
  await authenticate(worker, member);
  const outcome = await raceAdminWrites(controller, worker, pids, {
    first: () => sendInvite(controller, first),
    second: () => sendInvite(worker, second)
  });
  assert.equal(outcome.ok, false, "Dos invitaciones simultaneas no pueden reservar la ultima plaza.");
  assert.equal(outcome.error.code, "23514");
  await assertInvite(controller, first, "pending");
  await authenticate(controller, owner);
  await privateQuery(controller, "update app_dev.organization_invites set status='revoked' where id=$1", [first.invite]);
  await sendInvite(controller, second);
  await authenticate(controller, null, "service_role");
  assert.equal(await acceptInvite(controller, first), "unavailable");
  await assertInvite(controller, first, "revoked");
  await privateQuery(controller, "update app_dev.organization_invites set expires_at=now()-interval '1 day' where id=$1",
    [second.invite]);
  assert.equal(await acceptInvite(controller, second), "expired");
  await assertInvite(controller, second, "pending");
  await authenticate(controller, member);
  const [replacement] = invitationPair(group, 124);
  await sendInvite(controller, replacement);
  await assertInvite(controller, replacement, "pending");
  await privateQuery(controller, "reset role");
  assert.deepEqual(await adminIds(controller, group), [member, thirdAdmin]);
  console.log("PostgreSQL 17: una reserva para el ultimo lugar, liberacion por revocacion o vencimiento y creador sin fila verificados.");
}

async function directAdminAfterReservation(controller, worker, pids) {
  const group = id(117);
  const [invite] = invitationPair(group, 180);
  await seedAdminGroup(controller, group);
  await addAdmin(controller, group, thirdAdmin);
  await authenticate(controller, owner);
  await authenticate(worker, member);
  const direct = () => addAdmin(worker, group, secondCandidate, member);
  const outcome = await raceAdminWrites(controller, worker, pids, {
    first: () => sendInvite(controller, invite),
    second: direct
  });
  assert.equal(outcome.ok, false, "Un alta directa de otro administrador debe respetar la reserva concurrente.");
  assert.equal(outcome.error.code, "23514");
  await assertInvite(controller, invite, "pending");
  assert.deepEqual(await adminIds(controller, group), [owner, member, thirdAdmin]);

  await authenticate(controller, owner);
  await privateQuery(controller, "update app_dev.organization_invites set status='revoked' where id=$1", [invite.invite]);
  await authenticate(worker, member);
  await direct();
  await assertInvite(controller, invite, "revoked");
  assert.deepEqual(await adminIds(controller, group), [owner, member, thirdAdmin, secondCandidate]);
  console.log("PostgreSQL 17: el alta directa por un administrador autorizado respeta la reserva hasta su revocacion.");
}

async function revokeBeforeInvite(controller, worker, pids) {
  const group = id(116);
  const [invite] = invitationPair(group, 170);
  await seedAdminGroup(controller, group);
  await addAdmin(controller, group, thirdAdmin);
  await authenticate(worker, thirdAdmin);
  assert.equal((await privateQuery(worker, "select app_dev.can_write_org($1) as allowed", [group])).rows[0].allowed, true);
  const outcome = await raceAdminWrites(controller, worker, pids, {
    first: () => privateQuery(controller, "select id from app_dev.organizations where id=$1 for update", [group]),
    second: () => sendInvite(worker, invite),
    whileWaiting: async () => {
      await authenticate(controller, owner);
      const removed = await privateQuery(controller,
        "delete from app_dev.organization_admins where organization_id=$1 and admin_id=$2", [group, thirdAdmin]);
      assert.equal(removed.rowCount, 1);
    }
  });
  assert.deepEqual(await adminIds(controller, group), [owner, member]);
  assert.equal(outcome.ok, false, "No se puede invitar tras una revocacion confirmada durante la espera.");
  assert.equal(outcome.error.code, "42501");
  assert.equal((await privateQuery(controller, "select id from app_dev.organization_invites where organization_id=$1",
    [group])).rowCount, 0, "La revocacion debe dejar libre el cupo sin reservar invitaciones.");
  console.log("PostgreSQL 17: revocacion mientras se espera para invitar rechazada sin reservar un cupo.");
}

async function acceptLastAdminSlot(controller, worker, pids, { rollback }) {
  const group = id(rollback ? 113 : 112);
  const [first, second] = invitationPair(group, rollback ? 140 : 130);
  await seedAdminGroup(controller, group);
  await authenticate(controller, owner);
  await sendInvite(controller, first);
  await sendInvite(controller, second);
  // Emulate legacy overbooking without disabling policies or triggers.
  await authenticate(controller, null, "service_role");
  await addAdmin(controller, group, thirdAdmin);
  assert.deepEqual(await adminIds(controller, group), [owner, member, thirdAdmin]);
  await authenticate(worker, null, "service_role");
  const outcome = await raceAdminWrites(controller, worker, pids, {
    first: async () => assert.equal(await acceptInvite(controller, first), "accepted"),
    second: () => acceptInvite(worker, second),
    rollback
  });
  if (!outcome.ok) throw outcome.error;
  assert.equal(outcome.result, rollback ? "accepted" : "full");
  const [winner, pending] = rollback ? [second, first] : [first, second];
  await assertInvite(controller, winner, "accepted", winner.user);
  await assertInvite(controller, pending, "pending");
  assert.deepEqual(await adminIds(controller, group), [owner, member, thirdAdmin, winner.user]);
  await authenticate(worker, null, "service_role");
  assert.equal(await acceptInvite(worker, winner), "unavailable");
  // Removing the creator's membership does not free their seat.
  await authenticate(controller, null, "service_role");
  const remove = async (user) => {
    const deleted = await privateQuery(controller,
      "delete from app_dev.organization_admins where organization_id=$1 and admin_id=$2", [group, user]);
    assert.equal(deleted.rowCount, 1);
  };
  await remove(owner);
  await assert.rejects(addAdmin(controller, group, pending.user), { code: "23514" });
  assert.equal(await acceptInvite(worker, pending), "full");
  await assertInvite(controller, pending, "pending");
  await remove(member);
  // A double tap while retrying the same pending link must yield just one
  // success. A second "accepted" would also emit a second audit event.
  const retry = await raceAdminWrites(controller, worker, pids, {
    first: async () => assert.equal(await acceptInvite(controller, pending), "accepted"),
    second: () => acceptInvite(worker, pending)
  });
  if (!retry.ok) throw retry.error;
  assert.equal(retry.result, "unavailable", "Una misma invitacion solo puede confirmarse una vez.");
  await assertInvite(controller, pending, "accepted", pending.user);
  await assertInvite(controller, winner, "accepted", winner.user);
  assert.deepEqual(await adminIds(controller, group), [thirdAdmin, firstCandidate, secondCandidate]);
  console.log(`PostgreSQL 17: aceptaciones concurrentes tras ${rollback ? "rollback" : "commit"}, enlace pendiente y doble reintento simultaneo verificados.`);
}

async function inviteForExistingAdmin(controller, worker) {
  const group = id(118);
  const [invite] = invitationPair(group, 190);
  await seedAdminGroup(controller, group);
  await authenticate(controller, owner);
  await sendInvite(controller, invite);
  await authenticate(controller, null, "service_role");
  await addAdmin(controller, group, thirdAdmin);
  await addAdmin(controller, group, invite.user);
  const roster = async () => (await privateQuery(controller, `select id,admin_id,created_by
    from app_dev.organization_admins where organization_id=$1 order by admin_id`, [group])).rows;
  const before = await roster();
  assert.deepEqual(before.map((row) => row.admin_id), [owner, member, thirdAdmin, invite.user]);
  await authenticate(worker, null, "service_role");
  assert.equal(await acceptInvite(worker, invite), "accepted");
  await assertInvite(controller, invite, "accepted", invite.user);
  assert.equal(await acceptInvite(worker, invite), "unavailable");
  assert.deepEqual(await roster(), before, "Aceptar no duplica ni reemplaza la membresia existente en el grupo lleno.");
  console.log("PostgreSQL 17: invitacion pendiente de un administrador ya activo aceptada sin duplicar ni reemplazar.");
}

async function rejectMembershipWrite(controller, worker, invite) {
  // A missing profile can fail the accepted_by FK during the invitation UPDATE.
  // Force an error specifically at the subsequent membership INSERT as well.
  await preserveFailureDuringCleanup(async () => {
    await privateQuery(controller, "reset role; begin");
    await privateQuery(controller, `alter table app_dev.organization_admins
      add constraint synthetic_block_membership check (false) not valid`,
      [], "Forzar el rechazo de nuevas membresias en la transaccion sintetica");
    await authenticate(controller, null, "service_role");
    await privateQuery(controller, "savepoint before_acceptance");
    await assert.rejects(acceptInvite(controller, invite), { code: "23514" });
    await privateQuery(controller, "rollback to savepoint before_acceptance");
    await assertInvite(controller, invite, "pending");
    assert.deepEqual(await adminIds(controller, invite.group), [owner, member]);
  }, () => rollbackThenReset(controller));
  // With the temporary constraint rolled back the very same link must work.
  assert.equal(await acceptInvite(worker, invite), "accepted");
  await assertInvite(worker, invite, "accepted", invite.user);
  assert.deepEqual(await adminIds(worker, invite.group), [owner, member, invite.user]);
}

async function inviteAccessChecks(controller, worker) {
  const group = id(114), other = id(115);
  const [valid, candidate] = invitationPair(group, 150);
  const missing = { ...candidate, email: "missing@example.test", user: withoutProfile };
  await seedAdminGroup(controller, other);
  await seedAdminGroup(controller, group);
  await authenticate(controller, owner);
  await sendInvite(controller, valid);
  await privateQuery(worker, "reset role; set role anon");
  await assert.rejects(acceptInvite(worker, valid), { code: "42501" });
  await authenticate(worker, firstCandidate);
  await assert.rejects(acceptInvite(worker, valid), { code: "42501" });
  // The invited user has a real pending invitation and a spare place. They
  // still cannot bypass acceptance by inserting their own membership.
  await assert.rejects(addAdmin(worker, group, firstCandidate, firstCandidate), { code: "42501" });
  await sendInvite(controller, missing);
  await authenticate(worker, null, "service_role");
  assert.equal(await acceptInvite(worker, { ...valid, group: other }), "unavailable");
  assert.equal(await acceptInvite(worker, { ...valid, token: missing.token }), "unavailable");
  assert.equal(await acceptInvite(worker, { ...valid, user: secondCandidate }), "email_mismatch");
  await assert.rejects(acceptInvite(worker, missing), { code: "23503" });
  await assertInvite(worker, missing, "pending");
  await assertInvite(worker, valid, "pending");
  await privateQuery(worker, "update app_dev.organizations set archived_at=now() where id=$1", [group]);
  assert.equal(await acceptInvite(worker, valid), "archived");
  await assertInvite(worker, valid, "pending");
  assert.deepEqual(await adminIds(worker, group), [owner, member]);
  assert.deepEqual(await adminIds(worker, other), [owner, member]);

  const [retry] = invitationPair(other, 160);
  await sendInvite(controller, retry);
  await rejectMembershipWrite(controller, worker, retry);
  await assertInvite(worker, valid, "pending");
  assert.deepEqual(await adminIds(worker, group), [owner, member]);
  await privateQuery(worker, "reset role");
  console.log("PostgreSQL 17: permisos, identidad de Auth, token, grupo, archivo y rollback por perfil faltante o INSERT rechazado verificados.");
}

async function runSyntheticScenario(config, sources, failAfterSchema) {
  const controller = new pg.Client(config), worker = new pg.Client(config);
  let ownedResourcesCreated = false, controllerConnected = false, workerConnected = false;
  // Never print driver notices/errors containing private query bodies.
  controller.on("error", () => {}); worker.on("error", () => {});
  await preserveFailureDuringCleanup(async () => {
    await connectPrivate(controller); controllerConnected = true;
    await claimEmptyDatabase(controller);
    await privateQuery(controller, "begin");
    await privateQuery(controller, syntheticBootstrap, [], "Bootstrap auth/storage sintetico");
    await privateQuery(controller, "commit"); ownedResourcesCreated = true;
    // Canonical sources may contain their own BEGIN/COMMIT. Record ownership
    // before applying them so even a partially failed source is cleaned up.
    for (const name of ["schema.app_dev.sql", "policies.app_dev.sql", "policies.storage.sql"]) {
      await privateQuery(controller, sources[name], [], `Aplicar ${name} acreditado`);
      if (failAfterSchema && name === "schema.app_dev.sql") {
        // This canonical source has already executed its own COMMIT. A real
        // error inside a new BEGIN must recover the aborted transaction AND
        // clean even those already committed DDL resources.
        await privateQuery(controller, "begin");
        await privateQuery(controller, "select 1/0", [], CLEANUP_SENTINEL);
      }
    }
    await privateQuery(controller, "begin");
    await seedFixtures(controller);
    await privateQuery(controller, "commit");
    await connectPrivate(worker); workerConnected = true;
    const pids = {
      controller: (await privateQuery(controller, "select pg_backend_pid() as pid")).rows[0].pid,
      worker: (await privateQuery(worker, "select pg_backend_pid() as pid")).rows[0].pid
    };
    assert.notEqual(pids.controller, pids.worker, "Las carreras requieren dos conexiones PostgreSQL independientes.");
    await seedAdminCandidates(controller);
    await directAdminCapacity(controller, worker, pids);
    await reserveLastAdminSlot(controller, worker, pids);
    await directAdminAfterReservation(controller, worker, pids);
    await revokeBeforeInvite(controller, worker, pids);
    await acceptLastAdminSlot(controller, worker, pids, { rollback: false });
    await acceptLastAdminSlot(controller, worker, pids, { rollback: true });
    await inviteForExistingAdmin(controller, worker);
    await inviteAccessChecks(controller, worker);
    await saveRosterWhileWaiting(controller, worker, pids);
    await revokeWhileWaiting(controller, worker, pids);
    await revokeWhileArchivingPlayer(controller, worker, pids);
    await newPhotoWhileRetiring(controller, worker, pids);
    await venuesRespectGroupAndCapacity(controller, worker, pids);
    await deleteFinishedMatchWhileWaiting(controller, worker, pids);
  }, async () => {
    // Teardown must still run if closing the second connection fails.
    let shutdownFailure;
    if (workerConnected) {
      try { await worker.end(); }
      catch { shutdownFailure = new Error("No se pudo cerrar la conexion worker sintetica; diagnostico privado omitido."); }
    }
    try {
      if (ownedResourcesCreated) await cleanupSyntheticDatabase(controller);
      else if (controllerConnected) await rollbackThenReset(controller);
    } finally {
      if (controllerConnected) {
        try { await controller.end(); }
        catch { shutdownFailure = new Error("No se pudo cerrar la conexion controladora sintetica; diagnostico privado omitido."); }
      }
    }
    if (shutdownFailure) throw shutdownFailure;
  });
}

async function assertFreshFromNewConnection(config) {
  const verifier = new pg.Client(config);
  verifier.on("error", () => {});
  let connected = false;
  await preserveFailureDuringCleanup(async () => {
    await connectPrivate(verifier); connected = true;
    // A new session checks committed schemas, roles, functions and the advisory
    // lock after teardown; the previous session cannot hide uncommitted work.
    await claimEmptyDatabase(verifier);
  }, async () => {
    if (connected) {
      try { await verifier.end(); }
      catch { throw new Error("No se pudo cerrar la conexion verificadora sintetica; diagnostico privado omitido."); }
    }
  });
}

export async function checkPostgresConcurrency({ env = process.env, root = process.cwd() } = {}) {
  const config = localConcurrencyDatabase(env);
  const sources = buildSchemaSources(assertPrivateSqlSources(root), "app_dev");
  let inducedFailure;
  try { await runSyntheticScenario(config, sources, true); }
  catch (error) { inducedFailure = error; }
  // Do not hide the original SQLSTATE behind a generic sentinel assertion.
  if (inducedFailure && (!(inducedFailure instanceof PrivatePostgresError)
    || inducedFailure.label !== CLEANUP_SENTINEL || inducedFailure.code !== "22012")) throw inducedFailure;
  assert.ok(inducedFailure instanceof PrivatePostgresError, "El control negativo debe provocar un error PostgreSQL real.");
  assert.equal(inducedFailure.label, CLEANUP_SENTINEL, "Una falla incidental de bootstrap o cleanup no acredita el control negativo.");
  assert.equal(inducedFailure.code, "22012", "El control negativo debe fallar exactamente por division por cero.");
  await assertFreshFromNewConnection(config);
  console.log("PostgreSQL 17: error real 22012 dentro de BEGIN despues de schema confirmado; rollback y cleanup verificados desde una conexion nueva.");
  await runSyntheticScenario(config, sources, false);
  await assertFreshFromNewConnection(config);
  console.log("PostgreSQL 17: cleanup normal verificado desde una conexion nueva; base sintetica lista para repetir.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { await checkPostgresConcurrency(); }
  catch (error) {
    console.error(error instanceof Error ? error.message : "Fallo la suite sintetica PostgreSQL; diagnostico privado omitido.");
    process.exitCode = 1;
  }
}
