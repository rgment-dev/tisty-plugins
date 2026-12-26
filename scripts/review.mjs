import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scanned } from "./antivirus.mjs";
import { brought } from "./before.mjs";
import { plain } from "./open.mjs";
import { file } from "./proposed.mjs";
import { asked, isWithdrawn, ofTag, tagOf, withdrawals } from "./wanted.mjs";

const INDEX = /^directory-(\d+)$/;
const BUDGET_MS = 270 * 60_000;
const SCANNER_MS = 5 * 60_000;

export function lastIndex(tags) {
  const all = tags.filter((tag) => INDEX.test(tag)).sort((one, other) => Number(INDEX.exec(one)[1]) - Number(INDEX.exec(other)[1]));
  return all.at(-1) ?? null;
}

function sane(one) {
  const back = ofTag(tagOf(one));
  if (back?.id !== one.id || back.version !== one.version) throw new Error("the index names what is no id and version");
  return one;
}

export const listed = ({ entries }) => entries.flatMap(({ id, versions }) => versions.map(({ version, sha256 }) => sane({ id, version, sha256 })));

export const offered = (directory, withdrawn) => listed(directory).filter((one) => !isWithdrawn(one, withdrawn));

export const unshown = (claimed, held) => claimed.filter((one) => !held.some((other) => other.id === one.id && other.version === one.version));

const named = ({ id, version }) => `${id} ${version}`;
const zipOf = ({ id, version }) => `${id}-${version}.zip`;

export async function reviewed(all, { packed, locked, scan, vulnerable, now = Date.now, say = () => {} }) {
  const until = now() + BUDGET_MS;
  const wrong = [];
  for (const one of all) {
    const found = (what) => {
      wrong.push(`${named(one)}: ${what}`);
      say(`x  ${named(one)}: ${what}`);
    };
    const before = wrong.length;
    if (now() > until) {
      found("not read: there was no time left");
      continue;
    }
    try {
      const bytes = packed(one);
      if (createHash("sha256").update(bytes).digest("hex") !== one.sha256) throw new Error("the package is not the one the index names");
      const { verdict, said } = await scan(bytes);
      if (verdict === "failed") found(`the antivirus stops it: ${said}`);
      else if (verdict !== "passed") found(`not read by the antivirus: ${said}`);
    } catch (error) {
      found(`not read by the antivirus: ${error.message}`);
    }
    try {
      const came = vulnerable(locked(one));
      if (came === "found") found("its lockfile has known vulnerabilities");
      else if (came !== "none") found("not read for known vulnerabilities");
    } catch (error) {
      found(`not read for known vulnerabilities: ${error.message}`);
    }
    if (wrong.length === before) say(`ok ${named(one)}`);
  }
  return wrong;
}

function downloaded(one, folder) {
  const said = spawnSync("gh", ["release", "download", tagOf(one), "--dir", folder, "--pattern", zipOf(one), "--pattern", `${zipOf(one)}.seal.json`], { encoding: "utf8" });
  if (said.status !== 0) throw new Error(said.stderr.trim());
}

function lockfile(one) {
  const { before, repository, commit, why } = brought({ ...one, withdrawn: false });
  if (before !== "before") throw new Error(why);
  const said = file(repository, "package-lock.json", commit);
  if (said === null) throw new Error("its commit has no package-lock.json");
  return said;
}

const claimed = (folder) => JSON.parse(JSON.parse(readFileSync(join(folder, "directory.json"), "utf8")).directory.body).said;

function fetched(folder) {
  const tags = asked("releases?per_page=100", ".[] | select(.draft | not) | .tag_name");
  const last = lastIndex(tags);
  if (!last) return false;
  const packages = join(folder, "packages");
  mkdirSync(join(folder, "locks"), { recursive: true });
  mkdirSync(packages, { recursive: true });
  const said = spawnSync("gh", ["release", "download", last, "--dir", folder, "--pattern", "directory.json"], { encoding: "utf8" });
  if (said.status !== 0) throw new Error(said.stderr.trim());
  const withdrawn = withdrawals();
  for (const one of listed(claimed(folder))) {
    try {
      downloaded(one, packages);
      if (!isWithdrawn(one, withdrawn)) writeFileSync(join(folder, "locks", `${named(one)}.json`), lockfile(one));
    } catch (error) {
      console.log(`::warning::${plain(`${named(one)}: ${error.message}`)}`);
    }
  }
  return true;
}

function scanner(lock) {
  const env = { ...process.env };
  delete env.VIRUSTOTAL_KEY;
  delete env.GH_TOKEN;
  const script = fileURLToPath(new URL("vulnerabilities.sh", import.meta.url));
  const said = spawnSync("bash", [script, lock], { env, encoding: "utf8", timeout: SCANNER_MS, maxBuffer: 16 << 20 });
  for (const line of `${said.stdout}${said.stderr}`.split("\n").filter(Boolean).slice(0, 100)) console.log(`  | ${plain(line)}`);
  if (said.status === 0) return "none";
  return said.status === 1 ? "found" : "unread";
}

async function read(folder) {
  const withdrawn = withdrawals();
  const all = offered(JSON.parse(readFileSync(join(folder, "offered.json"), "utf8")), withdrawn);
  const hidden = unshown(offered(claimed(folder), withdrawn), all).map((one) => `${named(one)}: not read: the pinned Tisty does not show it`);
  for (const line of hidden) console.log(plain(`x  ${line}`));
  const wrong = await reviewed(all, {
    packed: (one) => readFileSync(join(folder, "packages", zipOf(one))),
    locked: (one) => {
      const at = join(folder, "locks", `${named(one)}.json`);
      readFileSync(at);
      return at;
    },
    scan: (bytes) => scanned(bytes, process.env.VIRUSTOTAL_KEY),
    vulnerable: scanner,
    say: (line) => console.log(plain(line)),
  });
  return [...hidden, ...wrong];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, folder] = process.argv.slice(2);
  if (mode === "fetch") {
    const found = fetched(folder);
    if (!found) console.log("ok nothing is offered yet, so there is nothing to read");
    appendFileSync(process.env.GITHUB_OUTPUT, `offered=${found}\n`);
  } else if (mode === "read") {
    const wrong = await read(folder);
    const said = wrong.length === 0 ? ["ok every version offered was read, and nothing speaks against it"] : wrong;
    console.log(wrong.length === 0 ? said[0] : `x  ${wrong.length} to look at`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`text\n${said.map(plain).join("\n").replaceAll("```", "")}\n\`\`\`\n`);
    process.exitCode = wrong.length === 0 ? 0 : 1;
  } else {
    throw new Error("review.mjs fetch <folder>, or read <folder>");
  }
}
