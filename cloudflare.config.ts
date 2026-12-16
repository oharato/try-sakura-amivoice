import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "voice-verdict",
    entrypoint: "./src/worker.ts",
    compatibilityDate: "2026-12-08",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        invocationLogs: true,
        persist: true,
      },
    },
    env: {
      AMIVOICE_KEY: bindings.secret(),
      SAKURA_AI_KEY: bindings.secret(),
      USAGE_KV: bindings.kv(),
    },
  },
});
