import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { alerts } from "./alerts.mjs";
import { scanned, verdict } from "./antivirus.mjs";
import { asking } from "./asking.mjs";
import { loose, misnamed } from "./deps.mjs";
import { first } from "./listed.mjs";
import { compared, proposing, resultAt, rules } from "./proposed.mjs";
import { awaited, judged, ran } from "./ran.mjs";
import { checked, report, together } from "./report.mjs";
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
  ];
  assert.deepEqual(asking(asked, [{ id: "docs.read", class: "minimal" }, { id: "network", class: "risky" }]), [
    "minimal  docs.read [folder: Work]: Read them.",
    "minimal  docs.read [folder: Home] (optional): Read those.",
    "risky    network [hosts: a.com, b.com]: Fetch.",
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
  const passing = Object.fromEntries(["build", "rules", "vulnerabilities", "code"].map((name) => [name, { result: "success" }]));
  return { ...passing, tested: { result: "success", outputs: { verdict: "passed" } }, antivirus: { result: "success", outputs: { verdict: "passed", said: "none of 60" } }, ...verdicts };
};

test("a proposal passes only when each check that can stop it ran and passed", () => {
  const all = (verdicts) => together(checked(needing(verdicts)));
  assert.equal(all(), "passed");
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
const RULES_AT = "repos/rgment-dev/Tisty/contents/templates/plugin/sdk/rules.json";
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
  const at = write(join(scratch, "same"), { "manifest.json": '{"id":"kanban"}', "spaced.json": '{"id": "kanban"}' });
  const print = createHash("sha256").update('{"id":"kanban"}').digest("hex");
  const same = (name) => spawnSync("bash", [fileURLToPath(new URL("same.sh", import.meta.url)), join(at, name), print]).status;
  assert.deepEqual(["manifest.json", "spaced.json", "none.json"].map(same), [0, 1, 1]);
});

const HEAD = "b".repeat(40);
const MANIFEST = JSON.stringify({ id: "kanban", version: "1.1.0", repository: "https://github.com/ana/kanban" });
const PROPOSED = { id: "kanban", manifest: createHash("sha256").update(MANIFEST).digest("hex"), commit: COMMIT, repositoryId: 7, accountId: 55 };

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
  ...OWN_RULES,
};

test("a proposal is checked once under each set of rules, and again when nothing answered", onUnix, () => {
  const started = (name, more) => {
    const at = gh(name, { ...opened, ...more });
    const said = run("proposals.mjs", [], at);
    assert.equal(said.status, 0, said.stderr);
    return logged(at).length;
  };
  const last = (verdict, tisty = rules()) => ({ [RESULT]: JSON.stringify({ verdict, tisty, checks: [{ name: "rules", verdict }] }) });
  const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const tried = (...ones) => ({ [RUNS]: ones.map(([status, hours]) => `${status} ${ago(hours)} kanban ${HEAD} ${rules()}\n`).join("") });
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
  const lacking = (name) => {
    const checks = [{ name: "rules", verdict: "passed" }, { name: "tested", verdict: "unfinished" }, { name: "socket", verdict: "unfinished" }];
    if (name) checks.push({ name, verdict: "unfinished" });
    return { [RESULT]: JSON.stringify({ verdict: "unfinished", tisty: rules(), checks }) };
  };
  assert.equal(started("no-checks", lacking()), 0);
  assert.equal(started("no-checks-nor-antivirus", lacking("antivirus")), 1);
  assert.equal(started("taken", { [TREE]: TWICE }), 0);
  const at = gh("named", opened);
  run("proposals.mjs", [], at);
  assert.deepEqual(logged(at), [["workflow", "run", "proposal.yml", "-f", "account=ana", "-f", "id=kanban", "-f", `head=${HEAD}`, "-f", `tisty=${rules()}`, "-f", "author=55"]]);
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
    const at = gh(name, { ...opened, ...lacking, ...answers });
    const said = run("proposals.mjs", [], at);
    assert.equal(said.status, 0, said.stderr);
    return logged(at).length;
  };
  assert.equal(started("checks-passed", onThatCommit({ runs: [checkRun()] })), 1);
  assert.equal(started("checks-never", onThatCommit()), 0);
  assert.equal(started("checks-failed", onThatCommit({ runs: [checkRun({ conclusion: "failure" })] })), 0);
  assert.equal(started("checks-going", onThatCommit({ runs: [checkRun({ status: "in_progress", conclusion: null })] })), 0);
  assert.equal(started("checks-unknown", {}), 0);
});

