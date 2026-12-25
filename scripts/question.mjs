import { randomBytes } from "node:crypto";
import { extname } from "node:path";
import { diff } from "node:util";
import { hash, ordersIn } from "./orders.mjs";
import { changesIn, isPlain, LINES, textOf } from "./source.mjs";
import { VERSION } from "./wanted.mjs";

export const DEEPSEEK = {
  api: "https://api.deepseek.com/chat/completions",
  model: "deepseek-v4-pro",
  effort: "high",
  mostBytes: 1_000_000,
  mostTokensBack: 32_768,
  mostRisks: 100,
  mostLinesCompared: 4000,
  leastTokensPerByte: 1 / 12,
  minutes: 10,
  times: 3,
  waitSeconds: 30,
  dollarsPerMillion: {
    from: "https://api-docs.deepseek.com/quick_start/pricing",
    read: "2026-12-24",
    peak: { cached: 0.044, fresh: 1.32, back: 3.96 },
    offPeak: { cached: 0.022, fresh: 0.66, back: 1.98 },
    peakHoursUtc: [[1, 4], [6, 10]],
  },
};

const UNSEEN = {
  lost: "there was a version before, and nobody compared this one with it",
  unfit: "what changed since the version before did not fit, so nobody compared it",
};

const PICTURES = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".ogg", ".wav", ".mp4", ".webm"]);
export const LONGEST_WHY = 400;
export const PULL = "pull request";

export const readOrders = (folder) => ordersIn(folder, { longest: LONGEST_WHY, pull: PULL });

const { model, effort, mostBytes, mostTokensBack, mostRisks, mostLinesCompared } = DEEPSEEK;
const numbered = (line, number) => `${number}| ${line}`;
const removed = (line, number) => `was ${number}| ${line}`;
const ASKED = [model, effort, mostBytes, mostTokensBack, mostRisks, mostLinesCompared, numbered("", 0), removed("", 0)];

const printed = (files) => files.map(({ path, bytes }) => [path, bytes ? hash(bytes) : null]);
export const printOf = ({ source, words, before, pull }, orders) =>
  hash(JSON.stringify([ASKED, orders.print, printed(source), printed(words), before === null || before === "lost" ? before : printed(before.source), pull === null ? null : hash(pull)]));

export function versionOf(source) {
  try {
    const { version } = JSON.parse(source.find((one) => one.path === "manifest.json").bytes.toString("utf8"));
    return VERSION.test(version) ? version : null;
  } catch {
    return null;
  }
}

const ranges = (numbers) => {
  const all = [];
  for (const one of numbers) {
    if (all.at(-1)?.[1] === one - 1) all.at(-1)[1] = one;
    else all.push([one, one]);
  }
  return all.map(([from, to]) => (from === to ? from : `${from}-${to}`)).join(", ");
};

export function comparedLines(now, then) {
  let from = 0;
  while (from < now.length && from < then.length && now[from] === then[from]) from += 1;
  let end = 0;
  while (end < now.length - from && end < then.length - from && now.at(-1 - end) === then.at(-1 - end)) end += 1;
  const [mine, theirs] = [now.slice(from, now.length - end), then.slice(from, then.length - end)];
  const isLong = mine.length + theirs.length > mostLinesCompared;
  const steps = isLong ? [...mine.map((line) => [1, line]), ...theirs.map((line) => [-1, line])] : diff(mine, theirs);
  let [at, was] = [from, from];
  const [added, gone] = [[], []];
  for (const [how, line] of steps) {
    if (how >= 0) at += 1;
    if (how <= 0) was += 1;
    if (how > 0) added.push(at);
    if (how < 0) gone.push([line, was]);
  }
  return { added, gone };
}

function differences(say, source, before) {
  const [now, then] = [source, before.source].map((files) => new Map(files.map(({ path, bytes }) => [path, bytes])));
  const parts = [];
  const linesOf = (bytes) => (bytes === undefined ? [] : (textOf(bytes) ?? "").split(LINES));
  for (const path of [...new Set([...now.keys(), ...then.keys()])]) {
    const [mine, theirs] = [now.get(path), then.get(path)];
    if (mine && theirs && mine.equals(theirs)) continue;
    if (theirs === undefined) parts.push(say("added", { path }));
    else {
      const { added, gone } = comparedLines(linesOf(mine), linesOf(theirs));
      parts.push(mine === undefined ? say("gone", { path }) : say("changed", { path, lines: ranges(added) || "none" }), ...gone.map(([line, number]) => removed(line, number)));
    }
  }
  return parts.length > 0 ? [say("before"), ...parts] : [say("same")];
}

