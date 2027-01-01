import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as parser from "@typescript-eslint/parser";
import { Linter } from "eslint";
import sonarjs from "eslint-plugin-sonarjs";
import typescript from "typescript";
import { addressesIn, holdsToken, secretIn } from "./addresses.mjs";
import { css, html } from "./markup.mjs";
import { changesIn, isPlain, leave, plain, sourceOf, textOf, wordsOf } from "./source.mjs";
import { reading } from "./syntax.mjs";

export const STOPS = {
  "sonarjs/code-eval": "runs a text as code",
  "sonarjs/disabled-auto-escaping": "turns off what makes HTML safe",
  "sonarjs/dompurify-unsafe-config": "turns off what makes HTML safe",
  "sonarjs/encryption-secure-mode": "weak cryptography",
  "sonarjs/hashing": "weak cryptography",
  "sonarjs/insecure-jwt-token": "weak cryptography",
  "sonarjs/no-weak-cipher": "weak cryptography",
  "sonarjs/no-weak-keys": "weak cryptography",
  "sonarjs/unverified-certificate": "takes any certificate",
  "sonarjs/unverified-hostname": "takes any certificate",
  "sonarjs/weak-ssl": "weak cryptography",
  "sonarjs/xml-parser-xxe": "reads files through XML",
  eval: "runs a text as code",
  "code-address": "an address that is code",
  inline: "code made or written outside a file of code",
  remote: "loads code from outside the package",
  "unknown-code": "loads code from where it cannot be told",
  binary: "code nobody can read",
  blob: "a long text nobody can read",
  minified: "code written so that nobody reads it",
  invisible: "characters that hide what the code says",
  hidden: "hides what it takes from the page",
  window: "hands on the whole window, so what is taken from it cannot be told",
  secret: "a secret written in the code",
  weak: "weak cryptography",
  clear: "an address with no encryption",
  escape: "turns off what makes HTML safe",
  network: "reaches the network without the SDK",
  storage: "keeps data without the SDK",
  leaves: "takes the page elsewhere",
  frame: "brings a frame of its own",
  host: "asks for a site that neither network.fetch nor an account of network.signIn names",
  outside: "takes something outside src/ and sdk/",
  nowhere: "takes a file that is not there",
  undeclared: "takes a library it does not declare",
  machine: "the build reaches the machine or the network",
  settings: "the build follows settings that are not read here",
  kind: "a file of a kind that is not read here",
  name: "a file whose name is not plain",
  link: "neither a file nor a folder",
  unparsed: "code that cannot be read",
  changelog: "an update has to say what it changes: write it in CHANGELOG.md, under a heading with its version, as in ## 1.2.0",
};
const INFORMS = {
  html: "puts HTML in the page",
  address: "names a site that is not among its hosts",
  scheme: "names the scheme of an address with no encryption",
  "unknown-host": "asks for a site that cannot be told before it runs",
  "maybe-secret": "what may be a password or a secret written in the code",
  fetches: "calls something named fetch that is not the page's own",
  "sonarjs/no-hardcoded-passwords": "what may be a password written in the code",
  "sonarjs/no-hardcoded-secrets": "what may be a secret written in the code",
  "sonarjs/hardcoded-secret-signatures": "what may be a secret written in the code",
  "sonarjs/pseudo-random": "a random number that can be guessed",
  "sonarjs/no-hardcoded-ip": "names a machine by its number",
  "sonarjs/super-linear-regex": "a pattern that a long text makes slow",
};