const offering = (...pulls) => {
  const list = pulls.map(([number, author]) => `${number} ${HEAD} ${author}\n`).join("");
  const answers = { ...OWN_RULES, [OPEN]: list, [RUNS]: "", [TREE]: "" };
  for (const [number] of pulls) {
    const id = `plugin-${number}`;
    const of = `ana/${id}`;
    answers[`${PULLS}/${number}/files?per_page=3`] = `added community-plugins/${of}/manifest.json\nadded community-plugins/${of}/source.json\n`;
    answers[contents("manifest", HEAD, of)] = MANIFEST.replace('"kanban"', `"${id}"`);
    answers[contents("source", HEAD, of)] = JSON.stringify({ commit: COMMIT, repositoryId: 7, accountId: 55 });
  }
  return answers;
};
const round = (name, answers) => {
  const at = gh(name, answers);
  const said = run("proposals.mjs", [], at);
  assert.equal(said.status, 0, said.stderr);
  const asked = readFileSync(join(at, "asked"), "utf8").split("\n");
  const started = logged(at).map((args) => Number(args.join(" ").match(/id=plugin-(\d+)/)[1]));
  const read = asked.flatMap((path) => /pulls\/(\d+)\/files/.exec(path)?.[1] ?? []).map(Number);
  return { started, read, said: said.stdout };
};
const earlier = (count, author, hours = 2) => ({
  [RUNS]: Array.from({ length: count }, (_, at) => `completed ${new Date(Date.now() - hours * 3_600_000).toISOString()} other-${at} ${HEAD} ${rules()} ${author}\n`).join(""),
});
const numbers = (from, count) => Array.from({ length: count }, (_, at) => from + at);

test("the files of each pull request are asked once, and one that fails stops no other", onUnix, () => {
  const answers = offering([1, 55], [2, 66], [3, 77]);
  answers[`${PULLS}/2/files?per_page=3`] = undefined;
  const { started, read, said } = round("one-fails", answers);
  assert.deepEqual(read, [1, 2, 3]);
  assert.deepEqual(started, [1, 3]);
  assert.match(said, /::warning::pull request 2: .*HTTP 404/);
});

test("past ten open pull requests of an author the newer ones are not read, except the officials'", onUnix, () => {
  const trusted = OFFICIALS.accountId;
  const theirs = numbers(1, 12).map((number) => [number, 55]);
  const own = numbers(13, 12).map((number) => [number, trusted]);
  const { read } = round("many-open", offering(...theirs, ...own));
  assert.deepEqual(read, [...numbers(1, 10), ...numbers(13, 12)]);
});

test("each author has one check started a round, the oldest first", onUnix, () => {
  const { started } = round("one-each", offering([4, 55], [5, 55], [6, 66]));
  assert.deepEqual(started, [4, 6]);
});

test("an author has ten checks a day and the officials' account has no such limit", onUnix, () => {
  const trusted = OFFICIALS.accountId;
  assert.deepEqual(round("ninth", { ...offering([1, 55]), ...earlier(9, 55) }).started, [1]);
  assert.deepEqual(round("tenth", { ...offering([1, 55], [2, 66]), ...earlier(10, 55) }).started, [2]);
  assert.deepEqual(round("unlimited", { ...offering([1, trusted], [2, trusted]), ...earlier(12, trusted) }).started, [1, 2]);
});

