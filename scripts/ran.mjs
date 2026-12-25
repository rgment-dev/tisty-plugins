import { appendFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { asked } from "./wanted.mjs";

const CHECK = ".github/workflows/check.yml";
const ON_THE_COMMIT = new Set(["push", "workflow_dispatch"]);
const FINE = new Set(["success", "skipped", "neutral"]);
const TIMES = 15;
const A_MINUTE = 60_000;

const RUN = "{id, path, event, name, status, conclusion, commit: .head_sha, repositoryId: .repository.id}";
const STATUS = '{name: .context, status: (if .state == "pending" then "pending" else "completed" end), conclusion: .state}';
const plain = (name) => String(name).replaceAll(/[^\p{L}\p{N} ._/()-]+/gu, " ").trim().slice(0, 60) || "one with no name";
const named = (all) => [...new Set(all.map((one) => plain(one.name)))].slice(0, 5).join(", ");

export function judged({ runs, others }, { repository, repositoryId, commit }) {
  const own = runs
    .filter((one) => one.path.split("@")[0] === CHECK && ON_THE_COMMIT.has(one.event))
    .filter((one) => one.commit === commit && String(one.repositoryId) === String(repositoryId))
    .sort((one, other) => other.id - one.id)[0];
  if (!own) return { why: `${CHECK} never ran on that commit: push it to main in its repository, and let it end` };
  const all = [...runs, ...others];
  const wrong = all.filter((one) => one.status === "completed" && !FINE.has(one.conclusion));
  if (wrong.length > 0) return { why: `on that commit these did not end well, so run them again: ${named(wrong)}` };
  const going = all.filter((one) => one.status !== "completed");
  if (going.length > 0) return { why: `on that commit these are still running: ${named(going)}`, waits: true };
  if (own.conclusion !== "success") return { why: `${CHECK} was skipped on that commit: run it again` };
  return { run: `https://github.com/${repository}/actions/runs/${own.id}` };
}

export function ran(one) {
  const each = (path, pick) => asked(path, `${pick} | tojson`, one.repository).map((line) => JSON.parse(line));
  try {
    const runs = each(`actions/runs?head_sha=${one.commit}&per_page=100`, `.workflow_runs[] | ${RUN}`);
    const checks = each(`commits/${one.commit}/check-runs?filter=latest&per_page=100`, ".check_runs[] | {name, status, conclusion}");
    const statuses = each(`commits/${one.commit}/status?per_page=100`, `.statuses[] | ${STATUS}`);
    return judged({ runs, others: [...checks, ...statuses] }, one);
  } catch (error) {
    console.error(error.message);
    return { why: "GitHub did not say what ran on that commit", waits: true };
  }
}

export async function awaited(ask, wait = () => pause(A_MINUTE)) {
  for (let left = TIMES; ; left -= 1) {
    const said = ask();
    if (!said.waits || left <= 1) return said;
    console.log(said.why);
    await wait();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { REPOSITORY: repository, REPOSITORY_ID: repositoryId, COMMIT: commit, GITHUB_OUTPUT } = process.env;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^[1-9]\d*$/.test(repositoryId) || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error("name a repository, its number and a commit");
  }
  const { run, why } = await awaited(() => ran({ repository, repositoryId, commit }));
  console.log(run ? `ok ${run}` : `x  ${why}`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `verdict=${run ? "passed" : "unfinished"}\nsaid=${run ?? why}\n`);
  process.exitCode = run ? 0 : 1;
}
