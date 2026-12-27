import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as later } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { scanned } from "./antivirus.mjs";
import { brought } from "./before.mjs";
import { plain } from "./open.mjs";
import { compared, file } from "./proposed.mjs";
import { asked, isWithdrawn, ofTag, tagOf, withdrawals } from "./wanted.mjs";

const INDEX = /^directory-(\d+)$/;
const BUDGET_MS = 270 * 60_000;
const PATIENCE_MS = 20 * 60_000;
const SCANNER_MS = 5 * 60_000;
const MOST_LINES = 100;
const GONE_QUIET = "it had stopped answering";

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

export function newestFirst(all) {
  const turns = new Map();
  const turnOf = ({ id }) => {
    const turn = turns.get(id) ?? 0;
    turns.set(id, turn + 1);
    return turn;
  };
  return [...all]
    .sort((one, other) => compared(other.version, one.version))
    .map((one) => ({ one, turn: turnOf(one) }))
    .sort((a, b) => a.turn - b.turn)
    .map(({ one }) => one);
}

export async function patient(bytes, key, { ask = fetch, wait = later, now = Date.now } = {}) {
  const until = now() + PATIENCE_MS;
  let silent = false;
  const waiting = async (ms) => {
    if (now() > until) {
      silent = true;
      throw new Error("VirusTotal took too long");
    }
    await wait(ms);
  };
  return { ...(await scanned(bytes, key, { ask, wait: waiting })), silent };
}

export async function reviewed(all, { packed, locked, scan, vulnerable, now = Date.now }) {
  const until = now() + BUDGET_MS;
  const told = all.map(({ id, version }) => ({ id, version, found: [], unread: [] }));
  const each = async (kind, read) => {
    let isSilent = false;
    for (const [at, one] of all.entries()) {
      const why = (isSilent && GONE_QUIET) || (now() > until && "there was no time left");
      const came = why ? { unread: why } : await read(one).catch((error) => ({ unread: error.message }));
      if (came.found) told[at].found.push({ kind, ...came.found });
      if (came.unread) told[at].unread.push({ kind, why: came.unread });
      isSilent ||= came.silent === true;
    }
  };
  await each("vulnerabilities", async (one) => vulnerable(locked(one)));
  await each("antivirus", async (one) => {
    const bytes = packed(one);
    if (createHash("sha256").update(bytes).digest("hex") !== one.sha256) throw new Error("the package is not the one the index names");
    const { verdict, said, silent } = await scan(bytes);
    if (verdict === "failed") return { found: { said, lines: [] } };
    return verdict === "passed" ? {} : { unread: said, silent };
  });
  return told;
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
  const missing = {};
  for (const one of listed(claimed(folder))) {
    try {
      downloaded(one, packages);
      if (!isWithdrawn(one, withdrawn)) writeFileSync(join(folder, "locks", `${named(one)}.json`), lockfile(one));
    } catch (error) {
      missing[named(one)] = error.message;
    }
  }
  writeFileSync(join(folder, "missing.json"), JSON.stringify(missing));
  return true;
}

function scanner(lock) {
  const env = { ...process.env };
  delete env.VIRUSTOTAL_KEY;
  delete env.GH_TOKEN;
  const script = fileURLToPath(new URL("vulnerabilities.sh", import.meta.url));
  const said = spawnSync("bash", [script, lock], { env, encoding: "utf8", timeout: SCANNER_MS, maxBuffer: 16 << 20 });
  const lines = (text) => (text ?? "").split("\n").filter(Boolean).slice(0, MOST_LINES).map(plain);
  if (said.status === 0) return {};
  if (said.status === 1) return { found: { said: "its lockfile has known vulnerabilities", lines: lines(said.stdout) } };
  const isSilent = said.error?.code === "ETIMEDOUT";
  return { unread: isSilent ? "the scanner took too long" : lines(said.stderr).at(-1) ?? "the scanner did not end well", silent: isSilent };
}

const jsonAt = (path) => JSON.parse(readFileSync(path, "utf8"));

async function read(folder) {
  const refused = join(folder, "refused.txt");
  const missing = jsonAt(join(folder, "missing.json"));
  if (existsSync(refused)) {
    const why = `nothing was read, since the index does not hold: ${plain(readFileSync(refused, "utf8"))}`;
    return { versions: [], unread: [why, ...Object.entries(missing).map(([one, said]) => `${one}: ${plain(said)}`)] };
  }
  const withdrawn = withdrawals();
  const all = newestFirst(offered(jsonAt(join(folder, "offered.json")), withdrawn));
  const unread = unshown(offered(claimed(folder), withdrawn), all).map((one) => `${named(one)}: the pinned Tisty does not show it`);
  const versions = await reviewed(all, {
    packed: (one) => readFileSync(join(folder, "packages", zipOf(one))),
    locked: (one) => {
      const at = join(folder, "locks", `${named(one)}.json`);
      if (!existsSync(at)) throw new Error(missing[named(one)] ?? "its lockfile was not brought");
      return at;
    },
    scan: (bytes) => patient(bytes, process.env.VIRUSTOTAL_KEY),
    vulnerable: scanner,
  });
  return { versions, unread };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, folder] = process.argv.slice(2);
  if (mode === "fetch") {
    const found = fetched(folder);
    if (!found) console.log("ok nothing is offered yet, so there is nothing to read");
    appendFileSync(process.env.GITHUB_OUTPUT, `offered=${found}\n`);
  } else if (mode === "read") {
    const told = await read(folder);
    writeFileSync(join(folder, "told.json"), JSON.stringify(told));
    const isClean = told.unread.length === 0 && told.versions.every(({ found, unread }) => found.length + unread.length === 0);
    appendFileSync(process.env.GITHUB_OUTPUT, `clean=${isClean}\n`);
    console.log("ok the review ended");
  } else {
    throw new Error("review.mjs fetch <folder>, or read <folder>");
  }
}
