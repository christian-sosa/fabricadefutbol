import { newPlayerNames } from "@/lib/domain/player-name-list";

export function playerNameKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
}

export type RosterEntry = { full_name: string; active: boolean };

export function previewRosterImport(names: string[], players: RosterEntry[]) {
  const current = players.filter((player) => player.active);
  const retired = new Set(players.filter((player) => !player.active).map((player) => playerNameKey(player.full_name)));
  const newNames = newPlayerNames(names, players.map((player) => playerNameKey(player.full_name)));
  return {
    activeCount: current.length,
    newNames,
    retiredNames: names.filter((name) => retired.has(playerNameKey(name)))
  };
}
