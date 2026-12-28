export const MAX_PLAYER_LIST_SIZE = 60;

export function analyzePlayerNameList(input: string) {
  if (input.length > 6000) throw new Error("La lista es demasiado larga. Pegá hasta 6000 caracteres.");
  const names: string[] = [];
  const seen = new Set<string>();
  let repeated = 0;
  for (const [index, line] of input.split(/\r?\n/).entries()) {
    const name = line.trim().replace(/^\d+[.)-]\s*/, "").replace(/\s+/g, " ");
    if (!name) continue;
    if (names.length + repeated >= MAX_PLAYER_LIST_SIZE) {
      throw new Error(`Podés pegar hasta ${MAX_PLAYER_LIST_SIZE} nombres por vez. Dividí la lista en dos tandas.`);
    }
    if (name.length < 3 || name.length > 80) {
      throw new Error(`Revisá la línea ${index + 1}. Usá un nombre o apodo de 3 a 80 caracteres.`);
    }
    const key = name.toLocaleLowerCase("es");
    if (seen.has(key)) {
      repeated++;
      continue;
    }
    seen.add(key);
    names.push(name);
  }
  if (!names.length) throw new Error("Pegá al menos un nombre, uno por línea.");
  return { names, repeated };
}

export function parsePlayerNameList(input: string): string[] {
  return analyzePlayerNameList(input).names;
}

export function newPlayerNames(names: string[], existingNames: string[]) {
  const existing = new Set(existingNames.map((name) => name.trim().toLocaleLowerCase("es")));
  return names.filter((name) => !existing.has(name.toLocaleLowerCase("es")));
}
