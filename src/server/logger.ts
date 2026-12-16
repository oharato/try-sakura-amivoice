export function logEvent(event: string, data: Record<string, unknown> = {}): void {
  const entry = {
    ts: new Date().toISOString(),
    event,
    ...data,
  };
  const line = JSON.stringify(entry);
  console.log(line);
  // Write JSONL only in Node.js local environment (skip on Cloudflare Workers)
  if (typeof process !== "undefined" && process.versions?.node && typeof process.cwd === "function") {
    const fsSpec = "node:" + "fs";
    const pathSpec = "node:" + "path";
    void import(/* @vite-ignore */ fsSpec)
      .then((fs) =>
        import(/* @vite-ignore */ pathSpec).then((path) => {
          const now = new Date();
          const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
          const dir = path.resolve(process.cwd(), "logs");
          fs.mkdirSync(dir, { recursive: true });
          fs.appendFileSync(
            path.join(dir, `voice-verdict-${stamp}.jsonl`),
            `${line}\n`,
            "utf8",
          );
        }),
      )
      .catch(() => {
        // ignore on edge runtimes
      });
  }
}
