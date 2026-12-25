import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { previous } from "./before.mjs";

const scratch = mkdtempSync(join(tmpdir(), "tisty-before-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const onUnix = { skip: process.platform === "win32" && "a script cannot stand for gh.exe on Windows" };

const out = (...versions) => versions.map((version) => ({ id: "kanban", version }));
const against = (version, published, withdrawn = []) => previous({ id: "kanban", version }, published, withdrawn)?.version ?? null;
const gone = (...versions) => [{ id: "kanban", versions }];

test("with no other version of that id there is nothing to compare with", () => {
  assert.equal(previous({ id: "kanban", version: "1.0.0" }, [], []), null);
  assert.equal(against("1.0.0", out("1.0.0")), null);
  const alike = [{ id: "kanban-v2", version: "0.9.0" }, { id: "kanba", version: "0.9.0" }, { id: "my-kanban", version: "0.9.0" }];
  assert.equal(against("1.0.0", alike), null);
});

test("it is the highest version lower than the proposed one, ordered by number", () => {
  assert.equal(against("1.11.0", out("1.9.0", "2.0.0", "1.10.0", "1.2.0")), "1.10.0");
  assert.equal(against("1.10.0", out("1.9.0", "1.2.0", "1.10.0")), "1.9.0");
  assert.equal(against("10.0.0", out("9.0.0", "11.0.0", "2.0.0")), "9.0.0");
});

test("a prerelease is ordered before its release, and its numbers as numbers", () => {
  assert.equal(against("1.0.0", out("0.9.0", "1.0.0-rc.1", "1.0.0-rc.2")), "1.0.0-rc.2");
  assert.equal(against("1.0.0-rc.10", out("1.0.0-rc.2", "1.0.0-rc.9", "1.0.0")), "1.0.0-rc.9");
  assert.equal(against("1.0.0-rc.1", out("1.0.0", "0.9.0")), "0.9.0");
  assert.equal(against("1.0.1", out("1.0.0-rc.1", "1.0.0")), "1.0.0");
});

test("a withdrawn version is passed over for a lower one", () => {
  const published = out("1.0.0", "1.1.0", "1.2.0", "3.0.0");
  assert.equal(against("2.0.0", published), "1.2.0");
  assert.equal(against("2.0.0", published, gone("1.2.0")), "1.1.0");
  assert.equal(against("2.0.0", published, gone("1.2.0", "1.1.0")), "1.0.0");
  assert.equal(against("2.0.0", published, [{ id: "other", versions: ["*"] }]), "1.2.0");
});

test("it says whether the one it gives was withdrawn, which only the last resort is", () => {
  const published = out("1.0.0", "1.2.0", "3.0.0");
  const of = (withdrawn) => previous({ id: "kanban", version: "2.0.0" }, published, withdrawn);
  assert.deepEqual(of([]), { id: "kanban", version: "1.2.0", withdrawn: false });
  assert.deepEqual(of(gone("1.2.0")), { id: "kanban", version: "1.0.0", withdrawn: false });
  assert.deepEqual(of(gone("1.0.0", "1.2.0")), { id: "kanban", version: "1.2.0", withdrawn: true });
  assert.deepEqual(previous({ id: "kanban", version: "0.1.0" }, published, gone("*")), { id: "kanban", version: "3.0.0", withdrawn: true });
});

test("with every lower version withdrawn it is the highest of them, never a higher one", () => {
  const published = out("1.0.0", "1.2.0", "3.0.0");
  assert.equal(against("2.0.0", published, gone("1.0.0", "1.2.0")), "1.2.0");
  assert.equal(against("2.0.0", published, gone("*")), "1.2.0");
});

test("with only higher versions it is the highest that was not withdrawn", () => {
  const published = out("2.0.0", "10.0.0", "3.0.0");
  assert.equal(against("1.0.0", published), "10.0.0");
  assert.equal(against("1.0.0", published, gone("10.0.0")), "3.0.0");
  assert.equal(against("1.0.0", published, gone("*")), "10.0.0");
});

const [SIGNED, RESEALED] = ["a".repeat(40), "b".repeat(40)];
const TAGS = "repos/o/r/tags?per_page=100";
const LIST = "repos/o/r/contents/_signed/kanban?ref=results";
const recordAt = (name) => `repos/o/r/contents/_signed/kanban/${name}?ref=results`;
const REPOSITORY = "repositories/7";
const commitAt = (repository = "ana/kanban", commit = SIGNED) => `repos/${repository}/git/commits/${commit}`;
const record = (more = {}) => JSON.stringify({ id: "kanban", version: "1.0.0", commit: SIGNED, repository: "ana/kanban", repositoryId: 7, again: false, at: "2026-07-01T00:00:00Z", ...more });
const FIRST = "1.0.0-900-1.json";
const found = {
  [TAGS]: "kanban-v1.0.0\n",
  [LIST]: `${FIRST}\n`,
  [recordAt(FIRST)]: record(),
  [REPOSITORY]: "ana/kanban\n",
  [commitAt()]: `${SIGNED}\n`,
};

let count = 0;
const bringing = (answers, script = new URL("before.mjs", import.meta.url)) => {
  const at = join(scratch, `gh-${(count += 1)}`);
  mkdirSync(at, { recursive: true });
  writeFileSync(
    join(at, "gh"),
    `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const path = process.argv.slice(2)[2];
appendFileSync(${JSON.stringify(join(at, "asked"))}, path + "\\n");
const answer = ${JSON.stringify(answers)}[path];
if (answer === undefined) { console.error("unexpected: " + path); process.exit(1); }
if (typeof answer === "number") { console.error("gh: Refused (HTTP " + answer + ")"); process.exit(1); }
process.stdout.write(answer);
`,
  );
  chmodSync(join(at, "gh"), 0o755);
  for (const name of ["asked", "output"]) writeFileSync(join(at, name), "");
  const said = spawnSync("node", [fileURLToPath(script)], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${at}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: join(at, "output"), ID: "kanban", VERSION: "1.1.0" },
  });
  const read = (name) => readFileSync(join(at, name), "utf8");
  return { status: said.status, stdout: said.stdout, stderr: said.stderr, output: read("output"), asked: read("asked").split("\n").filter(Boolean) };
};
const outputs = (before, version = "", commit = "", repository = "") => `before=${before}\nbeforeVersion=${version}\nbeforeCommit=${commit}\nbeforeRepository=${repository}\n`;
const told = (answers, expected, why, script) => {
  const said = bringing(answers, script);
  assert.equal(said.status, 0, `${why}: ${said.stderr}`);
  assert.equal(said.output, expected, why);
  return said;
};

