import "dotenv/config";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";
import { createApiApp } from "./app.js";
import {
  getMonthlyUsage,
  recordAmiVoiceSeconds,
  recordSakuraRequest,
} from "./usage.js";

const apiApp = createApiApp<Record<string, never>>({
  runtime: "node",
  getKeys: () => ({
    amivoiceKey: process.env["AMIVOICE_KEY"] ?? "",
    sakuraKey: process.env["SAKURA_AI_KEY"] ?? "",
    demoPasscode: process.env["DEMO_PASSCODE"],
  }),
  getMonthlyUsage: async () => getMonthlyUsage(),
  recordTurnUsage: async (_c, { amivoiceSeconds }) => {
    if (amivoiceSeconds > 0) {
      recordAmiVoiceSeconds(amivoiceSeconds);
    }
    return recordSakuraRequest();
  },
});

const app = new Hono();
app.use("/api/*", cors());
app.route("/", apiApp);

// Serve built client if present
const clientDist = path.resolve(process.cwd(), "dist/client");
if (existsSync(clientDist)) {
  app.use("/*", serveStatic({ root: "./dist/client" }));
}

const port = Number(process.env["PORT"] ?? 3001);
const httpFallbackPort = Number(process.env["HTTP_PORT"] ?? 3002);
const hostname = process.env["HOST"] ?? "0.0.0.0";

const certPath = path.resolve(process.cwd(), ".certs/cert.pem");
const keyPath = path.resolve(process.cwd(), ".certs/key.pem");
if (existsSync(certPath) && existsSync(keyPath)) {
  serve({
    fetch: app.fetch,
    createServer: createHttpsServer,
    serverOptions: {
      cert: readFileSync(certPath),
      key: readFileSync(keyPath),
    },
    hostname,
    port,
  });
  console.log(
    `VOICE VERDICT HTTPS server listening on https://${hostname}:${port}`,
  );
  serve({ fetch: app.fetch, hostname, port: httpFallbackPort });
  console.log(
    `VOICE VERDICT HTTP server listening on http://${hostname}:${httpFallbackPort}`,
  );
} else {
  serve({ fetch: app.fetch, hostname, port });
  console.log(
    `VOICE VERDICT HTTP server listening on http://${hostname}:${port}`,
  );
}
