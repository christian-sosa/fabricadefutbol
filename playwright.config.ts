import { defineConfig, devices } from "@playwright/test";
import { loadEnvFile } from "./tests/helpers/load-env-file";

loadEnvFile(".env.test");

const baseURL = process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3001";
const reportProject = process.env.E2E_REPORT_PROJECT;
if (!process.env.E2E_RUN_TOKEN || (reportProject !== "chromium" && reportProject !== "mobile-chromium")) {
  throw new Error("Usá npm run test:e2e para validar un dispositivo por vez con la reserva compartida.");
}

// El runner inicia un proceso por dispositivo. Ambos proyectos conservan el
// nombre del perfil para que compartan el filtro de CLI y las rutas de capturas.
const profile = {
  name: reportProject,
  workers: 1,
  use: devices[reportProject === "chromium" ? "Desktop Chrome" : "Pixel 7"]
};
// Sólo estos archivos crean su propio grupo con disposableAdmin. Por defecto
// cualquier prueba nueva se ejecuta en serie con el plantel compartido.
const disposableSpecs = /[\\/]e2e[\\/](?:group-venues|new-group-flow|real-history)\.spec\.ts$/;

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  workers: 2,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  outputDir: `test-results/${reportProject}`,
  snapshotPathTemplate: "{testDir}/visual-baselines/{testFilePath}/{projectName}/{arg}{ext}",
  timeout: 60_000,
  expect: {
    timeout: 15_000
  },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: `playwright-report/${reportProject}` }]
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure"
  },
  projects: [
    { ...profile, testIgnore: disposableSpecs },
    { ...profile, testMatch: disposableSpecs }
  ],
  webServer: {
    command: `"${process.execPath}" node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${new URL(baseURL).port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000
  }
});
