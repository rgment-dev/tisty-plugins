import { spawnSync } from "node:child_process";
import { open, proposed, rules, told } from "./proposed.mjs";
import { holding } from "./report.mjs";
import { proved, testers } from "./tested.mjs";
import { asked, elsewhere, standing } from "./wanted.mjs";

const AT_ONCE = 5;
const TRIES = 3;
const HOUR = 3_600_000;

const today = rules();
const since = new Date(Date.now() - 24 * HOUR).toISOString().replace(/\.\d+Z$/, "Z");
const runs = asked(
  `actions/workflows/proposal.yml/runs?per_page=100&created=${encodeURIComponent(`>=${since}`)}`,
  '.workflow_runs[] | "\\(.status) \\(.created_at) \\(.display_title)"',
).map((line) => /^(\S+) (\S+) (.*)$/.exec(line).slice(1));

const waits = (title) => {
  const own = runs.filter(([, , one]) => one === title);
  return (
    own.length >= TRIES || own.some(([status, created]) => status !== "completed" || Date.now() - Date.parse(created) < HOUR)
  );
};

const settled = (last) =>
  last?.tisty === today && last.verdict !== "unfinished" && !last.checks.some((one) => one.name === "source" && one.verdict === "failed");

const lacksOnlyItsProof = (last) => {
  if (last?.tisty !== today) return false;
  const left = holding(last.checks).filter((one) => one.verdict !== "passed");
  return left.length === 1 && left[0].name === "tested";
};

const merged = standing();
const found = open();
let started = 0;
for (const { number, head, account, id } of found) {
  if (elsewhere({ account, id }, merged) || waits(`${id} ${head} ${today}`)) continue;
  try {
    const one = proposed({ account, id }, head);
    const last = told(one);
    if (settled(last) || (lacksOnlyItsProof(last) && !proved(one, testers()).proof)) continue;
  } catch (error) {
    console.log(`::warning::pull request ${number}: ${error.message.replaceAll(/\s+/g, " ")}`);
    continue;
  }
  if (started === AT_ONCE) {
    console.log("the rest waits for the next time");
    break;
  }
  const fields = Object.entries({ account, id, head, tisty: today }).flatMap(([name, said]) => ["-f", `${name}=${said}`]);
  const { status } = spawnSync("gh", ["workflow", "run", "proposal.yml", ...fields], { stdio: "inherit" });
  if (status !== 0) process.exitCode = 1;
  else started += 1;
}
console.log(`${found.length} pull requests propose a plugin, ${started} to check`);
