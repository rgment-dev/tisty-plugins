import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { added, caseAt } from "./cases.mjs";

const scratch = mkdtempSync(join(tmpdir(), "tisty-cases-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

writeFileSync(join(scratch, "gitconfig"), "");
const ISOLATED = { ...process.env, GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };

const [HEAD, NEXT, COMMIT] = ["b".repeat(40), "c".repeat(40), "a".repeat(40)];
const [PRINT, ANOTHER] = ["1".repeat(64), "2".repeat(64)];
const MARK = "MARKER";
const CASE = "cases/kanban/1.1.0.json";
const answer = (print = PRINT) => ({ v: 1, print, risks: [{ kind: "violet", why: `${MARK} invented words` }], asked: [{ what: "violet", spent: 1 }] });

const git = (at, ...args) => {
  const who = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
  const said = spawnSync("git", ["-C", at, ...who, ...args], { encoding: "utf8", env: ISOLATED });
  assert.equal(said.status, 0, said.stderr);
  return said.stdout.trim();
};
const write = (at, files) => {
  for (const [name, what] of Object.entries(files)) {
    mkdirSync(dirname(join(at, name)), { recursive: true });
    writeFileSync(join(at, name), typeof what === "string" ? what : JSON.stringify(what));
  }
  return at;
};

let count = 0;
const world = (answers = { [`${PRINT}.json`]: answer() }) => {
  const at = join(scratch, `world-${(count += 1)}`);
  const origin = join(at, "origin.git");
  mkdirSync(origin, { recursive: true });
  git(origin, "init", "--quiet", "--bare", "--initial-branch=main");
  const clone = (name) => {
    git(at, "clone", "--quiet", origin, name);
    return join(at, name);
  };
  const seed = clone("seed");
  write(seed, { "README.md": "private\n" });
  git(seed, "add", "--all");
  git(seed, "commit", "--quiet", "-m", "seed");
  git(seed, "push", "--quiet", "origin", "HEAD:main");
  mkdirSync(join(at, "answers"));
  write(join(at, "answers"), answers);
  return { at, origin, review: clone("review"), answers: join(at, "answers"), clone };
};

const ENV = { ID: "kanban", VERSION: "1.1.0", HEAD, COMMIT, REPOSITORY: "ana/kanban", PULL: "7", PRINT, MODERATOR: "true", RUN: "900" };
const cases = (args, env = {}) => {
  const said = spawnSync("node", [fileURLToPath(new URL("cases.mjs", import.meta.url)), ...args], { encoding: "utf8", env: { ...ISOLATED, ...ENV, ...env } });
  return { status: said.status, stdout: said.stdout, stderr: said.stderr };
};
const answered = (it, env) => cases(["answered", it.review, it.answers], env);
const ok = (said) => assert.deepEqual([said.status, said.stdout, said.stderr], [0, "ok\n", ""]);
const refused = (said, why) => assert.deepEqual([said.status, said.stdout, said.stderr], [1, "", "x  the private repository could not be written\n"], why);

const kept = ({ origin }, path) => JSON.parse(git(origin, "show", `main:${path}`));
const all = ({ origin }) => git(origin, "ls-tree", "-r", "--name-only", "main").split("\n").sort();
const commits = ({ origin }) => Number(git(origin, "rev-list", "--count", "main"));
const last = ({ origin }) => git(origin, "show", "--name-only", "--format=%s%n%an <%ae>", "main").split("\n").filter(Boolean);

test("the answer and its case go in one commit", () => {
  const it = world();
  ok(answered(it));
  assert.equal(commits(it), 2);
  assert.deepEqual(last(it), ["answer: kanban 1.1.0", "tisty-plugins <tisty-plugins@users.noreply.github.com>", `answers/${PRINT}.json`, CASE]);
  assert.deepEqual(kept(it, `answers/${PRINT}.json`), answer());
  const { tries, ...one } = kept(it, CASE);
  assert.deepEqual(one, { v: 1, id: "kanban", version: "1.1.0" });
  const [{ at, ...tried }] = tries;
  assert.ok(Date.parse(at) > 0);
  assert.deepEqual(tried, { pull: 7, head: HEAD, repository: "ana/kanban", commit: COMMIT, run: "900", print: PRINT, risks: answer().risks, asked: ["violet"] });
});

test("an answer that asks for no moderator is kept with no case", () => {
  const it = world();
  ok(answered(it, { MODERATOR: "false" }));
  assert.deepEqual(all(it), ["README.md", `answers/${PRINT}.json`]);
});

test("a version has one file of its case, with each try in it", () => {
  const it = world({ [`${PRINT}.json`]: answer(), [`${ANOTHER}.json`]: answer(ANOTHER) });
  ok(answered(it));
  ok(answered(it, { HEAD: NEXT, RUN: "901" }));
  ok(answered(it, { PRINT: ANOTHER, RUN: "902" }));
  ok(cases(["waiting", it.review], { WAITING: JSON.stringify([{ id: "kanban", version: "1.1.0", pull: 7, head: "d".repeat(40) }]) }));
  assert.deepEqual(all(it).filter((one) => one.startsWith("cases/")), [CASE]);
  assert.deepEqual(kept(it, CASE).tries.map((one) => [one.head, one.print ?? null]), [[HEAD, PRINT], [NEXT, PRINT], [HEAD, ANOTHER], ["d".repeat(40), null]]);
  assert.deepEqual(Object.keys(kept(it, CASE).tries.at(-1)).sort(), ["at", "head", "pull"]);
});

test("the same commit with the same print is not written twice", () => {
  const it = world();
  ok(answered(it));
  const before = commits(it);
  ok(answered(it, { RUN: "901" }));
  assert.equal(commits(it), before);
  assert.equal(kept(it, CASE).tries.length, 1);
  const one = { id: "kanban", version: "1.1.0", head: HEAD, print: PRINT };
  assert.equal(added(added(null, one), one).tries.length, 1);
  const waited = { id: "kanban", version: "1.1.0", head: HEAD };
  assert.equal(added(added(null, waited), { ...waited, at: "later" }).tries.length, 1);
});

test("an answer that failed goes to failed/, and never to answers/", () => {
  const it = world({ [`${PRINT}.failed.json`]: { v: 1, why: `${MARK} it did not end` } });
  ok(answered(it, { MODERATOR: "false" }));
  assert.deepEqual(all(it), ["README.md", `failed/${PRINT}-900.json`]);
  assert.equal(kept(it, `failed/${PRINT}-900.json`).why, `${MARK} it did not end`);
});

test("answers that could not be read have a case, told again in each run, and hide no risk found later", () => {
  const it = world({ [`${PRINT}.failed.json`]: { v: 1, why: `${MARK} it could not be read` } });
  ok(answered(it));
  assert.deepEqual(last(it).slice(2).sort(), [CASE, `failed/${PRINT}-900.json`].sort());
  const [tried] = kept(it, CASE).tries;
  assert.deepEqual([tried.head, tried.print, tried.run, tried.unread, tried.risks], [HEAD, PRINT, "900", true, undefined]);
  ok(answered(it, { RUN: "901" }));
  write(it.answers, { [`${PRINT}.json`]: answer() });
  ok(answered(it, { RUN: "902" }));
  assert.deepEqual(kept(it, CASE).tries.map((one) => [one.run, one.unread ?? false]), [["900", true], ["901", true], ["902", false]]);
  assert.equal(added(added(null, { ...tried, id: "kanban", version: "1.1.0" }), { ...tried, id: "kanban", version: "1.1.0" }).tries.length, 1);
});

test("a moderator asked for with no answer to show fails, and nothing is delivered", () => {
  for (const [why, answers] of [["nothing", {}], ["of another print", { [`${ANOTHER}.json`]: answer(ANOTHER) }]]) {
    const it = world(answers);
    refused(answered(it), why);
    assert.equal(commits(it), 1, why);
  }
});

test("when another pushed first it is tried again, and neither loses its own", () => {
  const it = world();
  const other = it.clone("other");
  const theirs = { v: 1, id: "kanban", version: "1.1.0", tries: [{ pull: 7, head: NEXT, at: "2026-07-01T00:00:00Z" }] };
  write(other, { [CASE]: theirs, "cases/board/2.0.0.json": { id: "board" } });
  git(other, "add", "--all");
  git(other, "commit", "--quiet", "-m", "theirs");
  git(other, "push", "--quiet", "origin", "HEAD:main");
  ok(answered(it));
  assert.equal(commits(it), 3);
  assert.deepEqual(last(it).slice(2), [`answers/${PRINT}.json`, CASE]);
  assert.deepEqual(kept(it, CASE).tries.map((one) => one.head), [NEXT, HEAD]);
  assert.deepEqual(kept(it, "cases/board/2.0.0.json"), { id: "board" });
});

test("when it cannot push it ends with 1, and says nothing of the answer", () => {
  const it = world();
  git(it.review, "remote", "set-url", "--push", "origin", join(it.at, "nowhere.git"));
  refused(answered(it), "no push");
  assert.equal(commits(it), 1);
});

test("an answer that cannot be read ends with 1, and none of its text is said", () => {
  for (const [why, text] of [["not JSON", `${MARK} {`], ["no asked", JSON.stringify({ risks: [MARK] })]]) {
    const it = world({ [`${PRINT}.json`]: text });
    refused(answered(it), why);
    assert.equal(commits(it), 1, why);
  }
});

test("an id, a version, a head, a pull or a print of an odd shape fails, and writes nothing out of cases/", () => {
  const odd = {
    ID: ["", "..", "../out", "a/b", "a\\b", "Kanban", "-kanban"],
    VERSION: ["", "..", "../../out", "1.0", "v1.0.0", "1.0.0/x", "1.0.0\n"],
    HEAD: ["", "main", "../x", HEAD.slice(1), `${HEAD}0`, HEAD.toUpperCase()],
    PULL: ["x", "1.5"],
    PRINT: ["", "../x", "a".repeat(63), "A".repeat(64)],
  };
  const it = world();
  const around = () => [readdirSync(it.at).sort(), readdirSync(scratch).filter((one) => !one.startsWith("world-")).sort()];
  const before = around();
  for (const [name, values] of Object.entries(odd)) {
    for (const value of values) {
      refused(answered(it, { [name]: value }), `${name}=${JSON.stringify(value)}`);
      assert.equal(commits(it), 1, `${name}=${JSON.stringify(value)}`);
      rmSync(join(it.review, "answers"), { recursive: true, force: true });
      assert.equal(existsSync(join(it.review, "cases")), false, `${name}=${JSON.stringify(value)}`);
    }
  }
  assert.deepEqual(around(), before);
  const waiting = (one) => cases(["waiting", it.review], { WAITING: JSON.stringify([{ id: "kanban", version: "1.1.0", pull: 7, head: HEAD, ...one }]) });
  for (const one of [{ id: "../out" }, { version: "../../out" }, { head: "main" }, { pull: "7" }]) refused(waiting(one), JSON.stringify(one));
  refused(cases(["waiting", it.review], { WAITING: MARK }), "not JSON");
  assert.equal(commits(it), 1);
});

test("the case of a version is found by its title", () => {
  assert.equal(caseAt({ id: "kanban", version: "1.0.0-rc.1" }), "https://github.com/rgment-dev/tisty-plugins-review/issues?q=in%3Atitle%20%22kanban%201.0.0-rc.1%22");
});

const probe = (env, why) => {
  const it = world();
  const said = answered(it, env);
  assert.deepEqual([said.status, said.stdout, all(it)], [1, "", ["README.md"]], why);
};

test("an id that is none is refused even when the version would complete its tag", () => {
  probe({ ID: "kanban-v1.0.0", VERSION: "rc" }, "ID=kanban-v1.0.0 VERSION=rc");
});

test("a commit of the source that is no commit is refused", () => {
  for (const COMMIT of ["../x", "main"]) probe({ COMMIT }, `COMMIT=${COMMIT}`);
});

test("an odd id is refused when no case is asked for too", () => {
  probe({ ID: "../out", MODERATOR: "false" }, "ID=../out MODERATOR=false");
});
