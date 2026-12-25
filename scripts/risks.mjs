import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as later } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { hash, Untold } from "./orders.mjs";
import { DEEPSEEK, LONGEST_WHY, printOf, readOrders, shown } from "./question.mjs";
import { leave, plain, pluginIn } from "./source.mjs";

export { LONGEST_WHY };

const { model, effort } = DEEPSEEK;
const AGAIN = new Set([408, 429, 500, 502, 503, 504]);
const SAID = {
  found: "stopped, a person looks at it",
  none: "nothing found",
  silent: "it was not answered, so it did not run",
  kept: "what was kept of this code cannot be read",
  untold: "it was not told all it needs",
  unread: "it could not be read",
};
const isObject = (one) => one !== null && typeof one === "object" && !Array.isArray(one);

export function risksIn(answer, lines, kinds) {
  if (!isObject(answer) || Object.keys(answer).join() !== "risks" || !Array.isArray(answer.risks)) return null;
  if (answer.risks.length > DEEPSEEK.mostRisks || !answer.risks.every(isObject)) return null;
  return answer.risks.map(({ kind, file, line, why }) => {
    const isThere = lines.has(file) && Number.isInteger(line) && line >= lines.get(file).from && line < lines.get(file).from + lines.get(file).text.length;
    return { kind: Object.hasOwn(kinds, kind) ? kind : "other", file: isThere ? file : null, line: isThere ? line : null, why: plain(why ?? "", LONGEST_WHY) };
  });
}

export function costOf(usage, at) {
  const count = (one) => (Number.isSafeInteger(one) && one >= 0 ? one : 0);
  const [sent, back] = [count(usage?.prompt_tokens), count(usage?.completion_tokens)];
  const cached = Math.min(sent, count(usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens));
  const { peak, offPeak, peakHoursUtc } = DEEPSEEK.dollarsPerMillion;
  const isPeak = at.getUTCDay() % 6 !== 0 && peakHoursUtc.some(([from, to]) => at.getUTCHours() >= from && at.getUTCHours() < to);
  const price = isPeak ? peak : offPeak;
  return { sent, cached, back, dollars: (cached * price.cached + (sent - cached) * price.fresh + back * price.back) / 1e6 };
}

const judged = (risks) => ({ verdict: "passed", said: risks.length > 0 ? SAID.found : SAID.none, moderator: risks.length > 0 });
const notRun = (said) => ({ verdict: "unfinished", said, moderator: false });

function again(text, print) {
  let kept;
  try {
    kept = JSON.parse(text);
  } catch {
    kept = null;
  }
  const isWhole = kept?.print === print && Array.isArray(kept.risks) && kept.risks.every((one) => isObject(one) && typeof one.kind === "string");
  return isWhole ? judged(kept.risks) : notRun(SAID.kept);
}

async function ask(always, text, key, { api, wait, now }) {
  const body = JSON.stringify({
    model: DEEPSEEK.model,
    messages: [{ role: "system", content: always }, { role: "user", content: text }],
    thinking: { type: "enabled" },
    reasoning_effort: DEEPSEEK.effort,
    response_format: { type: "json_object" },
    max_tokens: DEEPSEEK.mostTokensBack,
    stream: false,
  });
  const spent = [];
  const once = async () => {
    const answer = await fetch(api, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body,
      signal: AbortSignal.timeout(DEEPSEEK.minutes * 60_000),
    }).catch(() => null);
    if (!answer) return { why: "DeepSeek did not answer", again: true };
    if (!answer.ok) return { why: `DeepSeek answered ${answer.status}`, again: AGAIN.has(answer.status) };
    const said = await answer.json().catch(() => null);
    if (said?.usage) spent.push(costOf(said.usage, now()));
    const choice = Array.isArray(said?.choices) ? said.choices[0] : null;
    if (!choice) return { why: "DeepSeek answered something else", again: true };
    if (choice.finish_reason !== "stop") return { why: "DeepSeek stopped before the end", again: choice.finish_reason === "insufficient_system_resource" };
    if (!String(choice.message?.content ?? "").trim()) return { why: "DeepSeek answered nothing", again: true };
    return { content: choice.message.content, sent: spent.at(-1)?.sent ?? 0 };
  };
  for (let left = DEEPSEEK.times; ; left -= 1) {
    const one = await once();
    if (one.content !== undefined || !one.again || left <= 1) return { ...one, spent };
    await wait(DEEPSEEK.waitSeconds * 1000);
  }
}

const NOTHING = { sent: 0, cached: 0, back: 0, dollars: 0 };
const sum = (all) => all.reduce((one, other) => Object.fromEntries(Object.keys(NOTHING).map((name) => [name, one[name] + other[name]])), NOTHING);

