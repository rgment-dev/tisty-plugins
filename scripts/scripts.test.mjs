import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { alerts } from "./alerts.mjs";
import { scanned, verdict } from "./antivirus.mjs";
import { asking } from "./asking.mjs";
import { loose, misnamed } from "./deps.mjs";
import { compared, proposing, resultAt, rules } from "./proposed.mjs";
import { checked, report, together } from "./report.mjs";
import { holds, isWithdrawn, ofTag, tagOf, unmatched, wanted } from "./wanted.mjs";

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
  const who = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"];
  const said = spawnSync("git", ["-C", at, ...who, ...args], { encoding: "utf8" });
  assert.equal(said.status, 0, said.stderr);
  return said.stdout.trim();
};

test("everything takes Tisty from the same commit", () => {
  const commit = readFileSync(here("tisty.commit"), "utf8").trim();
  assert.match(commit, /^[0-9a-f]{40}$/);
  const revs = [...readFileSync(here("Cargo.toml"), "utf8").matchAll(/rev = "([^"]+)"/g)].map(([, rev]) => rev);
  assert.deepEqual(revs, [commit, commit]);
});

test("the maker's root is the one Tisty compiles in", { skip: !TISTY && "TISTY names no checkout" }, () => {
  const root = (text) => /MAKER_ROOT: &str = "([^"]+)"/.exec(text)?.[1];
  const app = root(readFileSync(join(TISTY, "crates/tisty-core/src/guide_seal.rs"), "utf8"));
  assert.ok(app);
  assert.equal(root(readFileSync(here("src/lib.rs"), "utf8")), app);
});

const COMMIT = "a".repeat(40);
const community = (id, manifest = {}, source = {}) => ({
  [`community-plugins/${id}/manifest.json`]: { id, version: "1.0.0", repository: "https://github.com/ana/kanban", ...manifest },
  [`community-plugins/${id}/source.json`]: { commit: COMMIT, ...source },
});

test("a community plugin comes from the repository and commit that were merged", () => {
  const { found, wrong } = wanted(write(join(scratch, "one"), community("kanban")));
  assert.deepEqual(wrong, []);
  assert.deepEqual(found, [{ id: "kanban", kind: "community", version: "1.0.0", repository: "ana/kanban", commit: COMMIT, path: "." }]);
});

test("what could reach a command, or name another plugin, is told and not built", () => {
  const cases = {
    branch: [{}, { commit: "main" }],
    elsewhere: [{ repository: "https://gitlab.com/ana/kanban" }],
    climbing: [{ repository: "https://github.com/ana/../kanban" }],
    posing: [{ id: "kanban" }],
    version: [{ version: "1.0.0+$(id)" }],
  };
  const files = Object.entries(cases).map(([id, [manifest, source]]) => community(id, manifest, source));
  const { found, wrong } = wanted(write(join(scratch, "bad"), Object.assign({}, ...files)));
  assert.deepEqual(found, []);
  assert.deepEqual(wrong.map((one) => one.split(":")[0]).sort(), Object.keys(cases).sort());
});

test("an official comes from the last commit that touched it, and only if it has something to build", () => {
  const at = write(join(scratch, "official"), {
    "core-plugins/cerebro/manifest.json": { id: "cerebro", version: "0.4.1" },
    "core-plugins/cerebro/package.json": {},
    "core-plugins/agentes/manifest.json": { id: "agentes", version: "0.2.0" },
  });
  git(at, "init", "-q");
  git(at, "add", ".");
  git(at, "commit", "-qm", "one");
  const commit = git(at, "rev-parse", "HEAD");
  write(at, { "other.txt": "x" });
  git(at, "add", ".");
  git(at, "commit", "-qm", "two");
  const { found } = wanted(at);
  assert.deepEqual(found, [
    { id: "cerebro", kind: "official", version: "0.4.1", repository: "rgdevment/Tisty", commit, path: "core-plugins/cerebro" },
  ]);
});

