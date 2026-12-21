import { spawnSync } from "node:child_process";
import { open, proposed, rules, told } from "./proposed.mjs";
import { asked } from "./wanted.mjs";

// Starts a check for each open pull request of Tisty that proposes a plugin and has no answer under today's rules.
//   proposals.mjs, with GITHUB_REPOSITORY and a token that may start a workflow
const AT_ONCE = 5;
const TRIES = 3;
const HOUR = 3_600_000;

const today = rules();
const since = new Date(Date.now() - 24 * HOUR).toISOString().replace(/\.\d+Z$/, "Z");
const runs = asked(
  `actions/workflows/proposal.yml/runs?per_page=100&created=${encodeURIComponent(`>=${since}`)}`,
  '.workflow_runs[] | "\\(.status) \\(.created_at) \\(.display_title)"',
).map((line) => /^(\S+) (\S+) (.*)$/.exec(line).slice(1));

// One with no answer is tried again, an hour apart and a few times a day: what failed may be a service that was down.
const waits = (title) => {
  const own = runs.filter(([, , one]) => one === title);
  return (
    own.length >= TRIES || own.some(([status, created]) => status !== "completed" || Date.now() - Date.parse(created) < HOUR)
  );
};

// A refusal rests on what lies outside the pull request, as a commit its author had not pushed yet, so it is looked at again.
const settled = (last) =>
  last?.tisty === today && last.verdict !== "unfinished" && !last.checks.some((one) => one.name === "source" && one.verdict === "failed");

const found = open();
let started = 0;
for (const { number, head, id } of found) {
  if (waits(`${id} ${head} ${today}`)) continue;
  try {
    if (settled(told(proposed(id, head)))) continue;
  } catch (error) {
    console.log(`::warning::pull request ${number}: ${error.message.replaceAll(/\s+/g, " ")}`);
    continue;
  }
  if (started === AT_ONCE) {
    console.log("the rest waits for the next time");
    break;
  }
  const fields = Object.entries({ id, head, tisty: today }).flatMap(([name, said]) => ["-f", `${name}=${said}`]);
  const { status } = spawnSync("gh", ["workflow", "run", "proposal.yml", ...fields], { stdio: "inherit" });
  if (status !== 0) process.exitCode = 1;
  else started += 1;
}
console.log(`${found.length} pull requests propose a plugin, ${started} to check`);
