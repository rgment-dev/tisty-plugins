import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const scratch = mkdtempSync(join(tmpdir(), "tisty-stops-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const onUnix = { skip: process.platform === "win32" && "a script cannot stand for gh.exe on Windows" };

const [OLD, HEAD] = ["9".repeat(40), "b".repeat(40)];
const AT = "repos/o/r/contents/_stopped/kanban/55.json";
const MAIN = "repos/rgment-dev/Tisty/contents/community-plugins/ana/kanban/manifest.json?ref=main";
const WHEN = "2026-07-15T05:00:00.500Z";
const stop = (more = {}) => ({ id: "kanban", version: "1.0.0", whose: 55, proposal: 3, head: OLD, told: [OLD], main: null, at: WHEN, ...more });
const module = JSON.stringify(new URL("stops.mjs", import.meta.url).href);

let count = 0;
const gh = (kept, env, args, main = null) => {
  const at = join(scratch, `gh-${(count += 1)}`);
  mkdirSync(at, { recursive: true });
  writeFileSync(
    join(at, "gh"),
    `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const method = args.find((one) => one.startsWith("--method=")).slice(9);
const path = args[2];
const body = args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : undefined;
appendFileSync(${JSON.stringify(join(at, "log"))}, JSON.stringify([method, path, body]) + "\\n");
const kept = ${JSON.stringify(kept ?? null)};
if (method !== "GET") process.stdout.write("{}");
else if (path === "repos/o/r/git/ref/heads/results") process.stdout.write("{}");
else if (path === ${JSON.stringify(MAIN)} && ${JSON.stringify(main)} !== null) process.stdout.write(JSON.stringify({ version: ${JSON.stringify(main)} }));
else if (typeof kept === "number") { console.error("gh: Refused (HTTP " + kept + ")"); process.exit(1); }
else if (!Object.hasOwn(kept ?? {}, path)) { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
else if (args.includes("--header")) process.stdout.write(JSON.stringify(kept[path]));
else process.stdout.write(JSON.stringify({ sha: "old", content: Buffer.from(JSON.stringify(kept[path])).toString("base64") }));
`,
  );
  chmodSync(join(at, "gh"), 0o755);
  writeFileSync(join(at, "log"), "");
  const said = spawnSync("node", args, { encoding: "utf8", env: { ...process.env, PATH: `${at}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", ...env } });
  const asked = readFileSync(join(at, "log"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const puts = asked.filter(([method]) => method !== "GET").map(([method, path, body]) => ({ method, path, message: body.message, sha: body.sha, branch: body.branch, kept: JSON.parse(Buffer.from(body.content, "base64")) }));
  return { status: said.status, stdout: said.stdout, stderr: said.stderr, asked, puts };
};
const keeping = (...stops) => Object.fromEntries(stops.map((one) => [`repos/o/r/contents/_stopped/${one.id}/${one.whose}.json?ref=results`, one]));
const calling = (code, kept, main) => gh(kept, {}, ["--input-type=module", "-e", `import { stopOf, stopping } from ${module};\n${code}`], main);
const stopping = (result, { kept, main, author = 55 } = {}) => calling(`stopping(${JSON.stringify(result)}, { account: "ana", head: ${JSON.stringify(HEAD)}, author: ${author} });`, kept, main);
const result = (moderator, more = {}) => ({ id: "kanban", version: "1.1.0", accountId: 55, proposal: 4, verdict: "passed", moderator: moderator ? ["risk"] : [], risks: moderator === null ? null : { moderator, said: "INVENTED", case: "INVENTED" }, at: WHEN, ...more });
const written = (said, expected, message, sha, path = AT) => {
  assert.equal(said.status, 0, said.stderr);
  assert.deepEqual(said.puts, [{ method: "PUT", path, message, sha, branch: "results", kept: expected }]);
};
const nothing = (said, why) => {
  assert.equal(said.status, 0, `${why}: ${said.stderr}`);
  assert.deepEqual(said.puts, [], why);
};

test("a reading that asks for a moderator writes the stop, with no word of why", onUnix, () => {
  const expected = { id: "kanban", version: "1.1.0", whose: 55, proposal: 4, head: HEAD, told: [HEAD], main: null, at: WHEN };
  const message = "chore(results): kanban 1.1.0 was stopped";
  written(stopping(result(true)), expected, message, undefined);
  written(stopping(result(true, { verdict: "failed" })), expected, message, undefined);
  written(stopping(result(true), { kept: keeping(stop()) }), expected, message, "old");
  written(stopping(result(true), { main: "1.0.0" }), { ...expected, main: "1.0.0" }, message, undefined);
});

test("a stop is of the owner of the repository, or of who proposed it when nothing says that account answers for the plugin", onUnix, () => {
  const whoseOf = (moderator) => {
    const [{ path, kept }] = stopping(result(true, { moderator }), { author: 66 }).puts;
    assert.equal(path, `repos/o/r/contents/_stopped/kanban/${kept.whose}.json`);
    return kept.whose;
  };
  assert.deepEqual([["risk"], ["proposer", "risk"], null].map(whoseOf), [55, 66, 66]);
});

test("answers that could not be read write a stop too, so a moderator has to let it run again", onUnix, () => {
  const expected = { id: "kanban", version: "1.1.0", whose: 55, proposal: 4, head: HEAD, told: [HEAD], main: null, at: WHEN };
  const message = "chore(results): kanban 1.1.0 waits for a moderator";
  const unread = result(null, { verdict: "unfinished", unread: true });
  written(stopping(unread), expected, message, undefined);
  written(stopping(unread, { kept: keeping(stop()) }), expected, message, "old");
});

test("a later reading that finds nothing, or did not end, leaves the stop as it was", onUnix, () => {
  for (const one of [result(false), result(false, { verdict: "failed" }), result(null, { verdict: "unfinished" }), result(null, { verdict: "failed" })]) {
    const said = stopping(one, { kept: keeping(stop()) });
    nothing(said, `${one.verdict} ${one.risks?.moderator}`);
    assert.deepEqual(said.asked, [], one.verdict);
  }
});

const holding = (kept, { main, author = 55, accountId = 55 } = {}) => {
  const said = calling(`console.log(JSON.stringify(stopOf({ account: "ana", id: "kanban", accountId: ${accountId} }, "${author}")));`, kept, main);
  assert.equal(said.status, 0, said.stderr);
  return JSON.parse(said.stdout);
};

test("a stop holds until main has another version of that plugin", onUnix, () => {
  assert.equal(holding({}), null);
  assert.deepEqual(holding(keeping(stop())), stop());
  assert.equal(holding(keeping(stop()), { main: "1.0.0" }), null);
  const update = stop({ main: "0.9.0" });
  for (const main of ["0.9.0", null]) assert.deepEqual(holding(keeping(update), { main }), update);
  assert.equal(holding(keeping(update), { main: "0.9.1" }), null);
});

test("a stop holds who it is of, and one of the owner holds everybody", onUnix, () => {
  const [owners, theirs] = [stop(), stop({ whose: 66, at: "2026-07-15T06:00:00.000Z" })];
  assert.equal(holding(keeping(theirs)), null);
  assert.deepEqual(holding(keeping(theirs), { author: 66 }), theirs);
  assert.deepEqual(holding(keeping(owners), { author: 66 }), owners);
  assert.deepEqual(holding(keeping(owners, theirs), { author: 66 }), theirs);
  assert.deepEqual(holding(keeping({ ...owners, at: "2026-07-15T07:00:00.000Z" }, theirs), { author: 66 }).whose, 55);
  assert.deepEqual(holding(keeping(owners, { ...theirs, main: "0.9.0" }), { author: 66, main: "1.0.0" }), null);
});

test("when GitHub does not say whether it was stopped, nothing goes on as if it was not", onUnix, () => {
  for (const status of [500, 403]) {
    const said = calling('stopOf({ account: "ana", id: "kanban", accountId: 55 }, "55");', status);
    assert.notEqual(said.status, 0, String(status));
    assert.match(said.stderr, new RegExp(`HTTP ${status}`));
  }
});

const told = (kept, whose = 55) => gh(kept, { WAITING: JSON.stringify([{ id: "kanban", version: "1.0.0", whose, pull: 3, head: HEAD }]) }, [fileURLToPath(new URL("stops.mjs", import.meta.url))]);

test("what was told of a new commit is noted in its stop, which holds", onUnix, () => {
  written(told(keeping(stop())), stop({ told: [OLD, HEAD] }), "chore(results): kanban 1.0.0 has a new commit", "old");
  const [last] = told(keeping(stop({ told: Array(100).fill(OLD) }))).puts;
  assert.deepEqual([last.kept.told.length, last.kept.told.at(-1)], [100, HEAD]);
  nothing(told({}), "no stop");
  nothing(told(keeping(stop()), 66), "another account");
});
