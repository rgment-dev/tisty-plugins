import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { previous, published } from "./before.mjs";
import { lastBy } from "./moderator.mjs";
import { OFFICIALS } from "./officials.mjs";
import { open, owner, proposed, rules, told, unlabelled, warned } from "./proposed.mjs";
import { ran } from "./ran.mjs";
import { holding } from "./report.mjs";
import { stopOf } from "./stops.mjs";
import { asked, elsewhere, standing, withdrawals } from "./wanted.mjs";

const TRIES = 3;
const A_DAY = 10;
const HOUR = 3_600_000;
const [OPENS, CLOSES] = [1, 7];

const { PULL: pull, NOW, GITHUB_OUTPUT } = process.env;
const now = NOW ? new Date(NOW) : new Date();
if (pull && !/^[1-9]\d*$/.test(pull)) throw new Error(`${pull} is not the number of a pull request`);
const done = (said) => {
  console.log(said);
  process.exit(0);
};

const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", hourCycle: "h23" }).format(now));
if (!pull && (hour < OPENS || hour >= CLOSES)) done(`the queue moves from ${OPENS}:00 to ${CLOSES}:00 of Chile`);

const today = rules();
const since = new Date(now - 24 * HOUR).toISOString().replace(/\.\d+Z$/, "Z");
const runs = asked(
  `actions/workflows/proposal.yml/runs?per_page=100&created=${encodeURIComponent(`>=${since}`)}`,
  '.workflow_runs[] | "\\(.status) \\(.created_at) \\(.display_title)"',
).map((line) => /^(\S+) (\S+) (.*)$/.exec(line).slice(1));
if (!pull && runs.some(([status]) => status !== "completed")) done("one is being checked, and the rest waits for it");

const begun = new Map();
for (const [, , title] of runs) {
  const author = title.split(" ")[3];
  begun.set(author, (begun.get(author) ?? 0) + 1);
}
const share = ({ author }) => begun.get(author) ?? 0;

function waits(title) {
  const own = runs.filter(([, , one]) => one === title);
  if (own.some(([status]) => status !== "completed")) return "it is being checked";
  if (pull) return "";
  if (own.length >= TRIES) return `it was tried ${TRIES} times today`;
  return own.some(([, created]) => now - Date.parse(created) < HOUR) ? "it was tried less than an hour ago" : "";
}

const out = published();
const gone = withdrawals();

function isAgainst({ before }, one) {
  if (before === undefined) return true;
  const now = previous(one, out, gone);
  return (before?.version ?? null) === (now?.version ?? null) && (!now?.withdrawn || before.lost);
}

const settled = (last, one) =>
  last?.tisty === today && isAgainst(last, one) && last.verdict !== "unfinished" && !last.checks.some((one) => one.name === "source" && one.verdict === "failed");

const lacksOnlyItsChecks = (last) => {
  if (last?.tisty !== today) return false;
  const left = holding(last.checks).filter((one) => one.verdict !== "passed");
  return left.some((one) => one.name === "tested") && left.every((one) => ["tested", "risks"].includes(one.name));
};

const merged = standing();
const moderators = new Set(JSON.parse(readFileSync(new URL("../moderators.json", import.meta.url), "utf8")).map((one) => String(one.id)));

const waiting = [];

function held(asks) {
  const { number, head, author, account, id } = asks;
  if (!pull && share({ author }) >= A_DAY) return `its author had ${A_DAY} checks today`;
  const why = elsewhere({ account, id }, merged) || waits(`${id} ${head} ${today} ${author} ${number}`);
  if (why) return why;
  const one = { ...proposed({ account, id }, head), proposal: Number(number) };
  const last = told(one);
  if (!pull && settled(last, one)) return "it has its answer";
  if (!pull && last?.unread) return "its answers could not be read, and a moderator has to ask for it by its number";
  const stop = stopOf(one, author);
  const isFirst = !merged.some((one) => one.account === account && one.id === id) || owner(one, "main") !== "same";
  const isTheirs = () => one.accountId === Number(author) || lastBy(one, "main") === Number(author);
  const unasked = isFirst || stop || !isTheirs() ? unlabelled(asks, moderators, stop) : "";
  if (unasked && stop && !stop.told.includes(head)) waiting.push({ id, version: stop.version, whose: stop.whose, pull: Number(number), head });
  if (unasked) return unasked;
  if (pull) return "";
  return lacksOnlyItsChecks(last) && !ran(one).run ? "the checks of its own repository have yet to end well" : "";
}

const found = open(String(OFFICIALS.accountId), pull).sort((one, other) => share(one) - share(other));
if (pull && found.length === 0) throw new Error(`pull request ${pull} is not open, or proposes no plugin`);
for (const asks of found) {
  const { number, head, author, account, id } = asks;
  try {
    const why = held(asks);
    if (why) {
      console.log(`${number} ${id}: ${why}`);
      if (pull) process.exitCode = 1;
      continue;
    }
  } catch (error) {
    warned(number, error);
    continue;
  }
  const fields = Object.entries({ account, id, head, tisty: today, author, pull: number }).flatMap(([name, said]) => ["-f", `${name}=${said}`]);
  const { status } = spawnSync("gh", ["workflow", "run", "proposal.yml", ...fields], { stdio: "inherit" });
  if (status !== 0) process.exitCode = 1;
  else console.log(`started ${number} ${id}`);
  break;
}
if (waiting.length > 0) appendFileSync(GITHUB_OUTPUT, `waiting=${JSON.stringify(waiting)}\n`);
console.log(`${found.length} pull requests propose a plugin`);