test("a run whose name says no author is still a try of its pull request", onUnix, () => {
  const tries = (author) => ({
    [RUNS]: numbers(1, 3).map(() => `completed ${new Date(Date.now() - 7_200_000).toISOString()} plugin-1 ${HEAD} ${rules()}${author}\n`).join(""),
  });
  assert.deepEqual(round("unnamed", { ...offering([1, 55]), ...tries("") }).started, []);
  assert.deepEqual(round("named-run", { ...offering([1, 55]), ...tries(" 55") }).started, []);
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
  const env = { ID: "kanban", VERSION: "1.1.0", COMMIT, MANIFEST: PROPOSED.manifest, REPOSITORY_ID: "7", ACCOUNT_ID: "55", OWNER: "same", VERDICT: "", SAID: "", RUN: "https://run" };
  const told = (name, more, report, answers = {}) => {
    const at = gh(name, { "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}", ...answers });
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
  assert.deepEqual([result.repositoryId, result.accountId], [7, 55]);
  assert.match(resultAt(result), /^kanban\/[0-9a-f]{64}-a{40}-7-55\.json$/);
  assert.equal(body.branch, "results");
  const { v, id, version, manifest, commit, tisty, verdict: came, class: riskiest, print, size, run: at } = result;
  assert.deepEqual(
    [v, id, version, manifest, commit, tisty, came, riskiest, print, size, at],
    [1, "kanban", "1.1.0", PROPOSED.manifest, COMMIT, rules(), "passed", "risky", "p", 12, "https://run"],
  );
  assert.equal(told("silent", {}, null).result.verdict, "unfinished");
  const before = (tisty) => ({ [RESULT]: JSON.stringify({ sha: "old", verdict: "passed", tisty }) });
  const late = { VERDICT: "failed", SAID: "its repository is not of the account its source.json names" };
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
  const first = told("first", {}, report, {
    "GET repos/o/r/git/ref/heads/results": undefined,
    "POST repos/o/r/git/trees": '{"sha":"t"}',
    "POST repos/o/r/git/commits": '{"sha":"c"}',
    "POST repos/o/r/git/refs": "{}",
  });
  assert.deepEqual(first.log.map(([method]) => method), ["POST", "POST", "POST", "PUT"]);
  assert.deepEqual(first.log[1][2].parents, []);
});

const [MERGED, BEFORE] = ["c".repeat(40), "d".repeat(40)];
const [mario] = JSON.parse(readFileSync(here("moderators.json"), "utf8"));
const REVIEWS = "GET repos/rgment-dev/Tisty/pulls/7/reviews?per_page=100";
const MAIN_RULES = "GET repos/o/r/rules/branches/main?per_page=100";
const ENVIRONMENT = "GET repos/o/r/environments/signing";
const APPROVALS = "GET repos/o/r/actions/runs/900/approvals";
const PULL_OF = `GET repos/rgment-dev/Tisty/commits/${MERGED}/pulls`;
const reviews = (...ones) => ({ [REVIEWS]: ones.map(([who, state, commit = HEAD]) => `${who} ${state} ${commit}\n`).join("") });
const reviewer = { type: "required_reviewers", reviewers: [{ type: "User", reviewer: { id: mario.id } }] };
const asks = (more) => ({ [ENVIRONMENT]: { can_admins_bypass: false, protection_rules: [reviewer], ...more } });
const yes = (more, path = APPROVALS) => ({ [path]: [{ state: "approved", user: { id: mario.id }, environments: [{ name: "signing" }], ...more }] });

const signing = (name, { id = "kanban", accountId = 55, author = accountId } = {}) => {
  const { commit, env: theirs } = remote(`${name}-remote`, "v1.1.0");
  const of = `ana/${id}`;
  const text = JSON.stringify({ id, version: "1.1.0", repository: "https://github.com/ana/kanban" });
  const hash = createHash("sha256").update(text).digest("hex");
  const result = `GET repos/o/r/contents/${resultAt({ id, manifest: hash, commit, repositoryId: 7, accountId })}?ref=results`;
  const passed = (more) => JSON.stringify({ verdict: "passed", print: "p", repositoryId: 7, accountId, ...more });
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
    const told = { ...theirs, ACCOUNT: "ana", ID: id, VERSION: "1.1.0", COMMIT: commit, CLASS: "risky", PRINT: "p", GITHUB_RUN_ID: "900", GITHUB_RUN_ATTEMPT: "1" };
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
  assert.deepEqual(community.kept(), { proposal, approvals: [{ where: "review", who: mario.id }] });
  community.said(reviews(), { CLASS: "minimal" });
  assert.deepEqual(community.kept(), { proposal, approvals: [] });
  community.said({ [PULL_OF]: "" }, { CLASS: "minimal" });
  assert.deepEqual(community.kept(), { proposal: { merge: MERGED }, approvals: [] });
  const own = signing("kept-own", { id: "brainsty", accountId: OFFICIALS.accountId });
  own.said({ ...asks(), ...yes(), ...reviews() });
  assert.deepEqual(own.kept().approvals, [{ where: "signing", who: mario.id }]);
  const theirs = signing("kept-theirs", { id: "brainsty", accountId: OFFICIALS.accountId, author: 55 });
  theirs.said({ ...asks(), ...yes() });
  assert.deepEqual(theirs.kept().approvals, [{ where: "review", who: mario.id }, { where: "signing", who: mario.id }]);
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
  const approval = { proposal: { number: 7 }, approvals: [{ where: "review", who: 1 }] };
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
      "tisty/templates/plugin/sdk/deps.mjs": "export const LICENCES = new Set();\n",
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
  assert.deepEqual(reaching.sort(), ["index.yml sign", "plugin.yml sign"]);
  assert.match(jobsOf("index.yml").sign, /^ {4}environment: community$/m);
  assert.doesNotMatch(jobsOf("index.yml").sign, /environment:.*signing|OFFICIALS/);
  const { resolve, sign } = jobsOf("plugin.yml");
  assert.match(sign, /^ {4}environment: \$\{\{ needs\.resolve\.outputs\.environment \}\}$/m);
  assert.match(resolve, /^ {6}environment: \$\{\{ steps\.resolve\.outputs\.environment \}\}$/m);
  for (const half of ["KEY", "PASSWORD"]) {
    assert.ok(jobsOf("index.yml").sign.includes(`TISTY_SIGNING_${half}: \${{ secrets.COMMUNITY_PQ_SIGNING_${half} }}\n`));
    const either = `secrets.OFFICIALS_PQ_SIGNING_${half} || secrets.COMMUNITY_PQ_SIGNING_${half}`;
    assert.ok(sign.includes(`TISTY_SIGNING_${half}: \${{ needs.resolve.outputs.official == 'true' && ${either} }}\n`));
  }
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
  });
  const said = run("listed.mjs", [packages], at);
  assert.equal(said.status, 0, said.stderr);
  const listed = (name) => JSON.parse(readFileSync(join(packages, `${name}-1.0.0.zip.listed.json`), "utf8"));
  assert.deepEqual(listed("kanban"), { author: "ana-now", on: "2026-12-01" });
  assert.deepEqual(listed("gone"), { author: "bob", on: "2026-12-02" });
  assert.deepEqual(listed("odd"), { author: "eve", on: "2026-12-03" });
  assert.equal(existsSync(join(packages, "bare-1.0.0.zip.listed.json")), false);
  assert.match(said.stderr, /::warning::nothing says who signed bare-1\.0\.0\.zip/);
});
