import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { openedAll, plain } from "./open.mjs";
import { listed, lastIndex, newestFirst, offered, patient, reviewed, unshown } from "./review.mjs";

const scratch = mkdtempSync(join(tmpdir(), "review-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const here = (name) => new URL(`../${name}`, import.meta.url);
const said = (name) => readFileSync(here(name), "utf8").replaceAll("\r", "");
const SCRIPT = fileURLToPath(new URL("review.mjs", import.meta.url));

const PACKED = Buffer.from("a package");
const SHA = createHash("sha256").update(PACKED).digest("hex");
const one = { id: "kanban", version: "1.2.0", sha256: SHA };
const reading = (more = {}) => ({
  packed: () => PACKED,
  locked: () => "package-lock.json",
  scan: async () => ({ verdict: "passed", said: "none" }),
  vulnerable: () => ({}),
  ...more,
});

test("the index in force is the one with the highest number", () => {
  assert.equal(lastIndex(["directory-9", "directory-10", "kanban-v1.0.0", "directory-2"]), "directory-10");
  assert.equal(lastIndex(["kanban-v1.0.0", "directory-x"]), null);
});

test("what was withdrawn since is not read", () => {
  const entries = [{ id: "kanban", versions: [{ version: "1.0.0", sha256: "a" }, { version: "1.1.0", sha256: "b" }] }, { id: "gantt", versions: [{ version: "2.0.0", sha256: "c" }] }];
  const withdrawn = [{ id: "kanban", versions: ["1.0.0"] }, { id: "gantt", versions: ["*"] }];
  assert.deepEqual(offered({ entries }, withdrawn), [{ id: "kanban", version: "1.1.0", sha256: "b" }]);
});

test("what the index names and is no id and version is not used", () => {
  for (const [id, version] of [["../up", "1.0.0"], ["kanban", "1.0.0/../x"], ["-R", "1.0.0"]]) {
    assert.throws(() => listed({ entries: [{ id, versions: [{ version, sha256: "a" }] }] }), /no id and version/);
  }
});

test("what the index names and verifying leaves out is told", () => {
  const kept = { id: "kanban", version: "1.0.0" };
  const dropped = { id: "gantt", version: "2.0.0" };
  assert.deepEqual(unshown([kept, dropped], [kept]), [dropped]);
});

const nothing = (version = "1.2.0") => ({ id: "kanban", version, found: [], unread: [] });
const three = ["1.4.0", "1.3.0", "1.2.0"].map((version) => ({ ...one, version }));
const spied = (more = {}) => {
  const calls = [];
  const spy = (name, does) => (given) => {
    calls.push(name);
    return does(given);
  };
  const { locked, scan, vulnerable, ...rest } = reading(more);
  return { calls, deps: { ...rest, locked: spy("locked", locked), scan: spy("scan", scan), vulnerable: spy("vulnerable", vulnerable) } };
};
const whys = (told) => told.map(({ unread }) => unread.map(({ kind, why }) => `${kind}: ${why}`));

test("a version that was read and passed says nothing against it", async () => {
  assert.deepEqual(await reviewed([one], reading()), [nothing()]);
  assert.deepEqual(await reviewed([], reading({ packed: () => assert.fail("nothing is offered") })), []);
});

test("what is found or could not be read is told of its plugin, version and kind", async () => {
  const fails = () => {
    throw new Error("no such thing");
  };
  const stops = "1 of 70 engines stop it";
  const known = { said: "its lockfile has known vulnerabilities", lines: ["a 1.0.0"] };
  for (const [more, found, unread] of [
    [{ scan: async () => ({ verdict: "failed", said: stops }) }, [{ kind: "antivirus", said: stops, lines: [] }], []],
    [{ scan: async () => ({ verdict: "unfinished", said: "only 3 engines read it" }) }, [], [{ kind: "antivirus", why: "only 3 engines read it" }]],
    [{ packed: fails }, [], [{ kind: "antivirus", why: "no such thing" }]],
    [{ packed: () => Buffer.from("another") }, [], [{ kind: "antivirus", why: "the package is not the one the index names" }]],
    [{ vulnerable: () => ({ found: known }) }, [{ kind: "vulnerabilities", ...known }], []],
    [{ vulnerable: () => ({ unread: "the scanner did not end well", silent: false }) }, [], [{ kind: "vulnerabilities", why: "the scanner did not end well" }]],
    [{ locked: fails }, [], [{ kind: "vulnerabilities", why: "no such thing" }]],
  ]) {
    assert.deepEqual(await reviewed([one], reading(more)), [{ id: "kanban", version: "1.2.0", found, unread }], JSON.stringify([found, unread]));
  }
});

test("every lockfile is read before the antivirus is asked at all", async () => {
  const { calls, deps } = spied();
  await reviewed(three, deps);
  assert.deepEqual(calls, ["locked", "vulnerable", "locked", "vulnerable", "locked", "vulnerable", "scan", "scan", "scan"]);
});

test("an antivirus that stopped answering is not asked again, and the lockfiles were all read", async () => {
  const { calls, deps } = spied({ scan: async () => ({ verdict: "unfinished", said: "VirusTotal took too long", silent: true }) });
  const told = await reviewed(three, deps);
  assert.equal(calls.filter((name) => name === "scan").length, 1);
  assert.equal(calls.filter((name) => name === "vulnerable").length, 3);
  const quiet = ["antivirus: it had stopped answering"];
  assert.deepEqual(whys(told), [["antivirus: VirusTotal took too long"], quiet, quiet]);
});

test("a scanner of lockfiles that stopped answering is not asked again, and the antivirus still is", async () => {
  const { calls, deps } = spied({ vulnerable: () => ({ unread: "the scanner took too long", silent: true }) });
  const told = await reviewed(three, deps);
  assert.equal(calls.filter((name) => name === "vulnerable").length, 1);
  assert.equal(calls.filter((name) => name === "scan").length, 3);
  const quiet = ["vulnerabilities: it had stopped answering"];
  assert.deepEqual(whys(told), [["vulnerabilities: the scanner took too long"], quiet, quiet]);
});

test("one the antivirus did not finish does not stop the next, when it still answers", async () => {
  const { calls, deps } = spied({ scan: async () => ({ verdict: "unfinished", said: "VirusTotal answered 401", silent: false }) });
  const told = await reviewed(three, deps);
  assert.equal(calls.filter((name) => name === "scan").length, 3);
  assert.deepEqual(whys(told), Array(3).fill(["antivirus: VirusTotal answered 401"]));
});

test("what there was no time for is told as unread, and never as found", async () => {
  let at = 0;
  const { calls, deps } = spied({
    now: () => at,
    vulnerable: () => {
      at = 300 * 60_000;
      return {};
    },
  });
  const told = await reviewed(three.slice(0, 2), deps);
  assert.deepEqual(calls, ["locked", "vulnerable"]);
  const late = ["vulnerabilities: there was no time left", "antivirus: there was no time left"];
  assert.deepEqual(whys(told), [[late[1]], late]);
  assert.deepEqual(told.flatMap(({ found }) => found), []);
});

test("the newest version of each plugin goes before any older one", () => {
  const all = [["kanban", "0.8.0"], ["kanban", "0.10.0"], ["gantt", "1.0.0"], ["kanban", "0.9.0"], ["gantt", "2.0.0"]].map(([id, version]) => ({ id, version }));
  const before = structuredClone(all);
  const came = newestFirst(all).map(({ id, version }) => `${id} ${version}`);
  assert.deepEqual(came.slice(0, 2).sort(), ["gantt 2.0.0", "kanban 0.10.0"]);
  assert.deepEqual(came.slice(2, 4).sort(), ["gantt 1.0.0", "kanban 0.9.0"]);
  assert.deepEqual(came.slice(4), ["kanban 0.8.0"]);
  assert.deepEqual(all, before);
});

test("the antivirus is silent only when the patience for it runs out", async () => {
  const gives = (data) => ({ ok: true, json: async () => ({ data }) });
  const patiently = async (analysis) => {
    let at = 0;
    const wait = async (ms) => {
      at += ms;
    };
    const ask = async (address) => (address.endsWith("/files") ? gives({ id: "a" }) : analysis);
    return { ...(await patient(PACKED, "k", { ask, wait, now: () => at })), took: at / 60_000 };
  };
  const { took, ...slow } = await patiently(gives({ attributes: { status: "queued" } }));
  assert.deepEqual(slow, { verdict: "unfinished", said: "VirusTotal took too long", silent: true });
  assert.ok(took >= 20 && took <= 22, String(took));
  const refused = await patiently({ ok: false, status: 401 });
  assert.deepEqual([refused.verdict, refused.said, refused.silent], ["unfinished", "VirusTotal answered 401", false]);
  const clean = await patiently(gives({ attributes: { status: "completed", stats: { undetected: 70 } } }));
  assert.deepEqual([clean.verdict, clean.silent], ["passed", false]);
});

const readOf = (name, files) => {
  const folder = join(scratch, name);
  mkdirSync(folder);
  for (const [file, what] of Object.entries(files)) writeFileSync(join(folder, file), typeof what === "string" ? what : JSON.stringify(what));
  const output = join(folder, "output");
  writeFileSync(output, "");
  const env = { ...process.env, GITHUB_OUTPUT: output, VIRUSTOTAL_KEY: "" };
  const ran = spawnSync(process.execPath, [SCRIPT, "read", folder], { encoding: "utf8", env });
  return { status: ran.status, printed: `${ran.stdout}${ran.stderr}`, output: readFileSync(output, "utf8"), told: JSON.parse(readFileSync(join(folder, "told.json"), "utf8")) };
};
const indexOf = (...entries) => ({ directory: { body: JSON.stringify({ said: { entries } }) } });
const kanban = { id: "kanban", versions: [{ version: "1.2.0", sha256: SHA }] };

test("reading an empty list ends well, and clean", () => {
  const { status, printed, output, told } = readOf("empty", { "offered.json": { entries: [] }, "directory.json": indexOf(), "missing.json": {} });
  assert.equal(status, 0, printed);
  assert.equal(output, "clean=true\n");
  assert.deepEqual(told, { versions: [], unread: [] });
});

test("an index that does not hold is told in private, and nothing public names a plugin", () => {
  const files = { "refused.txt": "kanban 1.2.0: the seal is not its own", "offered.json": "", "directory.json": indexOf(kanban), "missing.json": { "gantt 2.0.0": "release not found" } };
  const { status, printed, output, told } = readOf("refused", files);
  assert.equal(status, 0, printed);
  assert.equal(output, "clean=false\n");
  assert.deepEqual(told, { versions: [], unread: ["nothing was read, since the index does not hold: kanban 1.2.0: the seal is not its own", "gantt 2.0.0: release not found"] });
  assert.doesNotMatch(printed, /kanban|gantt/);
});

test("what could not be read is told in private, and nothing public names it", () => {
  const gantt = { id: "gantt", versions: [{ version: "2.0.0", sha256: SHA }] };
  const files = { "offered.json": { entries: [kanban] }, "directory.json": indexOf(kanban, gantt), "missing.json": { "kanban 1.2.0": "release not found" } };
  const { status, printed, output, told } = readOf("unbrought", files);
  assert.equal(status, 0, printed);
  assert.equal(output, "clean=false\n");
  assert.deepEqual(told.unread, ["gantt 2.0.0: the pinned Tisty does not show it"]);
  assert.deepEqual(told.versions.map(({ id, found, unread }) => [id, found, unread.map(({ kind }) => kind)]), [["kanban", [], ["vulnerabilities", "antivirus"]]]);
  assert.equal(told.versions[0].unread[0].why, "release not found");
  assert.doesNotMatch(printed, /kanban|gantt/);
});

const onUnix = { skip: process.platform === "win32" && "a script cannot stand for gh.exe on Windows" };
const fetching = (name, gh) => {
  const bin = join(scratch, name);
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/bin/sh\n${gh}\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const output = join(bin, "output");
  writeFileSync(output, "");
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: "o/r" };
  const ran = spawnSync(process.execPath, [SCRIPT, "fetch", join(bin, "review")], { encoding: "utf8", env });
  return { status: ran.status, output: readFileSync(output, "utf8"), printed: `${ran.stdout}${ran.stderr}`, folder: join(bin, "review") };
};

test("with no index published there is nothing to read, and it ends well", onUnix, () => {
  const { status, output } = fetching("none", "true");
  assert.deepEqual([status, output], [0, "offered=false\n"]);
});

test("releases that cannot be asked for are never an empty list", onUnix, () => {
  const { status, output } = fetching("broken", "echo nope >&2; exit 1");
  assert.notEqual(status, 0);
  assert.equal(output, "");
});

test("a release that does not come down is noted in private, and its plugin is not named", onUnix, () => {
  const index = JSON.stringify(indexOf(kanban));
  const gh = `case "$1 $3" in\n"release directory-1") printf '%s' '${index}' >"$5/directory.json";;\nrelease*) echo "no release $3" >&2; exit 1;;\n*) echo directory-1;;\nesac`;
  const { status, output, printed, folder } = fetching("undownloaded", gh);
  assert.equal(status, 0, printed);
  assert.equal(output, "offered=true\n");
  assert.deepEqual(JSON.parse(readFileSync(join(folder, "missing.json"), "utf8")), { "kanban 1.2.0": "no release kanban-v1.2.0" });
  assert.doesNotMatch(printed, /kanban/);
});

test("the weekly review reads with its key alone, tells in private and stays out of the queue's hours", () => {
  const text = said(".github/workflows/review.yml");
  assert.doesNotMatch(text, /: write|GITHUB_STEP_SUMMARY|upload-artifact/);
  assert.match(text, /\n {4}environment: review\n/);
  assert.deepEqual(text.match(/secrets\.\w+/g), ["secrets.VIRUSTOTAL_KEY", "secrets.REVIEW_WRITE_KEY"]);
  assert.match(text, /VIRUSTOTAL_KEY: \$\{\{ secrets\.VIRUSTOTAL_KEY \}\}\n {8}run: node scripts\/review\.mjs read /);
  assert.match(text, /repository: rgment-dev\/tisty-plugins-review\n(?: {10}.+\n)*? {10}ssh-key: \$\{\{ secrets\.REVIEW_WRITE_KEY \}\}\n/);
  assert.ok(text.indexOf("review.mjs read ") < text.indexOf("rgment-dev/tisty-plugins-review"));
  assert.match(text, /&& steps\.read\.outputs\.clean != 'true'\n {8}run: \|\n {10}echo "x {2}there is something for the owner to look at, told in private"\n {10}exit 1\n$/);
  const [, hour] = /cron: "\d+ (\d+) \* \* 1"/.exec(text);
  const most = Number(/timeout-minutes: (\d+)/.exec(text)[1]) / 60;
  assert.ok(Number(hour) >= 11 && Number(hour) + most < 24 + 4, hour);
});

test("opening a plugin has no secret, gives nothing another job takes and cannot be skipped", () => {
  const [, job] = /\n {2}opens:\n([\s\S]*?)\n {2}\w+:\n/.exec(said(".github/workflows/check.yml"));
  assert.doesNotMatch(job, /secrets\.|github\.token|outputs:|GITHUB_OUTPUT|GITHUB_STEP_SUMMARY|upload-artifact|\n {4}if:/);
  assert.match(said(".github/workflows/check.yml"), /needs: \[build, rules, opens, /);
  assert.match(said("scripts/open.sh"), /contained none /);
});

test("the browser image is the one of the playwright-core installed", () => {
  const { devDependencies } = JSON.parse(said("package.json"));
  assert.match(said("open.image"), new RegExp(`:v${devDependencies["playwright-core"].replaceAll(".", "\\.")}-`));
});

test("what a page says cannot give an order to the runner", () => {
  const line = plain("view.html: x\n::error::forged\r\n::::set-output name=a::b ##[error]c \u001b[31m");
  assert.doesNotMatch(line, /::|##\[|[\n\r\u001b]/);
});

const withTisty = { skip: !process.env.TISTY && "TISTY names no checkout of Tisty" };

test("a package Tisty would refuse is not told as one with no page", withTisty, async () => {
  const sdk = join(process.env.TISTY, "npm/create-plugin/template/sdk");
  const folder = join(scratch, "nothing");
  mkdirSync(folder);
  const { wrong } = await openedAll(sdk, folder, (what) => what);
  assert.ok(wrong.length > 0);
});
