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
const AT = "repos/o/r/contents/_stopped/kanban-7.json";
const stop = (more = {}) => ({ id: "kanban", version: "1.0.0", repositoryId: 7, head: OLD, pull: 3, told: OLD, over: false, ...more });
const module = JSON.stringify(new URL("stops.mjs", import.meta.url).href);

let count = 0;
const gh = (kept, env, args) => {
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
else if (typeof kept === "number") { console.error("gh: Refused (HTTP " + kept + ")"); process.exit(1); }
else if (kept === null || path !== ${JSON.stringify(`${AT}?ref=results`)}) { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
else if (args.includes("--header")) process.stdout.write(JSON.stringify(kept));
else process.stdout.write(JSON.stringify({ sha: "old", content: Buffer.from(JSON.stringify(kept)).toString("base64") }));
`,
  );
  chmodSync(join(at, "gh"), 0o755);
  writeFileSync(join(at, "log"), "");
  const said = spawnSync("node", args, { encoding: "utf8", env: { ...process.env, PATH: `${at}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", ...env } });
  const asked = readFileSync(join(at, "log"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const puts = asked.filter(([method]) => method !== "GET").map(([method, path, body]) => ({ method, path, message: body.message, sha: body.sha, branch: body.branch, kept: JSON.parse(Buffer.from(body.content, "base64")) }));
  return { status: said.status, stdout: said.stdout, stderr: said.stderr, asked, puts };
};
const calling = (code, kept) => gh(kept, {}, ["--input-type=module", "-e", `import { stopOf, stopping } from ${module};\n${code}`]);
const stopping = (result, kept) => calling(`stopping(${JSON.stringify(result)}, { head: ${JSON.stringify(HEAD)}, pull: 4 });`, kept);
const result = (moderator, verdict = "passed") => ({ id: "kanban", version: "1.1.0", repositoryId: 7, verdict, risks: moderator === null ? null : { moderator, said: "INVENTED", case: "INVENTED" } });
const written = (said, expected, message, sha) => {
  assert.equal(said.status, 0, said.stderr);
  assert.deepEqual(said.puts, [{ method: "PUT", path: AT, message, sha, branch: "results", kept: expected }]);
};
const nothing = (said, why) => {
  assert.equal(said.status, 0, `${why}: ${said.stderr}`);
  assert.deepEqual(said.puts, [], why);
};

test("a reading that asks for a moderator writes the stop, with no word of why", onUnix, () => {
  const expected = { id: "kanban", version: "1.1.0", repositoryId: 7, head: HEAD, pull: 4, told: HEAD, over: false };
  written(stopping(result(true)), expected, "chore(results): kanban 1.1.0 was stopped", undefined);
  written(stopping(result(true, "failed")), expected, "chore(results): kanban 1.1.0 was stopped", undefined);
  written(stopping(result(true), stop({ over: true })), expected, "chore(results): kanban 1.1.0 was stopped", "old");
});

test("answers that could not be read write a stop too, so a new commit waits", onUnix, () => {
  const expected = { id: "kanban", version: "1.1.0", repositoryId: 7, head: HEAD, pull: 4, told: HEAD, over: false };
  const unread = { ...result(null, "unfinished"), unread: true };
  written(stopping(unread), expected, "chore(results): kanban 1.1.0 waits for a moderator", undefined);
  written(stopping(unread, stop()), expected, "chore(results): kanban 1.1.0 waits for a moderator", "old");
});

test("a later clean pass marks the stop as over", onUnix, () => {
  written(stopping(result(false), stop()), stop({ over: true }), "chore(results): kanban 1.0.0 is stopped no more", "old");
  nothing(stopping(result(false)), "no stop");
  nothing(stopping(result(false), stop({ over: true })), "over already");
});

test("a reading that did not end, or did not pass, leaves the stop as it was", onUnix, () => {
  for (const one of [result(null, "unfinished"), result(false, "unfinished"), result(false, "failed"), result(null, "failed")]) {
    const said = stopping(one, stop());
    nothing(said, `${one.verdict} ${one.risks?.moderator}`);
    assert.deepEqual(said.asked, [], one.verdict);
  }
});

test("a stop holds until it is over or its version is out", onUnix, () => {
  const of = (kept, published = []) => {
    const said = calling(`console.log(JSON.stringify(stopOf({ id: "kanban", repositoryId: 7 }, ${JSON.stringify(published)})));`, kept);
    assert.equal(said.status, 0, said.stderr);
    return JSON.parse(said.stdout);
  };
  assert.deepEqual(of(stop()), stop());
  assert.equal(of(stop({ over: true })), null);
  assert.equal(of(undefined), null);
  assert.equal(of(stop(), [{ id: "kanban", version: "1.0.0" }]), null);
  assert.deepEqual(of(stop(), [{ id: "kanban", version: "0.9.0" }, { id: "board", version: "1.0.0" }]), stop());
});

test("when GitHub does not say whether it was stopped, nothing goes on as if it was not", onUnix, () => {
  for (const status of [500, 403]) {
    const said = calling('stopOf({ id: "kanban", repositoryId: 7 });', status);
    assert.notEqual(said.status, 0, String(status));
    assert.match(said.stderr, new RegExp(`HTTP ${status}`));
  }
});

const told = (kept, repositoryId = 7) => gh(kept, { WAITING: JSON.stringify([{ id: "kanban", version: "1.0.0", repositoryId, pull: 3, head: HEAD }]) }, [fileURLToPath(new URL("stops.mjs", import.meta.url))]);

test("what was told of a new commit is noted in its stop, which holds", onUnix, () => {
  written(told(stop()), stop({ told: HEAD }), "chore(results): kanban 1.0.0 has a new commit", "old");
  nothing(told(stop({ over: true })), "over");
  nothing(told(undefined), "no stop");
  nothing(told(stop(), 8), "another repository");
});
