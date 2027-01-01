import { file } from "./proposed.mjs";
import { askedOnce, asked, folderOf, TISTY } from "./wanted.mjs";

const NARROWS = ["kind", "event", "root", "list", "folder"];
const BY_ITSELF = { first: new Set(["minimal", "medium"]), update: new Set(["minimal", "medium", "risky"]) };
const PULL = '.[] | select(.merged_at != null and .base.ref == "main") | "\\(.number) \\(.merge_commit_sha) \\(.head.sha) \\(.user.id)"';

const reaches = (had, asks) => (asks.hosts ?? []).every((host) => had.hosts?.includes(host));
const isSameService = (had, asks) => ["signInAt", "keyFrom"].every((one) => had[one] === asks[one]) && reaches(had, asks);

const covers = (had, asks) =>
  had.id === asks.id &&
  NARROWS.every((one) => had[one] === asks[one]) &&
  reaches(had, asks) &&
  (asks.programs ?? []).every((one) => had.programs?.includes(one)) &&
  (asks.accounts ?? []).every((service) => (had.accounts ?? []).some((one) => isSameService(one, service)));

export const asksMore = (now, before) =>
  (now.permissions ?? []).some((asks) => !(before.permissions ?? []).some((had) => covers(had, asks)));

export function reasons({ now, before, whose, riskiest, accountId, author, lastBy, risk }) {
  const known = [accountId, before ? lastBy : null].filter((one) => Number.isSafeInteger(one) && one > 0);
  return Object.entries({
    permission: !BY_ITSELF[before ? "update" : "first"].has(riskiest),
    "new-permission": Boolean(before) && asksMore(now, before),
    owner: whose === "changed",
    proposer: !known.includes(author),
    risk,
  })
    .filter(([, asks]) => asks)
    .map(([why]) => why);
}

export function merging(sha) {
  const [number, , head, author] =
    asked(`commits/${sha}/pulls`, PULL, TISTY)
      .map((line) => line.split(" "))
      .find(([, merge]) => merge === sha) ?? [];
  return number ? { number, head, author } : null;
}

export function lastMerged(one, ref) {
  const sha = askedOnce(`commits?sha=${ref}&path=${folderOf(one)}&per_page=1`, ".[0].sha // empty", TISTY)[0];
  return sha ? merging(sha) : null;
}

export function lastBy(one, ref) {
  const author = lastMerged(one, ref)?.author;
  return author ? Number(author) : null;
}

export function manifestAt(one, ref) {
  const said = file(TISTY, `${folderOf(one)}/manifest.json`, ref);
  return said && JSON.parse(said);
}
