import { appendFileSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ALONE = ["build.mjs", "manifest.json"];
const LONGEST = 200;

export const plain = (text, most = LONGEST) => String(text).replaceAll(/\bwww\./gi, "www ").replaceAll(/(?!:[\d ])[^\p{L}\p{N} ._/,;()+-]/gu, " ").replaceAll(/ {2,}/g, " ").trim().slice(0, most);

export const isPlain = (path) => /^(?!.*\/\/)[\w.+()[\]-][\w./+()[\]-]*$/.test(path) && !path.split("/").includes("..");

const inOrder = (one, other) => (one < other ? -1 : 1);

export function filesIn(folder, at) {
  return readdirSync(join(folder, at))
    .sort(inOrder)
    .flatMap((name) => {
      const path = `${at}/${name}`;
      const is = lstatSync(join(folder, path));
      if (is.isDirectory()) return filesIn(folder, path);
      return [{ path, isFile: is.isFile() }];
    });
}

export function sourceOf(folder) {
  const alone = ALONE.map((path) => ({ path, isFile: lstatSync(join(folder, path)).isFile() }));
  if (!lstatSync(join(folder, "src")).isDirectory()) throw new Error("src is not a folder");
  return [...alone, ...filesIn(folder, "src")].map((one) => ({ ...one, bytes: one.isFile ? readFileSync(join(folder, one.path)) : null }));
}

const fileAt = (folder, path) => {
  const isFile = lstatSync(join(folder, path)).isFile();
  return { path, isFile, bytes: isFile ? readFileSync(join(folder, path)) : null };
};
const isThere = (folder, path) => readdirSync(folder).includes(path);

export function wordsOf(folder) {
  const isFolder = isThere(folder, "locales") && lstatSync(join(folder, "locales")).isDirectory();
  const locales = isFolder ? filesIn(folder, "locales").map((one) => fileAt(folder, one.path)) : isThere(folder, "locales") ? [{ path: "locales", isFile: false, bytes: null }] : [];
  return [...["README.md", "CHANGELOG.md"].filter((path) => isThere(folder, path)).map((path) => fileAt(folder, path)), ...locales];
}

export const pluginIn = (folder) => ({ source: sourceOf(folder), words: wordsOf(folder) });

export const LINES = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*)$/;
const LETTERS = 4;
const LISTED = /^[ \t]*[-*+][ \t]+\S/;
const APART = /<!--[\s\S]*?(?:-->|(?![\s\S]))|^ {0,3}(`{3,}(?=[^`\r\n]*$)|~{3,})[\s\S]*?(?:^ {0,3}\1|(?![\s\S]))|`[^`\r\n]+`/gm;

export function changesIn(text, version, since) {
  const without = (is) => text.replaceAll(APART, (one, fence) => (is(one, fence) ? one.replaceAll(/[^\r\n\v\f\u0085\u2028\u2029]/g, " ") : one)).split(LINES);
  const isComment = (one) => one.startsWith("<!--");
  const [seen, shown] = [without((one, fence) => fence || isComment(one)), without(isComment)];
  const levelOf = (line) => HEADING.exec(line)?.[1].length ?? 9;
  const named = (name) => (line) => /^\[?v?([^\s\](),:]+)/i.exec(HEADING.exec(line)?.[2])?.[1] === name;
  const after = (from, is) => {
    const next = seen.findIndex((line, index) => index > from && is(line));
    return next < 0 ? seen.length : next;
  };
  const endOf = (at) => after(at, (line) => levelOf(line) <= levelOf(seen[at]));
  const says = (at) => {
    const said = shown.slice(at, endOf(at)).filter((line, index) => !HEADING.test(seen[at + index]));
    return said.some((line) => LISTED.test(line)) || (said.join(" ").match(/\p{L}/gu)?.length ?? 0) >= LETTERS;
  };
  const isNamed = named(version);
  const at = seen.findIndex((line, index) => isNamed(line) && says(index));
  if (at < 0) return null;
  const next = endOf(at);
  const last = since ? after(at, named(since)) : seen.length;
  return { from: at + 1, lines: text.split(LINES).slice(at, last < seen.length ? last : next) };
}

export function textOf(bytes) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

export function leave(result) {
  const isWhole = result.verdict !== "passed" || typeof result.moderator === "boolean";
  const { verdict, said, moderator } = isWhole ? result : { verdict: "unfinished", said: "it did not say whether a moderator has to look" };
  console.log(`${verdict}: ${said}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `moderator=${moderator === true}\nsaid=${plain(said)}\nverdict=${verdict}\n`);
  process.exitCode = verdict === "passed" ? 0 : 1;
}
