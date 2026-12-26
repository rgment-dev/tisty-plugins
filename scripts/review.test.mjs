import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { openedAll, plain } from "./open.mjs";
import { listed, lastIndex, offered, reviewed, unshown } from "./review.mjs";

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
  vulnerable: () => "none",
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

test("a version that was read and passed says nothing against it", async () => {
  assert.deepEqual(await reviewed([one], reading()), []);
  assert.deepEqual(await reviewed([], reading({ packed: () => assert.fail("nothing is offered") })), []);
});

test("what is found or could not be read is told of its plugin and version", async () => {
  const fails = () => {
    throw new Error("no such thing");
  };
  for (const [more, why] of [
    [{ scan: async () => ({ verdict: "failed", said: "1 of 70 engines stop it" }) }, "the antivirus stops it: 1 of 70 engines stop it"],
    [{ scan: async () => ({ verdict: "unfinished", said: "only 3 engines read it" }) }, "not read by the antivirus: only 3 engines read it"],
    [{ packed: fails }, "not read by the antivirus: no such thing"],
    [{ packed: () => Buffer.from("another") }, "not read by the antivirus: the package is not the one the index names"],
    [{ vulnerable: () => "found" }, "its lockfile has known vulnerabilities"],
    [{ vulnerable: () => "unread" }, "not read for known vulnerabilities"],
    [{ locked: fails }, "not read for known vulnerabilities: no such thing"],
  ]) {
    assert.deepEqual(await reviewed([one], reading(more)), [`kanban 1.2.0: ${why}`], why);
  }
});

test("what there was no time for is not told as read", async () => {
  let at = 0;
  const now = () => (at += 200 * 60_000);
  assert.deepEqual(await reviewed([one, { ...one, version: "1.3.0" }], reading({ now })), ["kanban 1.3.0: not read: there was no time left"]);
});

test("reading an empty list ends well", () => {
  const folder = join(scratch, "empty");
  mkdirSync(folder);
  writeFileSync(join(folder, "offered.json"), JSON.stringify({ entries: [] }));
  writeFileSync(join(folder, "directory.json"), JSON.stringify({ directory: { body: JSON.stringify({ said: { entries: [] } }) } }));
  const ran = spawnSync(process.execPath, [SCRIPT, "read", folder], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  assert.equal(ran.status, 0, ran.stderr);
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
  return { status: ran.status, output: readFileSync(output, "utf8") };
};

test("with no index published there is nothing to read, and it ends well", onUnix, () => {
  assert.deepEqual(fetching("none", "true"), { status: 0, output: "offered=false\n" });
});

test("releases that cannot be asked for are never an empty list", onUnix, () => {
  const { status, output } = fetching("broken", "echo nope >&2; exit 1");
  assert.notEqual(status, 0);
  assert.equal(output, "");
});

test("the weekly review reads with its key alone, writes nothing and stays out of the queue's hours", () => {
  const text = said(".github/workflows/review.yml");
  assert.doesNotMatch(text, /: write|environment:/);
  assert.equal(text.match(/secrets\./g).length, 1);
  assert.match(text, /VIRUSTOTAL_KEY: \$\{\{ secrets\.VIRUSTOTAL_KEY \}\}\n {8}run: node scripts\/review\.mjs read /);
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
