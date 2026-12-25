import { readFileSync } from "node:fs";
import { file, rules } from "./proposed.mjs";
import { asked, askedOnce, TISTY } from "./wanted.mjs";

const COMMUNITY = "community";
const HELD_BY = ["update", "deletion", "non_fast_forward"];

export const OFFICIALS = JSON.parse(readFileSync(new URL("../officials.json", import.meta.url), "utf8"));

export function reserved(id) {
  const said = file(TISTY, "npm/create-plugin/template/sdk/rules.json", rules());
  if (said === null) throw new Error("the rules of Tisty name no id of its own");
  const { reserved: ids, reserved_prefix: prefix } = JSON.parse(said);
  return ids.includes(id) || id.startsWith(prefix);
}

export function placed({ id, accountId }) {
  if (!reserved(id)) return { official: false, environment: COMMUNITY, why: "" };
  const why = accountId === OFFICIALS.accountId ? "" : "that id belongs to a plugin of Tisty, and its repository is not of Tisty's account";
  return { official: true, environment: OFFICIALS.environment, why };
}

export function unguarded() {
  const held = new Set(asked("rules/branches/main?per_page=100", ".[].type"));
  const missing = HELD_BY.filter((one) => !held.has(one));
  return missing.length > 0 ? `main of this repository is not held by its rules (${missing.join(", ")}), so its code could be anyone's` : "";
}

export function approvedRun({ run, attempt, moderators }) {
  const { environment } = OFFICIALS;
  const no = (why) => ({ why, by: [] });
  if (attempt !== "1") return no("an approval says no attempt, so only the first one of a run counts: start another run");
  const RULES = '"\\(.can_admins_bypass) \\([.protection_rules[] | select(.type == "required_reviewers") | .reviewers[]] | length)"';
  const [bypass, reviewers] = askedOnce(`environments/${environment}`, RULES)[0].split(" ");
  if (!(Number(reviewers) > 0)) return no(`the environment ${environment} asks nobody to approve`);
  if (bypass !== "false") return no(`the environment ${environment} lets its administrators pass with no approval`);
  const EACH = '.[] | .state as $state | .user.id as $who | .environments[] | "\\($state) \\($who) \\(.name)"';
  const by = askedOnce(`actions/runs/${run}/approvals`, EACH)
    .map((line) => line.split(" "))
    .filter(([state, who, ...name]) => state === "approved" && moderators.has(who) && name.join(" ") === environment)
    .map(([, who]) => ({ where: environment, who: Number(who) }));
  return by.length > 0 ? { why: "", by } : no(`no moderator approved this run in ${environment}`);
}
