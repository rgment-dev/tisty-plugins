import { unguarded } from "./officials.mjs";

const open = unguarded();
console.log(open ? `x  ${open}` : "ok main is held by its rules");
process.exitCode = open ? 1 : 0;
