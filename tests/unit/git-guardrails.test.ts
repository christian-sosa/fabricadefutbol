import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const guard = path.resolve("scripts/check-git-guardrails.mjs");

// Give Git a disposable index and object database, even when run from a Git hook.
function checkTrackedFiles(files: string[]) {
  const cwd = mkdtempSync(path.join(tmpdir(), "fdf-guardrails-"));
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^GIT_/i.test(key)) delete env[key];
  }
  env.GIT_INDEX_FILE = path.join(cwd, ".git", "index");
  const options = { cwd, env, encoding: "utf8" as const };
  try {
    execFileSync("git", ["init", "--quiet"], options);
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { ...options, input: "fixture" }).trim();
    execFileSync("git", ["update-index", "-z", "--index-info"], {
      ...options, input: files.map((file) => `100644 ${blob}\t${file}\0`).join("")
    });
    return spawnSync(process.execPath, [guard], options);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe("guardrails del índice de Git", () => {
  it("acepta las dos plantillas de raíz y archivos de código con nombres parecidos", () => {
    const result = checkTrackedFiles([
      ".env.example", ".env.test.example", "src/lib/env.ts", "scripts/check-e2e-env.mjs",
      "src/documentación.ts", "public/players-list.svg", "tests/unit/sql-artifact.test.ts",
      "scripts/backup-db.ts", "scripts/dump.mjs", "src/dumpster.json", "config/sql-artifact-manifest.json"
    ]);
    expect(result.status, result.stderr).toBe(0);
  });

  it("rechaza entornos privados, copias de datos y rutas reservadas aun cuando Git entrecomilla el Unicode", () => {
    const forbidden = [
      ".env", ".env.development.local", ".ENV.PROD", "sub/.env.test.example", "sub/.env.example",
      ".env-prod", "sub/.env_backup", ".envrc",
      "base.DUMP", "datos.sql.gz", "datos.sql.backup", "base.BAK", "datos.db", "datos.sqlite", "datos.sqlite3",
      "dumps/archivo.csv", "Backups/archivo.zip", "prod-backup.zip", "dump-2026.tar.gz", "schema.SQL", "Guía.md",
      "dump-2026.csv", "sub/backup.json", "jugadores_DUMP.ndjson", "backup.xlsx",
      "docs/notas.txt", "ops/run.sh", "supabase/área de prueba.txt", "OUTPUT/vista.png", "outputs/demo.txt",
      "Brand-Assets/logo.png", "player-photo-import/nombre.csv", "ｔｍｐ/archivo.txt", "public/Players/foto.webp",
      "su\u200bpabase/archivo.txt"
    ];
    const result = checkTrackedFiles([...forbidden, ".env.example", ".env.test.example"]);
    expect(result.status, result.stderr).toBe(1);
    const listed = result.stderr.split(/\r?\n/).filter((line) => line.startsWith("- "));
    expect(listed.sort()).toEqual(forbidden.map((file) => `- ${file}`).sort());
  });
});
