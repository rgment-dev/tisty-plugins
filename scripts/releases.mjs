import { asked, isWithdrawn, ofTag, unmatched, withdrawals } from "./wanted.mjs";

// The published releases that are of a plugin, one tag a line, whatever else was released by hand.
//   releases.mjs              all of them
//   releases.mjs --withdrawn  those withdrawn.json takes back
//   releases.mjs --unmatched  none: ends in error if withdrawn.json names what was never published
const mode = process.argv[2];
if (mode === "--unmatched") {
  // A tag stays when its release is hidden, so it also knows what was withdrawn before.
  const lost = unmatched(withdrawals(), asked("tags?per_page=100", ".[].name").map(ofTag).filter(Boolean));
  for (const one of lost) console.log(`::error::withdrawn.json names ${one}, which was never published: nothing was withdrawn for it`);
  process.exitCode = lost.length > 0 ? 1 : 0;
} else {
  for (const tag of asked("releases?per_page=100", ".[] | select(.draft | not) | .tag_name")) {
    const one = ofTag(tag);
    if (one && (mode !== "--withdrawn" || isWithdrawn(one, withdrawals()))) console.log(tag);
  }
}
