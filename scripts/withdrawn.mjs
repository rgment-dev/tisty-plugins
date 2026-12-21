import { asked, isWithdrawn, ofTag, withdrawals } from "./wanted.mjs";

// The published releases that withdrawn.json takes back, one tag a line.
const withdrawn = withdrawals();
for (const tag of asked("releases?per_page=100", ".[] | select(.draft | not) | .tag_name")) {
  const one = ofTag(tag);
  if (one && isWithdrawn(one, withdrawn)) console.log(tag);
}
