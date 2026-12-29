import Link from "next/link";
import { redirect } from "next/navigation";

import { deletePlayerAction } from "@/app/admin/(panel)/players/actions";
import {
  createPlayerFormAction, setPlayerArchivedFormAction, setPlayerInjuryFormAction,
  updatePlayersFormAction, uploadPlayerPhotoFormAction
} from "@/app/admin/(panel)/form-actions";
import { ActionForm } from "@/components/ui/action-form";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { AdminCurrentGroupCard } from "@/components/admin/admin-current-group-card";
import { PhotoUploadInput } from "@/components/admin/photo-upload-input";
import { PlayerStatusForm } from "@/components/admin/player-status-form";
import { PlayerPositionFields } from "@/components/admin/player-position-fields";
import { PlayerRosterActions } from "@/components/admin/player-roster-actions";
import { PlayersRosterGuard, PlayersRosterPendingStatus } from "@/components/admin/players-roster-guard";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { Input } from "@/components/ui/input";
import { PlayerAvatar } from "@/components/ui/player-avatar";
import { PlayerInjuryBadge } from "@/components/ui/player-injury-badge";
import { Select } from "@/components/ui/select";
import { secondaryActionClass } from "@/components/ui/styles";
import { getOrganizationWriteAccess, requireAdminOrganization } from "@/lib/auth/admin";
import { formatMatchModality, MATCH_MODALITIES, TEAM_SIZE_BY_MODALITY } from "@/lib/constants";
import { DEFAULT_SKILL_LEVEL, formatSkillLevelLabel, SKILL_LEVEL_OPTIONS } from "@/lib/domain/skill-level";
import { canArchiveGroupPlayers, getAdminPlayers } from "@/lib/queries/admin";
import { withOrgQuery } from "@/lib/org";
import { BulkCreatePlayersForm } from "./bulk-create-form";

const primaryActionLinkClass =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground transition hover:brightness-110";

const secondaryActionLinkClass = secondaryActionClass;

const playersRosterGridColumns =
  "lg:grid-cols-[minmax(180px,1.2fr)_minmax(160px,0.8fr)_minmax(320px,1.6fr)_120px]";

function PlayerArchiveForm({ organizationId, player, modality }: {
  modality?: string;
  organizationId: string;
  player: Awaited<ReturnType<typeof getAdminPlayers>>[number];
}) {
  const archive = player.active;
  return (
    <PlayerStatusForm
      action={setPlayerArchivedFormAction}
      confirmMessage={archive
        ? `¿Querés archivar a ${player.full_name}? Sale del plantel actual y conserva su ficha, partidos y estadísticas. Podés recuperar la ficha desde Archivados.`
        : `¿Querés que ${player.full_name} vuelva al plantel actual con la misma ficha, partidos y estadísticas?`}
      organizationId={organizationId}
      playerId={player.id}
    >
      {archive ? <PlayersRosterPendingStatus /> : null}
      {modality ? <input name="modality" type="hidden" value={modality} /> : null}
      <input name="archived" type="hidden" value={archive ? "true" : "false"} />
      <input name="expectedUpdatedAt" type="hidden" value={player.updated_at} />
      <FormSubmitButton
        aria-describedby={archive ? undefined : `archived-name-${player.id}`}
        className={archive ? "px-3 text-xs" : "w-full sm:w-auto"}
        pendingLabel={archive ? "Archivando…" : "Recuperando…"}
        variant="secondary"
      >
        {archive ? "Archivar" : "Volver al plantel"}
      </FormSubmitButton>
    </PlayerStatusForm>
  );
}

