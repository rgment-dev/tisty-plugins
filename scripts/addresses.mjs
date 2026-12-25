const NAMESPACES = /^http:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xhtml|1999\/xlink|2000\/xmlns\/|XML\/1998\/namespace|1998\/Math\/MathML)$/;
const SCHEMED = /\b(https?|wss?|ftp):\/\/([^\s"'<>`\\)]*)/gi;
const TOKENS = [
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[0-9A-Za-z]{36,}/,
  /\bgithub_pat_[0-9A-Za-z_]{40,}/,
  /\bglpat-[0-9A-Za-z_-]{20,}/,
  /\bxox[abeoprs]-[0-9A-Za-z-]{10,}/,
  /\bAIza[0-9A-Za-z_-]{35}/,
  /\bsk[-_](?:[a-z]{1,12}[-_]){0,3}[0-9A-Za-z]{24,}/,
  /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}/,
  /\bnpm_[0-9A-Za-z]{36}/,
  /\beyJ[0-9A-Za-z_-]{10,1000}\.eyJ[0-9A-Za-z_-]{10,4000}\.[0-9A-Za-z_-]{10}/,
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/,
  /\bBearer [0-9A-Za-z._~+/-]{20,}/,
  /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/"'`:@${}]{1,200}:[^\s/"'`:@${}]{1,200}@[\w.-]/i,
];
const SECRET = /(?:pass(?:word|wd|phrase|code)|secret|token|api[-_]?key|private[-_]?key|access[-_]?key|credential|client[-_]?secret)s?$/i;

export const holdsToken = (text) => TOKENS.some((one) => one.test(text));

const isWords = (value) => value.split(/[-_./]/).every((one) => /^(?:[a-z]*|\d{1,4})$/i.test(one));

const isSecret = (name, value) =>
  SECRET.test(name) &&
  !isWords(value) && /^[^\s(){}<>]{12,200}$/.test(value) && /\d/.test(value) && /[a-z]/i.test(value) && !/^(?:https?:|--|\.|\/|#)/.test(value);

export const secretIn = (name, value) => (isSecret(name, value) ? "secret" : SECRET.test(name) && value.trim().length > 3 ? "maybe-secret" : null);

export function addressesIn(text, whole = true) {
  return [...text.matchAll(SCHEMED)].flatMap((found) => {
    const [address, scheme, rest] = found;
    if (NAMESPACES.test(address)) return [];
    const goesOn = !whole && found.index + address.length === text.length;
    const host = rest.split(/[/?#]/)[0].toLowerCase();
    return [{ at: found.index, isClear: /^(?:http|ws|ftp)$/i.test(scheme), isOnlyScheme: rest === "" && !goesOn, host: goesOn && !/[/?#]/.test(rest) ? null : host }];
  });
}

export const isOutside = (address) => /^\s*(?:[a-z][a-z0-9+.-]*:)?[\\/]{2}/i.test(address.replaceAll(/[\t\n\r]/g, ""));
export const isCode = (address) => /^\s*(?:(?:java|vb)script:|data:(?!image\/|font\/|audio\/|video\/|text\/plain|text\/csv|application\/(?:json|font|octet-stream|pdf))[^,]*,)/i.test(address.replaceAll(/[\t\n\r]/g, ""));
