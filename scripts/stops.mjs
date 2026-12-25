import { fileURLToPath } from "node:url";
import { keep } from "./kept.mjs";
import { manifestAt } from "./moderator.mjs";
import { file, RESULTS } from "./proposed.mjs";

const MOST_TOLD = 100;
const stopAt = ({ id, whose }) => `_stopped/${id}/${whose}.json`;
const written = (stop) => `${JSON.stringify(stop, null, 2)}\n`;
const named = ({ id, version }) => `chore(results): ${id} ${version}`;
const versionInMain = (one) => manifestAt(one, "main")?.version ?? null;

function read(one) {
  const said = file(process.env.GITHUB_REPOSITORY, stopAt(one), RESULTS);
  return said && JSON.parse(said);
}

export function stopOf({ account, id, accountId }, author) {
  const stops = [...new Set([accountId, Number(author)])].map((whose) => read({ id, whose })).filter(Boolean);
  if (stops.length === 0) return null;
  const main = versionInMain({ account, id });
  const standing = stops.filter((stop) => main === null || main === stop.main);
  return standing.sort((one, other) => Date.parse(other.at) - Date.parse(one.at))[0] ?? null;
}

export function stopping({ id, version, accountId, proposal, moderator, risks, unread, at }, { account, head, author }) {
  if (!risks?.moderator && !unread) return;
  const whose = moderator && !moderator.includes("proposer") ? accountId : author;
  const stop = { id, version, whose, proposal, head, told: [head], main: versionInMain({ account, id }), at };
  keep(stopAt(stop), written(stop), `${named(stop)} ${unread ? "waits for a moderator" : "was stopped"}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const alsoTold = (head) => (said) => {
    if (!said) return null;
    const stop = JSON.parse(said);
    return written({ ...stop, told: [...stop.told, head].slice(-MOST_TOLD) });
  };
  for (const { head, ...one } of JSON.parse(process.env.WAITING)) keep(stopAt(one), alsoTold(head), `${named(one)} has a new commit`);
}