const CODE = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const MARKUP = new Set([".html", ".svg"]);
const TEXT = new Set([".txt", ".md", ".mmd", ".csv", ".glsl", ".vert", ".frag", ".wgsl"]);
const MEDIA = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".ogg", ".wav", ".mp4", ".webm"]);
const DATA = /data:(?:image|font|audio|video)\/[\w.+-]{1,40}(?:;[\w=-]{1,40}){0,3},[\w%+/=.~-]*/gi;
const TRIED = [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json", "/index.ts", "/index.tsx", "/index.js", "/index.mjs"];
const SETTINGS = /^(?:vite\.config\.\w+|postcss\.config\.\w+|\.postcssrc(?:\.\w+)?|[jt]sconfig(?:\.\w+)*\.json|\.env(?:\..+)?)$/i;
const INVISIBLE = /[\u202A-\u202E\u2066-\u2069\u3164\uFFA0]|[\u{E0000}-\u{E007F}]/u;
const ESCAPED = /\\x[0-9a-f]{2}|\\u(?:[0-9a-f]{4}|\{[0-9a-f]+\})/gi;
const KEYED = /"((?:[^"\\]|\\.){1,100})"\s*:\s*"((?:[^"\\]|\\.){1,300})"/g;
const TYPES = /^tsc(?: -p (?:\.|tsconfig\.json)| --noEmit)*$/;
const WIDE = 200;
const WIDEST = 5000;
const LARGEST = 1 << 20;

const linter = new Linter({ configType: "flat" });
const RULES = Object.fromEntries([
  ...Object.entries(sonarjs.configs.recommended.rules).filter(([, how]) => how !== "off"),
  ...Object.keys(STOPS).filter((id) => id.startsWith("sonarjs/")).map((id) => [id, "error"]),
]);

const nameIn = (from) => from.split("/").slice(0, from.startsWith("@") ? 2 : 1).join("/");
const lineOf = (text, at) => text.slice(0, at).split("\n").length;

export function findingsIn(folder, { isUpdate = false } = {}) {
  const all = new Map();
  const unread = [];
  const found = (id, path, line = 1) => all.set(`${id} ${path} ${line}`, { id, path, line, stops: Object.hasOwn(STOPS, id) });
  const json = (name) => JSON.parse(readFileSync(join(folder, name), "utf8"));
  const [manifest, npm] = [json("manifest.json"), json("package.json")];
  const reached = { "network.fetch": (one) => [one], "network.signIn": (one) => one.accounts ?? [] };
  const hosts = (manifest.permissions ?? [])
    .flatMap((one) => (Object.hasOwn(reached, one.id) ? reached[one.id](one) : []))
    .flatMap((one) => one.hosts ?? [])
    .map((one) => String(one).toLowerCase());
  const uses = manifest.uses ?? [];
  const bundled = new Set([...Object.keys(npm.dependencies ?? {}), ...uses.map((one) => one.slice(0, one.lastIndexOf("@"))), "tisty-api"]);
  const installed = new Set([...bundled, ...Object.keys(npm.devDependencies ?? {})]);
  const isThere = (path) => existsSync(join(folder, path)) && statSync(join(folder, path)).isFile();

  const KEPT = /^(?:src|sdk|locales|starts|package|node_modules)(?:\/|$)/;
  const namedByBuild = (text, line) => {
    const at = posix.normalize(text.replaceAll("\\", "/")).replace(/^(?:\.\.?\/)+/, "").replace(/\/$/, "");
    if (!/^[\w.@-][\w.@/-]*$/.test(at) || KEPT.test(at) || at === "." || at === "..") return;
    const real = join(folder, at);
    const isRun = (name) => CODE.has(extname(name)) || MARKUP.has(extname(name));
    if (existsSync(real) && (statSync(real).isDirectory() ? readdirSync(real, { recursive: true }).some(isRun) : isRun(at))) found("outside", "build.mjs", line);
  };

  const ledFrom = (path, builds) => (from, line, how) => {
    const [clean, query] = from.split(/[?#]/);
    const isBeside = /^\.{1,2}(?:\/|$)/.test(clean) || (["script", "link", "beside", "code", "glob"].includes(how) && !clean.startsWith("@uses/"));
    if (clean.startsWith("@uses/")) return uses.includes(clean.split("/")[1]) || found("undeclared", path, line);
    if (!isBeside && !clean.startsWith("/")) {
      const mayTake = builds || how !== "import" ? installed : bundled;
      return mayTake.has(nameIn(clean)) || found("undeclared", path, line);
    }
    const at = posix.normalize(posix.join(posix.dirname(path), clean));
    if (clean === "" || /^\/|[\\%:]/.test(clean) || !/^(?:src|sdk)\//.test(at)) return found("outside", path, line);
    if (how === "glob") return at.includes("..") && found("outside", path, line);
    const real = [at, ...TRIED.map((one) => `${at}${one}`), at.replace(/\.([cm]?)js(x?)$/, ".$1ts$2"), at.replace(/\.js$/, ".tsx")].find(isThere);
    if (!real) return how === "type" || found("nowhere", path, line);
    const isRun = how === "script" || how === "code" || /(?:^|&)(?:worker|sharedworker)\b/.test(query ?? "");
    if (isRun && !CODE.has(extname(real))) return found("kind", path, line);
    const isRead = [CODE, MARKUP, MEDIA].some((one) => one.has(extname(real))) || [".css", ".json"].includes(extname(real)) || (TEXT.has(extname(real)) && /^(?:raw|url)\b/.test(query ?? ""));
    if (!isRead) found("kind", path, line);
  };

  const code = (path, text, builds) => {
    const own = { rules: { source: reading({ hosts, led: ledFrom(path, builds), builds, named: namedByBuild }) } };
    const isJsx = /[jt]sx$/.test(path) || /\.[cm]?js$/.test(path);
    const config = {
      files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
      languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: isJsx } } },
      linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "off" },
      plugins: { sonarjs, own },
      rules: { ...RULES, "own/source": "error" },
    };
    for (const one of linter.verify(text, [config], { filename: `src/read${extname(path)}`, allowInlineConfig: false })) {
      if (one.fatal) found("unparsed", path, one.line);
      else if (!one.ruleId) unread.push(path);
      else found(one.ruleId === "own/source" ? one.message : one.ruleId, path, one.line);
    }
  };

  const texts = (path, text) => {
    for (const [at, line] of text.split("\n").entries()) {
      if (holdsToken(line)) found("secret", path, at + 1);
      if (INVISIBLE.test(line)) found("invisible", path, at + 1);
    }
  };
  const legible = (path, whole) => {
    const text = whole.replaceAll(DATA, "");
    const lines = text.split("\n");
    const escaped = text.match(ESCAPED)?.join("").length ?? 0;
    const isWide = text.length > 1000 && text.length / lines.length > WIDE;
    if (isWide || lines.some((one) => one.length > WIDEST) || escaped > Math.max(200, text.length / 10)) found("minified", path);
  };
  const addresses = (path, text) => {
    for (const { isClear, isOnlyScheme, host, at } of addressesIn(text)) {
      if (isOnlyScheme) continue;
      if (isClear) found("clear", path, lineOf(text, at));
      else if (path !== "manifest.json" && !hosts.includes(host)) found("address", path, lineOf(text, at));
    }
    for (const one of text.matchAll(KEYED)) {
      const id = secretIn(one[1], one[2]);
      if (id) found(id, path, lineOf(text, one.index));
    }
  };

  for (const { path, isFile, bytes } of sourceOf(folder)) {
    const builds = path === "build.mjs";
    const kind = extname(path).toLowerCase();
    if (!isPlain(path)) found("name", path);
    if (!isFile) {
      found("link", path);
      continue;
    }
    if (SETTINGS.test(posix.basename(path)) || (path.startsWith("src/") && posix.basename(path) === "package.json") || path.split("/").includes("node_modules")) found("settings", path);
    const text = textOf(bytes);
    if (MEDIA.has(kind)) {
      if (bytes.length > 0 && text !== null) found("kind", path);
      continue;
    }
    if (text === null || bytes.length > LARGEST || kind !== extname(path)) {
      found(text === null ? "binary" : "kind", path);
      continue;
    }
    texts(path, text);
    const how = { found: (id, line) => found(id, path, line), led: ledFrom(path, builds) };
    try {
      if (CODE.has(kind)) {
        legible(path, text);
        code(path, text, builds);
      } else if (MARKUP.has(kind)) html(text, how);
      else if (kind === ".css") css(text, how);
      else if (kind === ".json") addresses(path, text);
      else if (!TEXT.has(kind)) found("kind", path);
    } catch (error) {
      console.error(`${plain(path)} was not read: ${plain(error.message)}`);
      unread.push(path);
    }
  }

  if (isUpdate) {
    const log = wordsOf(folder).find((one) => one.path === "CHANGELOG.md");
    const text = log?.bytes ? textOf(log.bytes) : null;
    if (text === null || !changesIn(text, String(manifest.version))) found("changelog", "CHANGELOG.md");
  }

  const { scripts = {} } = npm;
  const isOther = scripts.build !== "node build.mjs" || (scripts.types !== undefined && !TYPES.test(scripts.types)) || ["prebuild", "postbuild", "pretypes", "posttypes"].some((one) => scripts[one]);
  if (isOther || npm.postcss || npm.babel || npm.browser) found("settings", "package.json");
  for (const name of readdirSync(folder).filter((one) => SETTINGS.test(one) && !/^tsconfig\.json$/.test(one))) found("settings", name);
  const types = existsSync(join(folder, "tsconfig.json")) ? readFileSync(join(folder, "tsconfig.json"), "utf8") : "{}";
  const { config, error } = typescript.parseConfigFileTextToJson("tsconfig.json", types);
  const led = [config?.extends ?? []].flat().concat(config?.compilerOptions?.jsxImportSource ?? []);
  if (error || led.some((one) => typeof one !== "string" || !installed.has(nameIn(one)))) found("settings", "tsconfig.json");

  return { found: [...all.values()], unread: [...new Set(unread)] };
}

const placed = ({ path, line }) => `${plain(path)}:${line}`;

export function judged({ found, unread }) {
  const stops = found.filter((one) => one.stops).length;
  if (stops > 0) return { verdict: "failed", said: `${stops} to fix in its source`, moderator: false };
  if (unread.length > 0) return { verdict: "unfinished", said: `${unread.length} files of its source could not be read`, moderator: false };
  return { verdict: "passed", said: `nothing stops its source and ${found.length} to look at`, moderator: false };
}

const why = ({ id }) => STOPS[id] ?? INFORMS[id] ?? "quality";
export const detailed = ({ found, unread }) => [
  ...found.map((one) => ({ rule: one.id, stops: one.stops, file: isPlain(one.path) ? one.path : plain(one.path), line: one.line, why: why(one) })),
  ...unread.map((path) => ({ rule: "unread", stops: true, file: isPlain(path) ? path : plain(path), line: 1, why: "could not be read" })),
];

export function lines({ found }) {
  const said = found.filter((one) => one.stops).map((one) => `x  ${placed(one)} ${why(one)} (${one.id})`);
  const others = Map.groupBy(found.filter((one) => !one.stops), (one) => one.id);
  for (const [id, all] of others) said.push(`-  ${why(all[0])} (${id}), ${all.length}: ${all.slice(0, 3).map(placed).join(", ")}`);
  return said;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const HOW = ["--first", "--update"];
  const args = process.argv.slice(2);
  const [folder, out] = args.filter((one) => !HOW.includes(one)).map((one) => resolve(one));
  const how = args.filter((one) => HOW.includes(one));
  let read = { found: [], unread: [] };
  let said = { verdict: "unfinished", said: "its source could not be read", moderator: false };
  try {
    if (how.length === 1) {
      read = findingsIn(folder, { isUpdate: how[0] === "--update" });
      said = judged(read);
    } else said.said = "it was not told whether it is an update";
  } catch (error) {
    console.error(plain(error.message));
  }
  for (const one of lines(read)) console.log(one);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ v: 1, verdict: said.verdict, found: detailed(read) }, null, 2)}\n`);
  leave(said);
}
