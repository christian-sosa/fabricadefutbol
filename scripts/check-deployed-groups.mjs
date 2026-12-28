import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

// Never follow a URL supplied by a deployment event. Only read the live groups page.
export async function checkPublicGroups(revision, fetcher = fetch) {
  if (!/^[a-f0-9]{40}$/.test(revision ?? "")) throw new Error("Falta la revisión del despliegue.");
  const response = await fetcher("https://fabricadefutbol.com.ar/groups", {
    method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000)
  });
  if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get("content-type") ?? "")) {
    throw new Error(`Grupos no devolvió HTML válido (HTTP ${response.status}).`);
  }
  const html = await response.text();
  if (!html.includes(`data-groups-revision="${revision}"`)) {
    throw new Error("Grupos no muestra la revisión esperada. Revisá el dominio y el entorno de producción.");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  // A domain switch can lag behind the provider's success event.
  for (const delay of [0, 5000, 15000]) {
    if (delay) await wait(delay);
    try {
      await checkPublicGroups(process.env.EXPECTED_REVISION);
      console.log("Grupos responde con la revisión publicada.");
      process.exitCode = 0;
      break;
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