const amiss = ({ path, bytes }) => {
  if (!isPlain(path)) return "a file of its source has a name that is not plain";
  if (bytes === null) return "its source holds something that is neither a file nor a folder";
  const isText = textOf(bytes) !== null;
  if (PICTURES.has(extname(path))) return bytes.length > 0 && isText ? "a file of its source is named as a picture and is text" : "";
  return isText ? "" : "a file of its source is not text";
};

export function shown(plugin, orders, mark = randomBytes(16).toString("hex")) {
  const { source, words, before, pull } = plugin;
  const isUpdate = before !== null && before !== "lost";
  const old = isUpdate ? before.source : [];
  if ([...source, ...words, ...old, { bytes: pull }].some(({ bytes }) => bytes?.includes(mark))) return shown(plugin, orders);

  const say = (name, more) => orders.told(name, { mark, ...more });
  const wrong = (files) => files.map(amiss).find(Boolean);
  const isLocale = ({ path }) => path.split("/")[0] === "locales";
  const [locales, others] = [words.filter(isLocale), words.filter((one) => !isLocale(one))];
  const notSource = wrong([...source, ...locales]);
  if (notSource) return { security: { why: notSource } };
  const whole = (all, mission) => [say("opening"), mark, ...all, mark, mission.text].join("\n");
  const fits = (text) => Buffer.byteLength(text) <= mostBytes;
  const large = { why: `what it is made of is larger than the ${mostBytes / 1000} KB that are read whole` };

  const lines = new Map();
  const file = ({ path, bytes }, what) => {
    if (PICTURES.has(extname(path))) return [say("picture", { path, size: bytes.length })];
    const each = textOf(bytes).split(LINES);
    lines.set(path, { from: 1, text: each });
    return [say("heading", { path, count: each.length, what: say(what) }), ...each.map((line, at) => numbered(line, at + 1))];
  };
  const marked = (all) =>
    [...all].flatMap(([path, one]) => one.text.flatMap((line, at) => (orders.marks.is.test(line) ? [{ kind: orders.marks.kind, file: path, line: one.from + at, why: orders.marks.why }] : [])));

  const code = [...source.flatMap((one) => file(one, "code")), ...locales.flatMap((one) => file(one, "words"))];
  const own = new Map(lines);
  const first = whole(code, orders.security);
  if (!fits(first)) return { security: large };
  const asked = { security: { text: first, lines: own, kinds: orders.security.kinds, own: marked(own) } };

  const notWords = wrong(others) || (pull !== null && textOf(pull) === null ? "the text of its pull request cannot be read" : "");
  if (notWords) return { ...asked, coherence: { why: notWords } };
  const version = versionOf(source);
  const said = [before === null ? say("first") : isUpdate ? say("update", { from: versionOf(before.source) ?? "another", to: version ?? "this one" }) : say("lost")];
  said.push(...others.filter((one) => one.path !== "CHANGELOG.md").flatMap((one) => file(one, "words")));
  if (before !== null) {
    const log = others.find((one) => one.path === "CHANGELOG.md");
    const changes = log && version ? changesIn(textOf(log.bytes), version, isUpdate ? versionOf(before.source) : null) : null;
    if (changes) {
      lines.set(log.path, { from: changes.from, text: changes.lines });
      said.push(say("heading", { path: log.path, count: changes.lines.length, what: say("changes") }), ...changes.lines.map((line, at) => numbered(line, changes.from + at)));
    } else said.push(say("silent"));
  }
  if (pull?.length > 0) said.push(...file({ path: PULL, bytes: pull }, "pull"));

  const isShown = isUpdate && !wrong(old);
  const apart = isShown ? differences(say, source, before) : [];
  const isWhole = !isUpdate || (isShown && fits(whole([...code, ...said, ...apart], orders.coherence)));
  const second = whole([...code, ...said, ...(isWhole ? apart : [say("unfit")])], orders.coherence);
  if (!fits(second)) return { ...asked, coherence: large };
  const missing = before === "lost" ? UNSEEN.lost : isWhole ? null : UNSEEN.unfit;
  const late = marked([...lines].filter(([path]) => !own.has(path)));
  return { ...asked, coherence: { text: second, lines, kinds: orders.coherence.kinds, own: late, missing } };
}
