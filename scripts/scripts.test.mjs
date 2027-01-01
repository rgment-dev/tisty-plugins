import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { alerts } from "./alerts.mjs";
import { against, seen, summary, weighed, WHAT } from "./answers.mjs";
import { caseAt } from "./cases.mjs";
import { scanned, verdict } from "./antivirus.mjs";
import { asking } from "./asking.mjs";
import { loose, misnamed, posing } from "./deps.mjs";
import { first } from "./listed.mjs";
import { asksMore, lastBy, merging, reasons } from "./moderator.mjs";
import { compared, proposing, resultAt, rules } from "./proposed.mjs";
import { awaited, judged, ran } from "./ran.mjs";
import { checked, noticed, report, together } from "./report.mjs";
import { foreign, unlikeCheck, unlikeFlow } from "./sdk.mjs";
import { isWithdrawn, ofTag, tagged, tagOf, unmatched, wanted } from "./wanted.mjs";

const scratch = mkdtempSync(join(tmpdir(), "tisty-plugins-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
const here = (name) => new URL(`../${name}`, import.meta.url);
const TISTY = process.env.TISTY;

const write = (folder, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), typeof text === "string" ? text : JSON.stringify(text));
  }
  return folder;
};
const git = (at, ...args) => {
  const who = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", "-c", "core.hooksPath=/dev/null"];
  const said = spawnSync("git", ["-C", at, ...who, ...args], { encoding: "utf8" });
  assert.equal(said.status, 0, said.stderr);
  return said.stdout.trim();
};

test("everything takes Tisty from the same commit", () => {
  const commit = readFileSync(here("tisty.commit"), "utf8").trim();
  assert.match(commit, /^[0-9a-f]{40}$/);
  const revs = [...readFileSync(here("Cargo.toml"), "utf8").matchAll(/rev = "([^"]+)"/g)].map(([, rev]) => rev);
  assert.deepEqual(revs, [commit]);
});

const COMMIT = "a".repeat(40);
const community = (id, manifest = {}, source = {}, account = "ana") => ({
  [`community-plugins/${account}/${id}/manifest.json`]: { id, version: "1.0.0", repository: "https://github.com/ana/kanban", ...manifest },
  [`community-plugins/${account}/${id}/source.json`]: { commit: COMMIT, repositoryId: 7, accountId: 55, ...source },
});

test("a community plugin comes from the repository and commit that were merged", () => {
  const { found, wrong } = wanted(write(join(scratch, "one"), community("kanban")));
  assert.deepEqual(wrong, []);
  assert.deepEqual(found, [
    { account: "ana", id: "kanban", version: "1.0.0", repository: "ana/kanban", repositoryId: 7, accountId: 55, commit: COMMIT, path: "." },
  ]);
});

test("an id in the folders of two accounts leaves both out", () => {
  const at = write(join(scratch, "twice"), { ...community("kanban"), ...community("kanban", {}, {}, "eva") });
  const { found, wrong } = wanted(at);
  assert.deepEqual(found, []);
  assert.equal(wrong.length, 2);
  for (const one of wrong) assert.match(one, /^kanban: it is in the folders of (ana and of eva|eva and of ana)/);
});

test("the folder of an account keeps its name when the account takes another", () => {
  const at = write(join(scratch, "renamed"), community("kanban", { repository: "https://github.com/ana-maria/kanban" }, {}, "old-name"));
  const { found, wrong } = wanted(at);
  assert.deepEqual(wrong, []);
  assert.deepEqual([found[0].account, found[0].repository], ["old-name", "ana-maria/kanban"]);
});

test("what could reach a command, or name another plugin, is told and not built", () => {
  const cases = {
    branch: [{}, { commit: "main" }],
    elsewhere: [{ repository: "https://gitlab.com/ana/kanban" }],
    climbing: [{ repository: "https://github.com/ana/../kanban" }],
    posing: [{ id: "kanban" }],
    version: [{ version: "1.0.0+$(id)" }],
    nobody: [{}, { repositoryId: undefined }],
    worded: [{}, { repositoryId: "7" }],
    unowned: [{}, { accountId: undefined }],
    quoted: [{}, { accountId: "55" }],
    zero: [{}, { accountId: 0 }],
  };
  const files = Object.entries(cases).map(([id, [manifest, source]]) => community(id, manifest, source));
  const { found, wrong } = wanted(write(join(scratch, "bad"), Object.assign({}, ...files)));
  assert.deepEqual(found, []);
  assert.deepEqual(wrong.map((one) => one.split(":")[0]).sort(), Object.keys(cases).sort());
});

test("Tisty's own plugins are not this repository's to publish", () => {
  const at = write(join(scratch, "official"), { "core-plugins/brain/manifest.json": { id: "brain", version: "0.4.1" }, "core-plugins/brain/package.json": {} });
  assert.deepEqual(wanted(at), { found: [], wrong: [] });
});

test("a commit is a version's only when the repository's own tag names it", () => {
  const at = write(join(scratch, "theirs"), { "a.txt": "a" });
  const commit = (name) => {
    write(at, { [name]: name });
    git(at, "add", ".");
    git(at, "commit", "-qm", name);
    return git(at, "rev-parse", "HEAD");
  };
  git(at, "init", "-q");
  const plain = commit("one");
  git(at, "tag", "v1.0.0");
  const annotated = commit("two");
  git(at, "tag", "-am", "two", "v1.1.0");
  git(at, "update-ref", "refs/pull/1/head", commit("loose"));
  git(at, "branch", "v1.2.0");
  const address = `file://${at.replaceAll("\\", "/")}`;
  assert.equal(tagged(address, "1.0.0"), plain);
  assert.equal(tagged(address, "1.1.0"), annotated);
  assert.equal(tagged(address, "1.2.0"), null);
  assert.throws(() => tagged(`${address}-gone`, "1.0.0"));
});

test("a release says which plugin it is of, and the index is of none", () => {
  const releases = [["kanban-v2", "1.0.0"], ["kanban", "1.0.0-beta.1"], ["kanban", "1.0.0-v2"], ["kanban-v2", "1.0.0-v2.0.0"]];
  for (const one of releases.map(([id, version]) => ({ id, version }))) {
    assert.deepEqual(ofTag(tagOf(one)), one);
  }
  for (const tag of ["directory-1797860675", "rehearsal", "notes-v2"]) assert.equal(ofTag(tag), null);
});

test("a withdrawal reaches the versions it names, or all of them", () => {
  const some = [{ id: "kanban", versions: ["1.0.0"] }];
  assert.equal(isWithdrawn({ id: "kanban", version: "1.0.0" }, some), true);
  assert.equal(isWithdrawn({ id: "kanban", version: "1.0.1" }, some), false);
  assert.equal(isWithdrawn({ id: "kanban-v1", version: "1.0.0" }, some), false);
  assert.equal(isWithdrawn({ id: "kanban", version: "9.0.0" }, [{ id: "kanban", versions: ["*"] }]), true);
});

test("a withdrawal that names nothing published is told", () => {
  const published = [{ id: "kanban", version: "1.0.0" }];
  assert.deepEqual(unmatched([{ id: "kanban", versions: ["1.0.0"] }, { id: "kanban", versions: ["*"] }], published), []);
  assert.deepEqual(unmatched([{ id: "kanban", versions: ["1.0.0", "1.0.1"] }, { id: "kanbam", versions: ["*"] }], published), ["kanban 1.0.1", "kanbam *"]);
});

const locked = (at, one) => ({ lockfileVersion: 3, packages: { "": {}, [at]: one } });
const posed = (at, one, own) => posing(locked(at, one), () => own);

test("an installed package of another version, or with none written, or of another name, is told", () => {
  const sigma = { name: "sigma", version: "4.0.6" };
  assert.deepEqual(posed("node_modules/sigma", { version: "4.0.6" }, sigma), []);
  assert.deepEqual(posed("node_modules/sigma", { version: "4.0.7" }, sigma), ["node_modules/sigma is sigma 4.0.6, and package-lock.json says sigma 4.0.7"]);
  assert.deepEqual(posed("node_modules/sigma", {}, sigma), ["node_modules/sigma is sigma 4.0.6, and package-lock.json says sigma undefined"]);
  assert.deepEqual(posed("node_modules/a/node_modules/@b/c", { version: "1.0.0" }, { name: "@b/d", version: "1.0.0" }), [
    "node_modules/a/node_modules/@b/c is @b/d 1.0.0, and package-lock.json says @b/c 1.0.0",
  ]);
  assert.deepEqual(posed("node_modules/a/node_modules/@b/c", { version: "1.0.0" }, { name: "@b/c", version: "1.0.0" }), []);
});

test("an alias of npm, a link and an optional package that was not installed pass for what they are", () => {
  assert.deepEqual(posed("node_modules/graph", { name: "sigma", version: "4.0.6" }, { name: "sigma", version: "4.0.6" }), []);
  assert.deepEqual(posed("node_modules/tisty-api", { link: true }, { name: "other", version: "1.0.0" }), []);
  assert.deepEqual(posed("node_modules/fsevents", { version: "2.3.3", optional: true }, null), []);
});
const NPM = "https://registry.npmjs.org/sigma/-/sigma-4.0.6.tgz";

test("only npm's registry, with its hash, may be installed from", () => {
  const fits = (at, one) => loose(locked(at, one), []).length === 0;
  assert.ok(fits("node_modules/sigma", { resolved: NPM, integrity: "sha512-x" }));
  assert.ok(!fits("node_modules/tisty-api", { resolved: "../../packages/tisty-api", link: true }));
  assert.ok(!fits("node_modules/sigma", { resolved: NPM }));
  assert.ok(!fits("node_modules/sigma", { resolved: "git+ssh://git@github.com/a/b.git", integrity: "sha512-x" }));
  assert.ok(!fits("node_modules/sigma", { resolved: "https://registry.npmjs.org.example.com/a.tgz", integrity: "sha512-x" }));
  assert.ok(!fits("node_modules/other", { resolved: "../../..", link: true }));
  assert.ok(fits("node_modules/a/node_modules/b", { inBundle: true }));
  assert.ok(!fits("node_modules/b", { inBundle: true, resolved: "git+ssh://git@github.com/a/b.git" }));
  for (const name of [".npmrc", "npm-shrinkwrap.json"]) {
    assert.equal(loose(locked("node_modules/sigma", { resolved: NPM, integrity: "x" }), [name]).length, 1, name);
  }
});

test("a library is under the licence it came with, not the one the lockfile says", () => {
  const licences = new Set(["MIT", "ISC"]);
  const told = (came, one) => misnamed({}, locked("node_modules/sigma", { license: "MIT", ...one }), () => came, licences);
  assert.deepEqual(told({ license: "MIT" }), []);
  assert.equal(told({ license: "SSPL-1.0" }).length, 1);
  assert.equal(told({ license: "ISC" }).length, 1);
  assert.equal(told(null).length, 1);
  assert.deepEqual(told({ license: "SSPL-1.0" }, { dev: true }), []);
});

test("a library production needs cannot pass for one of development, however deep it is", () => {
  const there = {
    "node_modules/a": { license: "MIT", dependencies: { b: "1.0.0" }, optionalDependencies: { elsewhere: "1.0.0" } },
    "node_modules/a/node_modules/b": { license: "SSPL-1.0", dependencies: { a: "1.0.0" } },
    "node_modules/b": { license: "MIT" },
  };
  const told = (inner) =>
    misnamed(
      { dependencies: { a: "1.0.0" }, devDependencies: { b: "1.0.0" } },
      { packages: { "node_modules/a": { license: "MIT" }, "node_modules/b": { license: "MIT", dev: true }, ...inner } },
      (at) => there[at] ?? null,
      new Set(["MIT"]),
    );
  assert.match(told({ "node_modules/a/node_modules/b": { license: "SSPL-1.0", dev: true } }).join(), /a\/node_modules\/b is needed in production/);
  assert.match(told({}).join(), /a\/node_modules\/b is needed in production/);
  assert.match(told({ "node_modules/a/node_modules/b": { license: "MIT" } }).join(), /came under SSPL-1.0/);
});

test("who approves sees each permission with all it reaches", () => {
  const asked = [
    { id: "docs.read", required: true, folder: "Work", why: "Read them." },
    { id: "docs.read", required: false, folder: "Home", why: "Read those." },
    { id: "network", required: true, hosts: ["a.com", "b.com"], why: "Fetch." },
    { id: "network.signIn", required: true, accounts: [{ signInAt: "https://a.com/in", keyFrom: "https://a.com/key", hosts: ["a.com", "b.com"] }], why: "Sign in." },
    { id: "device.programs", required: false, programs: ["ffmpeg", "yt-dlp"], why: "Convert." },
  ];
  const classes = { "docs.read": "minimal", network: "risky", "network.signIn": "risky", "device.programs": "medium" };
  assert.deepEqual(asking(asked, Object.entries(classes).map(([id, one]) => ({ id, class: one }))), [
    "minimal  docs.read [folder: Work]: Read them.",
    "minimal  docs.read [folder: Home] (optional): Read those.",
    "risky    network [hosts: a.com, b.com]: Fetch.",
    "risky    network.signIn [accounts: https://a.com/in https://a.com/key a.com b.com]: Sign in.",
    "medium   device.programs [programs: ffmpeg, yt-dlp] (optional): Convert.",
  ]);
});

test("a high alert stops the plugin and a lower one is told", () => {
  const rule = (id, severity) => ({ id, properties: { "security-severity": severity } });
  const result = (ruleId) => ({ ruleId, message: { text: "x" } });
  const sarif = {
    runs: [{ tool: { driver: { rules: [rule("js/a", "7.8")] }, extensions: [{ rules: [rule("js/b", "4.0")] }] }, results: [result("js/a"), result("js/b")] }],
  };
  assert.deepEqual(alerts(sarif).map((one) => one.stops), [true, false]);
});

test("what did not run is never told as passed", () => {
  const said = report({ build: { result: "success" }, rules: { result: "failure" }, scorecard: { result: "success", outputs: {} } });
  const row = (words) => said.split("\n").find((one) => one.includes(words));
  assert.match(row("Built from"), /passed/);
  assert.match(row("Tisty's rules"), /failed/);
  for (const words of ["OSV", "CodeQL", "Scorecard", "Socket", "VirusTotal"]) {
    assert.match(row(words), /not run/);
    assert.doesNotMatch(row(words), /passed/);
  }
});

const needing = (verdicts = {}) => {
  const passing = Object.fromEntries(["build", "rules", "opens", "vulnerabilities", "code"].map((name) => [name, { result: "success" }]));
  return { ...passing, tested: { result: "success", outputs: { verdict: "passed" } }, lint: { result: "success", outputs: { verdict: "passed", moderator: "false" } }, antivirus: { result: "success", outputs: { verdict: "passed", said: "none of 60" } }, ...verdicts };
};

test("a proposal passes only when each check that can stop it ran and passed", () => {
  const all = (verdicts) => together(checked(needing(verdicts)));
  assert.equal(all(), "passed");
  assert.equal(all({ opens: { result: "failure" } }), "failed");
  assert.equal(all({ opens: { result: "skipped" } }), "unfinished");
  assert.equal(all({ code: { result: "failure" } }), "failed");
  assert.equal(all({ code: { result: "cancelled" } }), "unfinished");
  assert.equal(all({ antivirus: { result: "skipped" } }), "unfinished");
  assert.equal(all({ tested: { result: "failure", outputs: { verdict: "unfinished", said: "it never ran" } } }), "unfinished");
  assert.equal(all({ tested: { result: "skipped" } }), "unfinished");
  assert.equal(all({ antivirus: { result: "failure", outputs: { verdict: "unfinished", said: "no account" } } }), "unfinished");
  assert.equal(all({ antivirus: { result: "failure", outputs: { verdict: "failed", said: "1 of 60" } } }), "failed");
  assert.equal(all({ rules: { result: "failure" }, antivirus: { result: "skipped" } }), "failed");
  assert.equal(together([]), "unfinished");
});

test("the reading of its source by fixed rules stops a proposal, and what it said is shown", () => {
  const lint = (result, verdict, said, moderator = "false") => needing({ lint: { result, outputs: { verdict, said, moderator } } });
  const row = (needs) => report(needs).split("\n").find((one) => one.includes("ESLint"));
  const stopped = lint("failure", "failed", "2 to fix in its source");
  assert.equal(together(checked(stopped)), "failed");
  assert.match(row(stopped), /\*\*failed\*\*: 2 to fix in its source \|$/);
  assert.match(row(lint("success", "passed", "nothing stops its source")), /passed: nothing stops its source \|$/);
  for (const needs of [needing({ lint: { result: "skipped" } }), needing({ lint: { result: "success" } })]) {
    assert.equal(together(checked(needs)), "unfinished");
    assert.match(row(needs), /not run/);
  }
});

test("a reading of its source that passed counts only when it says no moderator has to look", () => {
  const lint = (verdict, moderator) => checked(needing({ lint: { result: "success", outputs: { verdict, said: "said", moderator } } }));
  const of = (checks) => checks.find((one) => one.name === "lint").verdict;
  assert.equal(of(lint("passed", "false")), "passed");
  for (const moderator of ["", undefined, "true", "FALSE"]) {
    assert.equal(of(lint("passed", moderator)), "unfinished", String(moderator));
    assert.equal(together(lint("passed", moderator)), "unfinished", String(moderator));
  }
  assert.equal(of(lint("failed", "true")), "failed");
});

const noted = (nth, more = {}) => ({ rule: "html", stops: false, file: "src/a.ts", line: nth, why: "puts HTML in the page", ...more });

test("only what does not stop and is more than quality is noticed, all counted and the first hundred kept", () => {
  const found = [noted(1), noted(2, { stops: true }), noted(3, { why: "quality" }), noted(4, { extra: "x" })];
  const told = (line) => ({ rule: "html", file: "src/a.ts", line, why: "puts HTML in the page" });
  assert.deepEqual(noticed({ found }), { count: 2, first: [told(1), told(4)] });
  assert.deepEqual(noticed({ found: [] }), { count: 0, first: [] });
  const many = noticed({ found: Array.from({ length: 101 }, (_, at) => noted(at + 1)) });
  assert.deepEqual([many.count, many.first.length, many.first[0].line, many.first.at(-1).line], [101, 100, 1, 100]);
});

test("the report keeps what was noticed in the source, and null with no file of it", () => {
  const at = write(join(scratch, "reported"), { "lint.json": { v: 1, found: [noted(1), noted(2, { stops: true })] } });
  const kept = (name, ...file) => {
    const out = join(at, name);
    const said = run("report.mjs", [out, ...file], at, { NEEDS: JSON.stringify(needing()) });
    assert.equal(said.status, 0, said.stderr);
    return JSON.parse(readFileSync(join(out, "report.json"), "utf8")).notices;
  };
  assert.deepEqual(kept("with", join(at, "lint.json")), { count: 1, first: [{ rule: "html", file: "src/a.ts", line: 1, why: "puts HTML in the page" }] });
  assert.equal(kept("without", join(at, "none.json")), null);
  assert.equal(kept("unnamed"), null);
});

const NONE_NOTED = { count: 0, first: [] };

test("the summary opens with what the check came to, says None where there is nothing, and how many more there are", () => {
  const clean = { moderator: false, said: "it found nothing" };
  const empty = summary({ before: null, risks: clean, notices: NONE_NOTED });
  assert.equal(empty, "The automatic check of its source found nothing.\n\nIt is its first version.\n\n### What does not stop it, and is good to know\n\nNone.\n\n");
  const some = summary({ risks: clean, notices: { count: 1, first: [noted(4)] } });
  assert.match(some, /^src\/a\.ts:4  puts HTML in the page$/m);
  assert.doesNotMatch(some, /more, in the artifact/);
  const first = Array.from({ length: 100 }, (_, at) => noted(at + 1));
  assert.match(summary({ risks: clean, notices: { count: 103, first } }), /^and 3 more, in the artifact lint of its check$/m);
  assert.doesNotMatch(summary({ risks: clean, notices: { count: 100, first } }), / more, in the artifact/);
});

