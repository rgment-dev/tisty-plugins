import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const scratch = mkdtempSync(join(tmpdir(), "tisty-pull-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const onUnix = { skip: process.platform === "win32" && "a script cannot stand for gh.exe on Windows" };

const HEAD = "b".repeat(40);
const PATH = "repos/rgment-dev/Tisty/pulls/7";
const MARK = "MARKER";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const pull = (more = {}) => ({ number: 7, body: `${MARK} says what it does`, head: { sha: HEAD }, ...more });

let count = 0;
const reading = (answer, env = {}) => {
  const at = join(scratch, `gh-${(count += 1)}`);
  mkdirSync(at, { recursive: true });
  writeFileSync(
    join(at, "gh"),
    `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(join(at, "asked"))}, args.join(" ") + "\\n");
const answer = ${JSON.stringify(answer)};
if (args[2] !== ${JSON.stringify(PATH)}) { console.error("unexpected: " + args[2]); process.exit(1); }
if (typeof answer === "number") {
  process.stdout.write(JSON.stringify({ message: ${JSON.stringify(MARK)} }));
  console.error("gh: Refused (HTTP " + answer + ") ${MARK}");
  process.exit(1);
}
process.stdout.write(JSON.stringify(answer));
`,
  );
  chmodSync(join(at, "gh"), 0o755);
  for (const name of ["asked", "output"]) writeFileSync(join(at, name), "");
  const out = join(at, "pull.md");
  const said = spawnSync("node", [fileURLToPath(new URL("pull.mjs", import.meta.url)), out], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${at}${delimiter}${process.env.PATH}`, GITHUB_OUTPUT: join(at, "output"), PULL: "7", HEAD, ...env },
  });
  return {
    status: said.status,
    stdout: said.stdout,
    stderr: said.stderr,
    output: readFileSync(join(at, "output"), "utf8"),
    bytes: existsSync(out) ? readFileSync(out) : null,
    asked: readFileSync(join(at, "asked"), "utf8"),
  };
};
const written = (body, expected) => {
  const said = reading(pull({ body }));
  assert.equal(said.status, 0, said.stderr);
  assert.deepEqual(said.bytes, expected);
  assert.equal(said.output, `pull=${sha256(expected)}\n`);
  assert.equal(said.stdout, `ok ${expected.length} bytes\n`);
  assert.equal(said.stderr, "");
  assert.equal(said.asked, `api --method=GET ${PATH}\n`);
};

test("the body is left byte by byte in the file, and only its hash in the output", onUnix, () => {
  const body = `${MARK} añade búsqueda 🚀\r\nwith \`code\` and \`\`\`\nfences\n$(touch x) \${HOME} "quoted" 'and' \\n\n::set-output name=pull::0\n::add-mask::x\npull=0\nEOF\n\n`;
  written(body, Buffer.from(body, "utf8"));
});

test("a pull request with no body leaves an empty file and the hash of no bytes", onUnix, () => {
  assert.equal(sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  written(null, Buffer.alloc(0));
  written("", Buffer.alloc(0));
});

const refused = (said, why, expected) => {
  assert.notEqual(said.status, 0, why);
  assert.match(said.stderr, expected, why);
  assert.equal(said.bytes, null, why);
  assert.equal(said.output, "", why);
  assert.doesNotMatch(`${said.stdout}${said.stderr}`, new RegExp(MARK), why);
};

test("an answer of GitHub that is an error fails, and writes nothing", onUnix, () => {
  for (const status of [500, 403, 404]) refused(reading(status), String(status), /GitHub did not give the pull request/);
});

test("a pull request that has another commit now is not read", onUnix, () => {
  for (const sha of ["c".repeat(40), HEAD.slice(0, 7), ""]) refused(reading(pull({ head: { sha } })), sha, /has another commit now/);
});

test("a body that is not text fails, and writes nothing", onUnix, () => {
  const cases = { number: 7, object: { text: MARK }, list: [MARK], boolean: true, missing: undefined };
  for (const [why, body] of Object.entries(cases)) refused(reading(pull({ body })), why, /another shape/);
});

test("what is not the number of a pull request asks GitHub nothing", () => {
  for (const PULL of ["", "0", "07", "-7", "7a", " 7", "7\n8", "7/../8", "seven"]) {
    const said = reading(pull(), { PULL });
    refused(said, JSON.stringify(PULL), /name a pull request by its number/);
    assert.equal(said.asked, "", PULL);
  }
});
