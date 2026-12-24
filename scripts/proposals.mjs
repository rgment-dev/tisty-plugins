import { spawnSync } from "node:child_process";
import { OFFICIALS } from "./officials.mjs";
import { open, proposed, rules, told, warned } from "./proposed.mjs";
import { ran } from "./ran.mjs";
import { holding } from "./report.mjs";
import { proved, testers } from "./tested.mjs";
import { asked, elsewhere, standing } from "./wanted.mjs";

const AT_ONCE = 5;
const TRIES = 3;
const A_DAY = 10;
const HOUR = 3_600_000;

const trusted = String(OFFICIALS.accountId);
const today = rules();
const since = new Date(Date.now() - 24 * HOUR).toISOString().replace(/\.\d+Z$/, "Z");
const runs = asked(
  `actions/workflows/proposal.yml/runs?per_page=100&created=${encodeURIComponent(`>=${since}`)}`,
  '.workflow_runs[] | "\\(.status) \\(.created_at) \\(.display_title)"',
).map((line) => /^(\S+) (\S+) (.*)$/.exec(line).slice(1));

const waits = (title) => {
  const own = runs.filter(([, , one]) => one === title || one.startsWith(`${title} `));
  return (
    own.length >= TRIES || own.some(([status, created]) => status !== "completed" || Date.now() - Date.parse(created) < HOUR)
  );
};

const settled = (last) =>
  last?.tisty === today && last.verdict !== "unfinished" && !last.checks.some((one) => one.name === "source" && one.verdict === "failed");

const begun = new Map();
for (const [, , title] of runs) {
  const author = title.split(" ")[3];
  begun.set(author, (begun.get(author) ?? 0) + 1);
}
const served = new Set();
const enough = (author) => author !== trusted && (served.has(author) || (begun.get(author) ?? 0) >= A_DAY);

const lacksOnlyItsProof = (last) => {
  if (last?.tisty !== today) return false;
  const left = holding(last.checks).filter((one) => one.verdict !== "passed");
  return left.length === 1 && left[0].name === "tested";
};

const merged = standing();
const found = open(trusted);
let started = 0;
for (const { number, head, author, account, id } of found) {
  if (enough(author) || elsewhere({ account, id }, merged) || waits(`${id} ${head} ${today}`)) continue;
  try {
    const one = proposed({ account, id }, head);
    const last = told(one);
    if (settled(last) || (lacksOnlyItsProof(last) && !proved(one, testers()).proof)) continue;
  } catch (error) {
    warned(number, error);
    continue;
  }
  if (started === AT_ONCE) {
    console.log("the rest waits for the next time");
    break;
  }
  const fields = Object.entries({ account, id, head, tisty: today, author }).flatMap(([name, said]) => ["-f", `${name}=${said}`]);
  const { status } = spawnSync("gh", ["workflow", "run", "proposal.yml", ...fields], { stdio: "inherit" });
  if (status !== 0) process.exitCode = 1;
  else {
    started += 1;
    served.add(author);
  }
}
console.log(`${found.length} pull requests propose a plugin, ${started} to check`);