test("a commit is only the repository's when a branch or a tag has it", () => {
  const at = write(join(scratch, "theirs"), { "a.txt": "a" });
  git(at, "init", "-q");
  git(at, "add", ".");
  git(at, "commit", "-qm", "one");
  const kept = git(at, "rev-parse", "HEAD");
  git(at, "checkout", "-q", "--detach");
  write(at, { "b.txt": "b" });
  git(at, "add", ".");
  git(at, "commit", "-qm", "loose");
  const loosened = git(at, "rev-parse", "HEAD");
  // As GitHub keeps a fork's: there, and on no branch.
  git(at, "update-ref", "refs/pull/1/head", loosened);
  git(at, "checkout", "-q", "-");
  const address = `file://${at.replaceAll("\\", "/")}`;
  assert.equal(holds(address, kept), true);
  assert.equal(holds(address, loosened), false);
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

test("only npm's registry, with its hash, and Tisty's own types may be installed", () => {
  const fits = (at, one) => loose(locked(at, one), []).length === 0;
  assert.ok(fits("node_modules/sigma", { resolved: NPM, integrity: "sha512-x" }));
  assert.ok(fits("node_modules/tisty-api", { resolved: "../../packages/tisty-api", link: true }));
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
  const said = report({ build: { result: "success" }, rules: { result: "failure" }, browser: { result: "skipped" }, scorecard: { result: "success", outputs: {} } });
  const row = (words) => said.split("\n").find((one) => one.includes(words));
  assert.match(row("Built from"), /passed/);
  assert.match(row("Tisty's rules"), /failed/);
  for (const words of ["Chromium", "OSV", "CodeQL", "Scorecard", "Socket", "VirusTotal"]) {
    assert.match(row(words), /not run/);
    assert.doesNotMatch(row(words), /passed/);
  }
});

const ran = (verdicts = {}) => {
  const passing = Object.fromEntries(["build", "rules", "browser", "vulnerabilities", "code"].map((name) => [name, { result: "success" }]));
  return { ...passing, antivirus: { result: "success", outputs: { verdict: "passed", said: "none of 60" } }, ...verdicts };
};

test("a proposal passes only when each check that can stop it ran and passed", () => {
  const all = (verdicts) => together(checked(ran(verdicts)));
  assert.equal(all(), "passed");
  assert.equal(all({ code: { result: "failure" } }), "failed");
  assert.equal(all({ code: { result: "cancelled" } }), "unfinished");
  assert.equal(all({ antivirus: { result: "skipped" } }), "unfinished");
  assert.equal(all({ antivirus: { result: "failure", outputs: { verdict: "unfinished", said: "no account" } } }), "unfinished");
  assert.equal(all({ antivirus: { result: "failure", outputs: { verdict: "failed", said: "1 of 60" } } }), "failed");
  assert.equal(all({ rules: { result: "failure" }, browser: { result: "skipped" }, antivirus: { result: "skipped" } }), "failed");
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
  assert.equal(of("community-plugins/kanban/manifest.json", "community-plugins/kanban/source.json"), "kanban");
  assert.equal(of("community-plugins/kanban/source.json"), "kanban");
  assert.equal(of("community-plugins/kanban/manifest.json", "community-plugins/other/manifest.json"), null);
  assert.equal(of("community-plugins/kanban/manifest.json", ".github/workflows/ci.yml"), null);
  assert.equal(of("community-plugins/moderators.json"), null);
  assert.equal(of("community-plugins/../manifest.json"), null);
  assert.equal(of(), null);
  assert.equal(proposing([{ status: "removed", path: "community-plugins/kanban/manifest.json" }]), null);
});

test("versions are ordered as semver orders them", () => {
  const rising = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.1-0", "1.9.0", "1.10.0"];
  for (const [at, one] of rising.entries()) {
    for (const [other, that] of rising.entries()) assert.equal(compared(one, that), Math.sign(at - other), `${one} ${that}`);
  }
});

// Stands for gh: it answers from a file by the path asked, and writes down each workflow it is told to start.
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

test("a run builds only what main of Tisty names, once", onUnix, () => {
  const tisty = write(join(scratch, "resolved"), { "core-plugins/cerebro/manifest.json": { id: "cerebro", version: "0.4.1" }, "core-plugins/cerebro/package.json": {} });
  git(tisty, "init", "-q");
  git(tisty, "add", ".");
  git(tisty, "commit", "-qm", "one");
  const named = { ID: "cerebro", VERSION: "0.4.1", COMMIT: git(tisty, "rev-parse", "HEAD") };
  const free = answering("gh-free", {});
  assert.equal(run("resolve.mjs", [tisty], free, named).status, 0);
  assert.equal(readFileSync(join(free, "output"), "utf8"), "kind=official\nrepository=rgdevment/Tisty\npath=core-plugins/cerebro\n");
  const why = (at, env) => run("resolve.mjs", [tisty], at, { ...named, ...env }).stderr;
  assert.match(why(free, { COMMIT }), /Tisty now names/);
  assert.match(why(free, { ID: "other" }), /names no plugin/);
  const taken = answering("gh-taken", { "repos/o/r/git/matching-refs/tags/cerebro-v0.4.1": ["refs/tags/cerebro-v0.4.1"] });
  assert.match(why(taken), /published already/);
});

test("the author's manifest has to be the one proposed, byte by byte", onUnix, () => {
  const at = write(join(scratch, "same"), { "manifest.json": '{"id":"kanban"}', "spaced.json": '{"id": "kanban"}' });
  const print = createHash("sha256").update('{"id":"kanban"}').digest("hex");
  const same = (name) => spawnSync("bash", [fileURLToPath(new URL("same.sh", import.meta.url)), join(at, name), print]).status;
  assert.deepEqual(["manifest.json", "spaced.json", "none.json"].map(same), [0, 1, 1]);
});

const HEAD = "b".repeat(40);
const MANIFEST = JSON.stringify({ id: "kanban", version: "1.1.0", repository: "https://github.com/ana/kanban" });
const PROPOSED = { id: "kanban", manifest: createHash("sha256").update(MANIFEST).digest("hex"), commit: COMMIT };

// As the one above, but told apart by the whole path, and with bytes, errors and what it was sent.
const gh = (name, answers) => {
  const at = write(join(scratch, name), {
    gh: `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const answers = ${JSON.stringify(answers)};
const log = (one) => appendFileSync(${JSON.stringify(join(scratch, name, "log"))}, JSON.stringify(one) + "\\n");
if (args[0] === "workflow") { log(args); process.exit(0); }
const method = (args.find((one) => one.startsWith("--method=")) ?? "--method=GET").slice(9);
const body = args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : undefined;
if (method !== "GET") log([method, args[2], body]);
const answer = answers[method + " " + args[2].replace(/&created=.*/, "")];
if (answer === undefined) { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
process.stdout.write(answer);
`,
    log: "",
  });
  chmodSync(join(at, "gh"), 0o755);
  return at;
};
const logged = (at) => readFileSync(join(at, "log"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const contents = (name, ref) => `GET repos/rgdevment/Tisty/contents/community-plugins/kanban/${name}.json?ref=${ref}`;
const PULLS = "GET repos/rgdevment/Tisty/pulls";
const RUNS = "GET repos/o/r/actions/workflows/proposal.yml/runs?per_page=100";
const RESULT = `GET repos/o/r/contents/${resultAt(PROPOSED)}?ref=results`;
const opened = {
  [`${PULLS}?state=open&base=main&per_page=100`]: `7 ${HEAD}\n8 ${COMMIT}\n`,
  [`${PULLS}/7/files?per_page=100`]: "added community-plugins/kanban/manifest.json\nadded community-plugins/kanban/source.json\n",
  [`${PULLS}/8/files?per_page=100`]: "modified README.md\n",
  [contents("manifest", HEAD)]: MANIFEST,
  [contents("source", HEAD)]: JSON.stringify({ commit: COMMIT }),
  [RUNS]: "",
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
  const at = gh("named", opened);
  run("proposals.mjs", [], at);
  assert.deepEqual(logged(at), [["workflow", "run", "proposal.yml", "-f", "id=kanban", "-f", `head=${HEAD}`, "-f", `tisty=${rules()}`]]);
});

test("a version that cannot be one is answered before anything of it is built", onUnix, () => {
  const refs = "GET repos/o/r/git/matching-refs/tags/kanban-v1.1.0";
  const said = (name, more, env = {}) => {
    const at = gh(name, { ...opened, [refs]: "", ...more });
    const it = run("proposal.mjs", [], at, { ID: "kanban", HEAD, ...env });
    return it.status === 0 ? readFileSync(join(at, "output"), "utf8") : it.stderr;
  };
  const merged = (version) => ({ [contents("manifest", "main")]: JSON.stringify({ id: "kanban", version }) });
  const lower = said("lower", merged("1.1.0"));
  assert.match(lower, /verdict=failed\nsaid=its version has to be higher/);
  assert.match(lower, new RegExp(`manifest=${PROPOSED.manifest}\n`));
  assert.match(said("again", { [refs]: "refs/tags/kanban-v1.1.0\n" }), /verdict=failed\nsaid=that version was published already/);
  assert.match(said("branch", {}, { HEAD: "main" }), /is not a whole commit/);
  assert.match(said("climb", {}, { ID: "../x" }), /is not an id/);
});

test("the result names what it judged, and a check that never told is not a pass", onUnix, () => {
  const put = `repos/o/r/contents/${resultAt(PROPOSED)}`;
  const env = { ID: "kanban", VERSION: "1.1.0", COMMIT, MANIFEST: PROPOSED.manifest, VERDICT: "", SAID: "", RUN: "https://run" };
  const told = (name, more, report, answers = {}) => {
    const at = gh(name, { "GET repos/o/r/git/ref/heads/results": "{}", [`PUT ${put}`]: "{}", ...answers });
    const from = join(at, "report.json");
    if (report) writeFileSync(from, JSON.stringify(report));
    const said = run("result.mjs", [from], at, { ...env, ...more });
    assert.equal(said.status, 0, said.stderr);
    const [, , body] = logged(at).at(-1);
    return { body, log: logged(at), result: JSON.parse(Buffer.from(body.content, "base64")) };
  };
  const report = { class: "risky", print: "p", size: "12", checks: checked(ran()) };
  const { result, body } = told("told", {}, report, { [RESULT]: JSON.stringify({ sha: "old" }) });
  assert.equal(body.sha, "old");
  assert.equal(body.branch, "results");
  const { v, id, version, manifest, commit, tisty, verdict: came, class: riskiest, print, size, run: at } = result;
  assert.deepEqual(
    [v, id, version, manifest, commit, tisty, came, riskiest, print, size, at],
    [1, "kanban", "1.1.0", PROPOSED.manifest, COMMIT, rules(), "passed", "risky", "p", 12, "https://run"],
  );
  assert.equal(told("silent", {}, null).result.verdict, "unfinished");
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
