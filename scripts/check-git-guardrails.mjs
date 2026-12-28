import { execFileSync } from "node:child_process";

// NUL separators keep Git from quoting paths with accents or control characters.
const trackedFiles = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0").filter(Boolean);

const envTemplates = new Set([".env.example", ".env.test.example"]);
const privateFile = /\.(?:md|sql|dump|backup|bak|db|sqlite3?)$/;
const dataExport = /\.(?:csv|tsv|json|jsonl|ndjson|parquet|xlsx?)$/;
const compression = /(?:\.(?:gz|bz2|xz|zst|zip|tar|tgz|lz4))+$/;
const backupName = /(?:^|[\/._-])(?:backups?|dumps?)(?:[._-][^/]*)?$/;
const backupDirectory = /(?:^|\/)(?:backups?|dumps?)\//;
const forbiddenPrefixes = [
  "docs/",
  "ops/",
  "supabase/",
  "output/",
  "outputs/",
  "brand-assets/",
  "player-photo-import/",
  "tmp/",
  "public/players/"
];

const offenders = trackedFiles.filter((file) => {
  if (envTemplates.has(file)) return false;
  const name = file.normalize("NFKC").replace(/\p{Cf}/gu, "").replaceAll("\\", "/").trim().toLowerCase();
  const uncompressed = name.replace(compression, "");
  return /(?:^|\/)\.env/.test(name)
    || privateFile.test(uncompressed)
    || ((uncompressed !== name || dataExport.test(name)) && backupName.test(uncompressed))
    || backupDirectory.test(name)
    || forbiddenPrefixes.some((prefix) => name.startsWith(prefix));
});

if (offenders.length > 0) {
  console.error("Git detectó archivos privados o excluidos en el índice.");
  for (const offender of offenders) {
    console.error(`- ${JSON.stringify(offender).slice(1, -1)}`);
  }
  console.error("");
  console.error("Evitá versionar archivos .md, SQL, entornos privados, copias de datos y carpetas reservadas.");
  console.error("Usá git rm --cached -- <archivo> para quitar cada archivo del índice sin borrar la copia local.");
  process.exit(1);
}

console.log("Guardrails de Git OK.");