test("a first version says so, and asks for no record", onUnix, () => {
  const said = told({ [TAGS]: "kanban-v2-v1.0.0\nkanban-v1.1.0\nrehearsal\n" }, outputs("first"), "first");
  assert.match(said.stdout, /^ok no version of kanban was published before$/m);
  assert.deepEqual(said.asked, [TAGS]);
});

test("an update says the version, the commit that was signed and where it is", onUnix, () => {
  const said = told(found, outputs("before", "1.0.0", SIGNED, "ana/kanban"), "before");
  assert.match(said.stdout, new RegExp(`^ok kanban 1\\.0\\.0 from ana/kanban at ${SIGNED}$`, "m"));
  assert.deepEqual(said.asked, [TAGS, LIST, recordAt(FIRST), REPOSITORY, commitAt()]);
});

test("the repository is found by its number, not by the name in the record", onUnix, () => {
  const renamed = { ...found, [recordAt(FIRST)]: record({ repository: "old/name" }), [REPOSITORY]: "eva/board\n", [commitAt("eva/board")]: `${SIGNED}\n` };
  const said = told(renamed, outputs("before", "1.0.0", SIGNED, "eva/board"), "renamed");
  assert.deepEqual(said.asked.slice(3), [REPOSITORY, commitAt("eva/board")]);
});

test("it is lost when no record says which code was signed", onUnix, () => {
  const cases = {
    "no folder of records": { [LIST]: 404 },
    "none of that version": { [LIST]: "0.9.0-900-1.json\n" },
    "the record is not there": { [recordAt(FIRST)]: 404 },
    "not JSON": { [recordAt(FIRST)]: "{" },
    "a null": { [recordAt(FIRST)]: "null" },
    "no date": { [recordAt(FIRST)]: record({ at: undefined }) },
    "another id inside": { [recordAt(FIRST)]: record({ id: "kanban-v2" }) },
    "another version inside": { [recordAt(FIRST)]: record({ version: "1.0.1" }) },
    "only sealed again": { [recordAt(FIRST)]: record({ again: true }) },
    "no commit": { [recordAt(FIRST)]: record({ commit: undefined }) },
    "a short commit": { [recordAt(FIRST)]: record({ commit: "abc1234" }) },
  };
  const unnumbered = {
    "no repository number": { [recordAt(FIRST)]: record({ repositoryId: undefined }) },
    "a repository number that is text": { [recordAt(FIRST)]: record({ repositoryId: "7" }) },
  };
  for (const [why, more] of Object.entries({ ...cases, ...unnumbered })) {
    const said = told({ ...found, ...more }, outputs("lost", "1.0.0", why in unnumbered ? SIGNED : ""), why);
    assert.match(said.stdout, /^::warning::kanban 1\.0\.0: nothing says which code was signed$/m, why);
    assert.equal(said.asked.includes(REPOSITORY), false, why);
  }
});

