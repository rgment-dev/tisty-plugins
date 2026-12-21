import { appendFileSync, readFileSync } from "node:fs";
import { setTimeout as later } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Has VirusTotal's engines read the package. Whatever keeps them from it is told as unfinished, never as clean.
//   antivirus.mjs <package.zip> [--required], with VIRUSTOTAL_KEY
const API = "https://www.virustotal.com/api/v3";
// It runs some seventy, and an answer from a handful says too little.
const ENOUGH = 30;
// The free key answers four times a minute, for every run at once.
const EVERY = 60_000;
const TIMES = 25;

/** What a finished analysis comes to. One engine that says so is enough to stop. */
export function verdict(stats) {
  const of = (...names) => names.reduce((sum, name) => sum + (stats?.[name] ?? 0), 0);
  const [bad, ran] = [of("malicious", "suspicious"), of("malicious", "suspicious", "undetected", "harmless")];
  if (bad > 0) return { verdict: "failed", said: `${bad} of ${ran} engines stop it` };
  if (ran < ENOUGH) return { verdict: "unfinished", said: `only ${ran} engines read it` };
  return { verdict: "passed", said: `none of ${ran} engines says a thing against it` };
}

/** Sends the package and waits for its analysis. */
export async function scanned(bytes, key, { ask = fetch, wait = later } = {}) {
  if (!key) return { verdict: "unfinished", said: "there is no VirusTotal account yet" };
  const asked = async (path, how) => {
    for (let left = TIMES; ; left -= 1) {
      const answer = await ask(`${API}/${path}`, { ...how, headers: { "x-apikey": key } }).catch(() => null);
      if (answer?.ok) return (await answer.json()).data;
      const again = answer === null || answer.status === 429 || answer.status >= 500;
      if (!again || left <= 1) throw new Error(`VirusTotal answered ${answer?.status ?? "nothing"}`);
      await wait(EVERY);
    }
  };
  try {
    const body = new FormData();
    body.append("file", new Blob([bytes]), "package.zip");
    const { id } = await asked("files", { method: "POST", body });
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