export default async function AdminPlayersPage({
  searchParams
}: {
  searchParams: Promise<{ org?: string; error?: string; success?: string; notice?: string; photoPlayer?: string; refresh?: string; view?: string; from?: string; modality?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const { admin, selectedOrganization } = await requireAdminOrganization(resolvedSearchParams.org);
  const writeAccess = await getOrganizationWriteAccess(admin, selectedOrganization.id);
  if (!writeAccess.canWrite) {
    const target = withOrgQuery("/admin", selectedOrganization.slug);
    const separator = target.includes("?") ? "&" : "?";
    redirect(`${target}${separator}error=${encodeURIComponent(writeAccess.reason ?? "No tienes permisos para editar este grupo.")}`);
  }
  const [allPlayers, canArchive] = await Promise.all([
    getAdminPlayers(selectedOrganization.id),
    canArchiveGroupPlayers(selectedOrganization.id)
  ]);
  const players = canArchive ? allPlayers.filter((player) => player.active) : allPlayers;
  const archivedPlayers = canArchive ? allPlayers.filter((player) => !player.active) : [];
  const activeCount = allPlayers.filter((player) => player.active).length;
  const playerCount = activeCount === 1 ? "1 jugador" : `${activeCount} jugadores`;
  const error = resolvedSearchParams.error;
  const success = resolvedSearchParams.success;
  const formRenderKey = `${selectedOrganization.id}:${resolvedSearchParams.refresh ?? "base"}`;
  const bulkFormId = `bulk-players-form-${selectedOrganization.id}`;
  const showNavigation = canArchive || players.length > 0;
  const showArchive = canArchive && resolvedSearchParams.view === "archive";
  const showCreateForm = !showNavigation || resolvedSearchParams.view === "new" || (!resolvedSearchParams.view && !allPlayers.length);
  const showEditRoster = !showCreateForm && !showArchive;
  const modality = MATCH_MODALITIES.find((value) => value === resolvedSearchParams.modality);
  const justAddedList = showEditRoster && resolvedSearchParams.from === "list" && Boolean(success);
  const format = modality ? "&modality=" + modality : "";
  const createHref = withOrgQuery("/admin/players?view=new" + format, selectedOrganization.slug);
  const editHref = withOrgQuery("/admin/players?view=edit" + format, selectedOrganization.slug);
  const archiveHref = withOrgQuery("/admin/players?view=archive" + format, selectedOrganization.slug);
  const matchHref = withOrgQuery(modality ? `/admin/matches/new?modality=${modality}` : "/admin/matches/new", selectedOrganization.slug);

  return (
    <div className="space-y-4">
      <AdminCurrentGroupCard admin={admin} organization={selectedOrganization} compact={showCreateForm || justAddedList} />

      {showNavigation ? <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl font-bold text-white">Gestión de jugadores</h1>
            <CardDescription className="mt-1">
              {canArchive
                ? `${playerCount} en el plantel actual de ${selectedOrganization.name}.`
                : `${playerCount} ${activeCount === 1 ? "activo" : "activos"} en ${selectedOrganization.name}.`}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link aria-current={showCreateForm ? "page" : undefined} className={showCreateForm ? primaryActionLinkClass : secondaryActionLinkClass} href={createHref}>
              Alta de jugador
            </Link>
            <Link aria-current={showEditRoster ? "page" : undefined} className={showEditRoster && !justAddedList ? primaryActionLinkClass : secondaryActionLinkClass} href={editHref}>
              {canArchive ? "Plantel actual" : "Editar planilla"}
            </Link>
            {canArchive ? (
              <Link aria-current={showArchive ? "page" : undefined} className={showArchive ? primaryActionLinkClass : secondaryActionLinkClass} href={archiveHref}>
                Archivados ({archivedPlayers.length})
              </Link>
            ) : null}
          </div>
        </div>

        {showEditRoster && modality && !justAddedList ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Link className={primaryActionLinkClass} href={matchHref}>Armar partido de {formatMatchModality(modality)}</Link>
            {activeCount < TEAM_SIZE_BY_MODALITY[modality] * 2 ? <p className="text-sm text-slate-300">Podés completar con invitados.</p> : null}
          </div>
        ) : null}
        {justAddedList ? (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-emerald-200" role="status">{success}</p>
              <p className="mt-1 text-sm text-slate-200">Podés ajustar los niveles abajo o pasar al partido y sumar invitados.</p>
            </div>
            <Link className={`${primaryActionLinkClass} shrink-0`} href={matchHref}>Armar partido</Link>
          </div>
        ) : null}
      </Card> : null}
      {error ? <p className="text-sm font-semibold text-amber-200" role="alert">{error}</p> : null}
      {success && !justAddedList ? <p className="text-sm font-semibold text-emerald-300" role="status">{success}</p> : null}
      {resolvedSearchParams.notice ? <p className="text-sm font-semibold text-amber-200" role="status">{resolvedSearchParams.notice}</p> : null}

      {showCreateForm ? (
        <Card>
          {!showNavigation ? (
            <h1 className="text-2xl font-black tracking-tight text-white">Cargá tus primeros jugadores</h1>
          ) : <CardTitle>{allPlayers.length ? "Sumá jugadores en una sola tanda" : "Cargá tus primeros jugadores"}</CardTitle>}
          <CardDescription className="mt-2 text-slate-300">
            Pegá la lista de WhatsApp, incluso si está numerada. Todos empiezan con nivel Intermedio y podés cambiarlo después.
          </CardDescription>
          {archivedPlayers.length > 0 ? (
            <p className="mt-2 text-sm text-slate-300">Si el jugador ya estaba en el grupo, recuperá su ficha desde Archivados.</p>
          ) : null}
          <BulkCreatePlayersForm key={selectedOrganization.id} canArchive={canArchive} players={allPlayers.map(({ full_name, active }) => ({ full_name, active }))}
            modality={modality} organizationId={selectedOrganization.id} />
        </Card>
      ) : null}

      {showCreateForm ? (
        <Card>
          <CardTitle>Agregar un solo jugador</CardTitle>
          <CardDescription>
            Las posiciones son opcionales y ayudan a armar los equipos de fútbol 9, 10 y 11.
          </CardDescription>
          <ActionForm action={createPlayerFormAction} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.1fr)_220px_minmax(0,1.2fr)] lg:items-start">
            <input name="organizationId" type="hidden" value={selectedOrganization.id} />
            {allPlayers.length === 0 || modality ? <input name="from" type="hidden" value="list" /> : null}
            {modality ? <input name="modality" type="hidden" value={modality} /> : null}
            <label className="grid gap-1 text-sm text-slate-300">
              Nombre completo
              <Input aria-label="Nombre completo del jugador" name="fullName" placeholder="Nombre completo" required />
            </label>
            <label className="grid gap-1 text-sm text-slate-300">
              Nivel de habilidad
              <Select aria-label="Nivel de habilidad" defaultValue={String(DEFAULT_SKILL_LEVEL)} name="skillLevel" required>
              {SKILL_LEVEL_OPTIONS.map((level) => (
                <option key={level} value={level}>
                  {formatSkillLevelLabel(level)}
                </option>
              ))}
              </Select>
            </label>
            <PlayerPositionFields className="sm:col-span-2 lg:col-span-1" />
            <PhotoUploadInput hint="Foto opcional. JPG, PNG o WEBP." required={false} />
            <FormSubmitButton className="lg:self-start" pendingLabel="Creando jugador…">
              Crear jugador
            </FormSubmitButton>
          </ActionForm>
        </Card>
      ) : null}

      {showArchive ? (
        <Card>
          <CardTitle>Jugadores archivados</CardTitle>
          {archivedPlayers.length ? (
            <>
              <CardDescription className="mt-1">Cada jugador conserva su ficha, partidos y estadísticas. Para convocarlo de nuevo, devolvelo al plantel.</CardDescription>
              <ul className="mt-4 divide-y divide-slate-800">
                {archivedPlayers.map((player) => (
                  <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between" data-archived-player={player.id} key={player.id}>
                    <div className="flex min-w-0 items-center gap-3">
                      <PlayerAvatar hasPhoto={Boolean(player.photo_path)} name={player.full_name} photoUpdatedAt={player.photo_updated_at} playerId={player.id} size="sm" />
                      <span className="min-w-0 font-semibold text-slate-100 [overflow-wrap:anywhere]" id={`archived-name-${player.id}`}>{player.full_name}</span>
                    </div>
                    <PlayerArchiveForm modality={modality} organizationId={selectedOrganization.id} player={player} />
                  </li>
                ))}
              </ul>
            </>
          ) : <CardDescription className="mt-2">No hay jugadores archivados.</CardDescription>}
        </Card>
      ) : null}

      {showEditRoster && !players.length ? (
        <Card>
          <CardTitle>El plantel actual está vacío</CardTitle>
          <CardDescription className="mt-2">
            {archivedPlayers.length ? "Podés recuperar fichas desde Archivados o dar de alta a un jugador nuevo." : "Elegí Alta de jugador para cargar a los primeros jugadores."}
          </CardDescription>
        </Card>
      ) : null}

      {showEditRoster && players.length > 0 ? (
        <Card>
          <CardTitle>Editar planilla de jugadores</CardTitle>
          <CardDescription>
            Editá nombres, niveles y posiciones. Al terminar, guardá toda la planilla.
          </CardDescription>
          <p className="mt-2 text-sm text-slate-400">Posiciones opcionales para fútbol 9, 10 y 11.</p>
          <details className="mt-1 text-sm text-slate-400">
            <summary className="min-h-11 cursor-pointer content-center py-2 text-slate-300">Ayuda sobre niveles, posiciones y lesiones</summary>
            <div className="mt-2 space-y-2">
              <p>La planilla se ordena de Nivel 1 a Nivel 7. Nivel 1 es Estrella y Nivel 7 es Principiante. Cambiar el nivel no reinicia los puntos. El nivel “Figura” es distinto de la figura del partido.</p>
              <p id="player-position-help">Elegí una preferida para habilitar una secundaria distinta. En fútbol 9, 10 y 11 ayudan a equilibrar; si faltan posiciones, se usan los jugadores disponibles.</p>
              <p id="player-injury-help">Las lesiones se guardan al instante. Los lesionados siguen en el ranking y no se cuentan como inactivos.</p>
            </div>
          </details>

          <PlayersRosterGuard formId={bulkFormId} key={formRenderKey} organizationId={selectedOrganization.id} players={players.map(({ id, full_name, skill_level, preferred_position, secondary_position }) => ({ id, full_name, skill_level, preferred_position, secondary_position }))}>
          <ActionForm action={updatePlayersFormAction} className="sticky top-20 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-700 bg-slate-950/95 p-3" id={bulkFormId}>
            <PlayersRosterPendingStatus />
            <input name="organizationId" type="hidden" value={selectedOrganization.id} />
            {justAddedList ? <input name="from" type="hidden" value="list" /> : null}
            {modality ? <input name="modality" type="hidden" value={modality} /> : null}
            <FormSubmitButton pendingLabel="Guardando planilla…">Guardar toda la planilla</FormSubmitButton>
          </ActionForm>

          <div className="mt-4 space-y-3">
            <div
              className={`hidden ${playersRosterGridColumns} gap-3 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-400 lg:grid`}
            >
              <span>Jugador</span>
              <span>Nivel</span>
              <span>Posiciones</span>
              <span>Acciones</span>
            </div>

            {players.map((player) => (
              <div
                className={`grid ${playersRosterGridColumns} gap-3 rounded-xl border border-slate-800 bg-slate-900 p-3 lg:items-start`}
                 key={player.id}
                 id={`player-${player.id}`}
                 data-roster-player={player.id}
              >
                <input form={bulkFormId} name="playerId" type="hidden" value={player.id} />
                <input form={bulkFormId} name="expectedUpdatedAt" type="hidden" value={player.updated_at} />
                <div className="min-w-0 space-y-1">
                  <label className="flex h-4 items-center justify-between gap-2 text-xs leading-4 text-slate-300" htmlFor={`player-name-${player.id}`}>
                    Nombre
                    {!player.active ? <span className="text-amber-200">Fuera del plantel</span> : null}
                    {player.is_injured ? <PlayerInjuryBadge className="h-4 shrink-0 border-0 bg-transparent p-0 leading-4" /> : null}
                  </label>
                  <div className="flex items-center gap-2">
                    <PlayerAvatar hasPhoto={Boolean(player.photo_path)} name={player.full_name} photoUpdatedAt={player.photo_updated_at} playerId={player.id} size="sm" />
                    <Input aria-label={`Nombre de ${player.full_name}`} className="min-w-0" defaultValue={player.full_name} form={bulkFormId} id={`player-name-${player.id}`} name="fullName" required />
                  </div>
                </div>
                <label className="grid min-w-0 gap-1 text-xs text-slate-300">
                  Nivel de habilidad
                <Select
                  aria-label={`Nivel de habilidad de ${player.full_name}`}
                  className="min-w-0"
                  defaultValue={String(player.skill_level)}
                  form={bulkFormId}
                  name="skillLevel"
                  required
                >
                  {SKILL_LEVEL_OPTIONS.map((level) => (
                    <option key={level} value={level}>
                      {formatSkillLevelLabel(level)}
                    </option>
                  ))}
                </Select>
                </label>
                <PlayerPositionFields className="lg:grid-cols-2" describedBy="player-position-help" form={bulkFormId} playerName={player.full_name} preferredPosition={player.preferred_position} secondaryPosition={player.secondary_position} />
                <PlayerRosterActions initiallyOpen={resolvedSearchParams.photoPlayer === player.id} playerName={player.full_name}>
                  <div className="min-w-0">
                    <p className="mb-2 text-xs font-semibold text-slate-300">Foto del jugador</p>
                    <ActionForm
                      action={uploadPlayerPhotoFormAction}
                      className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                    >
                      <input name="organizationId" type="hidden" value={selectedOrganization.id} />
                      {modality ? <input name="modality" type="hidden" value={modality} /> : null}
                      <input name="playerId" type="hidden" value={player.id} />
                      <PhotoUploadInput compact />
                      <FormSubmitButton className="w-full sm:w-auto" pendingLabel="Subiendo…" variant="secondary">
                        Subir foto
                      </FormSubmitButton>
                    </ActionForm>
                  </div>
                  <div className="min-w-0">
                    <p className="mb-2 text-xs font-semibold text-slate-300">Estado y plantel</p>
                    <div className="flex flex-wrap items-start gap-2">
                      <PlayerStatusForm action={setPlayerInjuryFormAction} organizationId={selectedOrganization.id} playerId={player.id}>
                        <PlayersRosterPendingStatus />
                        {modality ? <input name="modality" type="hidden" value={modality} /> : null}
                        <input name="isInjured" type="hidden" value={player.is_injured ? "false" : "true"} />
                        <FormSubmitButton
                          aria-describedby="player-injury-help"
                          aria-label={`${player.is_injured ? "Marcar recuperado" : "Marcar lesionado"} a ${player.full_name}`}
                          className="px-3 text-xs"
                          pendingLabel="Guardando estado…"
                          variant="ghost"
                        >
                          {player.is_injured ? "Marcar recuperado" : "Marcar lesionado"}
                        </FormSubmitButton>
                      </PlayerStatusForm>
                      {canArchive ? <PlayerArchiveForm modality={modality} organizationId={selectedOrganization.id} player={player} /> : null}
                      <form action={deletePlayerAction} className={canArchive ? "flex w-full flex-wrap items-center gap-2 border-t border-slate-700 pt-3" : undefined}>
                        <input name="organizationId" type="hidden" value={selectedOrganization.id} />
                        {modality ? <input name="modality" type="hidden" value={modality} /> : null}
                        <input name="deletePlayerId" type="hidden" value={player.id} />
                        <ConfirmSubmitButton
                          className="px-3 text-xs"
                          confirmMessage={`¿Querés eliminar a ${player.full_name}? Si tiene historial, quedará fuera del plantel y conservará sus partidos y estadísticas. Si no tiene historial, la ficha se borrará de forma permanente.`}
                          label="Eliminar"
                          variant="danger"
                        />
                        {canArchive ? <p className="min-w-32 flex-1 text-xs text-slate-300">Sin historial, el borrado es permanente.</p> : null}
                      </form>
                    </div>
                  </div>
                </PlayerRosterActions>
              </div>
            ))}

           </div>
          </PlayersRosterGuard>
         </Card>
      ) : null}
    </div>
  );
}