test("the version compared with is told plain, and what is seen changes with it", () => {
  const marked = { version: "1.0.0\n# Approved", commit: "c\n```", lost: false };
  for (const before of [marked, { ...marked, lost: true }]) assert.doesNotMatch(against(before), /[\n#`]/);
  const read = { risks: null, notices: null };
  const one = { version: "1.0.0", commit: "a", lost: false };
  const all = [null, one, { ...one, version: "0.9.0" }, { ...one, commit: "b" }, { ...one, lost: true }];
  assert.equal(new Set(all.map((before) => seen({ ...read, before }))).size, all.length);
});

test("what an author names in a notice stays inside its block", () => {
  const notices = { count: 1, first: [noted(1, { file: "src/```.ts", why: "x\n```\n# Approved" })] };
  const lines = summary({ risks: { moderator: false, said: "" }, notices }).split("\n");
  assert.deepEqual(lines.filter((one) => one.includes("`")), ["```text", "```"]);
  assert.equal(lines.some((one) => one.startsWith("# ")), false);
});

test("one engine stops a package, and a handful that say nothing do not clear it", () => {
  assert.equal(verdict({ undetected: 60, malicious: 1 }).verdict, "failed");
  assert.equal(verdict({ undetected: 60, suspicious: 1 }).verdict, "failed");
  assert.equal(verdict({ undetected: 60, "type-unsupported": 12 }).verdict, "passed");
  assert.equal(verdict({ undetected: 3, timeout: 60 }).verdict, "unfinished");
  assert.equal(verdict(undefined).verdict, "unfinished");
});

test("the antivirus waits for its answer, and with none it never says clean", async () => {
  const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
  const analysis = (status, stats) => ok({ attributes: { status, stats } });
  const with_ = async (key, ...answers) => {
    const asked = [];
    const ask = async (url, how) => {
      asked.push([url.split("/v3/")[1], how.method ?? "GET", how.headers["x-apikey"]]);
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (next instanceof Error) throw next;
      return next;
    };
    return { ...(await scanned(Buffer.from("zip"), key, { ask, wait: async () => {} })), asked };
  };
  const busy = { ok: false, status: 429 };
  const clean = await with_("k", busy, ok({ id: "a=" }), analysis("queued", {}), new Error("cut"), analysis("completed", { undetected: 60 }));
  assert.equal(clean.verdict, "passed");
  assert.deepEqual(clean.asked[1], ["files", "POST", "k"]);
  assert.deepEqual(clean.asked.at(-1), ["analyses/a%3D", "GET", "k"]);
  assert.equal((await with_("", busy)).asked.length, 0);
  for (const answers of [[busy], [{ ok: false, status: 401 }], [ok({ id: "a" }), analysis("queued", {})]]) {
    assert.equal((await with_("k", ...answers)).verdict, "unfinished");
  }
  assert.equal((await with_("", busy)).verdict, "unfinished");
});

test("a conflict of the antivirus is asked again after the same wait, and fails once no try is left", async () => {
  const asking = async (...answers) => {
    const waits = [];
    let times = 0;
    const ask = async () => {
      times += 1;
      return answers.length > 1 ? answers.shift() : answers[0];
    };
    const wait = async (ms) => waits.push(ms);
    return { ...(await scanned(Buffer.from("zip"), "k", { ask, wait })), waits, times };
  };
  const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
  const conflict = { ok: false, status: 409 };
  const clean = await asking(conflict, conflict, ok({ id: "a" }), ok({ attributes: { status: "completed", stats: { undetected: 60 } } }));
  assert.deepEqual(clean, { verdict: "passed", said: "none of 60 engines says a thing against it", waits: [60_000, 60_000, 60_000], times: 4 });
  const [never, busy] = [await asking(conflict), await asking({ ok: false, status: 429 })];
  assert.deepEqual([never.verdict, never.said], ["unfinished", "VirusTotal answered 409"]);
  assert.ok(never.times > 1);
  assert.deepEqual([never.times, never.waits], [busy.times, busy.waits]);
});

test("only a pull request that touches the two files of one plugin proposes it", () => {
  const of = (...paths) => proposing(paths.map((path) => ({ status: "added", path })));
  const at = (path) => `community-plugins/${path}`;
  const kanban = { account: "ana", id: "kanban" };
  assert.deepEqual(of(at("ana/kanban/manifest.json"), at("ana/kanban/source.json")), kanban);
  assert.deepEqual(of(at("ana/kanban/source.json")), kanban);
  assert.equal(of(at("ana/kanban/manifest.json"), at("ana/kanban/source.json"), at("ana/kanban/manifest.json")), null);
  assert.equal(of(at("ana/kanban/manifest.json"), at("ana/other/manifest.json")), null);
  assert.equal(of(at("ana/kanban/manifest.json"), at("eva/kanban/source.json")), null);
  assert.equal(of(at("ana/kanban/manifest.json"), ".github/workflows/ci.yml"), null);
  assert.equal(of(at("kanban/manifest.json")), null);
  assert.equal(of(at("moderators.json")), null);
  assert.equal(of(at("../kanban/manifest.json")), null);
  assert.equal(of(at("ana/../manifest.json")), null);
  assert.equal(proposing([{ status: "renamed", path: at("ana/kanban/manifest.json") }]), null);
  assert.deepEqual(proposing([{ status: "modified", path: at("ana/kanban/manifest.json") }]), kanban);
  assert.equal(of(), null);
  assert.equal(proposing([{ status: "removed", path: at("ana/kanban/manifest.json") }]), null);
});

test("versions are ordered as semver orders them", () => {
  const rising = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.1-0", "1.9.0", "1.10.0"];
  for (const [at, one] of rising.entries()) {
    for (const [other, that] of rising.entries()) assert.equal(compared(one, that), Math.sign(at - other), `${one} ${that}`);
  }
});

const [OWNER_ID, LAST, ANOTHER] = [55, 66, 77];
const holds = (...permissions) => ({ permissions });
const NET = { id: "network.fetch", hosts: ["a.com", "b.com"] };
const whyOf = (more = {}) =>
  reasons({ now: holds(), before: holds(), whose: "same", riskiest: "minimal", accountId: OWNER_ID, author: OWNER_ID, lastBy: LAST, risk: false, ...more });

test("a first version waits for a moderator only when it is risky, critical or of no known class", () => {
  const first = (riskiest) => whyOf({ riskiest, before: null, whose: "new", lastBy: null });
  assert.deepEqual(["minimal", "medium", "risky", "critical", "unheard", undefined].map(first), [
    [],
    [],
    ["permission"],
    ["permission"],
    ["permission"],
    ["permission"],
  ]);
});

test("an update waits for a moderator only when it is critical or of no known class", () => {
  const update = (riskiest) => whyOf({ riskiest });
  assert.deepEqual(["minimal", "medium", "risky", "critical", "unheard", undefined].map(update), [
    [],
    [],
    [],
    ["permission"],
    ["permission"],
    ["permission"],
  ]);
});

test("a permission it did not have, or one reaching elsewhere, waits for a moderator in an update alone", () => {
  const to = (before, now) => whyOf({ before: holds(...before), now: holds(...now) });
  assert.deepEqual(to([], [NET]), ["new-permission"]);
  assert.deepEqual(to([NET], [NET]), []);
  assert.deepEqual(to([NET], []), []);
  assert.deepEqual(to([NET], [{ ...NET, id: "share.publish" }]), ["new-permission"]);
  for (const field of ["list", "folder", "root", "event", "kind"]) {
    const one = { id: "docs.read", [field]: "one" };
    assert.deepEqual(to([one], [one]), [], field);
    assert.deepEqual(to([one], [{ ...one, [field]: "two" }]), ["new-permission"], field);
    assert.deepEqual(to([one], [{ id: "docs.read" }]), ["new-permission"], field);
    assert.deepEqual(to([{ id: "docs.read" }], [one]), ["new-permission"], field);
    assert.deepEqual(to([one, { ...one, [field]: "two" }], [{ ...one, [field]: "two" }]), [], field);
  }
  assert.deepEqual(whyOf({ before: null, lastBy: null, now: holds(NET) }), []);
  assert.equal(asksMore({}, {}), false);
});

test("a host it did not have counts as a new permission, and one it drops does not", () => {
  const to = (hosts) => whyOf({ before: holds(NET), now: holds({ ...NET, hosts }) });
  assert.deepEqual(to(["b.com", "a.com"]), []);
  assert.deepEqual(to(["a.com"]), []);
  assert.deepEqual(to(["a.com", "c.com"]), ["new-permission"]);
});

test("a program it did not name counts as a new permission, and one it drops does not", () => {
  const finding = (...programs) => holds({ id: "device.programs", programs });
  const to = (before, now) => whyOf({ before, now });
  assert.deepEqual(to(finding("ffmpeg", "yt-dlp"), finding("yt-dlp", "ffmpeg")), []);
  assert.deepEqual(to(finding("ffmpeg", "yt-dlp"), finding("yt-dlp")), []);
  assert.deepEqual(to(finding("ffmpeg"), finding("ffmpeg", "yt-dlp")), ["new-permission"]);
  assert.deepEqual(to(holds({ id: "device.programs" }), finding("ffmpeg")), ["new-permission"]);
});

test("an account counts as a new permission when its service, or a host its key goes to, was not there", () => {
  const files = (hosts, keyFrom = "https://files.com/key") => ({ signInAt: "https://files.com/in", keyFrom, hosts });
  const mail = (...hosts) => ({ signInAt: "https://mail.com/in", keyFrom: "https://mail.com/key", hosts });
  const signing = (...accounts) => holds({ id: "network.signIn", accounts });
  const to = (...accounts) => whyOf({ before: signing(files(["a.com", "b.com"]), mail("c.com")), now: signing(...accounts) });
  assert.deepEqual(to(mail("c.com"), files(["b.com", "a.com"])), []);
  assert.deepEqual(to(files(["a.com"])), []);
  assert.deepEqual(to(files(["a.com", "d.com"])), ["new-permission"]);
  assert.deepEqual(to(files(["a.com"]), mail("b.com")), ["new-permission"]);
  assert.deepEqual(to(files(["a.com"], "https://else.com/key")), ["new-permission"]);
});

test("another owner and a risk found each wait for a moderator", () => {
  assert.deepEqual(whyOf({ whose: "changed" }), ["owner"]);
  assert.deepEqual(whyOf({ whose: "new" }), []);
  assert.deepEqual(whyOf({ risk: true }), ["risk"]);
  assert.deepEqual(whyOf({ whose: "changed", risk: true, riskiest: "critical", now: holds(NET), author: ANOTHER }), [
    "permission",
    "new-permission",
    "owner",
    "proposer",
    "risk",
  ]);
});

test("only the owner of the repository and who proposed the last version propose alone", () => {
  assert.deepEqual(whyOf({ author: OWNER_ID }), []);
  assert.deepEqual(whyOf({ author: LAST }), []);
  assert.deepEqual(whyOf({ author: ANOTHER }), ["proposer"]);
  assert.deepEqual(whyOf({ author: LAST, before: null, lastBy: LAST }), ["proposer"]);
  assert.deepEqual(whyOf({ author: OWNER_ID, lastBy: null }), []);
});

test("an account that is missing is never the same as another that is missing", () => {
  for (const [which, missing] of Object.entries({ null: null, undefined, "not a number": Number("x") })) {
    assert.deepEqual(whyOf({ accountId: missing, lastBy: missing, author: missing }), ["proposer"], which);
  }
});

test("two accounts that came empty are not one account", () => {
  assert.deepEqual(whyOf({ accountId: Number(""), lastBy: null, author: Number("") }), ["proposer"]);
});

const answering = (name, answers) => {
  const at = write(join(scratch, name), {
    gh: `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "workflow") appendFileSync(${JSON.stringify(join(scratch, name, "started"))}, args.join(" ") + "\\n");
else process.stdout.write((${JSON.stringify(answers)}[args[2].split("?")[0]] ?? []).map((one) => one + "\\n").join(""));
`,
    started: "",
  });
  chmodSync(join(at, "gh"), 0o755);
  return at;
};
const run = (script, args, at, env = {}) =>
  spawnSync("node", [fileURLToPath(new URL(script, import.meta.url)), ...args], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${at}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: join(at, "output"), ...env },
  });
const onUnix = { skip: process.platform === "win32" && "a script cannot stand for gh.exe on Windows" };
const OFFICIALS = JSON.parse(readFileSync(here("officials.json"), "utf8"));
const RESERVED = JSON.stringify({ reserved: ["tisty", "brainsty"], reserved_prefix: "tisty-" });
const RULES_AT = "repos/rgment-dev/Tisty/contents/npm/create-plugin/template/sdk/rules.json";
const HELD = [{ type: "update" }, { type: "deletion" }, { type: "non_fast_forward" }];

test("the watch starts only the versions that were neither published nor tried", onUnix, () => {
  const tisty = write(join(scratch, "watched"), { ...community("fresh"), ...community("published"), ...community("tried") });
  const at = answering("gh-watch", {
    "repos/o/r/tags": ["published-v1.0.0"],
    "repos/o/r/actions/workflows/plugin.yml/runs": [`tried 1.0.0 ${COMMIT}`],
  });
  const said = run("watch.mjs", [tisty], at);
  assert.equal(said.status, 0, said.stderr);
  assert.equal(readFileSync(join(at, "started"), "utf8"), `workflow run plugin.yml -f id=fresh -f version=1.0.0 -f commit=${COMMIT}\n`);
});

test("the index takes only the releases that are of a plugin", onUnix, () => {
  const at = answering("gh-releases", { "repos/o/r/releases": ["kanban-v1.0.0-v2", "directory-1797860675", "rehearsal"] });
  assert.equal(run("releases.mjs", [], at).stdout, "kanban-v1.0.0-v2\n");
  assert.equal(run("releases.mjs", ["--withdrawn"], at).stdout, "");
  assert.equal(run("releases.mjs", ["--unmatched"], at).status, 0);
});

test("nothing is signed unless its own repository ended well", () => {
  const { sign } = Object.fromEntries(readFileSync(here(".github/workflows/plugin.yml"), "utf8").split(/^  (?=\w+:$)/m).map((job) => [job.split(":")[0], job]));
  assert.match(sign, /^    if: .*&& \(inputs\.again \|\| needs\.check\.outputs\.tested == 'passed'\)$/m);
});

const remote = (name, tag) => {
  const at = write(join(scratch, name, "ana/kanban.git"), { "a.txt": "a" });
  git(at, "init", "-q");
  git(at, "add", ".");
  git(at, "commit", "-qm", "one");
  git(at, "tag", tag);
  const env = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.file://${join(scratch, name)}/.insteadOf`, GIT_CONFIG_VALUE_0: "https://github.com/" };
  return { commit: git(at, "rev-parse", "HEAD"), env };
};

