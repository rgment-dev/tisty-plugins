import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const NAMES = {
  opening: ["mark"],
  first: ["mark"],
  update: ["mark", "from", "to"],
  lost: ["mark"],
  heading: ["mark", "path", "count", "what"],
  words: [],
  code: [],
  changes: [],
  pull: [],
  silent: ["mark"],
  picture: ["mark", "path", "size"],
  before: ["mark"],
  added: ["mark", "path"],
  gone: ["mark", "path"],
  changed: ["mark", "path", "lines"],
  same: ["mark"],
  unfit: ["mark"],
};

export const hash = (what) => createHash("sha256").update(what).digest("hex");
export class Untold extends Error {}

export const filled = (text, values) => text.replaceAll(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all));

const isText = (one) => typeof one === "string" && one.trim() !== "";
const isKinds = (one) => one !== null && typeof one === "object" && Object.keys(one).length > 0 && Object.values(one).every(isText);
const holds = (text, names) => isText(text) && names.every((name) => text.includes(`{${name}}`));
const isTold = (text, names) => holds(text, names) && (names[0] !== "mark" || text.startsWith("{mark}"));

function whole({ always, security, coherence, words: { kinds, told, marks } }) {
  const isAsked = holds(always, ["longest"]) && holds(security, ["kinds"]) && holds(coherence, ["kinds"]);
  const isNamed = isKinds(kinds.security) && isKinds(kinds.coherence) && ["unseen", "other"].every((one) => isText(kinds.own[one]));
  const isSaid = Object.entries(NAMES).every(([name, names]) => (name === "opening" ? holds : isTold)(told[name], names));
  return isAsked && isNamed && isSaid && isText(marks.pattern) && isText(marks.why) && Object.hasOwn(kinds.security, marks.kind);
}

export function ordersIn(folder, values) {
  try {
    const [always, security, coherence, words] = ["always.md", "security.md", "coherence.md", "words.json"].map((name) => readFileSync(join(folder, name), "utf8").trim());
    const read = { always, security, coherence, words: JSON.parse(words) };
    if (!whole(read)) throw new Untold();
    const { kinds, told, marks } = read.words;
    const mission = (name) => ({ kinds: kinds[name], text: filled(read[name], { ...values, kinds: Object.entries(kinds[name]).map(([kind, what]) => `- "${kind}": ${what}`).join("\n") }) });
    return {
      print: hash(JSON.stringify([always, security, coherence, kinds, told, marks])),
      always: filled(always, values),
      security: mission("security"),
      coherence: mission("coherence"),
      own: kinds.own,
      told: (name, more = {}) => filled(told[name], more),
      marks: { is: new RegExp(marks.pattern, "u"), kind: marks.kind, why: marks.why },
    };
  } catch {
    throw new Untold();
  }
}
