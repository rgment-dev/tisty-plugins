import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ofTag } from "./wanted.mjs";

const REVIEW = "rgment-dev/tisty-plugins-review";
const TIMES = 5;
const PRINT = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;

export const caseAt = ({ id, version }) => `https://github.com/${REVIEW}/issues?q=${encodeURIComponent(`in:title "${id} ${version}"`)}`;

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const written = (path, what) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof what === "string" ? what : `${JSON.stringify(what, null, 2)}\n`);
};

export function added(kept, one) {
  const { id, version, ...tried } = one;
  const all = kept ?? { v: 1, id, version, tries: [] };
  const mark = ({ head, print = null, unread, run }) => JSON.stringify([head, print, unread ? run : null]);
  const isThere = all.tries.some((other) => mark(other) === mark(tried));
  return isThere ? all : { ...all, tries: [...all.tries, tried] };
}

function isVersion({ id, version }) {
  const same = ofTag(`${id}-v${version}`);
  return same?.id === id && same.version === version;
}

function sane({ id, version, head, pull, commit = head }) {
  if (!isVersion({ id, version }) || ![head, commit].every((one) => COMMIT.test(one)) || !Number.isSafeInteger(pull) || pull < 1) throw new Error("that is no version of a pull request");
}

function noted(review, one) {
  const at = join(review, "cases", one.id, `${one.version}.json`);
  written(at, added(existsSync(at) ? json(at) : null, one));
}

export function answered(review, answers, one) {
  const { print, moderator, run, ...rest } = one;
  sane(one);
  if (!PRINT.test(print)) throw new Error("the answer has no print");
  const [answer, failed] = [`${print}.json`, `${print}.failed.json`].map((name) => join(answers, name));
  if (existsSync(failed)) written(join(review, "failed", `${print}-${run}.json`), readFileSync(failed, "utf8"));
  if (!existsSync(answer)) {
    if (!moderator) return;
    if (!existsSync(failed)) throw new Error("a person has to look, and there is no answer to show");
    return noted(review, { ...rest, run, print, unread: true });
  }
  const text = readFileSync(answer, "utf8");
  const kept = join(review, "answers", `${print}.json`);
  if (!existsSync(kept)) written(kept, text);
  const { risks, asked } = JSON.parse(text);
  if (moderator) noted(review, { ...rest, run, print, risks, asked: asked.map((each) => each.what) });
}

const steady = (found) => JSON.stringify(found).replace(/\b(of|only) \d+ engines/g, "engines");

export function standing(last, { found, unread }) {
  const unreadKinds = new Set(unread.map(({ kind }) => kind));
  const left = last.filter(({ kind }) => unreadKinds.has(kind));
  return [...left, ...found].sort((one, other) => one.kind.localeCompare(other.kind));
}

function noteIfNew(path, head, key, now, tried) {
  const all = existsSync(path) ? json(path) : { v: 1, ...head, tries: [] };
  const last = all.tries.at(-1)?.[key] ?? [];
  const next = now(last);
  if (steady(next) !== steady(last)) written(path, { ...all, tries: [...all.tries, { ...tried, [key]: next }] });
}

export function reviewed(review, { versions, unread }, tried) {
  for (const one of versions) {
    const { id, version } = one;
    if (!isVersion(one)) throw new Error("that is no version");
    noteIfNew(join(review, "weekly", id, `${version}.json`), { id, version }, "found", (last) => standing(last, one), tried);
  }
  const all = [...unread, ...versions.flatMap(({ id, version, unread: each }) => each.map(({ kind, why }) => `${id} ${version}: ${kind}: ${why}`))].sort();
  noteIfNew(join(review, "weekly", "_unread.json"), {}, "unread", () => all, tried);
}

export function delivered(review, message, change) {
  const git = (...args) => spawnSync("git", ["-C", review, ...args], { encoding: "utf8" });
  const did = (...args) => {
    if (git(...args).status !== 0) throw new Error(`git ${args[0]} of the private repository failed`);
  };
  for (let left = TIMES; ; left -= 1) {
    change();
    did("add", "--all");
    if (git("diff", "--cached", "--quiet").status === 0) return;
    did("-c", "user.name=tisty-plugins", "-c", "user.email=tisty-plugins@users.noreply.github.com", "commit", "--quiet", "-m", message);
    if (git("push", "--quiet", "origin", "HEAD:main").status === 0) return;
    if (left <= 1) throw new Error("the private repository took nothing");
    did("fetch", "--quiet", "origin", "main");
    did("reset", "--quiet", "--hard", "FETCH_HEAD");
  }
}

function main([mode, review, answers]) {
  const { ID: id, VERSION: version, HEAD: head, COMMIT: commit, REPOSITORY: repository, PULL, PRINT: print, MODERATOR, RUN: run, WAITING } = process.env;
  const at = new Date().toISOString();
  if (mode === "answered") {
    const one = { id, version, pull: Number(PULL), head, repository, commit, run, at, print, moderator: MODERATOR === "true" };
    return delivered(review, `answer: ${id} ${version}`, () => answered(review, answers, one));
  }
  if (mode === "reviewed") return delivered(review, "review: what is published", () => reviewed(review, json(answers), { run, at }));
  const all = JSON.parse(WAITING);
  return delivered(review, "wait: a new commit of what was stopped", () => {
    for (const one of all) {
      sane(one);
      noted(review, { id: one.id, version: one.version, pull: one.pull, head: one.head, at });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
    console.log("ok");
  } catch {
    console.error("x  the private repository could not be written");
    process.exitCode = 1;
  }
}