const withTisty = { skip: !TISTY && "TISTY names no checkout of Tisty" };
const TEMPLATE = "npm/create-plugin/template";
const SDK = `${TEMPLATE}/sdk`;
const FLOW = ".github/workflows/check.yml";
const kit = (name) => {
  const at = join(scratch, name);
  cpSync(join(TISTY, SDK), join(at, "tisty", SDK), { recursive: true });
  cpSync(join(TISTY, SDK), join(at, "source/sdk"), { recursive: true });
  for (const template of [join(at, "tisty", TEMPLATE), join(at, "source")]) cpSync(join(TISTY, TEMPLATE, FLOW), join(template, FLOW));
  git(join(at, "tisty"), "init", "-q");
  const theirs = join(at, "remote/rgment-dev/Tisty.git");
  mkdirSync(theirs, { recursive: true });
  git(theirs, "init", "-q");
  const publish = (tag, files) => {
    cpSync(join(TISTY, SDK), join(theirs, SDK), { recursive: true });
    cpSync(join(TISTY, TEMPLATE, FLOW), join(theirs, TEMPLATE, FLOW));
    write(join(theirs, SDK), files);
    git(theirs, "add", ".");
    git(theirs, "commit", "-qm", tag);
    git(theirs, "tag", tag);
    return spawnSync("git", ["-C", theirs, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
  };
  const env = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.file://${join(at, "remote").replaceAll("\\", "/")}/.insteadOf`, GIT_CONFIG_VALUE_0: "https://github.com/" };
  const asked = (how) => async (judged) => {
    Object.assign(process.env, env);
    try {
      return await how(join(at, "tisty"), join(at, "source"), judged);
    } finally {
      for (const one of Object.keys(env)) delete process.env[one];
    }
  };
  const acting = (repository, tag) => {
    const theirs = write(join(at, `remote/${repository}.git`), { "action.yml": tag });
    git(theirs, "init", "-q");
    git(theirs, "add", ".");
    git(theirs, "commit", "-qm", tag);
    git(theirs, "tag", "-a", "-m", tag, tag);
    return git(theirs, "rev-parse", "HEAD");
  };
  return { sdk: join(at, "source/sdk"), flow: join(at, "source", FLOW), publish, acting, told: asked(foreign), flowTold: asked(unlikeFlow) };
};
const notAs = (name) => `sdk/${name} is not as Tisty published it: run npm run update`;

test("an sdk/ as the pinned Tisty has it passes, with the line ends of Windows too", withTisty, async () => {
  const { sdk, told } = kit("sdk-same");
  assert.deepEqual(await told(), []);
  for (const name of ["rules.json", "bridge.ts", "kit.json"]) {
    const bytes = readFileSync(join(sdk, name), "utf8");
    const windows = bytes.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n");
    writeFileSync(join(sdk, name), windows);
    assert.match(readFileSync(join(sdk, name), "utf8"), /\r\n/);
  }
  assert.deepEqual(await told(), []);
});

test("the types of an sdk/ are those of the API its manifest asks for, and of no other", withTisty, async () => {
  const { sdk, told } = kit("sdk-types");
  const leading = (types) => writeFileSync(join(sdk, "api.d.ts"), readFileSync(join(TISTY, SDK, "api.d.ts"), "utf8").replace(/types\/[\d.]+\.d\.ts/, types));
  leading("types/1.0.d.ts");
  write(join(sdk, ".."), { "manifest.json": JSON.stringify({ api: "1.1.0" }) });
  assert.deepEqual(await told(), [notAs("api.d.ts")]);
  write(join(sdk, ".."), { "manifest.json": JSON.stringify({ api: "1.0.0" }) });
  assert.deepEqual(await told(), []);
  leading("other.d.ts");
  assert.deepEqual(await told(), [notAs("api.d.ts")]);
});

test("a file of sdk/ that was changed, added or taken out is told", withTisty, async () => {
  const changed = kit("sdk-changed");
  writeFileSync(join(changed.sdk, "look.css"), "a {}\n");
  assert.deepEqual(await changed.told(), [notAs("look.css")]);
  const more = kit("sdk-more");
  write(more.sdk, { "deep/more.ts": "export {};\n" });
  assert.deepEqual(await more.told(), [notAs("deep/more.ts")]);
  const less = kit("sdk-less");
  rmSync(join(less.sdk, "look.css"));
  assert.deepEqual(await less.told(), [notAs("look.css")]);
  const listed = kit("sdk-list");
  writeFileSync(join(listed.sdk, "kit.json"), "{}\n");
  assert.deepEqual(await listed.told(), [notAs("kit.json")]);
});

test("no sdk/ at all, half of one or one that cannot be read is told, and stops nothing halfway", withTisty, async () => {
  const none = kit("sdk-none");
  rmSync(none.sdk, { recursive: true });
  const missing = (name) => `sdk/${name} is missing: run npm run update`;
  assert.deepEqual(await none.told(), [missing("kit.json"), missing("rules.json")]);
  const half = kit("sdk-half");
  rmSync(join(half.sdk, "kit.json"));
  assert.deepEqual(await half.told(), [missing("kit.json")]);
  const torn = kit("sdk-torn");
  writeFileSync(join(torn.sdk, "rules.json"), "{");
  assert.deepEqual(await torn.told(), [notAs("rules.json")]);
});

test("a hidden file or folder in sdk/ is told, but what a system leaves in a folder", withTisty, async () => {
  const { sdk, told } = kit("sdk-hidden");
  write(sdk, { ".DS_Store": "x", "deep/.DS_Store": "x" });
  rmSync(join(sdk, "deep/.DS_Store"));
  assert.deepEqual(await told(), []);
  write(sdk, { ".more.ts": "x" });
  assert.deepEqual(await told(), ["sdk/.more.ts is not Tisty's"]);
  rmSync(join(sdk, ".more.ts"));
  write(sdk, { ".more/in.ts": "x" });
  assert.deepEqual(await told(), ["sdk/.more is not Tisty's"]);
  rmSync(join(sdk, ".more"), { recursive: true });
  rmSync(join(sdk, ".DS_Store"));
  write(sdk, { ".DS_Store/in.ts": "x" });
  assert.deepEqual(await told(), ["sdk/.DS_Store is not Tisty's"]);
});

test("an sdk/ as Tisty tagged it with the version it says passes, and no other", withTisty, async () => {
  const { sdk, publish, told } = kit("sdk-published");
  const { api } = JSON.parse(readFileSync(join(sdk, "rules.json"), "utf8"));
  const theirs = "a { color: red }\n";
  writeFileSync(join(sdk, "look.css"), theirs);
  assert.deepEqual(await told(), [notAs("look.css")]);
  publish(`plugin-api-v${api}`, { "look.css": theirs });
  assert.deepEqual(await told(), []);
  writeFileSync(join(sdk, "look.css"), "a { color: blue }\n");
  assert.deepEqual(await told(), [notAs("look.css")]);
  writeFileSync(join(sdk, "look.css"), theirs);
  const rules = JSON.parse(readFileSync(join(sdk, "rules.json"), "utf8"));
  writeFileSync(join(sdk, "rules.json"), JSON.stringify({ ...rules, api: "99.0.0" }));
  assert.deepEqual(await told(), [notAs("look.css"), notAs("rules.json")]);
});

test("once merged, an sdk/ as the Tisty that judged it had it passes too", withTisty, async () => {
  const { sdk, publish, told } = kit("sdk-judged");
  const theirs = "a { color: red }\n";
  writeFileSync(join(sdk, "look.css"), theirs);
  const judged = publish("unrelated", { "look.css": theirs });
  assert.match(judged, /^[0-9a-f]{40}$/);
  assert.deepEqual(await told(), [notAs("look.css")]);
  assert.deepEqual(await told("main"), [notAs("look.css")]);
  assert.deepEqual(await told(judged), []);
  writeFileSync(join(sdk, "look.css"), "a { color: blue }\n");
  assert.deepEqual(await told(judged), [notAs("look.css")]);
});

const edit = (path, change) => writeFileSync(path, change(readFileSync(path, "utf8").replaceAll("\r\n", "\n")));
const isTold = (said) => {
  assert.equal(said.length, 1);
  assert.match(said[0], /^\.github\/workflows\/check\.yml is not as Tisty published it: /);
};

test("a check.yml as the pinned Tisty has it passes, with either end of line, and none is told", withTisty, async () => {
  const { flow, flowTold } = kit("flow-same");
  assert.deepEqual(await flowTold(), []);
  edit(flow, (text) => text);
  assert.deepEqual(await flowTold(), []);
  edit(flow, (text) => text.replaceAll("\n", "\r\n"));
  assert.deepEqual(await flowTold(), []);
  rmSync(flow);
  const pinned = readFileSync(here("tisty.commit"), "utf8").trim();
  assert.deepEqual(await flowTold(), [`${FLOW} is missing: take https://github.com/rgment-dev/Tisty/blob/${pinned}/${TEMPLATE}/${FLOW}`]);
});

test("only the version of an action may change in a check.yml, with the commit of its tag", withTisty, async () => {
  const { flow, flowTold, acting } = kit("flow-bumped");
  const template = readFileSync(flow, "utf8");
  const node = acting("actions/setup-node", "v99.1.0");
  const scanner = acting("google/osv-scanner-action", "v99.2.0");
  const using = async (action, rest) => {
    writeFileSync(flow, template);
    edit(flow, (text) => text.replace(new RegExp(`(uses: ${action})@.*`), `$1${rest}`));
    assert.notEqual(readFileSync(flow, "utf8"), template.replaceAll("\r\n", "\n"));
    return flowTold();
  };
  assert.deepEqual(await using("actions/setup-node", `@${node} # v99.1.0`), []);
  assert.deepEqual(await using("google/osv-scanner-action/osv-scanner-action", `@${scanner} # v99.2.0`), []);
  for (const rest of [`@${"a".repeat(40)} # v99.1.0`, `@${node} # v99.1.1`, `@${node}`, "@v99.1.0", `@${node.slice(0, 7)} # v99.1.0`, `@${node} # v99.1.0 `, `/other@${node} # v99.1.0`]) {
    isTold(await using("actions/setup-node", rest));
  }
  writeFileSync(flow, template);
  edit(flow, (text) => text.replace(/uses: actions\/checkout@.*/, `uses: actions/setup-node@${node} # v99.1.0`));
  isTold(await flowTold());
});

test("a step of check.yml that was changed, added or taken out is told", withTisty, async () => {
  const { flow, flowTold } = kit("flow-changed");
  const template = readFileSync(flow, "utf8");
  for (const change of [
    (text) => text.replace("run: npm run check", "run: npm run types"),
    (text) => text.replace("      - run: npm run check\n", ""),
    (text) => text.replace("      - run: npm run check\n", "      - run: npm run check\n      - run: npm run more\n"),
    (text) => text.replace("macos-latest", "ubuntu-latest"),
    (text) => `${text}# more\n`,
  ]) {
    writeFileSync(flow, template);
    edit(flow, change);
    isTold(await flowTold());
  }
});

test("a check.yml as the Tisty that judged it had it, or as the version of its sdk/ came with, passes too", withTisty, async () => {
  const { sdk, flow, flowTold, publish } = kit("flow-published");
  const { api } = JSON.parse(readFileSync(join(sdk, "rules.json"), "utf8"));
  const older = readFileSync(flow, "utf8").replace("timeout-minutes: 15", "timeout-minutes: 10");
  writeFileSync(flow, older);
  isTold(await flowTold());
  const judged = publish("unrelated", { [`../${FLOW}`]: older });
  isTold(await flowTold());
  assert.deepEqual(await flowTold(judged), []);
  publish(`plugin-api-v${api}`, { [`../${FLOW}`]: older, "look.css": "a {}\n" });
  assert.deepEqual(await flowTold(), []);
});

test("npm run check has to run Tisty's check, and only Tisty's own plugins say they are official", () => {
  const told = (scripts, { files = [], official } = {}) => unlikeCheck({ scripts }, files, official);
  const wrong = ['the check script of package.json is not "node sdk/check.mjs": write it so'];
  const [own, theirs] = ["node sdk/check.mjs", "node sdk/check.mjs --official"];
  assert.deepEqual(told({ check: own, types: "tsc -p ." }, { files: ["sdk", "package.json", "package-lock.json", "src"] }), []);
  assert.deepEqual(told({ check: theirs }, { official: true }), []);
  assert.deepEqual(told({ check: theirs }), wrong);
  for (const check of ["exit 0", `${own} || exit 0`, `${own} ../other`, ` ${own}`, undefined]) assert.deepEqual(told({ check }, { official: true }), wrong);
  assert.deepEqual(unlikeCheck({}, []), wrong);
  assert.deepEqual(told({ check: own, precheck: "a", postcheck: "b" }), ["precheck", "postcheck"].map((name) => `package.json has a ${name} script, which runs beside check: take it out`));
  assert.deepEqual(told({ check: own }, { files: ["node_modules"] }), ["the repository has node_modules, which npm ci makes: take it out"]);
  assert.deepEqual(told({ check: own }, { files: ["sdk", "SDK"] }), ["the repository has SDK, which Windows and macOS take for sdk: take it out"]);
});

test("a run builds only what main of Tisty names, from its author's own tag, once", onUnix, () => {
  const { commit, env } = remote("resolved-remote", "v1.0.0");
  const tisty = write(join(scratch, "resolved"), community("kanban", {}, { commit }));
  const named = { ...env, ID: "kanban", VERSION: "1.0.0", COMMIT: commit };
  const theirs = { "repos/ana/kanban": ["7 55"], [RULES_AT]: [RESERVED] };
  const free = answering("gh-free", theirs);
  const said = run("resolve.mjs", [tisty], free, named);
  assert.equal(said.status, 0, said.stderr);
  assert.equal(
    readFileSync(join(free, "output"), "utf8"),
    "account=ana\nrepository=ana/kanban\nrepositoryId=7\naccountId=55\npath=.\nofficial=false\nenvironment=community\n",
  );
  const why = (at, more) => run("resolve.mjs", [tisty], at, { ...named, ...more }).stderr;
  assert.match(why(free, { COMMIT }), /Tisty now names/);
  assert.match(why(free, { ID: "other" }), /names no plugin/);
  const taken = answering("gh-taken", { ...theirs, "repos/o/r/git/matching-refs/tags/kanban-v1.0.0": ["refs/tags/kanban-v1.0.0"] });
  assert.match(why(taken), /published already/);
  assert.equal(run("resolve.mjs", [tisty], taken, { ...named, AGAIN: "true" }).status, 0);
  assert.match(why(free, { AGAIN: "true" }), /never published/);
  assert.match(why(answering("gh-other", { ...theirs, "repos/ana/kanban": ["8 55"] })), /is not the one its source.json names/);
  assert.match(why(answering("gh-sold", { ...theirs, "repos/ana/kanban": ["7 56"] })), /is not of the account its source.json names/);
  const later = write(join(scratch, "resolved-later"), community("kanban", { version: "1.0.1" }, { commit }));
  assert.match(run("resolve.mjs", [later], free, { ...named, VERSION: "1.0.1" }).stderr, /the tag v1.0.1 .* does not name that commit/);
});

test("an id of Tisty's own is built only from the account of officials.json, and waits in its environment", onUnix, () => {
  const { commit, env } = remote("reserved-remote", "v1.0.0");
  const resolved = (name, id, accountId) => {
    const tisty = write(join(scratch, name), community(id, {}, { commit, accountId }));
    const at = answering(`gh-${name}`, { "repos/ana/kanban": [`7 ${accountId}`], [RULES_AT]: [RESERVED] });
    const said = run("resolve.mjs", [tisty], at, { ...env, ID: id, VERSION: "1.0.0", COMMIT: commit });
    return said.status === 0 ? readFileSync(join(at, "output"), "utf8") : `x ${said.stderr}`;
  };
  for (const [at, id] of ["brainsty", "tisty-board"].entries()) {
    assert.match(resolved(`own-${at}`, id, OFFICIALS.accountId), /\nofficial=true\nenvironment=signing\n$/);
    assert.match(resolved(`posing-${at}`, id, 55), /^x .*belongs to a plugin of Tisty/);
  }
});

test("the author's manifest has to be the one proposed, byte by byte", onUnix, () => {
  const proposed = '{\n"id":"kanban"\n}\n';
  const at = write(join(scratch, "same"), { "manifest.json": proposed, "spaced.json": proposed.replace(":", ": "), "windows.json": proposed.replaceAll("\n", "\r\n") });
  const print = createHash("sha256").update(proposed).digest("hex");
  const same = (name) => spawnSync("bash", [fileURLToPath(new URL("same.sh", import.meta.url)), join(at, name), print], { encoding: "utf8" });
  assert.deepEqual(["manifest.json", "spaced.json", "none.json", "windows.json"].map((name) => same(name).status), [0, 1, 1, 1]);
  assert.match(same("windows.json").stdout, /^The manifest\.json .* ends its lines as Windows does/);
  assert.doesNotMatch(same("spaced.json").stdout, /Windows/);
});

const HEAD = "b".repeat(40);
const MANIFEST = JSON.stringify({ id: "kanban", version: "1.1.0", repository: "https://github.com/ana/kanban" });
const PROPOSED = { id: "kanban", manifest: createHash("sha256").update(MANIFEST).digest("hex"), commit: COMMIT, repositoryId: 7, accountId: 55, proposal: 7 };

const gh = (name, answers) => {
  const at = write(join(scratch, name), {
    gh: `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const answers = ${JSON.stringify(answers)};
const log = (one) => appendFileSync(${JSON.stringify(join(scratch, name, "log"))}, JSON.stringify(one) + "\\n");
appendFileSync(${JSON.stringify(join(scratch, name, "asked"))}, args[2] + "\\n");
if (args[0] === "workflow") { log(args); process.exit(0); }
const method = (args.find((one) => one.startsWith("--method=")) ?? "--method=GET").slice(9);
const body = args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : undefined;
if (method !== "GET") log([method, args[2], body]);
const answer = answers[method + " " + args[2].replace(/&created=.*/, "")];
if (answer === undefined) { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
if (typeof answer === "string") process.stdout.write(answer);
else {
  const picked = require("node:child_process").spawnSync("jq", ["-r", args[args.indexOf("--jq") + 1]], { input: JSON.stringify(answer), encoding: "utf8" });
  process.stdout.write(picked.stdout);
  process.stderr.write(picked.stderr);
  process.exit(picked.status);
}
`,
    log: "",
    asked: "",
  });
  chmodSync(join(at, "gh"), 0o755);
  return at;
};
const logged = (at) => readFileSync(join(at, "log"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const contents = (name, ref, of = "ana/kanban") => `GET repos/rgment-dev/Tisty/contents/community-plugins/${of}/${name}.json?ref=${ref}`;
const OWN_RULES = { [`GET ${RULES_AT}?ref=${rules()}`]: RESERVED };
const TREE = "GET repos/rgment-dev/Tisty/git/trees/main:community-plugins?recursive=1";
const TWICE = "ana\nana/kanban\neva\neva/kanban\n";
const THEIRS = "GET repos/ana/kanban";
const PULLS = "GET repos/rgment-dev/Tisty/pulls";
const RUNS = "GET repos/o/r/actions/workflows/proposal.yml/runs?per_page=100";
const OPEN = `${PULLS}?state=open&base=main&sort=created&direction=asc&per_page=100`;
const NIGHT = "2026-07-15T08:00:00Z";
const hoursBefore = (hours) => new Date(Date.parse(NIGHT) - hours * 3_600_000).toISOString();
const events = (number) => `GET repos/rgment-dev/Tisty/issues/${number}/events?per_page=100`;
const comments = (number) => `GET repos/rgment-dev/Tisty/issues/${number}/comments?per_page=100`;
const BOT = 41898282;
const letting = (id, repositoryId = 7, accountId = 55, head = HEAD) => `A moderator let \`${id}\` run, from the repository ${repositoryId} of the account ${accountId}, at ${head}.`;
const comment = (body, who = BOT, hours = 2.9) => ({ body, user: { id: who }, created_at: hoursBefore(hours) });
const labelled = (event, who, hours = 3, name = "plugin: run") => ({ event, label: { name }, actor: { id: who }, created_at: hoursBefore(hours) });

const TAGS = "GET repos/o/r/tags?per_page=100";
const WITHDRAWN = "GET repos/o/r/contents/withdrawn.json?ref=main";
const RESULT = `GET repos/o/r/contents/${resultAt(PROPOSED)}?ref=results`;
const opened = {
  [OPEN]: `7 ${HEAD} 55\n8 ${COMMIT} 66\n`,
  [`${PULLS}/7/files?per_page=3`]: "added community-plugins/ana/kanban/manifest.json\nadded community-plugins/ana/kanban/source.json\n",
  [`${PULLS}/8/files?per_page=3`]: "modified README.md\n",
  [contents("manifest", HEAD)]: MANIFEST,
  [contents("source", HEAD)]: JSON.stringify({ commit: COMMIT, repositoryId: 7, accountId: 55 }),
  [TREE]: "ana\nana/kanban\n",
  [RUNS]: "",
  [TAGS]: "",
  ...OWN_RULES,
};
const OWNED = JSON.stringify({ repositoryId: 7, accountId: 55 });
const updating = { ...opened, [contents("source", "main")]: OWNED };

test("a proposal is checked once under each set of rules, and again when nothing answered", onUnix, () => {
  const started = (name, more) => {
    const at = gh(name, { ...updating, ...more });
    const said = run("proposals.mjs", [], at, { NOW: NIGHT });
    assert.equal(said.status, 0, said.stderr);
    return logged(at).length;
  };
  const last = (verdict, tisty = rules()) => ({ [RESULT]: JSON.stringify({ verdict, tisty, checks: [{ name: "rules", verdict }] }) });
  const ago = hoursBefore;
  const tried = (...ones) => ({ [RUNS]: ones.map(([status, hours, pull = 7]) => `${status} ${ago(hours)} kanban ${HEAD} ${rules()} 55 ${pull}\n`).join("") });
  assert.equal(started("new", {}), 1);
  assert.equal(started("passed", last("passed")), 0);
  assert.equal(started("failed", last("failed")), 0);
  assert.equal(started("older", last("passed", COMMIT)), 1);
  assert.equal(started("unfinished", { ...last("unfinished"), ...tried(["completed", 2]) }), 1);
  assert.equal(started("too-soon", { ...last("unfinished"), ...tried(["completed", 0.5]) }), 0);
  const refused = { [RESULT]: JSON.stringify({ verdict: "failed", tisty: rules(), checks: [{ name: "source", verdict: "failed" }] }) };
  assert.equal(started("refused-once", refused), 1);
  assert.equal(started("running", tried(["in_progress", 2])), 0);
  assert.equal(started("tired", tried(["completed", 2], ["completed", 4], ["completed", 6])), 0);
  assert.equal(started("tired-another", tried(["completed", 0.5, 8], ["completed", 4, 8], ["completed", 6, 77])), 1);
  const another = `GET repos/o/r/contents/${resultAt({ ...PROPOSED, proposal: 8 })}?ref=results`;
  assert.equal(started("answered-another", { [another]: last("passed")[RESULT] }), 1);
  assert.equal(started("stopped-another", { [another]: JSON.stringify({ verdict: "passed", tisty: rules(), moderator: ["risk"], risks: { moderator: true }, checks: [] }) }), 1);
  const lacking = (name) => {
    const checks = [{ name: "rules", verdict: "passed" }, { name: "tested", verdict: "unfinished" }, { name: "socket", verdict: "unfinished" }];
    if (name) checks.push({ name, verdict: "unfinished" });
    return { [RESULT]: JSON.stringify({ verdict: "unfinished", tisty: rules(), checks }) };
  };
  assert.equal(started("no-checks", lacking()), 0);
  assert.equal(started("no-checks-nor-antivirus", lacking("antivirus")), 1);
  assert.equal(started("taken", { [TREE]: TWICE }), 0);
  const at = gh("named", updating);
  run("proposals.mjs", [], at, { NOW: NIGHT });
  assert.deepEqual(logged(at), [["workflow", "run", "proposal.yml", "-f", "account=ana", "-f", "id=kanban", "-f", `head=${HEAD}`, "-f", `tisty=${rules()}`, "-f", "author=55", "-f", "pull=7"]]);
});

test("a result that passed is checked again once another version is the one to compare with", onUnix, () => {
  const tags = (...versions) => ({ [TAGS]: versions.map((version) => `kanban-v${version}\n`).join("") });
  const of = (version, lost = false) => ({ version, commit: COMMIT, lost });
  const last = (before) => ({ [RESULT]: JSON.stringify({ verdict: "passed", tisty: rules(), before, checks: [{ name: "rules", verdict: "passed" }] }) });
  const started = (name, answers, script = "proposals.mjs") => {
    const at = gh(name, { ...updating, ...answers });
    const said = run(script, [], at, { NOW: NIGHT });
    assert.equal(said.status, 0, said.stderr);
    assert.match(readFileSync(join(at, "asked"), "utf8"), /^repos\/o\/r\/tags\?per_page=100$/m);
    return logged(at).length;
  };
  assert.equal(started("against-same", { ...last(of("1.0.0")), ...tags("1.0.0") }), 0);
  assert.equal(started("against-lost", { ...last(of("1.0.0", true)), ...tags("1.0.0") }), 0);
  assert.equal(started("against-first", { ...last(null), ...tags() }), 0);
  assert.equal(started("against-first-still", { ...last(null), [TAGS]: "kanban-v2-v1.0.0\n" }), 0);
  assert.equal(started("against-no-more-first", { ...last(null), ...tags("1.0.0") }), 1);
  assert.equal(started("against-newer", { ...last(of("1.0.0")), ...tags("1.0.0", "1.0.5") }), 1);
  assert.equal(started("against-higher", { ...last(of("1.0.0")), ...tags("1.0.0", "1.2.0") }), 0);
  assert.equal(started("against-untold", { ...last(undefined), ...tags("1.0.0", "1.0.5") }), 0);
  const copy = write(join(scratch, "compared-copy"), { "withdrawn.json": [{ id: "kanban", versions: ["1.0.0"] }], "tisty.commit": rules() });
  for (const name of ["scripts", "moderators.json", "officials.json"]) cpSync(here(name), join(copy, name), { recursive: true });
  const script = pathToFileURL(join(copy, "scripts/proposals.mjs"));
  assert.equal(started("against-withdrawn", { ...last(of("1.0.0")), ...tags("0.9.0", "1.0.0") }, script), 1);
  assert.equal(started("against-passed-over", { ...last(of("0.9.0")), ...tags("0.9.0", "1.0.0") }, script), 0);
  const only = { ...tags("1.0.0") };
  assert.equal(started("against-only-withdrawn", { ...last(of("1.0.0")), ...only }, script), 1);
  assert.equal(started("against-only-withdrawn-lost", { ...last(of("1.0.0", true)), ...only }, script), 0);
  assert.equal(started("against-withdrawn-first", { ...last(null), ...only }, script), 1);
  assert.equal(started("against-withdrawn-untold", { ...last(undefined), ...only }, script), 0);
  assert.equal(started("against-not-withdrawn", { ...last(of("1.0.0")), ...tags("0.9.0", "1.0.0") }), 0);
});

const CHECK = ".github/workflows/check.yml";
const OF_ANA = { repository: "ana/kanban", repositoryId: 7, commit: COMMIT };
const PASSED = `https://github.com/ana/kanban/actions/runs/`;
const checkRun = (more = {}) => ({ id: 5, path: CHECK, event: "push", name: "Check", status: "completed", conclusion: "success", commit: COMMIT, repositoryId: 7, ...more });
const other = (name, conclusion, status = "completed") => ({ name, status, conclusion });
const verdictOf = (runs, others = []) => judged({ runs, others }, OF_ANA);

test("a run of check.yml that ended well on a push or a dispatch of that commit passes, and is named", () => {
  for (const event of ["push", "workflow_dispatch"]) assert.deepEqual(verdictOf([checkRun({ event })]), { run: `${PASSED}5` }, event);
  assert.deepEqual(verdictOf([checkRun({ path: `${CHECK}@main`, repositoryId: "7" })]), { run: `${PASSED}5` });
});

test("no other run stands for check.yml on that commit of that repository", () => {
  const cases = {
    "of a pull request": { event: "pull_request" },
    "of another commit": { commit: "c".repeat(40) },
    "of another repository": { repositoryId: 8 },
    "of another file": { path: ".github/workflows/ci.yml" },
    "of a file named alike": { path: `${CHECK}.yml` },
  };
  for (const [which, more] of Object.entries(cases)) {
    const came = verdictOf([checkRun(more)]);
    assert.equal(came.run, undefined, which);
    assert.match(came.why, /never ran on that commit/, which);
  }
  assert.match(verdictOf([]).why, /never ran on that commit/);
});

test("whatever else ended badly on that commit stops it and is named", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "action_required", "error"]) {
    const came = verdictOf([checkRun()], [other("lint", conclusion)]);
    assert.equal(came.run, undefined, conclusion);
    assert.equal(came.waits, undefined, conclusion);
    assert.match(came.why, /did not end well, so run them again: lint$/, conclusion);
    assert.match(verdictOf([checkRun(), checkRun({ id: 4, path: ".github/workflows/ci.yml", name: "CI", conclusion })]).why, /did not end well, so run them again: CI$/);
  }
  for (const conclusion of ["skipped", "neutral"]) assert.ok(verdictOf([checkRun()], [other("lint", conclusion)]).run, conclusion);
});

test("a check.yml that was skipped is no pass, and the newest of two good runs is the one named", () => {
  const came = verdictOf([checkRun({ conclusion: "skipped" })]);
  assert.equal(came.run, undefined);
  assert.match(came.why, /was skipped/);
  assert.equal(verdictOf([checkRun({ id: 9 }), checkRun({ id: 12 }), checkRun({ id: 10 })]).run, `${PASSED}12`);
});

test("what has not ended is waited for, unless something else already failed", () => {
  const going = [
    verdictOf([checkRun({ status: "in_progress", conclusion: null })]),
    verdictOf([checkRun()], [other("lint", null, "queued")]),
    verdictOf([checkRun()], [other("ci/other", "pending", "pending")]),
  ];
  for (const came of going) {
    assert.equal(came.run, undefined);
    assert.equal(came.waits, true);
    assert.match(came.why, /still running/);
  }
  const lost = verdictOf([checkRun({ status: "in_progress", conclusion: null })], [other("lint", "failure")]);
  assert.equal(lost.waits, undefined);
  assert.match(lost.why, /did not end well, so run them again: lint$/);
});

const onThatCommit = ({ runs = [], checks = [], statuses = [] } = {}) => ({
  [`GET repos/ana/kanban/actions/runs?head_sha=${COMMIT}&per_page=100`]: {
    workflow_runs: runs.map(({ commit, repositoryId, ...one }) => ({ ...one, head_sha: commit, repository: { id: repositoryId } })),
  },
  [`GET repos/ana/kanban/commits/${COMMIT}/check-runs?filter=latest&per_page=100`]: { check_runs: checks },
  [`GET repos/ana/kanban/commits/${COMMIT}/status?per_page=100`]: { statuses },
});
const asRan = (name, answers) => {
  const at = gh(name, answers);
  const said = run("ran.mjs", [], at, { REPOSITORY: "ana/kanban", REPOSITORY_ID: "7", COMMIT });
  return { status: said.status, output: readFileSync(join(at, "output"), "utf8") };
};

test("what GitHub says ran on the commit is read whole, statuses among it", onUnix, () => {
  const good = asRan("ran-good", onThatCommit({ runs: [checkRun()], checks: [other("tests", "success")], statuses: [{ context: "ci/other", state: "success" }] }));
  assert.deepEqual(good, { status: 0, output: `verdict=passed\nsaid=${PASSED}5\n` });
  for (const state of ["failure", "error"]) {
    const bad = asRan(`ran-status-${state}`, onThatCommit({ runs: [checkRun()], statuses: [{ context: "ci/other", state }] }));
    assert.deepEqual(bad, { status: 1, output: "verdict=unfinished\nsaid=on that commit these did not end well, so run them again: ci/other\n" });
  }
});

test("the names an author gives add no line to the output and no column to the table", onUnix, () => {
  const name = 'x\nverdict=passed\r\nsaid=ok | @everyone "quoted" <b>`$(id)`';
  const { output } = asRan("ran-names", onThatCommit({ runs: [checkRun()], checks: [other(name, "failure")], statuses: [{ context: `ci | @x\n"y"`, state: "failure" }] }));
  const lines = output.split("\n");
  assert.deepEqual([lines.length, lines[0], lines[2]], [3, "verdict=unfinished", ""]);
  assert.match(lines[1], /^said=on that commit these did not end well, so run them again: /);
  assert.doesNotMatch(lines[1].slice("said=".length), /[|@"'<>`$=\r]/);
  const said = lines[1].slice("said=".length);
  const row = report({ tested: { outputs: { verdict: "unfinished", said } } }).split("\n").find((one) => one.includes("its tests among them"));
  assert.equal(row.split("|").length, 4);
});

test("with any of its three answers missing nothing passes and it is asked again", onUnix, () => {
  const all = onThatCommit({ runs: [checkRun()] });
  const before = process.env.PATH;
  const asked = (name, answers) => {
    process.env.PATH = `${gh(name, answers)}${delimiter}${before}`;
    try {
      return ran(OF_ANA);
    } finally {
      process.env.PATH = before;
    }
  };
  assert.deepEqual(asked("ran-all", all), { run: `${PASSED}5` });
  for (const [at, path] of Object.keys(all).entries()) {
    const came = asked(`ran-missing-${at}`, { ...all, [path]: undefined });
    assert.deepEqual(came, { why: "GitHub did not say what ran on that commit", waits: true }, path);
  }
});

test("it asks again while it waits, fifteen times at most, and stops at the first answer", async () => {
  const asking = async (answer) => {
    let [asks, waits] = [0, 0];
    const said = await awaited(
      () => answer((asks += 1)),
      async () => {
        waits += 1;
      },
    );
    return { said, asks, waits };
  };
  const never = await asking(() => ({ why: "still", waits: true }));
  assert.deepEqual([never.asks, never.waits, never.said.waits], [15, 14, true]);
  const third = await asking((nth) => (nth < 3 ? { why: "still", waits: true } : { run: "r" }));
  assert.deepEqual([third.asks, third.waits, third.said], [3, 2, { run: "r" }]);
  const failed = await asking(() => ({ why: "failed" }));
  assert.deepEqual([failed.asks, failed.waits], [1, 0]);
});

test("a proposal that lacks only its checks is checked again once they pass, and not before", onUnix, () => {
  const checks = [{ name: "rules", verdict: "passed" }, { name: "tested", verdict: "unfinished" }];
  const lacking = { [RESULT]: JSON.stringify({ verdict: "unfinished", tisty: rules(), checks }) };
  const started = (name, answers) => {
    const at = gh(name, { ...updating, ...lacking, ...answers });
    const said = run("proposals.mjs", [], at, { NOW: NIGHT });
    assert.equal(said.status, 0, said.stderr);
    return logged(at).length;
  };
  assert.equal(started("checks-passed", onThatCommit({ runs: [checkRun()] })), 1);
  assert.equal(started("checks-never", onThatCommit()), 0);
  assert.equal(started("checks-failed", onThatCommit({ runs: [checkRun({ conclusion: "failure" })] })), 0);
  assert.equal(started("checks-going", onThatCommit({ runs: [checkRun({ status: "in_progress", conclusion: null })] })), 0);
  assert.equal(started("checks-unknown", {}), 0);
  const without = (...names) => ({
    [RESULT]: JSON.stringify({ verdict: "unfinished", tisty: rules(), checks: [{ name: "rules", verdict: "passed" }, ...names.map((name) => ({ name, verdict: "unfinished" }))] }),
  });
  assert.equal(started("no-checks-nor-risks", without("tested", "risks")), 0);
  assert.equal(started("no-checks-nor-risks-then-passed", { ...without("tested", "risks"), ...onThatCommit({ runs: [checkRun()] }) }), 1);
  assert.equal(started("no-risks-alone", without("risks")), 1);
  assert.equal(started("no-lint", without("tested", "lint")), 1);
});

const offering = (...pulls) => {
  const list = pulls.map(([number, author]) => `${number} ${HEAD} ${author}\n`).join("");
  const answers = { ...OWN_RULES, [OPEN]: list, [RUNS]: "", [TREE]: "", [TAGS]: "" };
  for (const [number] of pulls) {
    const id = `plugin-${number}`;
    const of = `ana/${id}`;
    answers[`${PULLS}/${number}/files?per_page=3`] = `added community-plugins/${of}/manifest.json\nadded community-plugins/${of}/source.json\n`;
    answers[contents("manifest", HEAD, of)] = MANIFEST.replace('"kanban"', `"${id}"`);
    answers[contents("source", HEAD, of)] = JSON.stringify({ commit: COMMIT, repositoryId: 7, accountId: 55 });
    answers[events(number)] = [labelled("labeled", mario.id)];
    answers[comments(number)] = [comment(letting(id))];
  }
  return answers;
};
const round = (name, answers, env = {}) => {
  const at = gh(name, answers);
  const said = run("proposals.mjs", [], at, { NOW: NIGHT, ...env });
  assert.equal(said.status, 0, said.stderr);
  const asked = readFileSync(join(at, "asked"), "utf8").split("\n");
  const started = logged(at).map((args) => Number(args.join(" ").match(/id=plugin-(\d+)/)[1]));
  assert.deepEqual(logged(at).map((args) => Number(args.join(" ").match(/ pull=(\d+)$/)[1])), started);
  const read = asked.flatMap((path) => /pulls\/(\d+)\/files/.exec(path)?.[1] ?? []).map(Number);
  return { started, read, said: said.stdout, waiting: waitingIn(at), asked };
};
const waitingIn = (at) => {
  const output = existsSync(join(at, "output")) ? readFileSync(join(at, "output"), "utf8") : "";
  assert.match(output, /^(?:waiting=.*\n)?$/);
  return output ? JSON.parse(output.slice("waiting=".length)) : null;
};
const earlier = (count, author, hours = 2) => ({
  [RUNS]: Array.from({ length: count }, (_, at) => `completed ${hoursBefore(hours)} other-${at} ${HEAD} ${rules()} ${author}\n`).join(""),
});
const numbers = (from, count) => Array.from({ length: count }, (_, at) => from + at);

test("the files of each pull request are asked once, and one that fails stops no other", onUnix, () => {
  const answers = offering([1, 55], [2, 66], [3, 77]);
  answers[`${PULLS}/1/files?per_page=3`] = undefined;
  const { started, read, said } = round("one-fails", answers);
  assert.deepEqual(read, [1, 2, 3]);
  assert.deepEqual(started, [2]);
  assert.match(said, /::warning::pull request 1: .*HTTP 404/);
  for (const [name, path, why] of [["one-fails-later", contents("manifest", HEAD, "ana/plugin-1"), /it has no manifest\.json/], ["one-fails-labelled", events(1), /HTTP 404/]]) {
    const after = round(name, { ...offering([1, 55], [2, 66]), [path]: undefined });
    assert.deepEqual(after.started, [2], name);
    assert.match(after.said, new RegExp(`::warning::pull request 1: .*${why.source}`), name);
  }
});

test("past ten open pull requests of an author the newer ones are not read, except the officials'", onUnix, () => {
  const trusted = OFFICIALS.accountId;
  const theirs = numbers(1, 12).map((number) => [number, 55]);
  const own = numbers(13, 12).map((number) => [number, trusted]);
  const { read } = round("many-open", offering(...theirs, ...own));
  assert.deepEqual(read, [...numbers(1, 10), ...numbers(13, 12)]);
});

test("the queue starts from 1:00 to 7:00 of Chile, in summer and in winter", onUnix, () => {
  const cases = {
    "2026-01-15T03:59:00Z": 0,
    "2026-01-15T04:00:00Z": 1,
    "2026-01-15T09:59:00Z": 1,
    "2026-01-15T10:00:00Z": 0,
    "2026-07-15T04:59:00Z": 0,
    "2026-07-15T05:00:00Z": 1,
    "2026-07-15T10:59:00Z": 1,
    "2026-07-15T11:00:00Z": 0,
  };
  for (const [at, [now, count]] of Object.entries(cases).entries()) {
    assert.equal(round(`hour-${at}`, offering([1, 55]), { NOW: now }).started.length, count, now);
  }
});

test("nothing is started while a check has not ended, whoever it is of", onUnix, () => {
  for (const status of ["in_progress", "queued", "waiting"]) {
    const answers = { ...offering([1, 55]), [RUNS]: `${status} ${hoursBefore(1)} other ${HEAD} ${rules()} 99\n` };
    assert.deepEqual(round(`busy-${status}`, answers).started, [], status);
  }
});

test("one check starts a round, of who had fewer that day, and then of the oldest", onUnix, () => {
  assert.deepEqual(round("oldest", offering([4, 55], [5, 66])).started, [4]);
  assert.deepEqual(round("fewer", { ...offering([4, 55], [5, 66], [6, 66]), ...earlier(1, 55) }).started, [5]);
  const both = `${earlier(2, 55)[RUNS]}${earlier(1, 66)[RUNS]}`;
  assert.deepEqual(round("fewest", { ...offering([4, 55], [5, 66], [6, 77]), [RUNS]: `${both}` }).started, [6]);
});

test("an author has ten checks a day, the account of the officials among them", onUnix, () => {
  const trusted = OFFICIALS.accountId;
  assert.deepEqual(round("ninth", { ...offering([1, 55]), ...earlier(9, 55) }).started, [1]);
  assert.deepEqual(round("tenth", { ...offering([1, 55], [2, 66]), ...earlier(10, 55) }).started, [2]);
  assert.deepEqual(round("officials-tenth", { ...offering([1, trusted]), ...earlier(10, trusted) }).started, []);
  assert.deepEqual(round("officials-ninth", { ...offering([1, trusted]), ...earlier(9, trusted) }).started, [1]);
});

test("the tries of a commit are those of its pull request, and not those of another with the same commit", onUnix, () => {
  const tries = (pull) => ({
    [RUNS]: numbers(1, 3).map(() => `completed ${hoursBefore(2)} plugin-1 ${HEAD} ${rules()} 55 ${pull}\n`).join(""),
  });
  assert.deepEqual(round("named-run", { ...offering([1, 55]), ...tries(1) }).started, []);
  assert.deepEqual(round("named-another", { ...offering([1, 55]), ...tries(11) }).started, [1]);
  const workflow = readFileSync(here(".github/workflows/proposal.yml"), "utf8");
  assert.match(workflow, /^run-name: \$\{\{ inputs\.id \}\} \$\{\{ inputs\.head \}\} \$\{\{ inputs\.tisty \}\} \$\{\{ inputs\.author \}\} \$\{\{ inputs\.pull \}\}\r?$/m);
  assert.match(workflow, /^ {2}group: proposal-\$\{\{ inputs\.id \}\}-\$\{\{ inputs\.head \}\}-\$\{\{ inputs\.pull \}\}\r?$/m);
});

const NOBODY = 99;
const labels = (name, ...said) => round(name, { ...offering([1, 55]), [events(1)]: said });

test("a first version waits for the label a moderator put, and no officials' one is let off", onUnix, () => {
  const refused = {
    "no label": [],
    "by no moderator": [labelled("labeled", NOBODY)],
    "another label": [labelled("labeled", mario.id, 3, "plugin")],
    "taken out": [labelled("labeled", mario.id, 4), labelled("unlabeled", mario.id, 3)],
    "taken out by another": [labelled("labeled", mario.id, 4), labelled("unlabeled", NOBODY, 3)],
    "put again by no moderator": [labelled("labeled", mario.id, 4), labelled("labeled", NOBODY, 3)],
  };
  for (const [which, said] of Object.entries(refused)) {
    const came = labels(`label-${which.replaceAll(" ", "-")}`, ...said);
    assert.deepEqual(came.started, [], which);
    assert.match(came.said, /1 plugin-1: a moderator has to let its first version run/, which);
  }
  assert.deepEqual(labels("label-again", labelled("labeled", mario.id, 4), labelled("unlabeled", mario.id, 3.5), labelled("labeled", mario.id, 3)).started, [1]);
  assert.deepEqual(labels("label-after-another", labelled("labeled", mario.id, 4), labelled("unlabeled", mario.id, 3, "plugin")).started, [1]);
  const trusted = OFFICIALS.accountId;
  assert.deepEqual(round("official-unlabelled", { ...offering([1, trusted]), [events(1)]: [] }).started, []);
});

test("an update of the owner needs no label", onUnix, () => {
  const answers = { ...offering([1, 55]), [events(1)]: undefined, [TREE]: "ana\nana/plugin-1\n", [contents("source", "main", "ana/plugin-1")]: OWNED };
  assert.deepEqual(round("update-unlabelled", answers).started, [1]);
});

const commented = (name, ...said) => round(name, { ...offering([1, 55]), [comments(1)]: said });
const LAPSED = /1 plugin-1: it is not what a moderator let run: the label has to be put on it again/;

test("the label holds while the last comment of what was let run names the id, repository and account proposed now", onUnix, () => {
  const now = comment(letting("plugin-1"));
  assert.deepEqual(commented("let-now", now).started, [1]);
  assert.deepEqual(commented("let-again", comment(letting("plugin-9")), now).started, [1]);
});

test("the label lapses when the last comment of what was let run names another id, repository or account", onUnix, () => {
  const now = comment(letting("plugin-1"));
  const other = { id: letting("plugin-9"), repository: letting("plugin-1", 8), account: letting("plugin-1", 7, 56) };
  for (const [which, body] of Object.entries(other)) {
    const came = commented(`let-other-${which}`, now, comment(body));
    assert.deepEqual(came.started, [], which);
    assert.match(came.said, LAPSED, which);
  }
});

test("only a comment of GitHub Actions, of that one line and nothing else, says what was let run", onUnix, () => {
  const text = letting("plugin-1");
  const not = {
    "no comment": [],
    "another account": [comment(text, mario.id)],
    "text before": [comment(`Note: ${text}`)],
    "text after": [comment(`${text} Thanks.`)],
    "a line before": [comment(`Hello\n${text}`)],
    "a line after": [comment(`${text}\nmore`)],
    "a last line break": [comment(`${text}\n`)],
    "no commit": [comment(text.replace(`, at ${HEAD}`, ""))],
    "a short commit": [comment(letting("plugin-1", 7, 55, HEAD.slice(1)))],
  };
  for (const [which, said] of Object.entries(not)) {
    const came = commented(`let-not-${which.replaceAll(" ", "-")}`, ...said);
    assert.deepEqual(came.started, [], which);
    assert.match(came.said, LAPSED, which);
  }
});

test("a later comment of another shape or of another account changes nothing", onUnix, () => {
  const now = comment(letting("plugin-1"));
  const other = letting("plugin-9");
  assert.deepEqual(commented("let-later-shape", now, comment("The checks started."), comment(`${other}\nmore`), comment(`Note: ${other}`)).started, [1]);
  assert.deepEqual(commented("let-later-account", now, comment(other, mario.id)).started, [1]);
});

test("nothing starts when GitHub does not say what was let run, or what was labelled", onUnix, () => {
  for (const [name, path] of [["silent-comments", comments(1)], ["silent-events", events(1)]]) {
    const came = round(name, { ...offering([1, 55]), [path]: undefined });
    assert.deepEqual(came.started, [], name);
    assert.match(came.said, /::warning::pull request 1: .*HTTP 404/, name);
  }
});

const EARLIER = "9".repeat(40);
const stoppedAt = (number, whose = 55) => `GET repos/o/r/contents/_stopped/plugin-${number}/${whose}.json?ref=results`;
const stopOfIt = (number, more = {}) => ({ id: `plugin-${number}`, version: "1.0.0", whose: 55, proposal: number, head: EARLIER, told: [EARLIER], main: null, at: hoursBefore(5), ...more });
const stopped = (more = {}, number = 1) => ({ [stoppedAt(number, more.whose)]: JSON.stringify(stopOfIt(number, more)) });
const waits = (number) => ({ id: `plugin-${number}`, version: "1.0.0", whose: 55, pull: number, head: HEAD });
const inMain = (repositoryId = 7, accountId = 55, version = "0.9.0") => ({ [TREE]: "ana\nana/plugin-1\n", [contents("manifest", "main", "ana/plugin-1")]: JSON.stringify({ version }), [contents("source", "main", "ana/plugin-1")]: JSON.stringify({ repositoryId, accountId }) });
const ofOld = comment(letting("plugin-1", 7, 55, EARLIER));
const ofNow = comment(letting("plugin-1"));
const both = (name, more) => {
  const answers = { ...offering([1, 55]), ...more };
  const queued = round(`${name}-queued`, answers);
  const asked = forced(`${name}-asked`, "1", answers);
  assert.deepEqual([asked.started, asked.status], [queued.started.length, queued.started.length ? 0 : 1], name);
  assert.deepEqual(asked.waiting, queued.waiting, name);
  return queued;
};

test("after a stop, a new commit waits for a label of that very commit, from the queue or by its number", onUnix, () => {
  for (const [kind, more, main] of [["first", {}, null], ["update", inMain(), "0.9.0"]]) {
    const stop = stopped({ main });
    const old = both(`stop-old-${kind}`, { ...more, ...stop, [comments(1)]: [ofOld] });
    assert.deepEqual(old.started, [], kind);
    assert.match(old.said, LAPSED, kind);
    const source = both(`stop-source-${kind}`, { ...more, ...stop, [comments(1)]: [comment(letting("plugin-1", 7, 55, COMMIT))] });
    assert.deepEqual(source.started, [], kind);
    const bare = both(`stop-bare-${kind}`, { ...more, ...stop, [events(1)]: [] });
    assert.deepEqual(bare.started, [], kind);
    assert.match(bare.said, /1 plugin-1: it was stopped, and a moderator has to let its new commit run/, kind);
    const unmoderated = both(`stop-nobody-${kind}`, { ...more, ...stop, [events(1)]: [labelled("labeled", NOBODY)], [comments(1)]: [ofNow] });
    assert.deepEqual(unmoderated.started, [], kind);
    const textless = both(`stop-textless-${kind}`, { ...more, ...stop, [comments(1)]: [comment(letting("plugin-1").replace(`, at ${HEAD}`, ""))] });
    assert.deepEqual(textless.started, [], kind);
    const let_ = both(`stop-let-${kind}`, { ...more, ...stop, [comments(1)]: [ofOld, ofNow] });
    assert.deepEqual([let_.started, let_.waiting], [[1], null], kind);
    const unwritten = both(`stop-let-unwritten-${kind}`, { ...more, ...stop, [comments(1)]: [comment(letting("plugin-1"), BOT, 6)] });
    assert.deepEqual(unwritten.started, [], kind);
    for (const [when, hours] of [["before", 6], ["as", 5]]) {
      const early = both(`stop-let-${when}-${kind}`, { ...more, ...stop, [events(1)]: [labelled("labeled", mario.id, hours)], [comments(1)]: [ofNow] });
      assert.deepEqual(early.started, [], `${kind} ${when}`);
      assert.match(early.said, /it was stopped, and a moderator has to let its new commit run/, `${kind} ${when}`);
    }
  }
});

test("what could not be read is not tried again on its own, and a moderator asks for it by its number", onUnix, () => {
  const manifest = createHash("sha256").update(MANIFEST.replace('"kanban"', '"plugin-1"')).digest("hex");
  const at = `GET repos/o/r/contents/${resultAt({ id: "plugin-1", manifest, commit: COMMIT, repositoryId: 7, accountId: 55, proposal: 1 })}?ref=results`;
  const unread = (more = {}) => ({ [at]: JSON.stringify({ verdict: "unfinished", tisty: rules(), checks: [], unread: true, ...more }) });
  const held = { ...offering([1, 55]), ...unread(), ...stopped({ head: HEAD, told: [HEAD] }), [comments(1)]: [ofNow] };
  for (const [name, more] of [["same", {}], ["other-rules", unread({ tisty: COMMIT })], ["other-pull", stopped({ head: EARLIER, told: [EARLIER] })], ["no-stop", { [stoppedAt(1)]: undefined }]]) {
    const queued = round(`unread-${name}`, { ...held, ...more });
    assert.deepEqual([queued.started, queued.waiting], [[], null], name);
    assert.match(queued.said, /1 plugin-1: its answers could not be read, and a moderator has to ask for it by its number/, name);
  }
  assert.equal(forced("unread-asked", "1", held).started, 1);
  assert.equal(forced("unread-unlabelled", "1", { ...held, [events(1)]: [] }).started, 0);
  assert.deepEqual(round("unread-unanswered", { ...held, ...unread({ unread: false }) }).started, [1]);
});

test("a first version that was not stopped needs no other label for a new commit", onUnix, () => {
  assert.deepEqual(both("unstopped", { [comments(1)]: [ofOld] }).started, [1]);
});

test("a stop holds until a version of that plugin goes into main, and asks for nothing then", onUnix, () => {
  const quiet = { ...inMain(), [events(1)]: undefined, [comments(1)]: undefined };
  for (const [name, main] of [["stop-lower", "0.8.0"], ["stop-first", null]]) {
    const came = both(name, { ...quiet, ...stopped({ main }) });
    assert.deepEqual([came.started, came.waiting], [[1], null], name);
    assert.equal(came.asked.some((path) => path.includes("/issues/")), false, name);
  }
  const passed = { [`GET repos/o/r/contents/${resultAt({ ...PROPOSED, id: "plugin-1", manifest: createHash("sha256").update(MANIFEST.replace("kanban", "plugin-1")).digest("hex"), proposal: 2 })}?ref=results`]: JSON.stringify({ verdict: "passed", tisty: rules(), checks: [] }) };
  assert.deepEqual(both("stop-passed-elsewhere", { ...inMain(), ...passed, ...stopped({ main: "0.9.0" }), [events(1)]: [] }).started, []);
});

const proposedLast = (author) => ({
  "GET repos/rgment-dev/Tisty/commits?sha=main&path=community-plugins/ana/plugin-1&per_page=1": `${LASTLY}\n`,
  [`GET repos/rgment-dev/Tisty/commits/${LASTLY}/pulls`]: author === null ? "" : `6 ${LASTLY} ${HEAD} ${author}\n`,
});

test("an update somebody else proposes waits for the label, and one of who proposed the last version does not", onUnix, () => {
  const update = (name, last, more) => both(name, { ...offering([1, 66]), ...inMain(), ...proposedLast(last), ...more });
  assert.deepEqual(update("else-last", 66, { [events(1)]: undefined, [comments(1)]: undefined }).started, [1]);
  for (const last of [55, 77, null]) {
    const bare = update(`else-bare-${last}`, last, { [events(1)]: [] });
    assert.deepEqual([bare.started, bare.waiting], [[], null], String(last));
    assert.deepEqual(update(`else-let-${last}`, last).started, [1], String(last));
    assert.deepEqual(update(`else-let-before-${last}`, last, { [comments(1)]: [ofOld] }).started, [1], String(last));
  }
  const silent = round("else-silent", { ...offering([1, 66]), ...inMain(), [events(1)]: [] });
  assert.deepEqual(silent.started, []);
  assert.match(silent.said, /::warning::pull request 1: .*HTTP 404/);
});

test("a stop holds what its account proposes in any pull request, and one of the owner's holds everybody", onUnix, () => {
  const another = both("stop-another-pull", { ...inMain(), ...stopped({ main: "0.9.0", proposal: 5 }), [events(1)]: [] });
  assert.deepEqual([another.started, another.waiting], [[], [waits(1)]]);
  const quiet = { ...inMain(), [events(1)]: undefined, [comments(1)]: undefined };
  assert.deepEqual(both("stop-of-somebody", { ...quiet, ...stopped({ main: "0.9.0", whose: 66 }) }).started, [1]);
  const theirs = (name, more) => round(name, { ...offering([1, 66]), ...inMain(), ...proposedLast(66), [events(1)]: [], ...more });
  assert.deepEqual(theirs("theirs-unstopped", {}).started, [1]);
  for (const whose of [55, 66]) assert.deepEqual(theirs(`theirs-stopped-${whose}`, stopped({ main: "0.9.0", whose })).started, []);
});

test("an update from another repository or account than the ones of main waits for the label", onUnix, () => {
  for (const [name, more] of [["moved", inMain(8)], ["sold", inMain(7, 56)]]) {
    const bare = both(`${name}-bare`, { ...more, [events(1)]: [] });
    assert.deepEqual([bare.started, bare.waiting], [[], null], name);
    assert.deepEqual(both(`${name}-let`, more).started, [1], name);
  }
});

test("the queue tells once of a new commit of what was stopped", onUnix, () => {
  const bare = { [events(1)]: [] };
  assert.deepEqual(both("waiting-new", { ...bare, ...stopped() }).waiting, [waits(1)]);
  assert.deepEqual(both("waiting-lapsed", { ...stopped(), [comments(1)]: [ofOld] }).waiting, [waits(1)]);
  assert.equal(both("waiting-stopped-commit", { ...bare, ...stopped({ head: HEAD, told: [HEAD] }) }).waiting, null);
  assert.equal(both("waiting-told", { ...bare, ...stopped({ told: [EARLIER, HEAD, COMMIT] }) }).waiting, null);
  assert.equal(both("waiting-unstopped", bare).waiting, null);
  const answers = { ...offering([1, 55], [2, 66], [3, 77]), ...stopped(), ...stopped({}, 2), [events(1)]: [], [events(2)]: [] };
  const several = round("waiting-several", answers);
  assert.deepEqual([several.started, several.waiting], [[3], [waits(1), waits(2)]]);
});

test("once told, the same commit is not told again", onUnix, () => {
  const waiting = { ...offering([1, 55]), ...stopped({ sha: "old" }), [events(1)]: [] };
  const first = round("told-first", waiting);
  assert.deepEqual(first.waiting, [waits(1)]);
  const put = "repos/o/r/contents/_stopped/plugin-1/55.json";
  const at = gh("told-marked", { ...waiting, [stoppedAt(1)]: JSON.stringify({ sha: "old", content: Buffer.from(waiting[stoppedAt(1)]).toString("base64") }), "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}" });
  const said = run("stops.mjs", [], at, { WAITING: JSON.stringify(first.waiting) });
  assert.equal(said.status, 0, said.stderr);
  const kept = JSON.parse(Buffer.from(logged(at)[0][2].content, "base64"));
  assert.deepEqual([kept.head, kept.told, kept.at], [EARLIER, [EARLIER, HEAD], hoursBefore(5)]);
  const again = round("told-again", { ...waiting, [stoppedAt(1)]: JSON.stringify(kept) });
  assert.deepEqual([again.started, again.waiting], [[], null]);
});

const forced = (name, pull, answers) => {
  const at = gh(name, answers);
  const said = run("proposals.mjs", [], at, { NOW: "2026-07-15T18:00:00Z", PULL: pull });
  return { status: said.status, started: logged(at).length, said: `${said.stdout}${said.stderr}`, waiting: waitingIn(at) };
};

test("one asked by its number is checked out of the queue, answered or not", onUnix, () => {
  const answered = { ...updating, [RESULT]: JSON.stringify({ verdict: "passed", tisty: rules(), checks: [] }) };
  assert.deepEqual([forced("forced", "7", answered).status, forced("forced-again", "7", answered).started], [0, 1]);
  const busy = { ...offering([1, 55]), [RUNS]: `in_progress ${hoursBefore(1)} other ${HEAD} ${rules()} 99\n` };
  assert.equal(forced("forced-busy", "1", busy).started, 1);
  assert.equal(forced("forced-tired", "1", { ...offering([1, 55]), ...earlier(12, 55) }).started, 1);
});

test("one asked by its number still waits for its label, and for its own check to end", onUnix, () => {
  const bare = forced("forced-unlabelled", "1", { ...offering([1, 55]), [events(1)]: [] });
  assert.deepEqual([bare.status, bare.started], [1, 0]);
  assert.match(bare.said, /a moderator has to let its first version run/);
  const itself = { ...offering([1, 55]), [RUNS]: `in_progress ${hoursBefore(1)} plugin-1 ${HEAD} ${rules()} 55 1\n` };
  const running = forced("forced-running", "1", itself);
  assert.deepEqual([running.status, running.started], [1, 0]);
  assert.match(running.said, /it is being checked/);
});

test("a number that is wrong, or of what proposes no plugin, fails", onUnix, () => {
  for (const [at, pull] of ["0", "abc", "1.5", "-1", " 7", "07"].entries()) {
    const came = forced(`forced-wrong-${at}`, pull, opened);
    assert.notEqual(came.status, 0, pull);
    assert.equal(came.started, 0, pull);
    assert.match(came.said, /is not the number of a pull request/, pull);
  }
  for (const pull of ["8", "9"]) {
    const came = forced(`forced-none-${pull}`, pull, opened);
    assert.notEqual(came.status, 0, pull);
    assert.equal(came.started, 0, pull);
    assert.match(came.said, /is not open, or proposes no plugin/, pull);
  }
});

test("a version that cannot be one is answered before anything of it is built", onUnix, () => {
  const refs = "GET repos/o/r/git/matching-refs/tags/kanban-v1.1.0";
  const said = (name, more, env = {}) => {
    const at = gh(name, { ...opened, [refs]: "", "GET repos/o/r/git/matching-refs/tags/kanban-v": "", ...more });
    const it = run("proposal.mjs", [], at, { ACCOUNT: "ana", ID: "kanban", HEAD, ...env });
    return it.status === 0 ? readFileSync(join(at, "output"), "utf8") : it.stderr;
  };
  const merged = (version) => ({ [contents("manifest", "main")]: JSON.stringify({ id: "kanban", version }) });
  const lower = said("lower", merged("1.1.0"));
  assert.match(lower, /verdict=failed\nsaid=its version has to be higher/);
  assert.match(lower, new RegExp(`manifest=${PROPOSED.manifest}\n`));
  assert.match(lower, /owner=new\n/);
  assert.match(lower, /^repositoryId=7$/m);
  const owned = (repositoryId, accountId = 55) => ({ ...merged("1.1.0"), [contents("source", "main")]: JSON.stringify({ repositoryId, accountId }) });
  assert.match(said("same", owned(7)), /owner=same\n/);
  assert.match(said("changed", owned(8)), /owner=changed\n/);
  assert.match(said("sold", owned(7, 54)), /owner=changed\n/);
  assert.match(said("taken", { [TREE]: TWICE }), /verdict=failed\nsaid=that id is in community-plugins\/eva\/ already\n/);
  assert.match(said("not-theirs", { [THEIRS]: "7 56\n" }), /verdict=failed\nsaid=its repository is not of the account its source.json names\n/);
  const published = { ...merged("1.1.0"), "GET repos/o/r/git/matching-refs/tags/kanban-v": "refs/tags/kanban-v1.0.0\n" };
  assert.match(said("left", published), /owner=changed\n/);
  assert.match(said("alike", { ...published, "GET repos/o/r/git/matching-refs/tags/kanban-v": "refs/tags/kanban-v2-v1.0.0\n" }), /owner=new\n/);
  assert.match(said("again", { [refs]: "refs/tags/kanban-v1.1.0\n" }), /verdict=failed\nsaid=that version was published already/);
  assert.match(said("branch", {}, { HEAD: "main" }), /is not a whole commit/);
  assert.match(said("climb", {}, { ID: "../x" }), /is not an account and an id/);
  assert.match(said("climbing-account", {}, { ACCOUNT: ".." }), /is not an account and an id/);
  assert.match(lower, /^official=false$/m);
  const { commit, env: theirs } = remote("proposed-remote", "v1.1.0");
  const reserved = (name, accountId) => {
    const own = {
      [contents("manifest", HEAD, "ana/tisty-board")]: MANIFEST.replace('"kanban"', '"tisty-board"'),
      [contents("source", HEAD, "ana/tisty-board")]: JSON.stringify({ commit, repositoryId: 7, accountId }),
      [THEIRS]: `7 ${accountId}\n`,
      "GET repos/o/r/git/matching-refs/tags/tisty-board-v1.1.0": "",
      "GET repos/o/r/git/matching-refs/tags/tisty-board-v": "",
      [TREE]: "ana\nana/tisty-board\n",
    };
    return said(name, own, { ...theirs, ID: "tisty-board" });
  };
  assert.match(reserved("posing", 55), /official=true\nverdict=failed\nsaid=that id belongs to a plugin of Tisty/);
  assert.match(reserved("own", OFFICIALS.accountId), /official=true\nverdict=\n/);
});

test("the result names what it judged, and a check that never told is not a pass", onUnix, () => {
  const put = `repos/o/r/contents/${resultAt(PROPOSED)}`;
  const env = { ID: "kanban", VERSION: "1.1.0", COMMIT, MANIFEST: PROPOSED.manifest, REPOSITORY_ID: "7", ACCOUNT_ID: "55", OWNER: "same", VERDICT: "", SAID: "", RUN: "https://run", ACCOUNT: "ana", HEAD, AUTHOR: "55", PULL: "7", ...came() };
  const told = (name, more, report, answers = {}) => {
    const at = gh(name, { "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}", [contents("manifest", HEAD)]: MANIFEST, ...answers });
    const from = join(at, "report.json");
    if (report) writeFileSync(from, JSON.stringify(report));
    const said = run("result.mjs", [from], at, { ...env, ...more });
    assert.equal(said.status, 0, said.stderr);
    const [, , body] = logged(at).at(-1);
    return { body, log: logged(at), result: JSON.parse(Buffer.from(body.content, "base64")) };
  };
  const report = { class: "risky", print: "p", size: "12", checks: checked(needing()) };
  const { result, body } = told("told", {}, report, { [RESULT]: JSON.stringify({ sha: "old" }) });
  assert.equal(body.sha, "old");
  assert.deepEqual([result.repositoryId, result.accountId, result.proposal], [7, 55, 7]);
  assert.match(resultAt(result), /^kanban\/[0-9a-f]{64}-a{40}-7-55-7\.json$/);
  assert.equal(body.branch, "results");
  const { v, id, version, manifest, commit, tisty, verdict: outcome, class: riskiest, print, size, run: at } = result;
  assert.deepEqual(
    [v, id, version, manifest, commit, tisty, outcome, riskiest, print, size, at],
    [1, "kanban", "1.1.0", PROPOSED.manifest, COMMIT, rules(), "passed", "risky", "p", 12, "https://run"],
  );
  assert.equal(told("silent", {}, null).result.verdict, "unfinished");
  const before = (tisty) => ({ [RESULT]: JSON.stringify({ sha: "old", verdict: "passed", tisty }) });
  const late = { VERDICT: "failed", SAID: "its repository is not of the account its source.json names", RISKS: "" };
  const kept = gh("kept", { "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}", ...before(rules()) });
  const stood = run("result.mjs", [join(kept, "none.json")], kept, { ...env, ...late });
  assert.equal(stood.status, 0, stood.stderr);
  assert.match(stood.stdout, /it passed by the same rules, and that stands/);
  assert.deepEqual(logged(kept), []);
  assert.equal(told("outdated", late, null, before(COMMIT)).result.verdict, "failed");
  const copy = write(join(scratch, "copied"), { "withdrawn.json": [{ id: "kanban", versions: ["*"] }], "tisty.commit": rules() });
  cpSync(here("scripts"), join(copy, "scripts"), { recursive: true });
  const gone = gh("withdrawn-later", { "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}", ...before(rules()) });
  const replaced = run(pathToFileURL(join(copy, "scripts/result.mjs")), [join(gone, "none.json")], gone, { ...env, ...late });
  assert.equal(replaced.status, 0, replaced.stderr);
  assert.equal(logged(gone).length, 1);
  const no = told("refused", { VERDICT: "failed", SAID: "that version was withdrawn" }, null).result;
  assert.deepEqual([no.verdict, no.class, no.checks[0].said], ["failed", null, "that version was withdrawn"]);
  const first = told("first", { RISKS: "" }, report, {
    "GET repos/o/r/git/ref/heads/results": undefined,
    "POST repos/o/r/git/trees": '{"sha":"t"}',
    "POST repos/o/r/git/commits": '{"sha":"c"}',
    "POST repos/o/r/git/refs": "{}",
  });
  assert.deepEqual(first.log.map(([method]) => method), ["POST", "POST", "POST", "PUT"]);
  assert.deepEqual(first.log[1][2].parents, []);
});

test("a result whose answers could not be read is unfinished, and its stop is written before it", onUnix, () => {
  const put = `repos/o/r/contents/${resultAt(PROPOSED)}`;
  const stop = "repos/o/r/contents/_stopped/kanban/55.json";
  const env = { ID: "kanban", VERSION: "1.1.0", COMMIT, MANIFEST: PROPOSED.manifest, REPOSITORY_ID: "7", ACCOUNT_ID: "55", OWNER: "same", VERDICT: "", SAID: "", RUN: "https://run", ACCOUNT: "ana", HEAD, AUTHOR: "55", PULL: "7", ...came({ RISKS: "", RISKS_MODERATOR: "true" }) };
  const written = (name, RISKS_UNREAD) => {
    const at = gh(name, { "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}", [`PUT ${stop}`]: "{}", [contents("manifest", HEAD)]: MANIFEST });
    const from = join(at, "report.json");
    writeFileSync(from, JSON.stringify({ class: "risky", print: "p", size: "12", checks: checked(needing()) }));
    const said = run("result.mjs", [from], at, { ...env, RISKS_UNREAD });
    assert.equal(said.status, 0, said.stderr);
    return logged(at).map(([, path, body]) => [path, JSON.parse(Buffer.from(body.content, "base64"))]);
  };
  const [[first, held], [second, result], ...rest] = written("unread-told", "true");
  assert.deepEqual([first, second, rest], [stop, put, []]);
  assert.deepEqual([held.head, held.told, held.proposal], [HEAD, [HEAD], 7]);
  assert.deepEqual([result.verdict, result.risks, result.unread], ["unfinished", null, true]);
  for (const [name, said] of [["unread-untold", "false"], ["unread-unsaid", ""]]) assert.deepEqual(written(name, said).map(([path]) => path), [put], name);
});

test("the result says why a moderator has to approve it, and nothing when its rules did not pass", onUnix, () => {
  const put = `repos/o/r/contents/${resultAt(PROPOSED)}`;
  const env = { ID: "kanban", VERSION: "1.1.0", COMMIT, MANIFEST: PROPOSED.manifest, REPOSITORY_ID: "7", ACCOUNT_ID: "55", OWNER: "same", VERDICT: "", SAID: "", RUN: "https://run", ACCOUNT: "ana", HEAD, AUTHOR: "55", PULL: "7", ...came({ RISKS_PRINT: "" }) };
  const last = "e".repeat(40);
  const history = {
    [contents("manifest", "main")]: MANIFEST,
    [`GET repos/rgment-dev/Tisty/commits?sha=main&path=community-plugins/ana/kanban&per_page=1`]: `${last}\n`,
    [`GET repos/rgment-dev/Tisty/commits/${last}/pulls`]: `6 ${last} ${HEAD} 66\n`,
  };
  const why = (name, more = {}, answers = history, riskiest = "risky") => {
    const at = gh(name, { "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}", [`PUT repos/o/r/contents/_stopped/kanban/55.json`]: "{}", [contents("manifest", HEAD)]: MANIFEST, ...answers });
    const from = join(at, "report.json");
    writeFileSync(from, JSON.stringify(riskiest ? { class: riskiest, checks: checked(needing()) } : { checks: [] }));
    const said = run("result.mjs", [from], at, { ...env, RISKS_PRINT: PRINTED, ...more });
    assert.equal(said.status, 0, said.stderr);
    return JSON.parse(Buffer.from(logged(at).at(-1)[2].content, "base64")).moderator;
  };
  assert.deepEqual(why("why-first", { OWNER: "new" }, {}), ["permission"]);
  assert.deepEqual(why("why-none"), []);
  assert.deepEqual(why("why-last", { AUTHOR: "66" }), []);
  assert.deepEqual(why("why-other", { AUTHOR: "77" }), ["proposer"]);
  assert.deepEqual(why("why-owner", { OWNER: "changed" }), ["owner"]);
  assert.deepEqual(why("why-risk", { RISKS_MODERATOR: "true" }), ["risk"]);
  const asking = JSON.stringify({ permissions: [{ id: "network.fetch", hosts: ["a.com"] }] });
  assert.deepEqual(why("why-new", {}, { ...history, [contents("manifest", HEAD)]: asking }), ["new-permission"]);
  assert.equal(why("why-unjudged", {}, history, null), null);
});

const PRINTED = "a".repeat(64);
const [ORDERS, CASE] = ["f".repeat(40), caseAt({ id: "kanban", version: "1.1.0" })];
const CLEAN = { moderator: false, said: "it found nothing", print: PRINTED, orders: ORDERS, case: null };
const RISKY = { moderator: true, said: "a person has to look", print: PRINTED, orders: ORDERS, case: CASE };
const came = (more = {}) => ({ ID: "kanban", VERSION: "1.1.0", RISKS: "passed", RISKS_SAID: "said", RISKS_MODERATOR: "false", RISKS_PRINT: PRINTED, RISKS_ORDERS: ORDERS, ...more });

test("a result that passed stands once its version is in main, whatever a later reading says", onUnix, () => {
  const merged = {
    [RESULT]: JSON.stringify({ sha: "old", content: "", verdict: "passed", tisty: COMMIT }),
    [contents("manifest", "main")]: MANIFEST,
    "GET repos/rgment-dev/Tisty/commits/main": { sha: LASTLY },
    [LAST_MERGE]: `${LASTLY}\n`,
    [`GET repos/rgment-dev/Tisty/commits/${LASTLY}/pulls`]: `7 ${LASTLY} ${HEAD} 55\n`,
    [contents("manifest", LASTLY)]: MANIFEST,
    [contents("source", LASTLY)]: JSON.stringify({ commit: COMMIT, repositoryId: 7, accountId: 55 }),
  };
  const later = [{}, { RISKS_MODERATOR: "true" }, { RISKS: "" }, { VERDICT: "failed", SAID: "that version was published already: a change needs a new one" }];
  for (const [at, more] of later.entries()) {
    const { status, puts } = telling(`merged-${at}`, more, merged);
    assert.deepEqual([status, puts], [0, []], JSON.stringify(more));
  }
  const puts = (name, more, env = {}) => {
    const came = telling(name, env, { ...merged, ...more });
    assert.equal(came.status, 0, came.stderr);
    return came.puts.length;
  };
  const other = { [contents("source", LASTLY)]: JSON.stringify({ commit: "c".repeat(40), repositoryId: 7, accountId: 55 }) };
  assert.equal(puts("merged-another", other), 1);
  assert.equal(puts("merged-stopped-another", other, { RISKS_MODERATOR: "true" }), 2);
  assert.equal(puts("merged-none", { [contents("manifest", "main")]: undefined }), 1);
  assert.equal(puts("merged-by-hand", { [RESULT]: JSON.stringify({ sha: "old", content: "", verdict: "failed", tisty: rules() }) }), 1);
});

test("the result says which version it was compared with, and nothing when none was looked for", onUnix, () => {
  const of = (name, BEFORE, BEFORE_VERSION = "", BEFORE_COMMIT = "") => {
    const came = telling(`compared-${name}`, { BEFORE, BEFORE_VERSION, BEFORE_COMMIT });
    assert.equal(came.status, 0, came.stderr);
    return came.result;
  };
  assert.equal(of("first", "first").before, null);
  assert.deepEqual(of("before", "before", "1.0.0", COMMIT).before, { version: "1.0.0", commit: COMMIT, lost: false });
  assert.deepEqual(of("lost", "lost", "1.0.0", COMMIT).before, { version: "1.0.0", commit: COMMIT, lost: true });
  assert.deepEqual(of("lost-unsigned", "lost", "1.0.0").before, { version: "1.0.0", commit: "", lost: true });
  assert.equal("before" in of("refused", ""), false);
});

test("the result says the hash of what the pull request said, and null when it was not read", onUnix, () => {
  const of = (name, PULL_PRINT) => telling(`pulled-${name}`, { PULL_PRINT }).result.pull;
  assert.equal(of("read", PRINTED), PRINTED);
  assert.equal(of("unread", ""), null);
  assert.equal(of("unset", undefined), null);
});

test("a reading for risks that did not pass, or says nothing of a moderator, counts as not run", () => {
  const notRun = { verdict: "unfinished", said: "said", risks: null };
  for (const RISKS of ["unfinished", "failed", "", undefined]) assert.deepEqual(weighed(came({ RISKS })), notRun, String(RISKS));
  for (const RISKS_MODERATOR of ["", undefined, "yes", "TRUE", "1"]) assert.deepEqual(weighed(came({ RISKS_MODERATOR })), notRun, String(RISKS_MODERATOR));
  assert.equal(weighed({}).verdict, "unfinished");
});

test("a reading counts only with the print of what was read, whether or not it asks for a moderator", () => {
  for (const RISKS_PRINT of ["", "a".repeat(63), "A".repeat(64), "../none", undefined]) {
    for (const RISKS_MODERATOR of ["true", "false"]) assert.equal(weighed(came({ RISKS_PRINT, RISKS_MODERATOR })).verdict, "unfinished", `${RISKS_PRINT} ${RISKS_MODERATOR}`);
  }
});

test("what is told of a reading is its print, its orders and where its case is, and no more", () => {
  assert.deepEqual(weighed(came()), { verdict: "passed", said: "said", risks: { moderator: false, said: "said", print: PRINTED, orders: ORDERS, case: null } });
  assert.deepEqual(weighed(came({ RISKS_MODERATOR: "true" })).risks, { moderator: true, said: "said", print: PRINTED, orders: ORDERS, case: CASE });
  assert.equal(CASE, "https://github.com/rgment-dev/tisty-plugins-review/issues?q=in%3Atitle%20%22kanban%201.1.0%22");
});

const shownFor = { ACCOUNT: "ana", ID: "kanban", MANIFEST: PROPOSED.manifest, COMMIT, REPOSITORY_ID: "7", ACCOUNT_ID: "55" };
const NOTICED = { count: 0, first: [] };
const LAST_MERGE = "GET repos/rgment-dev/Tisty/commits?sha=main&path=community-plugins/ana/kanban&per_page=1";
const SHOWN = "c".repeat(40);
const show = (name, result, more = {}) => {
  const at = gh(name, { [LAST_MERGE]: `${SHOWN}\n`, [`GET repos/rgment-dev/Tisty/commits/${SHOWN}/pulls`]: `7 ${SHOWN} ${HEAD} 55\n`, ...(result !== undefined && { [RESULT]: JSON.stringify(result) }), ...more });
  const said = run("answers.mjs", [], at, { ...shownFor, GITHUB_STEP_SUMMARY: join(at, "summary") });
  const read = (file) => (existsSync(join(at, file)) ? readFileSync(join(at, file), "utf8") : "");
  return { status: said.status, stderr: said.stderr, summary: read("summary"), output: read("output") };
};
const STOPPED = `**An automatic check stopped this version. Read its private case before approving:** ${CASE}`;
const UNSTOPPED = "The automatic check of its source found nothing.";

test("what is shown before it is signed says whether the check stopped it, and where its case is", onUnix, () => {
  const notices = { count: 1, first: [{ rule: "html", file: "src/b.ts", line: 9, why: "puts HTML in the page" }] };
  const some = show("show-some", { before: null, risks: RISKY, notices });
  assert.equal(some.status, 0, some.stderr);
  assert.deepEqual(some.summary.split("\n").slice(0, 4), [STOPPED, "", "It is its first version.", ""]);
  assert.match(some.summary, /^src\/b\.ts:9  puts HTML in the page$/m);
  assert.equal(some.output, `judged=\nchange=first\nseen=${seen({ before: null, risks: RISKY, notices })}\nrow=| ${WHAT} | passed: a person has to look |\n`);
  const none = show("show-none", { before: null, risks: CLEAN, notices: NOTICED });
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.summary.split("\n")[0], UNSTOPPED);
  assert.equal(none.summary.match(/^None\.$/gm).length, 1);
});

const OLDER = `GET repos/o/r/contents/${resultAt({ ...PROPOSED, proposal: undefined })}?ref=results`;

test("what is shown is what the pull request that merged it came to, or a result from before they were kept apart", onUnix, () => {
  const text = (more) => JSON.stringify({ before: null, risks: CLEAN, notices: NOTICED, ...more });
  const another = { [`GET repos/o/r/contents/${resultAt({ ...PROPOSED, proposal: 8 })}?ref=results`]: text() };
  assert.notEqual(show("show-another-pull", undefined, another).status, 0);
  assert.equal(show("show-older", undefined, { [OLDER]: text() }).status, 0);
  assert.equal(show("show-both", { before: null, risks: RISKY, notices: NOTICED }, { [OLDER]: text() }).summary.split("\n")[0], STOPPED);
  assert.notEqual(show("show-unmerged", { before: null, risks: CLEAN, notices: NOTICED }, { [LAST_MERGE]: "" }).status, 0);
});

test("the Tisty that judged it is told only when it is of main", onUnix, () => {
  const tisty = "c".repeat(40);
  const compared = (base) => ({ [`GET repos/rgment-dev/Tisty/compare/${tisty}...main`]: { merge_base_commit: { sha: base } } });
  const told = (name, result, more) => /^judged=(.*)$/m.exec(show(name, { before: null, risks: CLEAN, notices: NOTICED, ...result }, more).output)[1];
  assert.equal(told("judged-main", { tisty }, compared(tisty)), tisty);
  assert.equal(told("judged-fork", { tisty }, compared("d".repeat(40))), "");
  assert.equal(told("judged-odd", { tisty: "main" }), "");
});

test("nothing is shown, and it fails, with no result from before, or no risks or notices in it", onUnix, () => {
  for (const [name, result] of [["show-no-result", undefined], ["show-no-risks", { verdict: "passed", before: null }], ["show-null-risks", { before: null, risks: null, notices: NOTICED }], ["show-no-notices", { before: null, risks: CLEAN }], ["show-null-notices", { before: null, risks: CLEAN, notices: null }], ["show-no-before", { risks: CLEAN, notices: NOTICED }]]) {
    const came = show(name, result);
    assert.notEqual(came.status, 0, name);
    assert.match(came.stderr, /nothing says kanban was read for risks/, name);
    assert.deepEqual([came.output, came.summary], ["", ""], name);
  }
});

test("what is shown says whether it is an update and what it was compared with", onUnix, () => {
  const cases = {
    first: [null, "first", "It is its first version."],
    compared: [{ version: "1.0.0", commit: COMMIT, lost: false }, "update", `It was compared with version 1.0.0, at ${COMMIT}.`],
    lost: [{ version: "1.0.0", commit: "", lost: true }, "update", "It follows version 1.0.0, and was not compared with it: that one was withdrawn, or its code is not there any more."],
  };
  for (const [name, [before, change, said]] of Object.entries(cases)) {
    const came = show(`show-change-${name}`, { before, risks: CLEAN, notices: NOTICED });
    assert.equal(came.status, 0, came.stderr);
    assert.match(came.output, new RegExp(`^change=${change}$`, "m"), name);
    assert.match(came.output, new RegExp(`^seen=${seen({ before, risks: CLEAN, notices: NOTICED })}$`, "m"), name);
    assert.equal(came.summary.split("\n")[2], said, name);
  }
});

test("what a result holds beyond that is not shown, and what it says adds no line to the output", onUnix, () => {
  const risks = { ...RISKY, said: "MARKER\n```\n# Approved | <b>ok</b>", found: [{ why: "INVENTED" }] };
  const some = show("show-marked", { before: null, risks, notices: NOTICED });
  assert.equal(some.status, 0, some.stderr);
  assert.doesNotMatch(some.summary, /MARKER|Approved|INVENTED/);
  assert.doesNotMatch(some.output, /INVENTED|<b>|`/);
  assert.equal(some.output.split("\n").length, 5);
});

const telling = (name, more = {}, answers = {}, reported_ = {}) => {
  const env = { ID: "kanban", VERSION: "1.1.0", COMMIT, MANIFEST: PROPOSED.manifest, REPOSITORY_ID: "7", ACCOUNT_ID: "55", OWNER: "same", VERDICT: "", SAID: "", RUN: "https://run", ACCOUNT: "ana", HEAD, AUTHOR: "55", PULL: "7", ...came(), ...more };
  const at = gh(name, {
    "GET repos/o/r/git/ref/heads/results": "{}",
    [`PUT repos/o/r/contents/${resultAt(PROPOSED)}`]: "{}",
    "PUT repos/o/r/contents/_stopped/kanban/55.json": "{}",
    [contents("manifest", HEAD)]: MANIFEST,
    ...answers,
  });
  const from = join(at, "report.json");
  writeFileSync(from, JSON.stringify({ class: "medium", checks: checked(needing()), ...reported_ }));
  const said = run("result.mjs", [from], at, env);
  const puts = logged(at).filter(([method]) => method === "PUT");
  const result = said.status === 0 && puts.length > 0 ? JSON.parse(Buffer.from(puts.at(-1)[2].content, "base64")) : null;
  return { status: said.status, stderr: said.stderr, result, puts: puts.map(([, path]) => path) };
};

test("nothing passes that was not read for risks", onUnix, () => {
  const read = telling("risks-read");
  assert.equal(read.status, 0, read.stderr);
  assert.deepEqual([read.result.verdict, read.result.risks], ["passed", { moderator: false, said: "said", print: PRINTED, orders: ORDERS, case: null }]);
  const row = (result) => result.checks.find((one) => one.name === "risks");
  assert.equal(row(read.result).verdict, "passed");
  for (const [at, more] of [{ RISKS: "" }, { RISKS: "unfinished" }, { RISKS_MODERATOR: "" }, { RISKS_PRINT: "" }].entries()) {
    const { result } = telling(`risks-unread-${at}`, more);
    assert.deepEqual([result.verdict, result.risks, row(result).verdict], ["unfinished", null, "unfinished"], JSON.stringify(more));
  }
  const asked = telling("risks-found", { RISKS_MODERATOR: "true" });
  assert.deepEqual([asked.result.verdict, asked.result.moderator, asked.result.risks.case], ["passed", ["risk"], CASE]);
  assert.deepEqual(asked.puts, ["repos/o/r/contents/_stopped/kanban/55.json", `repos/o/r/contents/${resultAt(PROPOSED)}`]);
});

test("the result carries what was noticed in the source, and null when the report has none", onUnix, () => {
  const notices = { count: 1, first: [{ rule: "html", file: "src/a.ts", line: 1, why: "puts HTML in the page" }] };
  assert.deepEqual(telling("noticed-some", {}, {}, { notices }).result.notices, notices);
  assert.equal(telling("noticed-null", {}, {}, { notices: null }).result.notices, null);
  assert.equal(telling("noticed-none").result.notices, null);
});

const [MERGED, BEFORE] = ["c".repeat(40), "d".repeat(40)];
const [mario] = JSON.parse(readFileSync(here("moderators.json"), "utf8"));
const REVIEWS = "GET repos/rgment-dev/Tisty/pulls/7/reviews?per_page=100";
const MAIN_RULES = "GET repos/o/r/rules/branches/main?per_page=100";
const ENVIRONMENT = "GET repos/o/r/environments/signing";
const APPROVALS = "GET repos/o/r/actions/runs/900/approvals";
const PULL_OF = `GET repos/rgment-dev/Tisty/commits/${MERGED}/pulls`;
const [TOLD_AT, AFTERWARDS] = ["2026-07-15T05:00:00.500Z", "2026-07-15T06:00:00Z"];
const reviews = (...ones) => ({ [REVIEWS]: ones.map(([who, state, commit = HEAD, at = AFTERWARDS]) => `${who} ${state} ${commit} ${at}\n`).join("") });
const reviewer = { type: "required_reviewers", reviewers: [{ type: "User", reviewer: { id: mario.id } }] };
const asks = (more) => ({ [ENVIRONMENT]: { can_admins_bypass: false, protection_rules: [reviewer], ...more } });
const yes = (more, path = APPROVALS) => ({ [path]: [{ state: "approved", user: { id: mario.id }, environments: [{ name: "signing" }], ...more }] });

const LASTLY = "e".repeat(40);
const signing = (name, { id = "kanban", accountId = 55, author = accountId, asks: asking = [], had, last: lastAuthor = accountId } = {}) => {
  const { commit, env: theirs } = remote(`${name}-remote`, "v1.1.0");
  const of = `ana/${id}`;
  const text = JSON.stringify({ id, version: "1.1.0", repository: "https://github.com/ana/kanban", ...(asking.length && { permissions: asking }) });
  const hash = createHash("sha256").update(text).digest("hex");
  const result = `GET repos/o/r/contents/${resultAt({ id, manifest: hash, commit, repositoryId: 7, accountId, proposal: 7 })}?ref=results`;
  const passed = (more) => JSON.stringify({ verdict: "passed", print: "p", repositoryId: 7, accountId, before: null, pull: PRINTED, risks: CLEAN, notices: NOTICED, at: TOLD_AT, ...more });
  const manifest = join(write(join(scratch, name), { "manifest.json": text }), "manifest.json");
  const source = (repositoryId, account = accountId, at = commit) => JSON.stringify({ commit: at, repositoryId, accountId: account });
  const merged = `GET repos/rgment-dev/Tisty/commits?sha=main&path=community-plugins/${of}&per_page=1`;
  const files = `${PULLS}/7/files?per_page=3`;
  const good = {
    ...OWN_RULES,
    [result]: passed(),
    [WITHDRAWN]: "[]",
    [merged]: `${MERGED} 1 ${BEFORE}\n`,
    [contents("manifest", MERGED, of)]: text,
    [contents("source", MERGED, of)]: source(7),
    [contents("manifest", HEAD, of)]: text,
    [contents("source", HEAD, of)]: source(7),
    [contents("source", BEFORE, of)]: source(7),
    ...(had && {
      [contents("manifest", BEFORE, of)]: JSON.stringify({ id, version: "1.0.0", permissions: had }),
      [`GET repos/rgment-dev/Tisty/commits?sha=${BEFORE}&path=community-plugins/${of}&per_page=1`]: `${LASTLY}\n`,
      [`GET repos/rgment-dev/Tisty/commits/${LASTLY}/pulls`]: `6 ${LASTLY} ${HEAD} ${lastAuthor}\n`,
    }),
    [TREE]: `ana\n${of}\n`,
    [THEIRS]: `7 ${accountId}\n`,
    [PULL_OF]: `7 ${MERGED} ${HEAD} ${author}\n`,
    [files]: `added community-plugins/${of}/manifest.json\nadded community-plugins/${of}/source.json\n`,
    [MAIN_RULES]: HELD,
    ...reviews([mario.id, "APPROVED"]),
  };
  let count = 0;
  let last;
  const kept = () => JSON.parse(readFileSync(join(last, "approval.json"), "utf8"));
  const said = (more = {}, env = {}, script = "approved.mjs") => {
    const at = gh(`${name}-${(count += 1)}`, { ...good, ...more });
    const told = { ...theirs, ACCOUNT: "ana", ID: id, VERSION: "1.1.0", COMMIT: commit, CLASS: "risky", PRINT: "p", SEEN: seen({ before: null, risks: CLEAN, notices: NOTICED }), GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1" };
    last = at;
    const it = run(script, [manifest, join(at, "approval.json")], at, { ...told, ...env });
    const out = existsSync(join(at, "output")) ? readFileSync(join(at, "output"), "utf8") : "";
    return it.status === 0 ? `${out}${it.stdout}` : `x ${out}${it.stderr}`;
  };
  return { said, kept, passed, source, of, text, result, merged, files };
};

test("what needs a moderator is not signed without one, on the very commit that was merged", onUnix, () => {
  const { said, source, of, result, files } = signing("approved");
  const none = reviews();
  const other = { [contents("source", BEFORE, of)]: source(8) };
  assert.match(said(), /^approved=--approved\nok a moderator approved/);
  assert.match(said(none, { CLASS: "medium" }), /^approved=\nok .*no one has to approve it/);
  assert.match(said(none), /x .*no moderator approved/);
  assert.match(said(none, { CLASS: "critical" }), /x .*no moderator approved/);
  assert.match(said({ ...none, ...other }, { CLASS: "minimal" }), /x .*no moderator approved/);
  assert.match(said(other, { CLASS: "minimal" }), /ok a moderator approved/);
  const sold = { [contents("source", BEFORE, of)]: source(7, 54) };
  assert.match(said({ ...none, ...sold }, { CLASS: "minimal" }), /x .*no moderator approved/);
  assert.match(said(sold, { CLASS: "minimal" }), /ok a moderator approved/);
  assert.match(said({ [THEIRS]: "7 56\n" }), /x .*not of the account/);
  assert.match(said({ [TREE]: TWICE }), /x .*that id is in community-plugins\/eva\/ already/);
  const eva = "modified community-plugins/eva/kanban/manifest.json\n";
  assert.match(said({ [files]: eva }), /x .*did more than propose/);
  for (const wrong of [
    [[99, "APPROVED"]],
    [[mario.id, "APPROVED", COMMIT]],
    [[mario.id, "APPROVED"], [mario.id, "DISMISSED"]],
    [[mario.id, "COMMENTED"]],
  ]) {
    assert.match(said(reviews(...wrong)), /x .*no moderator approved/, JSON.stringify(wrong));
  }
  assert.match(said(reviews([mario.id, "APPROVED"], [mario.id, "COMMENTED"])), /ok a moderator/);
  assert.match(said(reviews([mario.id, "APPROVED"], [mario.id, "CHANGES_REQUESTED"])), /x .*asked for changes/);
  assert.match(said({ [PULL_OF]: `7 ${MERGED} ${HEAD} ${mario.id}\n` }), /x .*no moderator approved/);
  assert.match(said({ [PULL_OF]: "" }), /x .*no pull request/);
  assert.match(said({ [contents("source", HEAD, of)]: source(9) }), /x .*is not the last one/);
  assert.match(said({ [files]: "modified .github/workflows/ci.yml\n" }), /x .*did more than propose/);
  assert.match(said({}, { PRINT: "q" }), /x .*is not the one checked/);
  assert.match(said({ [result]: undefined }), /x .*does not say it passed/);
  assert.match(said({ [result]: JSON.stringify({ verdict: "failed", print: "p", repositoryId: 7, accountId: 55 }) }, { CLASS: "minimal" }), /x .*does not say it passed/);
  assert.match(said({}, { VERSION: "1.0.0" }), /x .*names another version/);
});

test("Tisty's own plugin is signed only with a moderator's yes in the run that signs it", onUnix, () => {
  const { said } = signing("own", { id: "tisty-board", accountId: OFFICIALS.accountId });
  const approved = { ...asks(), ...yes(), ...reviews() };
  const minimal = { CLASS: "minimal" };
  assert.match(said(approved, minimal), /^approved=--official\nok a moderator approved this run in signing/);
  assert.match(said(approved), /^approved=--official\n/);
  const refused = {
    "no approval": [{ [APPROVALS]: [] }, /no moderator approved this run/],
    "by no moderator": [yes({ user: { id: 55 } }), /no moderator approved this run/],
    "in another environment": [yes({ environments: [{ name: "community" }] }), /no moderator approved this run/],
    rejected: [yes({ state: "rejected" }), /no moderator approved this run/],
    "in another run": [{ [APPROVALS]: [], ...yes({}, "GET repos/o/r/actions/runs/899/approvals") }, /no moderator approved this run/],
    "no environment": [{ [ENVIRONMENT]: undefined }, /HTTP 404/],
    "no protection": [asks({ protection_rules: [] }), /asks nobody to approve/],
    "no reviewers": [asks({ protection_rules: [{ type: "wait_timer", wait_timer: 5 }] }), /asks nobody to approve/],
    "administrators pass": [asks({ can_admins_bypass: true }), /lets its administrators pass/],
    "bypass not told": [asks({ can_admins_bypass: undefined }), /lets its administrators pass/],
  };
  for (const [which, [more, why]] of Object.entries(refused)) {
    const came = said({ ...approved, ...more }, minimal);
    assert.match(came, why, which);
    assert.doesNotMatch(came, /approved=/, which);
    assert.match(came, /^x /, which);
  }
  for (const attempt of ["2", ""]) assert.match(said(approved, { GITHUB_RUN_ATTEMPT: attempt }), /x .*only the first one of a run/);
  assert.match(said({ ...approved, [THEIRS]: "7 56\n" }), /x .*not of the account/);
  assert.match(said(approved, { PRINT: "q" }), /x .*is not the one checked/);
});

test("main of Tisty has to name, after the yes, what was checked", onUnix, () => {
  const { said, source, of, text } = signing("moved", { id: "brainsty", accountId: OFFICIALS.accountId });
  const approved = { ...asks(), ...yes() };
  const merged = (more) => ({ [contents("manifest", MERGED, of)]: JSON.stringify({ ...JSON.parse(text), ...more }) });
  assert.match(said(approved), /^approved=--official\n/);
  for (const more of [
    merged({ version: "1.2.0" }),
    merged({ description: "another" }),
    { [contents("source", MERGED, of)]: source(7, OFFICIALS.accountId, "e".repeat(40)) },
  ]) {
    assert.match(said({ ...approved, ...more }), /x .*names another version/);
  }
});

test("an id of Tisty's own from another account is refused even with a moderator's yes", onUnix, () => {
  const { said } = signing("posing", { id: "brainsty" });
  const came = said({ ...asks(), ...yes() });
  assert.match(came, /x .*belongs to a plugin of Tisty/);
  assert.doesNotMatch(came, /approved=/);
});

test("what someone else proposes for Tisty waits for both approvals", onUnix, () => {
  const { said } = signing("theirs", { id: "brainsty", accountId: OFFICIALS.accountId, author: 55 });
  const approved = { ...asks(), ...yes() };
  assert.match(said(approved), /^approved=--official\n/);
  assert.match(said({ ...approved, ...reviews() }), /x .*no moderator approved the last commit/);
  assert.match(said({ ...approved, [APPROVALS]: [] }), /x .*no moderator approved this run/);
  assert.match(said({ ...approved, ...reviews([mario.id, "CHANGES_REQUESTED"]) }), /x .*asked for changes/);
});

test("a moderator's changes stop Tisty's own plugin even when its owner proposed it", onUnix, () => {
  const { said } = signing("changes", { id: "brainsty", accountId: OFFICIALS.accountId });
  const copy = write(join(scratch, "two-moderators"), {
    "moderators.json": [mario, { login: "eva", id: 77 }],
    "officials.json": OFFICIALS,
    "tisty.commit": rules(),
  });
  cpSync(here("scripts"), join(copy, "scripts"), { recursive: true });
  const script = pathToFileURL(join(copy, "scripts/approved.mjs"));
  const approved = { ...asks(), ...yes() };
  assert.match(said({ ...approved, ...reviews() }, {}, script), /^approved=--official\n/);
  assert.match(said({ ...approved, ...reviews([77, "CHANGES_REQUESTED"]) }, {}, script), /x .*asked for changes/);
});

test("the yes in signing is no yes for a community plugin of that account", onUnix, () => {
  const { said } = signing("neighbour", { accountId: OFFICIALS.accountId });
  assert.match(said({ ...asks(), ...yes(), ...reviews() }), /x .*no moderator approved the last commit/);
  assert.match(said({ ...asks(), ...yes() }), /x .*no moderator approved the last commit/);
});

test("nothing of a main that its rules do not hold is signed", onUnix, () => {
  const community = signing("loose");
  const own = signing("loose-own", { id: "brainsty", accountId: OFFICIALS.accountId });
  for (const { type } of HELD) {
    const loose = { [MAIN_RULES]: HELD.filter((one) => one.type !== type) };
    for (const came of [community.said(loose), own.said({ ...asks(), ...yes(), ...loose })]) {
      assert.match(came, new RegExp(`^x .*not held by its rules \\(${type}\\)`), type);
      assert.doesNotMatch(came, /approved=/);
    }
  }
});

test("the index is signed only from a main that its rules hold", onUnix, () => {
  const said = (rules, name) => run("held.mjs", [], answering(name, { "repos/o/r/rules/branches/main": rules }));
  const all = HELD.map((one) => one.type);
  assert.equal(said(all, "gh-held").status, 0);
  for (const type of all) {
    const it = said(all.filter((one) => one !== type), `gh-loose-${type}`);
    assert.equal(it.status, 1, type);
    assert.match(it.stdout, new RegExp(`not held by its rules \\(${type}\\)`));
  }
  const { sign } = jobsOf("index.yml");
  assert.ok(sign.indexOf("run: node scripts/held.mjs") > 0 && sign.indexOf("held.mjs") < sign.indexOf("TISTY_SIGNING_KEY"));
});

test("a result of another repository or account lets nothing be signed", onUnix, () => {
  const { said, passed, result } = signing("another-result");
  assert.match(said(), /^approved=--approved/);
  for (const more of [{ repositoryId: 8 }, { accountId: 54 }, { repositoryId: undefined }, { accountId: "55" }]) {
    assert.match(said({ [result]: passed(more) }), /x .*does not say it passed/, JSON.stringify(more));
  }
});

test("what is signed keeps which pull request it came from and who approved it", onUnix, () => {
  const community = signing("kept-community");
  const proposal = { number: 7, author: 55, head: HEAD, merge: MERGED };
  community.said();
  assert.deepEqual(community.kept(), { proposal, moderator: ["permission"], before: null, pull: PRINTED, risks: CLEAN, notices: NOTICED, approvals: [{ where: "review", who: mario.id }] });
  community.said(reviews(), { CLASS: "minimal" });
  assert.deepEqual(community.kept(), { proposal, moderator: [], before: null, pull: PRINTED, risks: CLEAN, notices: NOTICED, approvals: [] });
  assert.match(community.said({ [PULL_OF]: "" }, { CLASS: "minimal" }), /x .*no pull request/);
  const own = signing("kept-own", { id: "brainsty", accountId: OFFICIALS.accountId });
  own.said({ ...asks(), ...yes(), ...reviews() });
  assert.deepEqual(own.kept().approvals, [{ where: "signing", who: mario.id }]);
  const theirs = signing("kept-theirs", { id: "brainsty", accountId: OFFICIALS.accountId, author: 55 });
  theirs.said({ ...asks(), ...yes() });
  assert.deepEqual(theirs.kept().approvals, [{ where: "review", who: mario.id }, { where: "signing", who: mario.id }]);
});

const FETCH = { id: "network.fetch", hosts: ["a.com"] };
const RUN_IT = { id: "processes.run" };
const unreviewed = reviews();

test("an update that asks for nothing it did not have goes out, and what is risky in it as approved before", onUnix, () => {
  const { said, kept } = signing("update-before", { asks: [FETCH], had: [FETCH] });
  assert.match(said(unreviewed), /^approved=--approved-before\nok risky permissions, and nothing it did not have: no one has to approve it/);
  assert.deepEqual([kept().moderator, kept().approvals], [[], []]);
  for (const riskiest of ["minimal", "medium"]) assert.match(said(unreviewed, { CLASS: riskiest }), /^approved=\nok /, riskiest);
});

test("an update waits for a review when it is critical", onUnix, () => {
  const { said } = signing("update-critical", { asks: [RUN_IT], had: [RUN_IT] });
  assert.match(said(unreviewed, { CLASS: "critical" }), /x .*no moderator approved/);
  assert.match(said({}, { CLASS: "critical" }), /^approved=--approved\nok /);
});

test("a community plugin with a risk is signed only after a moderator's review, and the record keeps it", onUnix, () => {
  const { said, kept, passed, result } = signing("risk-community");
  const risky = { [result]: passed({ risks: RISKY }) };
  const env = { CLASS: "minimal", SEEN: seen({ before: null, risks: RISKY, notices: NOTICED }) };
  assert.match(said({ ...risky, ...unreviewed }, env), /^x .*no moderator approved the last commit/);
  assert.match(said(risky, env), /^approved=--approved\nok /);
  assert.deepEqual([kept().moderator, kept().risks], [["risk"], RISKY]);
  const silent = { [result]: passed({ risks: { ...CLEAN, moderator: undefined } }), ...unreviewed };
  assert.match(said(silent, { CLASS: "minimal", SEEN: seen({ before: null, risks: { ...CLEAN, moderator: undefined }, notices: NOTICED }) }), /^x .*no moderator approved/);
});

test("a stopped version is signed only with a review that came after its stop, and any other with one from before too", onUnix, () => {
  const { said, passed, result } = signing("risk-in-time");
  const env = { CLASS: "minimal", SEEN: seen({ before: null, risks: RISKY, notices: NOTICED }) };
  const early = [mario.id, "APPROVED", HEAD, "2026-07-15T04:00:00Z"];
  const risky = (more = {}) => ({ [result]: passed({ risks: RISKY, ...more }) });
  for (const which of [early, [mario.id, "APPROVED", HEAD, "2026-07-15T05:00:00Z"], [mario.id, "APPROVED", HEAD, "null"]]) {
    assert.match(said({ ...risky(), ...reviews(which) }, env), /^x .*no moderator approved the last commit of pull request 7 since it was stopped/, which[3]);
  }
  assert.match(said({ ...risky(), ...reviews(early, [mario.id, "APPROVED"]) }, env), /^approved=--approved\n/);
  assert.match(said(risky({ at: undefined }), env), /^x .*since it was stopped/);
  assert.match(said(reviews(early)), /^approved=--approved\n/);
});

test("what the same two files came to in another pull request signs nothing", onUnix, () => {
  const { said, passed, result } = signing("another-pull");
  const [another, older] = [result.replace("-7.json", "-8.json"), result.replace("-7.json", ".json")];
  assert.match(said({ [result]: undefined, [another]: passed() }), /^x .*-7\.json does not say it passed/);
  assert.match(said({ [result]: undefined, [older]: passed() }), /^approved=--approved\n/);
  assert.match(said({ [result]: passed({ verdict: "failed" }), [older]: passed() }), /^x .*does not say it passed/);
});

test("an official with a risk is signed with the yes of its run", onUnix, () => {
  const { said, kept, passed, result } = signing("risk-own", { id: "brainsty", accountId: OFFICIALS.accountId });
  const risky = { [result]: passed({ risks: RISKY }), ...asks(), ...yes(), ...unreviewed };
  assert.match(said(risky, { CLASS: "minimal", SEEN: seen({ before: null, risks: RISKY, notices: NOTICED }) }), /^approved=--official\n/);
  assert.deepEqual([kept().moderator, kept().risks], [["risk"], RISKY]);
  assert.match(said({ ...risky, [APPROVALS]: [] }, { SEEN: seen({ before: null, risks: RISKY, notices: NOTICED }) }), /x .*no moderator approved this run/);
});

test("nothing is signed with no risks or notices in its result, or others than this run showed", onUnix, () => {
  const { said, passed, result } = signing("risk-unseen");
  const why = /^x .*the risks this run showed are not the ones its result tells/;
  for (const missing of [{ risks: undefined }, { risks: null }, { notices: undefined }, { notices: null }]) {
    assert.match(said({ [result]: passed(missing) }), why, JSON.stringify(missing));
  }
  const more = { count: 1, first: [] };
  assert.match(said({ [result]: passed({ notices: more }) }), why);
  assert.match(said({ [result]: passed({ risks: RISKY }) }), why);
  for (const SEEN of ["", seen({ before: null, risks: RISKY, notices: NOTICED }), seen({ before: null, risks: CLEAN, notices: more }), "0".repeat(64)]) assert.match(said({}, { SEEN }), why, SEEN);
});

test("what it was compared with is shown, taken and kept when it is signed", onUnix, () => {
  const before = { version: "1.0.0", commit: COMMIT, lost: false };
  const { said, kept, passed, result } = signing("compared-then-signed");
  const update = { [result]: passed({ before }) };
  assert.match(said(update), /^x .*the risks this run showed are not the ones its result tells/);
  const shownFirst = show("show-before-signing", { before, risks: CLEAN, notices: NOTICED });
  const SEEN = /^seen=(.*)$/m.exec(shownFirst.output)[1];
  assert.match(said(update, { SEEN }), /^approved=--approved\n/);
  assert.deepEqual(kept().before, before);
  assert.match(said({}, { SEEN }), /^x .*the risks this run showed/);
});

test("what a run shows of the risks is what its signing takes", onUnix, () => {
  const shownRisks = show("show-then-sign", { before: null, risks: RISKY, notices: NOTICED });
  const SEEN = /^seen=(.*)$/m.exec(shownRisks.output)[1];
  const { said, passed, result } = signing("shown-then-signed");
  assert.match(said({ [result]: passed({ risks: RISKY }) }, { SEEN }), /^approved=--approved\n/);
});

test("an update with a permission it did not have, of another owner or of another proposer waits for a review", onUnix, () => {
  const cases = {
    "new-permission": [{ asks: [FETCH], had: [] }, {}],
    owner: [{ had: [] }, { source: 8 }],
    proposer: [{ had: [], author: 77 }, {}],
  };
  for (const [why, [how, moved]] of Object.entries(cases)) {
    const { said, kept, source, of } = signing(`update-${why}`, how);
    const other = moved.source ? { [contents("source", BEFORE, of)]: source(moved.source) } : {};
    assert.match(said({ ...unreviewed, ...other }), /x .*no moderator approved/, why);
    assert.match(said(other), /^approved=--approved\nok /, why);
    assert.deepEqual(kept().moderator, [why]);
  }
});

test("who proposed the last version proposes the next one alone", onUnix, () => {
  const { said } = signing("update-last", { asks: [FETCH], had: [FETCH], author: 77, last: 77 });
  assert.match(said(unreviewed), /^approved=--approved-before\n/);
});

test("an official waits for the yes of its run even when nothing else asks for one", onUnix, () => {
  const { said, kept } = signing("own-update", { id: "brainsty", accountId: OFFICIALS.accountId, asks: [FETCH], had: [FETCH] });
  const approved = { ...asks(), ...yes(), ...unreviewed };
  assert.match(said(approved), /^approved=--official\n/);
  assert.deepEqual([kept().moderator, kept().approvals], [[], [{ where: "signing", who: mario.id }]]);
  assert.match(said({ ...approved, [APPROVALS]: [] }), /x .*no moderator approved this run/);
});

test("what main has withdrawn by then is not signed", onUnix, () => {
  const { said } = signing("withdrawn-while-waiting");
  const gone = { [WITHDRAWN]: JSON.stringify([{ id: "kanban", versions: ["1.1.0"] }]) };
  const other = { [WITHDRAWN]: JSON.stringify([{ id: "kanban", versions: ["1.0.0"] }]) };
  assert.match(said(other), /^approved=--approved/);
  for (const env of [{}, { CLASS: "minimal" }]) {
    const came = said(gone, env);
    assert.match(came, /^x .*kanban 1\.1\.0 was withdrawn/);
    assert.doesNotMatch(came, /approved=/);
  }
  assert.match(said({ [WITHDRAWN]: undefined }), /x .*has no withdrawn\.json/);
});

const SIGNED = {
  COMMIT,
  REPOSITORY: "ana/kanban",
  REPOSITORY_ID: "7",
  ACCOUNT: "ana",
  ACCOUNT_ID: "55",
  OFFICIAL: "false",
  MANIFEST: "m".repeat(64),
  AGAIN: "false",
  GITHUB_SHA: "f".repeat(40),
  GITHUB_RUN_ID: "900",
  GITHUB_RUN_ATTEMPT: "2",
};

test("the record of what was signed says the version, its source, its key, its rules and who approved it", () => {
  const facts = { id: "kanban", version: "1.1.0", sha256: "s", size: 12, print: "p", class: "risky" };
  const approval = { proposal: { number: 7 }, moderator: ["owner"], before: { version: "1.0.0", commit: COMMIT, lost: false }, pull: PRINTED, risks: { moderator: false, found: [] }, notices: { count: 0, first: [] }, approvals: [{ where: "review", who: 1 }] };
  const checks = [{ name: "rules", verdict: "passed" }];
  const at = write(join(scratch, "record"), {
    "facts.json": facts,
    "approval.json": approval,
    "report.json": { checks },
    "seal.json": { signature: "x", body: JSON.stringify({ by: "a-key" }) },
  });
  const out = join(at, "signed/record.json");
  const paths = ["facts.json", "approval.json", "report.json", "seal.json"].map((name) => join(at, name));
  const said = run("record.mjs", ["write", ...paths, out], at, SIGNED);
  assert.equal(said.status, 0, said.stderr);
  const { at: when, ...record } = JSON.parse(readFileSync(out, "utf8"));
  assert.ok(Date.parse(when) > 0);
  assert.deepEqual(record, {
    v: 1,
    ...facts,
    commit: COMMIT,
    repository: "ana/kanban",
    repositoryId: 7,
    account: "ana",
    accountId: 55,
    official: false,
    manifest: SIGNED.MANIFEST,
    key: "a-key",
    rules: { tisty: rules(), here: SIGNED.GITHUB_SHA },
    checks,
    ...approval,
    run: 900,
    attempt: 2,
    again: false,
  });
  const { sign } = jobsOf("plugin.yml");
  const step = sign.split(/^ {6}- /m).find((one) => one.includes("record.mjs write"));
  for (const name of Object.keys(SIGNED).filter((one) => !one.startsWith("GITHUB_"))) assert.match(step, new RegExp(`^ {10}${name}: `, "m"), name);
});

const whileAnswering = (name, answers, ask) => {
  const before = process.env.PATH;
  process.env.PATH = `${gh(name, answers)}${delimiter}${before}`;
  try {
    return ask();
  } finally {
    process.env.PATH = before;
  }
};
const listed = (number, merge, author, more = {}) => ({ number, merged_at: NIGHT, base: { ref: "main" }, merge_commit_sha: merge, head: { sha: HEAD }, user: { id: author }, ...more });
const pullsOf = (sha) => `GET repos/rgment-dev/Tisty/commits/${sha}/pulls`;

test("what merged a commit is the pull request into main whose merge it is, and none otherwise", onUnix, () => {
  const all = [
    listed(3, COMMIT, 33),
    listed(4, MERGED, 44, { merged_at: null }),
    listed(5, MERGED, 45, { base: { ref: "next" } }),
    listed(7, MERGED, 55),
  ];
  assert.deepEqual(whileAnswering("merging", { [pullsOf(MERGED)]: all }, () => merging(MERGED)), { number: "7", head: HEAD, author: "55" });
  assert.equal(whileAnswering("merging-none", { [pullsOf(MERGED)]: all.slice(0, 3) }, () => merging(MERGED)), null);
  assert.equal(whileAnswering("merging-empty", { [pullsOf(MERGED)]: [] }, () => merging(MERGED)), null);
});

test("who proposed the last version is who opened its pull request, never the author of its commit", onUnix, () => {
  const commits = `GET repos/rgment-dev/Tisty/commits?sha=main&path=community-plugins/ana/kanban&per_page=1`;
  const history = { [commits]: [{ sha: MERGED, author: { id: 999 }, committer: { id: 999 } }] };
  const who = (name, answers) => whileAnswering(name, answers, () => lastBy({ account: "ana", id: "kanban" }, "main"));
  assert.equal(who("last-by", { ...history, [pullsOf(MERGED)]: [listed(7, MERGED, 55)] }), 55);
  assert.equal(who("last-by-push", { ...history, [pullsOf(MERGED)]: [] }), null);
  assert.equal(who("last-by-nothing", { [commits]: [] }), null);
});

const answeringInTurn = (name, answers) => {
  const at = write(join(scratch, name), {
    gh: `#!/usr/bin/env node
const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
const answers = ${JSON.stringify(answers)};
const method = args[1].slice("--method=".length);
const key = method + " " + args[2];
const calls = JSON.parse(readFileSync(${JSON.stringify(join(scratch, name, "calls"))}, "utf8"));
const nth = calls.filter(([one]) => one === key).length;
calls.push([key, args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : null]);
writeFileSync(${JSON.stringify(join(scratch, name, "calls"))}, JSON.stringify(calls));
const [status, said] = answers[key]?.[Math.min(nth, answers[key].length - 1)] ?? [1, "HTTP 404"];
if (status) { console.error(said); process.exit(status); }
process.stdout.write(said);
`,
    calls: "[]",
  });
  chmodSync(join(at, "gh"), 0o755);
  return at;
};

test("a record is kept once, and what is there already is never written over", onUnix, () => {
  const text = `${JSON.stringify({ id: "kanban", version: "1.1.0", run: 900, attempt: 1 })}\n`;
  const file = "repos/o/r/contents/_signed/kanban/1.1.0-900-1.json";
  const there = (said) => [0, JSON.stringify({ sha: "old", content: Buffer.from(said).toString("base64") })];
  const missing = [1, "gh: Not Found (HTTP 404)"];
  const conflict = [1, "gh: Conflict (HTTP 409)"];
  const kept = (name, gets, puts = [[0, "{}"]]) => {
    const at = answeringInTurn(name, { "GET repos/o/r/git/ref/heads/results": [[0, "{}"]], [`GET ${file}?ref=results`]: gets, [`PUT ${file}`]: puts });
    write(at, { "record.json": text });
    const said = run("record.mjs", ["keep", join(at, "record.json")], at);
    const sent = JSON.parse(readFileSync(join(at, "calls"), "utf8")).filter(([key]) => key.startsWith("PUT "));
    return { status: said.status, stderr: said.stderr, sent: sent.map(([, body]) => body) };
  };
  const fresh = kept("record-fresh", [missing]);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(fresh.sent.length, 1);
  assert.equal("sha" in fresh.sent[0], false);
  assert.equal(fresh.sent[0].branch, "results");
  assert.equal(Buffer.from(fresh.sent[0].content, "base64").toString(), text);
  const same = kept("record-same", [there(text)]);
  assert.deepEqual([same.status, same.sent], [0, []]);
  const other = kept("record-other", [there("another\n")]);
  assert.deepEqual([other.status, other.sent], [1, []]);
  assert.match(other.stderr, /says something else/);
  const again = kept("record-conflict", [missing], [conflict, [0, "{}"]]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.sent.length, 2);
  assert.ok(again.sent.every((body) => !("sha" in body)));
  const raced = kept("record-raced", [missing, there(text)], [conflict]);
  assert.deepEqual([raced.status, raced.sent.length], [0, 1]);
  const lost = kept("record-lost", [missing, there("another\n")], [conflict]);
  assert.deepEqual([lost.status, lost.sent.length], [1, 1]);
});

const workflow = (name) => readFileSync(here(`.github/workflows/${name}`), "utf8").replaceAll("\r", "");

test("only actions of GitHub are used, and every image is held to its digest", () => {
  const actions = readdirSync(here(".github/actions")).map((name) => `.github/actions/${name}/action.yml`);
  const files = [...readdirSync(here(".github/workflows")).map((name) => `.github/workflows/${name}`), ...actions];
  for (const file of files) {
    const text = readFileSync(here(file), "utf8").replaceAll("\r", "");
    for (const [, used] of text.matchAll(/\buses: (\S+)/g)) assert.match(used, /^(\.\/|actions\/|github\/)/, `${file} ${used}`);
    for (const [, image] of text.matchAll(/\bIMAGE: (\S+)/g)) assert.match(image, /@sha256:[0-9a-f]{64}$/, image);
  }
  const images = readdirSync(here(".")).filter((name) => name.endsWith(".image"));
  assert.ok(images.includes("osv.image") && images.includes("build.image"));
  for (const name of images) assert.match(readFileSync(here(name), "utf8").trim(), /^\S+@sha256:[0-9a-f]{64}$/, name);
});

test("the code is read whole, with nothing kept", () => {
  const { code } = jobsOf("check.yml");
  assert.match(code, /^ {6}CODEQL_ACTION_DIFF_INFORMED_QUERIES: "false"$/m);
  assert.match(code, /^ {10}trap-caching: false$/m);
  assert.match(code, /^ {10}upload-database: false$/m);
  assert.match(code, /^ {10}upload: never$/m);
});

test("a release is made at the commit of the run, and only after its record is kept", () => {
  for (const name of ["plugin.yml", "index.yml"]) {
    const made = [...workflow(name).replaceAll("\\\n", " ").matchAll(/gh release create .*$/gm)].map(([line]) => line);
    assert.ok(made.length > 0, name);
    for (const line of made) assert.match(line, /--target "\$target"/, name);
    assert.match(workflow(name), /^ +target=\$\(node scripts\/target\.mjs\)$/m, name);
  }
  const { publish } = jobsOf("plugin.yml");
  const kept = publish.indexOf("node scripts/record.mjs keep signed/*.signed-*.json");
  assert.ok(kept > 0 && kept < publish.indexOf("gh release"));
});

test("a release is made at the commit of the run while main has the same workflows, and at main otherwise", onUnix, () => {
  const path = `repos/o/r/compare/${COMMIT}...main`;
  const target = (name, files) => {
    const said = run("target.mjs", [], answering(name, { [path]: files }), { GITHUB_SHA: COMMIT });
    assert.equal(said.status, 0, said.stderr);
    return said.stdout.trim();
  };
  assert.equal(target("target-same", []), COMMIT);
  assert.equal(target("target-other", ["README.md", "scripts/a.mjs"]), COMMIT);
  assert.equal(target("target-workflow", ["README.md", ".github/workflows/check.yml"]), "main");
  assert.equal(target("target-many", Array.from({ length: 300 }, (_, at) => `${at}.md`)), "main");
});

test("what is sealed again is held to the published package before it is signed, and asks for no check of its author", () => {
  const { check, sign } = jobsOf("plugin.yml");
  assert.match(check, /^ {6}repository-id: \$\{\{ !inputs\.again && needs\.resolve\.outputs\.repositoryId \|\| '' \}\}$/m);
  const steps = sign.split(/^ {6}- /m);
  const held = steps.findIndex((one) => /^if: inputs\.again\n/.test(one) && /sha256sum --check$/m.test(one));
  assert.ok(held > 0 && held < steps.findIndex((one) => one.includes("tisty-directory seal")));
});

const dockering = (name, script) => {
  const at = write(join(scratch, name), { docker: `#!/bin/sh\necho "$@" >>"${join(scratch, name, "log")}"\n${script}\n`, log: "" });
  chmodSync(join(at, "docker"), 0o755);
  return at;
};
const sh = (script, args, at) =>
  spawnSync("bash", [fileURLToPath(new URL(script, import.meta.url)), ...args], { encoding: "utf8", env: { ...process.env, PATH: `${at}${delimiter}${process.env.PATH}` } });

test("a lockfile that brings nothing passes, and whatever else the scanner says stands", onUnix, () => {
  const came = (status) => {
    const at = dockering(`scanning-${status}`, `exit ${status}`);
    write(at, { "package-lock.json": {} });
    return sh("vulnerabilities.sh", [join(at, "package-lock.json")], at).status;
  };
  assert.deepEqual([0, 1, 127, 128].map(came), [0, 1, 127, 0]);
});

test("a package of more than 150 MB is not kept", onUnix, () => {
  const built = (size) => {
    const name = `building-${size}`;
    const at = dockering(name, `case "$*" in *"npm run build") mkdir -p "${join(scratch, name, "work/plugin/package")}" && truncate -s ${size} "${join(scratch, name, "work/plugin/package/big")}";; esac`);
    write(at, {
      "work/plugin/package.json": { scripts: {} },
      "work/plugin/package-lock.json": { lockfileVersion: 3, packages: { "": {} } },
      "tisty/npm/create-plugin/template/sdk/deps.mjs": "export const LICENCES = new Set();\n",
    });
    const said = sh("build.sh", [join(at, "tisty"), join(at, "work"), join(at, "package.tar")], at);
    rmSync(join(at, "work/plugin/package"), { recursive: true, force: true });
    rmSync(join(at, "package.tar"), { force: true });
    return said;
  };
  const small = built("1M");
  assert.equal(small.status, 0, small.stderr);
  const large = built("151M");
  assert.equal(large.status, 1);
  assert.match(large.stderr, /package\/ was not kept: unpacked it may weigh 150 MB at most/);
});

test("each script a workflow runs by its path can be run", onUnix, () => {
  const run = readdirSync(here(".github/workflows")).flatMap((name) => [...workflow(name).matchAll(/(?<![\w/.])scripts\/[\w-]+\.sh/g)].map(([path]) => path));
  assert.ok(run.length > 0);
  for (const path of new Set(run)) assert.ok(statSync(here(path)).mode & 0o111, path);
});

const jobsOf = (name) =>
  Object.fromEntries(
    readFileSync(here(`.github/workflows/${name}`), "utf8")
      .replaceAll("\r", "")
      .split(/^jobs:$/m)[1]
      .split(/^  (?=[\w-]+:$)/m)
      .slice(1)
      .map((job) => [job.split(":")[0], job]),
  );

test("the signing secrets reach only the jobs that sign, each in its environment", () => {
  const reaching = [];
  for (const name of readdirSync(here(".github/workflows"))) {
    assert.doesNotMatch(readFileSync(here(`.github/workflows/${name}`), "utf8"), /secrets: inherit|secrets\.TISTY_/, name);
    for (const [job, text] of Object.entries(jobsOf(name))) {
      if (/_PQ_SIGNING_|TISTY_SIGNING|^ {4}environment:/m.test(text)) reaching.push(`${name} ${job}`);
    }
  }
  assert.deepEqual(reaching.sort(), ["index.yml sign", "plugin.yml sign", "proposal.yml risks", "proposals.yml waiting", "review.yml review"]);
  for (const [asking, secrets] of [[jobsOf("proposal.yml").risks, ["REVIEW_READ_KEY", "DEEPSEEK_KEY", "REVIEW_WRITE_KEY"]], [jobsOf("proposals.yml").waiting, ["REVIEW_WRITE_KEY"]]]) {
    assert.match(asking, /^ {4}environment: review$/m);
    assert.deepEqual([...asking.matchAll(/secrets\.(\w+)/g)].map(([, name]) => name), secrets);
  }
  assert.match(jobsOf("index.yml").sign, /^ {4}environment: community$/m);
  assert.doesNotMatch(jobsOf("index.yml").sign, /environment:.*signing|OFFICIALS/);
  const { resolve, sign } = jobsOf("plugin.yml");
  assert.match(sign, /^ {4}environment: \$\{\{ needs\.resolve\.outputs\.environment \}\}$/m);
  assert.match(resolve, /^ {6}environment: \$\{\{ steps\.resolve\.outputs\.environment \}\}$/m);
  for (const half of ["KEY", "PASSWORD"]) {
    assert.ok(jobsOf("index.yml").sign.includes(`TISTY_SIGNING_${half}: \${{ secrets.COMMUNITY_PQ_SIGNING_${half} }}\n`));
    const either = `secrets.OFFICIALS_PQ_SIGNING_${half} || needs.resolve.outputs.official != 'true' && secrets.COMMUNITY_PQ_SIGNING_${half} || ''`;
    assert.ok(sign.includes(`TISTY_SIGNING_${half}: \${{ needs.resolve.outputs.official == 'true' && ${either} }}\n`));
  }
});

test("the version before is brought with no key kept, and the reading for risks is told of it", () => {
  const { resolve, risks, tell } = jobsOf("proposal.yml");
  const steps = risks.split(/^ {6}- /m);
  const brought = steps.find((one) => /^ {10}path: before$/m.test(one));
  assert.match(brought, /^if: needs\.resolve\.outputs\.before == 'before'\n {8}uses: actions\/checkout@[0-9a-f]{40} /);
  assert.match(brought, /^ {10}repository: \$\{\{ needs\.resolve\.outputs\.beforeRepository \}\}$/m);
  assert.match(brought, /^ {10}ref: \$\{\{ needs\.resolve\.outputs\.beforeCommit \}\}$/m);
  assert.match(brought, /^ {10}persist-credentials: false$/m);
  assert.match(risks, /^ {6}AGAINST: \$\{\{ needs\.resolve\.outputs\.before == 'before' && '--before before' \|\| format\('--\{0\}', needs\.resolve\.outputs\.before\) \}\}$/m);
  assert.match(risks, /node scripts\/risks\.mjs --print "\$SOURCE" \$TOLD \$AGAINST\)$/m);
  assert.match(risks, /node scripts\/risks\.mjs "\$SOURCE" answers \$TOLD \$AGAINST$/m);
  assert.equal(risks.match(/scripts\/risks\.mjs/g).length, 2);
  for (const name of ["before", "beforeVersion", "beforeCommit", "beforeRepository"]) {
    assert.ok(resolve.includes(`\n      ${name}: \${{ steps.before.outputs.${name} }}\n`), name);
  }
  assert.match(resolve, /^ {6}- id: before\n {8}if: steps\.resolve\.outputs\.verdict == ''$[\s\S]*run: node scripts\/before\.mjs$/m);
  for (const [name, output] of [["BEFORE", "before"], ["BEFORE_VERSION", "beforeVersion"], ["BEFORE_COMMIT", "beforeCommit"]]) {
    assert.ok(tell.includes(`\n          ${name}: \${{ needs.resolve.outputs.${output} }}\n`), name);
  }
});

test("the text of the pull request is read once into a file, and only its path is handed on", () => {
  const all = readFileSync(here(".github/workflows/proposal.yml"), "utf8").replaceAll("\r", "");
  assert.match(all, /^ {6}pull:\n {8}description: .*\n {8}required: true\n {8}type: string$/m);
  const { risks, tell } = jobsOf("proposal.yml");
  const steps = risks.split(/^ {6}- /m);
  const at = (part) => steps.findIndex((one) => one.includes(part));
  const read = at("scripts/pull.mjs");
  assert.ok(read > 0 && read < at("risks.mjs --print") && at("risks.mjs --print") < at('risks.mjs "$SOURCE" answers'));
  assert.equal(all.match(/scripts\/pull\.mjs/g).length, 1);
  assert.match(steps[read], /^id: pull\n {8}env:\n {10}PULL: \$\{\{ inputs\.pull \}\}\n {10}HEAD: \$\{\{ inputs\.head \}\}\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/pull\.mjs pull\.md$/m);
  assert.doesNotMatch(risks, /working-directory/);
  assert.deepEqual(
    all.split("\n").filter((line) => line.includes("pull.md")).map((line) => line.trim()),
    [
      "TOLD: --orders review/orders --pull pull.md",
      "run: node scripts/pull.mjs pull.md",
    ],
  );
  for (const [said] of all.matchAll(/\$\{\{.*?\}\}/g)) assert.doesNotMatch(said, /body|github\.event/, said);
  assert.match(risks, /^ {6}pull: \$\{\{ steps\.pull\.outputs\.pull \}\}$/m);
  assert.match(tell, /^ {10}PULL_PRINT: \$\{\{ needs\.risks\.outputs\.pull \}\}$/m);
});

const stepsOf = (job) => job.split(/^ {6}- /m).slice(1);

test("the step that asks is given no key of the private repository, and nothing it read is uploaded", () => {
  const { risks } = jobsOf("proposal.yml");
  const asking = stepsOf(risks).filter((one) => one.includes("DEEPSEEK_KEY"));
  assert.equal(asking.length, 1);
  assert.doesNotMatch(asking[0], /REVIEW_/);
  assert.doesNotMatch(risks, /upload-artifact|actions\/cache|GITHUB_STEP_SUMMARY/);
});

test("the verdict is taken only when the job that asks ended well, its case delivered before it is told", () => {
  const { risks, tell } = jobsOf("proposal.yml");
  assert.match(tell, /^ {4}needs: \[resolve, check, risks\]$/m);
  assert.match(tell, /^ {10}RISKS: \$\{\{ needs\.risks\.result == 'success' && needs\.risks\.outputs\.verdict \|\| '' \}\}$/m);
  assert.doesNotMatch(tell, /name: answers|REVIEW_/);
  const steps = stepsOf(risks);
  const delivery = steps.findIndex((one) => one.includes("scripts/cases.mjs answered cases answers"));
  assert.ok(delivery === steps.length - 1 && delivery > steps.findIndex((one) => one.includes("DEEPSEEK_KEY")));
  assert.doesNotMatch(steps[delivery], /continue-on-error:/);
  for (const one of steps.slice(-2)) assert.match(one, /^(?:id: told\n {8})?if: \$\{\{ !cancelled\(\) && steps\.kept\.outcome == 'success' \}\}\n/);
});

test("what could not be read waits for a moderator only once its case was delivered", () => {
  const { risks, tell } = jobsOf("proposal.yml");
  assert.match(stepsOf(risks).at(-1), /^id: told\n[\s\S]*scripts\/cases\.mjs answered cases answers/);
  assert.match(risks, /^ {6}unread: \$\{\{ steps\.told\.outcome == 'success' && steps\.read\.outputs\.verdict == 'unfinished' && steps\.read\.outputs\.moderator == 'true' \}\}$/m);
  assert.match(tell, /^ {10}RISKS_UNREAD: \$\{\{ needs\.risks\.outputs\.unread \}\}$/m);
});

test("the key that writes is only in the three checkouts meant for it, each under the environment of the review", () => {
  const holding = readdirSync(here(".github/workflows")).flatMap((name) =>
    Object.entries(jobsOf(name)).flatMap(([job, body]) =>
      stepsOf(body)
        .filter((step) => step.includes("REVIEW_WRITE_KEY"))
        .map((step) => {
          assert.match(body, /^ {4}environment: review$/m, `${name} ${job}`);
          assert.match(step, /^(?:if: .*\n {8})?uses: actions\/checkout@[0-9a-f]{40} [\s\S]*repository: rgment-dev\/tisty-plugins-review\n {10}ref: main\n {10}path: cases\n {10}ssh-key: \$\{\{ secrets\.REVIEW_WRITE_KEY \}\}$/m);
          return `${name} ${job}`;
        }),
    ),
  );
  assert.deepEqual(holding.sort(), ["proposal.yml risks", "proposals.yml waiting", "review.yml review"]);
  const mentions = readdirSync(here(".github/workflows")).flatMap((name) => readFileSync(here(`.github/workflows/${name}`), "utf8").match(/REVIEW_WRITE_KEY/g) ?? []);
  assert.equal(mentions.length, 3);
  const steps = stepsOf(jobsOf("proposal.yml").risks);
  assert.ok(steps.findIndex((one) => one.includes("REVIEW_WRITE_KEY")) > steps.findIndex((one) => one.includes("DEEPSEEK_KEY")));
});

test("the orders read are those of the commit orders.commit names, forty hex and no other thing", () => {
  assert.match(readFileSync(here("orders.commit"), "utf8").replaceAll("\r", ""), /^[0-9a-f]{40}\n$/);
  const { risks } = jobsOf("proposal.yml");
  const lines = [
    "set -o pipefail",
    "commit=$(cat orders.commit)",
    '[[ "$commit" =~ ^[0-9a-f]{40}$ ]]',
    "mkdir review",
    'git -C kept archive "$commit" orders | tar -x -C review',
  ];
  assert.ok(risks.includes(lines.map((line) => `          ${line}\n`).join("")));
});

test("no private commit is checked out by its hash, since git tells its title in the log", () => {
  for (const name of readdirSync(here(".github/workflows"))) {
    const steps = Object.values(jobsOf(name)).flatMap(stepsOf).filter((one) => one.includes("rgment-dev/tisty-plugins-review"));
    for (const step of steps) assert.match(step, /^ {10}ref: main$/m, name);
  }
});

test("check.yml has to be told whether it is a first version or an update, and reads its code so", () => {
  const all = readFileSync(here(".github/workflows/check.yml"), "utf8").replaceAll("\r", "");
  assert.match(all, /^ {6}change:\n {8}description: .*\n {8}required: true\n {8}type: string$/m);
  const { lint } = jobsOf("check.yml");
  assert.match(lint, /^ {10}CHANGE: \$\{\{ inputs\.change \}\}$/m);
  assert.match(lint, /node scripts\/code\.mjs "\$SOURCE" read\/lint\.json "--\$CHANGE"/);
  assert.match(jobsOf("proposal.yml").check, /^ {6}change: \$\{\{ needs\.resolve\.outputs\.before == 'first' && 'first' \|\| 'update' \}\}$/m);
  assert.match(jobsOf("plugin.yml").check, /^ {6}change: \$\{\{ needs\.risks\.outputs\.change \}\}$/m);
  assert.match(jobsOf("plugin.yml").risks, /^ {6}change: \$\{\{ steps\.show\.outputs\.change \}\}$/m);
});

test("every workflow that calls check.yml tells it the change", () => {
  const calling = readdirSync(here(".github/workflows")).flatMap((name) =>
    Object.entries(jobsOf(name))
      .filter(([, job]) => job.includes("uses: ./.github/workflows/check.yml"))
      .map(([job, body]) => ({ at: `${name} ${job}`, told: /^ {6}change: \S/m.test(body) })),
  );
  assert.ok(calling.length >= 2);
  assert.deepEqual(calling.filter((one) => !one.told).map((one) => one.at), []);
});

test("a package that comes out different each time is told before it is merged", onUnix, () => {
  const tar = (name, files) => {
    const at = write(join(scratch, "alike", name), files);
    assert.equal(spawnSync("tar", ["-C", at, "-cf", `${at}.tar`, "package"]).status, 0);
    return `${at}.tar`;
  };
  const [one, same, other] = [["one", "x"], ["same", "x"], ["other", "y"]].map(([name, text]) => tar(name, { "package/index.js": text }));
  const alike = (...tars) => spawnSync("bash", [fileURLToPath(new URL("alike.sh", import.meta.url)), ...tars], { encoding: "utf8" });
  assert.equal(alike(one, same).status, 0);
  assert.equal(alike(one, other).status, 1);
  assert.equal(alike(one, tar("more", { "package/index.js": "x", "package/more.js": "x" })).status, 1);
});

const signedAt = (at, more = {}) => ({ id: "kanban", version: "1.0.0", account: "ana", accountId: 55, again: false, at, ...more });

test("a version is of the day it was first signed, and sealing it again does not make it new", () => {
  const [early, late] = ["2026-12-01T03:00:00.000Z", "2026-12-05T03:00:00.000Z"].map((at) => signedAt(at));
  const again = signedAt("2026-11-01T03:00:00.000Z", { again: true });
  assert.equal(first([late, again, early]), early);
  assert.equal(first([again]), null);
  assert.equal(first([]), null);
});

test("each package is listed under the name its account has now, or its folder when GitHub does not say", onUnix, () => {
  const at = answering("listed", {});
  write(at, {
    gh: `#!/usr/bin/env node
const said = { "user/55": "ana-now\\n", "user/77": "not a name\\n" }[process.argv[4]];
if (said) process.stdout.write(said);
else process.exit(1);
`,
  });
  const packages = write(join(at, "packages"), {
    "kanban-1.0.0.zip": "",
    "kanban-1.0.0.signed-1-1.json": signedAt("2026-12-01T03:00:00.000Z"),
    "kanban-1.0.0.signed-9-1.json": signedAt("2026-12-20T03:00:00.000Z", { again: true }),
    "gone-1.0.0.zip": "",
    "gone-1.0.0.signed-2-1.json": signedAt("2026-12-02T03:00:00.000Z", { account: "bob", accountId: 66 }),
    "odd-1.0.0.zip": "",
    "odd-1.0.0.signed-3-1.json": signedAt("2026-12-03T03:00:00.000Z", { account: "eve", accountId: 77 }),
    "bare-1.0.0.zip": "",
    "torn-1.0.0.zip": "",
    "torn-1.0.0.signed-4-1.json": "{",
    "null-1.0.0.zip": "",
    "null-1.0.0.signed-5-1.json": "null",
    "dayless-1.0.0.zip": "",
    "dayless-1.0.0.signed-6-1.json": signedAt("soon"),
  });
  const said = run("listed.mjs", [packages], at);
  assert.equal(said.status, 0, said.stderr);
  const listed = (name) => JSON.parse(readFileSync(join(packages, `${name}-1.0.0.zip.listed.json`), "utf8"));
  assert.deepEqual(listed("kanban"), { author: "ana-now", on: "2026-12-01" });
  assert.deepEqual(listed("gone"), { author: "bob", on: "2026-12-02" });
  assert.deepEqual(listed("odd"), { author: "eve", on: "2026-12-03" });
  for (const name of ["bare", "torn", "null", "dayless"]) {
    assert.equal(existsSync(join(packages, `${name}-1.0.0.zip.listed.json`)), false, name);
    assert.ok(said.stderr.includes(`::warning::nothing says who signed ${name}-1.0.0.zip`), name);
  }
});
