import { parse, parseFragment } from "parse5";
import { addressesIn, isCode, isOutside } from "./addresses.mjs";

const ADDRESSES = new Set(["src", "href", "xlink:href", "srcset", "imagesrcset", "data", "poster", "action", "formaction", "background", "ping", "manifest", "srcdoc", "to", "values", "from"]);
const NEVER = new Set(["base", "object", "embed", "iframe", "frame", "applet", "portal"]);
const lineAt = (text, at) => text.slice(0, at).split("\n").length;

export function readCss(text) {
  const kept = text.replaceAll(/"(?:\\[\s\S]|[^"\\\n\r\f])*"|'(?:\\[\s\S]|[^'\\\n\r\f])*'|url\(\s*(?!["'\s])[^)]*\)|\/\*[\s\S]*?(?:\*\/|$)/gi, (one) =>
    one.startsWith("/*") ? one.replaceAll(/[^\n]/g, " ") : one,
  );
  return kept.replaceAll(/\\(?:([0-9a-f]{1,6})[ \t\n]?|([^\n0-9a-f]))/gi, (_, hex, one) => (hex ? String.fromCodePoint(Math.min(Number.parseInt(hex, 16), 0x10ffff) || 0xfffd) : one));
}

export function css(text, { found, led, line = 1 }) {
  const code = readCss(text);
  const at = (index) => line - 1 + lineAt(code, index);
  for (const one of code.matchAll(/@(?:import|plugin|config|reference)\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)) {
    const [, from] = one;
    if (isOutside(from)) found("remote", at(one.index));
    else led(from, at(one.index), "css");
  }
  for (const one of code.matchAll(/(?:url|src|image-set|image)\(\s*["']?([^"')]+)/gi)) {
    if (isCode(one[1])) found("code-address", at(one.index));
    else if (isOutside(one[1])) found("network", at(one.index));
  }
  for (const one of code.matchAll(/["'(]\s*((?:https?:|wss?:)?\/\/[^"')\s]+)/gi)) if (addressesIn(one[1]).length > 0 || one[1].startsWith("//")) found("network", at(one.index));
}

function each(node, visit) {
  visit(node);
  for (const one of [...(node.childNodes ?? []), ...(node.content ? [node.content] : [])]) each(one, visit);
}

export function html(text, { found, led, whole = true }) {
  for (const one of text.matchAll(/<!ENTITY/gi)) found("inline", lineAt(text, one.index));
  each((whole ? parse : parseFragment)(text, { sourceCodeLocationInfo: true }), (node) => {
    if (!node.tagName) return;
    const tag = node.tagName.split(":").at(-1);
    const line = node.sourceCodeLocation?.startLine ?? 1;
    const said = Object.fromEntries(node.attrs.map(({ name, prefix, value }) => [prefix ? `${prefix}:${name}` : name, value]));
    const inside = (node.childNodes ?? []).map((one) => one.value ?? "").join("");
    if (NEVER.has(tag)) found("frame", line);
    if (tag === "script") {
      const from = said.src ?? said.href ?? said["xlink:href"];
      if (inside.trim() !== "" || (from === undefined && !said.type)) found("inline", line);
      if (from !== undefined) isOutside(from) ? found("remote", line) : led(from, line, "script");
    }
    if (tag === "style") css(inside, { found, led, line: node.sourceCodeLocation?.startTag?.endLine ?? line });
    if (tag === "meta" && /refresh/i.test(said["http-equiv"] ?? "")) found("leaves", line);
    if (tag === "link" && said.href && !/^\s*data:/i.test(said.href) && !isOutside(said.href)) led(said.href, line, "link");
    for (const [name, value] of Object.entries(said)) {
      if (/^on/i.test(name)) found("inline", line);
      if (name === "style") css(value, { found, led, line });
      if (!ADDRESSES.has(name)) continue;
      if (isCode(value)) found("code-address", line);
      else if (isOutside(value) || (name.endsWith("srcset") && value.split(",").some((one) => isOutside(one)))) found(tag === "a" ? "address" : "network", line);
    }
  });
}