test("it is lost when its repository or its commit is not there any more", onUnix, () => {
  for (const status of [404, 451]) {
    const said = told({ ...found, [REPOSITORY]: status }, outputs("lost", "1.0.0", SIGNED), `repository ${status}`);
    assert.match(said.stdout, /^::warning::kanban 1\.0\.0: its repository is not there any more$/m);
  }
  for (const status of [404, 409, 422]) {
    const said = told({ ...found, [commitAt()]: status }, outputs("lost", "1.0.0", SIGNED), `commit ${status}`);
    assert.match(said.stdout, /^::warning::kanban 1\.0\.0: its commit is not there any more$/m);
  }
});

test("it is lost when the only version to compare with was withdrawn", onUnix, () => {
  const copy = join(scratch, "withdrawn-copy");
  cpSync(new URL(".", import.meta.url), join(copy, "scripts"), { recursive: true });
  writeFileSync(join(copy, "withdrawn.json"), JSON.stringify(gone("1.0.0")));
  const script = pathToFileURL(join(copy, "scripts/before.mjs"));
  const signed = told(found, outputs("lost", "1.0.0", SIGNED), "signed", script);
  assert.match(signed.stdout, /^::warning::kanban 1\.0\.0: it was withdrawn, and so was any other before it$/m);
  assert.deepEqual(signed.asked, [TAGS, LIST, recordAt(FIRST)]);
  told({ ...found, [LIST]: 404 }, outputs("lost", "1.0.0"), "unsigned", script);
  for (const path of [TAGS, LIST, recordAt(FIRST)]) {
    const said = bringing({ ...found, [path]: 500 }, script);
    assert.notEqual(said.status, 0, path);
    assert.equal(said.output, "", path);
  }
});

test("any other answer of GitHub stops the run, and it never passes for first or lost", onUnix, () => {
  for (const path of [TAGS, LIST, recordAt(FIRST), REPOSITORY, commitAt()]) {
    for (const status of [500, 403]) {
      const said = bringing({ ...found, [path]: status });
      const why = `${status} at ${path}`;
      assert.notEqual(said.status, 0, why);
      assert.match(said.stderr, new RegExp(`HTTP ${status}`), why);
      assert.equal(said.output, "", why);
      assert.equal(said.asked.at(-1), path, why);
      assert.doesNotMatch(said.stdout, /^(?:ok|::warning::)/m, why);
    }
  }
});

test("an answer that names another commit or an odd repository stops the run", onUnix, () => {
  const cases = { "another commit": { [commitAt()]: `${RESEALED}\n` }, "an odd name": { [REPOSITORY]: "ana/kanban/../x\n" } };
  for (const [why, more] of Object.entries(cases)) {
    const said = bringing({ ...found, ...more });
    assert.notEqual(said.status, 0, why);
    assert.equal(said.output, "", why);
  }
});

test("a record of a prerelease is not taken as one of its release", onUnix, () => {
  const others = ["1.0.0-rc-800-1.json", "1.0.0-5-801-1.json"];
  const theirs = {
    [recordAt(others[0])]: record({ version: "1.0.0-rc", commit: RESEALED, at: "2026-06-01T00:00:00Z" }),
    [recordAt(others[1])]: record({ version: "1.0.0-5", commit: RESEALED, at: "2026-06-02T00:00:00Z" }),
  };
  const only = told({ ...found, ...theirs, [LIST]: `${others.join("\n")}\n` }, outputs("lost", "1.0.0"), "only prereleases");
  assert.deepEqual(only.asked, [TAGS, LIST]);
  const both = told({ ...found, ...theirs, [LIST]: `${[...others, FIRST].join("\n")}\n` }, outputs("before", "1.0.0", SIGNED, "ana/kanban"), "with its own");
  assert.deepEqual(both.asked.slice(1, 4), [LIST, recordAt(FIRST), REPOSITORY]);
});

test("of two records it takes the one of the first signing, not of a sealing again", onUnix, () => {
  const resealed = "1.0.0-100-1.json";
  const two = {
    ...found,
    [LIST]: `${resealed}\n${FIRST}\n`,
    [recordAt(resealed)]: record({ again: true, commit: RESEALED, at: "2026-06-01T00:00:00Z" }),
    [commitAt("ana/kanban", RESEALED)]: `${RESEALED}\n`,
  };
  told(two, outputs("before", "1.0.0", SIGNED, "ana/kanban"), "two records");
});
