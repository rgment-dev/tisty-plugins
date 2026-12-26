import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WATCHED_MS = 1_000;
const UNKNOWN_TO_CHROMIUM = "Unrecognized Content-Security-Policy directive 'webrtc'.";

export const plain = (text) =>
  String(text)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/:{2,}/g, ":")
    .replace(/##\[/g, "## [")
    .slice(0, 300);

export async function openedAll(sdk, built, say) {
  const at = (name) => import(pathToFileURL(join(resolve(sdk), name)));
  const [{ read }, { ANSWER_MS, simulated }] = await Promise.all([at("reading.mjs"), at("simulated.mjs")]);
  let reading;
  try {
    reading = read(resolve(built));
  } catch (error) {
    reading = { refused: [error.message] };
  }
  const { told, refused } = reading;
  if (!told) return { pages: 0, wrong: [refused ?? ["it could not be read"]].flat().map((one) => say(`Tisty would refuse the package: ${one}`)) };
  if (told.entries.length === 0) return { pages: 0, wrong: [] };
  const mine = await simulated({ built: resolve(built), told });
  const wrong = [];
  const found = (entry, what) => wrong.push(say(`${entry}: ${what}`));
  const within = (doing) => Promise.race([doing, new Promise((done) => setTimeout(done, ANSWER_MS).unref())]);
  for (const entry of told.entries) {
    const before = mine.calls.length;
    const { page, said, loaded, ask, wentAway } = await mine.open(entry);
    if (!loaded) found(entry, `did not load in ${ANSWER_MS / 1000} s`);
    else {
      if ((await ask("ping", null)) === undefined) found(entry, `did not answer Tisty in ${ANSWER_MS / 1000} s`);
      for (const { id } of entry === "index.html" ? told.contributes.commands : []) {
        if ((await ask("command.run", { command: id })) === undefined) found(entry, `did not answer the command ${id} in ${ANSWER_MS / 1000} s`);
      }
    }
    await within(page.waitForTimeout(WATCHED_MS));
    if ((await within(wentAway())) !== false) found(entry, "went to another page or stopped answering, which Tisty stops it for");
    said.delete(UNKNOWN_TO_CHROMIUM);
    for (const one of said) found(entry, one);
    const denied = mine.calls.slice(before).filter((one) => one.refused === "denied");
    for (const method of new Set(denied.map((one) => one.method))) found(entry, `calls ${method} and manifest.json does not let it`);
    await within(page.close());
  }
  await within(mine.close());
  return { pages: told.entries.length, wrong };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [sdk, built] = process.argv.slice(2);
  let shown = 0;
  const say = (what) => {
    if ((shown += 1) <= 50) console.log(plain(what));
    return what;
  };
  const { pages, wrong } = await openedAll(sdk, built, say);
  if (wrong.length === 0) console.log(pages === 0 ? "ok it has no page to open" : `ok each of its ${pages} pages opens, answers and calls only what it asks for`);
  process.exit(wrong.length === 0 ? 0 : 1);
}
