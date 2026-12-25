import { fileURLToPath } from "node:url";
import { keep } from "./kept.mjs";
import { file, RESULTS } from "./proposed.mjs";

const stopAt = ({ id, repositoryId }) => `_stopped/${id}-${repositoryId}.json`;
const write = (stop, message) => keep(stopAt(stop), `${JSON.stringify(stop, null, 2)}\n`, `chore(results): ${stop.id} ${stop.version} ${message}`);

export function stopOf(one, published = []) {
  const said = file(process.env.GITHUB_REPOSITORY, stopAt(one), RESULTS);
  const stop = said && JSON.parse(said);
  const isOut = published.some((other) => other.id === stop?.id && other.version === stop.version);
  return stop && !stop.over && !isOut ? stop : null;
}

export function stopping({ id, version, repositoryId, risks, verdict, unread }, { head, pull }) {
  if (risks?.moderator || unread) return write({ id, version, repositoryId, head, pull, told: head, over: false }, unread ? "waits for a moderator" : "was stopped");
  const stop = verdict === "passed" ? stopOf({ id, repositoryId }) : null;
  if (stop) write({ ...stop, over: true }, "is stopped no more");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { id, repositoryId, head } of JSON.parse(process.env.WAITING)) {
    const stop = stopOf({ id, repositoryId });
    if (stop) write({ ...stop, told: head }, "has a new commit");
  }
}
