import { createApiApp } from "./server/app.js";
import {
  checkRateLimits,
  getWorkerMonthlyUsage,
  recordTurnUsage,
  type KvLike,
} from "./server/rate-limit.js";

export type WorkerEnv = {
  AMIVOICE_KEY?: string;
  SAKURA_AI_KEY?: string;
  DEMO_PASSCODE?: string;
  USAGE_KV?: KvLike;
};

const app = createApiApp<WorkerEnv>({
  runtime: "cloudflare-workers",
  enforceSameOrigin: true,
  includeLimitsInHealth: true,
  getKeys: (c) => ({
    amivoiceKey: c.env.AMIVOICE_KEY ?? "",
    sakuraKey: c.env.SAKURA_AI_KEY ?? "",
    demoPasscode: c.env.DEMO_PASSCODE,
  }),
  getMonthlyUsage: (c) => getWorkerMonthlyUsage(c.env.USAGE_KV),
  checkRateLimit: (c, { ip, hasAudio }) =>
    checkRateLimits({
      kv: c.env.USAGE_KV,
      ip,
      hasAudio,
    }),
  recordTurnUsage: (c, { ip, amivoiceSeconds }) =>
    recordTurnUsage({
      kv: c.env.USAGE_KV,
      ip,
      amivoiceSeconds,
    }),
});

export default app;