function read(answer, { text, lines, kinds }) {
  if (answer.why) return answer;
  if (answer.sent < Buffer.byteLength(text) * DEEPSEEK.leastTokensPerByte) return { why: "DeepSeek did not read all of it" };
  try {
    const keys = [...answer.content.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?/g)].flatMap(([, one, colon]) => (colon ? [JSON.parse(one)] : []));
    const risks = keys.filter((one) => one === "risks").length === 1 ? risksIn(JSON.parse(answer.content), lines, kinds) : null;
    return risks ? { risks } : { why: "DeepSeek answered in another shape" };
  } catch {
    return { why: "what DeepSeek answered is not JSON" };
  }
}

export async function reviewed(plugin, orders, { key, kept, api = DEEPSEEK.api, wait = later, now = () => new Date() }) {
  const print = printOf(plugin, orders);
  if (kept !== undefined) return again(kept, print);
  const unseen = (why) => ({ kind: "unseen", file: null, line: null, why, what: orders.own.unseen });
  const asked = [];
  let risks = [];
  const record = (more) => {
    const cost = { ...sum(asked), prices: DEEPSEEK.dollarsPerMillion.read };
    return { v: 1, print, pull: plugin.pull === null ? null : hash(plugin.pull), ...more, asked, model, effort, orders: orders.print, cost, at: now().toISOString() };
  };
  for (const [what, question] of Object.entries(shown(plugin, orders))) {
    if (question.why) {
      risks = [unseen(`it was not sent: ${question.why}`)];
      break;
    }
    if (!key) return notRun("there is no DeepSeek account yet");
    const { spent, ...answer } = await ask(orders.always, question.text, key, { api, wait, now });
    asked.push({ what, ...sum(spent) });
    const { why, risks: found } = read(answer, question);
    if (why) return { ...notRun(SAID.silent), failed: record({ why: `${what}: ${why}` }) };
    const all = [...(question.missing ? [unseen(question.missing)] : []), ...found, ...question.own].slice(0, DEEPSEEK.mostRisks);
    risks = all.map((one) => ({ ...one, what: question.kinds[one.kind] ?? orders.own[one.kind] ?? orders.own.other }));
    if (risks.length > 0) break;
  }
  return { ...judged(risks), record: record({ risks }) };
}

const HOW = "risks.mjs [--print] <source> [<answers>] --orders <folder> --pull <file> --first | --before <source> | --lost";

export function toldBy(args) {
  const [rest, how, pulls, orders] = [[], [], [], []];
  for (let at = 0; at < args.length; at += 1) {
    if (args[at] === "--first") how.push(null);
    else if (args[at] === "--lost") how.push("lost");
    else if (args[at] === "--before") how.push({ folder: args[(at += 1)] });
    else if (args[at] === "--pull") pulls.push(args[(at += 1)]);
    else if (args[at] === "--orders") orders.push(args[(at += 1)]);
    else rest.push(args[at]);
  }
  const isTold = how.length === 1 && (how[0] === null || how[0] === "lost" || how[0].folder);
  if (!isTold || [pulls, orders].some((all) => all.length !== 1 || !all[0])) throw new Untold(HOW);
  return { rest, before: how[0], pull: pulls[0], orders: orders[0] };
}

const readBy = (folder, { before, pull }) => ({ ...pluginIn(resolve(folder)), before: before?.folder ? pluginIn(resolve(before.folder)) : before, pull: readFileSync(resolve(pull)) });

function keep(folder, name, what) {
  const at = join(folder, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${at}.part`, `${JSON.stringify(what, null, 2)}\n`);
  renameSync(`${at}.part`, at);
}

export async function main(args, { key, ...how }) {
  const isPrint = args.includes("--print");
  try {
    const { rest, ...told } = toldBy(args.filter((one) => one !== "--print"));
    const orders = readOrders(resolve(told.orders));
    const plugin = readBy(rest[0], told);
    const print = printOf(plugin, orders);
    if (isPrint) return console.log(print);
    const answers = resolve(rest[1]);
    const at = join(answers, `${print}.json`);
    const { record, failed, ...said } = await reviewed(plugin, orders, { ...how, key, kept: existsSync(at) ? readFileSync(at, "utf8") : undefined });
    if (record) keep(answers, `${print}.json`, record);
    if (failed) keep(answers, `${print}.failed.json`, failed);
    leave(said);
  } catch (error) {
    const isUntold = error instanceof Untold;
    if (isUntold) console.error(HOW);
    if (isPrint) process.exitCode = 1;
    else leave(notRun(isUntold ? SAID.untold : SAID.unread));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2), { key: process.env.DEEPSEEK_KEY });
