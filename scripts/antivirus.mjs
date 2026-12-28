import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as later } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const API = "https://www.virustotal.com/api/v3";
const ENOUGH = 30;
const EVERY = 60_000;
const TIMES = 25;
const AGAIN = new Set([409, 429]);
const FRESH = 24 * 60 * 60_000;

export function verdict(stats) {
  const of = (...names) => names.reduce((sum, name) => sum + (stats?.[name] ?? 0), 0);
  const [bad, ran] = [of("malicious", "suspicious"), of("malicious", "suspicious", "undetected", "harmless")];
  if (bad > 0) return { verdict: "failed", said: `${bad} of ${ran} engines stop it` };
  if (ran < ENOUGH) return { verdict: "unfinished", said: `only ${ran} engines read it` };
  return { verdict: "passed", said: `none of ${ran} engines says a thing against it` };
}

export async function scanned(bytes, key, { ask = fetch, wait = later, now = Date.now } = {}) {
  if (!key) return { verdict: "unfinished", said: "there is no VirusTotal account yet" };
  const once = (path, how) => ask(`${API}/${path}`, { ...how, headers: { "x-apikey": key } }).catch(() => null);
  const asked = async (path, how, already = async () => null) => {
    for (let left = TIMES; ; left -= 1) {
      const answer = await once(path, how);
      if (answer?.ok) return (await answer.json()).data;
      const found = answer?.status === 409 ? await already() : null;
      if (found) return found;
      const again = answer === null || AGAIN.has(answer.status) || answer.status >= 500;
      if (!again || left <= 1) throw new Error(`VirusTotal answered ${answer?.status ?? "nothing"}`);
      await wait(EVERY);
    }
  };
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  let before = null;
  const already = async () => {
    const answer = await once(`files/${sha256}`);
    const said = answer?.ok ? await answer.json().catch(() => null) : null;
    const { sha256: whose, last_analysis_date: day, last_analysis_stats: stats } = said?.data?.attributes ?? {};
    const isOurs = whose === sha256 && Math.abs(now() - day * 1000) < FRESH && verdict(stats).verdict !== "unfinished";
    const read = isOurs ? JSON.stringify([day, stats]) : null;
    const isSettled = read !== null && read === before;
    before = read;
    return isSettled ? { stats } : null;
  };
  try {
    const body = new FormData();
    body.append("file", new Blob([bytes]), "package.zip");
    const { id, stats } = await asked("files", { method: "POST", body }, already);
    if (stats) return verdict(stats);
    for (let left = TIMES; left > 0; left -= 1) {
      await wait(EVERY);
      const { attributes } = await asked(`analyses/${encodeURIComponent(id)}`);
      if (attributes.status === "completed") return verdict(attributes.stats);
    }
    return { verdict: "unfinished", said: "VirusTotal did not finish in time" };
  } catch (error) {
    return { verdict: "unfinished", said: error.message };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const one = await scanned(readFileSync(process.argv[2]), process.env.VIRUSTOTAL_KEY);
  console.log(`${one.verdict}: ${one.said}`);
  appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${one.verdict}\nsaid=${one.said}\n`);
  const stops = one.verdict === "failed" || (one.verdict !== "passed" && process.argv.includes("--required"));
  process.exitCode = stops ? 1 : 0;
}
