import { isBuiltin } from "node:module";
import { addressesIn, isCode, isOutside, secretIn } from "./addresses.mjs";
import { css, html } from "./markup.mjs";

const BY_NAME = new Map(
  Object.entries({
    eval: "eval",
    Function: "eval",
    execScript: "eval",
    importScripts: "remote",
    WebAssembly: "binary",
    fetch: "network",
    XMLHttpRequest: "network",
    WebSocket: "network",
    WebSocketStream: "network",
    WebTransport: "network",
    EventSource: "network",
    RTCPeerConnection: "network",
    webkitRTCPeerConnection: "network",
    cookieStore: "storage",
    localStorage: "storage",
    sessionStorage: "storage",
    indexedDB: "storage",
    caches: "storage",
  }),
);
const COMMON = new Set(["Function", "fetch", "caches"]);
const ANYWHERE = new Map([...BY_NAME, ["sendBeacon", "network"], ["serviceWorker", "remote"]].filter(([name]) => !COMMON.has(name)));
const WINDOWS = new Set(["window", "self", "globalThis", "top", "parent", "frames", "opener", "global"]);
const TO_WINDOW = new Set(["defaultView", "contentWindow"]);
const TO_DOCUMENT = new Set(["document", "ownerDocument", "contentDocument"]);
const OF_EVENTS = new Set(["view", "target", "currentTarget", "srcElement", "source"]);
const RUNNERS = new Set(["Worker", "SharedWorker", "setTimeout", "setInterval", "setImmediate"]);
const LINKS = new Set(["a", "area"]);
const TIMERS = new Set(["setTimeout", "setInterval", "setImmediate"]);
const SINKS = new Set(["innerHTML", "outerHTML", "srcdoc", "srcDoc"]);
const WRITES = new Set(["insertAdjacentHTML", "createContextualFragment", "setHTMLUnsafe", "parseHTMLUnsafe"]);
const LOADS = new Set(["src", "srcset", "srcSet", "imagesrcset", "imageSrcSet", "poster", "data", "action", "formAction", "formaction", "background", "ping"]);
const MAKERS = new Set(["createElement", "createElementNS", "made", "drawn", "h", "jsx", "jsxs"]);
const FRAMES = new Set(["iframe", "frame", "object", "embed", "base", "portal"]);
const BUILTINS_KEPT = new Set(["fs", "path", "url", "crypto", "os", "util", "assert", "zlib", "fs/promises", "path/posix", "buffer"]);
const WEAK = /^(?:md[245]|rmd160|ripemd160|sha-?1|rsa-(?:md5|sha1)|rc[24](?:-.*)?|des(?:-.*)?|3des(?:-.*)?|bf(?:-.*)?|blowfish|.*-ecb)$/i;
const CRYPTO = new Set(["digest", "importKey", "deriveKey", "deriveBits", "generateKey", "encrypt", "decrypt", "sign", "verify", "createHash", "createHmac", "createCipheriv", "createDecipheriv", "createCipher", "pbkdf2", "pbkdf2Sync"]);
const TURNED_OFF = { securityLevel: ["loose", "antiscript"], noEscape: [true], sanitize: [false] };
const TRUSTED = new Set(["bypassSecurityTrustHtml", "bypassSecurityTrustScript", "bypassSecurityTrustUrl", "bypassSecurityTrustResourceUrl", "disableEscaping"]);
const ELSEWHERE = new Set(["alias", "tsconfigPaths", "envDir", "envFile"]);

const MOST_STEPS = 5000;
const MOST_DEEP = 500;
const MANY_NAMES = 60;

const WRAPS = new Set(["TSAsExpression", "TSSatisfiesExpression", "TSNonNullExpression", "TSTypeAssertion", "ChainExpression", "ParenthesizedExpression", "TSInstantiationExpression"]);
const plainly = (name) => (/^xlink:?href$/i.test(name) ? "href" : name);
const bare = (node) => {
  let one = node;
  while (one && WRAPS.has(one.type)) one = one.expression;
  return one?.type === "SequenceExpression" ? bare(one.expressions.at(-1)) : one;
};
const above = (node) => {
  let one = node.parent;
  while (one && WRAPS.has(one.type)) one = one.parent;
  return one;
};

export function reading({ hosts, led, builds, named }) {
  return {
    meta: { type: "problem", schema: [] },
    create(context) {
      const { sourceCode } = context;
      let steps = 0;
      let isTangled = false;
      let clicks = false;
      const links = [];
      const found = (id, node) => context.report({ node, message: id });
      const line = (node) => node.loc.start.line;

      const variableOf = (node) => {
        for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
          const one = scope.set.get(node.name);
          if (one) return one;
        }
        return null;
      };
      const isGlobal = (node, name) => node?.type === "Identifier" && (name === undefined || node.name === name) && !(variableOf(node)?.defs.length > 0);
      const setTo = (node) => {
        const one = /^(?:JSX)?Identifier$/.test(node.type) ? variableOf(node) : null;
        const def = one?.defs.length === 1 ? one.defs[0] : null;
        if (def?.type !== "Variable" || def.node.id.type !== "Identifier") return null;
        return one.references.every((ref) => !ref.isWrite() || ref.init) ? def.node.init : null;
      };

      const keyOf = (node) => {
        const parent = node.parent.type === "AssignmentPattern" ? node.parent.parent : node.parent;
        return parent.type === "Property" && parent.parent.type === "ObjectPattern" ? nameOf(parent) : null;
      };
      const comesFrom = (node, seen, is, names, isRoot = is) => {
        const one = variableOf(node);
        if (!one || seen.has(one)) return false;
        seen.add(one);
        const given = one.references.filter((ref) => ref.isWrite() && ref.writeExpr);
        return given.some(({ identifier, writeExpr }) => {
          const key = keyOf(identifier);
          return key === null ? is(writeExpr, seen) : names.has(key) && isRoot(writeExpr, seen);
        });
      };
      const isNamed = (node, names) => variableOf(node)?.defs.some((def) => def.name.parent && names.has(keyOf(def.name))) ?? false;

      const textOf = (given, deep = 0) => {
        const node = bare(given);
        const none = { text: "", whole: false };
        if (deep === 0) steps = 0;
        steps += 1;
        if (!node || isTangled) return none;
        if (steps > MOST_STEPS || deep > MOST_DEEP) {
          isTangled = true;
          return none;
        }
        if (node.type === "Literal") return node.regex ? none : { text: String(node.value), whole: true, isText: typeof node.value === "string" };
        if (node.type === "TemplateLiteral") {
          let text = "";
          for (const [at, quasi] of node.quasis.entries()) {
            text += quasi.value.cooked ?? "";
            if (!node.expressions[at]) break;
            const next = textOf(node.expressions[at], deep + 1);
            text += next.text;
            if (!next.whole) return { text, whole: false, isText: true };
          }
          return { text, whole: true, isText: true };
        }
        if (node.type === "BinaryExpression" && node.operator === "+") {
          const [left, right] = [textOf(node.left, deep + 1), textOf(node.right, deep + 1)];
          const isText = left.isText || right.isText;
          return left.whole ? { text: left.text + right.text, whole: right.whole, isText } : { ...left, isText };
        }
        if (node.type === "Identifier" || node.type === "JSXIdentifier") {
          const init = setTo(node);
          return init ? textOf(init, deep + 1) : none;
        }
        if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && nameOf(node.callee, deep + 1) === "join") {
          const list = bare(node.callee.object);
          if (list?.type !== "ArrayExpression") return none;
          const between = node.arguments[0] ? textOf(node.arguments[0], deep + 1) : { text: ",", whole: true };
          const parts = list.elements.map((one) => textOf(one, deep + 1));
          if (between.whole && parts.every((one) => one.whole)) return { text: parts.map((one) => one.text).join(between.text), whole: true, isText: true };
        }
        return none;
      };
      function nameOf(node, deep = 0) {
        const key = node.type === "MemberExpression" ? node.property : node.key;
        if (!node.computed) return key.type === "Identifier" ? key.name : key.type === "Literal" ? String(key.value) : null;
        const { text, whole } = textOf(key, deep + 1);
        return whole ? text : null;
      }

      const isWindow = (given, seen = new Set()) => {
        const node = bare(given);
        if (node?.type === "Identifier") return (WINDOWS.has(node.name) && isGlobal(node)) || isNamed(node, TO_WINDOW) || comesFrom(node, seen, isWindow, WINDOWS);
        if (node?.type !== "MemberExpression") return false;
        const name = nameOf(node);
        return TO_WINDOW.has(name) || (WINDOWS.has(name) && isWindow(node.object, seen));
      };
      const isDocument = (given, seen = new Set()) => {
        const node = bare(given);
        if (node?.type === "Identifier") return isGlobal(node, "document") || isNamed(node, TO_DOCUMENT) || comesFrom(node, seen, isDocument, TO_DOCUMENT);
        return node?.type === "MemberExpression" && TO_DOCUMENT.has(nameOf(node));
      };
      const hasPage = (node, seen) => isWindow(node, seen) || isDocument(node, seen);
      const isNavigator = (given, seen = new Set()) => {
        const node = bare(given);
        if (node?.type === "Identifier") return isGlobal(node, "navigator") || comesFrom(node, seen, isNavigator, new Set(["navigator"]), isWindow);
        return node?.type === "MemberExpression" && nameOf(node) === "navigator";
      };
      const isLocation = (given, seen = new Set()) => {
        const node = bare(given);
        if (node?.type === "Identifier") return isGlobal(node, "location") || comesFrom(node, seen, isLocation, new Set(["location"]), hasPage);
        return node?.type === "MemberExpression" && nameOf(node) === "location" && hasPage(node.object, seen);
      };

      const besideOf = (given, deep = 0) => {
        const node = bare(given);
        if (!node || deep > 10) return null;
        if (node.type === "Identifier") return besideOf(setTo(node), deep + 1);
        if (node.type === "MemberExpression" && nameOf(node) === "href") return besideOf(node.object, deep + 1);
        if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && nameOf(node.callee) === "toString") return besideOf(node.callee.object, deep + 1);
        if (node.type !== "NewExpression" || !isGlobal(node.callee, "URL") || node.arguments.length !== 2) return null;
        const { text, whole } = textOf(node.arguments[0]);
        const base = bare(node.arguments[1]);
        const isHere = base?.type === "MemberExpression" && ((nameOf(base) === "url" && base.object.type === "MetaProperty") || (nameOf(base) === "baseURI" && isDocument(base.object)));
        return whole && isHere ? text : null;
      };
      const loads = (node, at) => {
        const { text, whole, isText } = textOf(node);
        const from = whole && isText ? text : besideOf(node);
        if (from === null) return found("unknown-code", at);
        if (isOutside(from) || isCode(from) || /^blob:/i.test(from)) return found("remote", at);
        return led(from, line(at), "code");
      };

      const isHanded = (node) => {
        const parent = above(node);
        if (["BinaryExpression", "UnaryExpression", "ExpressionStatement", "VariableDeclarator", "IfStatement", "TSTypeQuery"].includes(parent?.type)) return false;
        if (parent?.type === "MemberExpression" && bare(parent.object) === node) return false;
        if (parent?.type === "AssignmentExpression" && (bare(parent.left) === node || bare(parent.left).type !== "MemberExpression")) return false;
        return isWindow(node);
      };

      const isLoose = (node) => {
        const parent = above(node);
        return !(/^(?:Call|New)Expression$/.test(parent?.type) && bare(parent.callee) === node) && parent?.type !== "UnaryExpression" && parent?.type !== "BinaryExpression";
      };
      const uses = (name, node) => {
        if (BY_NAME.has(name)) found(BY_NAME.get(name), node);
      };
      const addressed = (text, whole, node, loading) => {
        if (isCode(text) && !(whole && /^\s*(?:java|vb)script:\s*$/i.test(text))) found("code-address", node);
        if (loading && isOutside(text)) return found("network", node);
        if (/\burl\(|@import|\\/i.test(text)) css(text, { found: (id) => found(id, node), led: () => undefined });
        for (const { isClear, isOnlyScheme, host } of addressesIn(text, whole)) {
          if (isOnlyScheme) found("scheme", node);
          else if (isClear) found("clear", node);
          else if (host === null || !hosts.includes(host)) found("address", node);
        }
      };
      const marked = (node, at) => {
        const { text, whole } = textOf(node);
        if (!whole) found("html", at);
        if (text) html(text, { found: (id) => found(id, at), led: (from, _, how) => (how === "script" ? found("inline", at) : undefined), whole: false });
      };
      const given = (name, value, at) => {
        if (SINKS.has(name)) marked(value, at);
        const { text, whole } = textOf(value);
        if (LOADS.has(name) && text) addressed(text, whole, at, true);
      };
      const asked = (node) => {
        const to = bare(node.arguments[1]);
        const url = to?.type === "ObjectExpression" ? to.properties.find((one) => one.type === "Property" && nameOf(one) === "url") : null;
        const { text, whole } = url ? textOf(url.value) : { text: "", whole: false };
        const [first] = addressesIn(text, whole);
        if (!first || first.host === null) return found("unknown-host", node);
        if (!hosts.includes(first.host)) found("host", node);
      };
      const madeBy = (given) => {
        const node = bare(given);
        const call = node?.type === "Identifier" ? bare(setTo(node)) : node;
        if (call?.type !== "CallExpression") return "";
        const callee = bare(call.callee);
        const name = callee.type === "MemberExpression" ? nameOf(callee) : callee.name;
        return MAKERS.has(name) ? textOf(call.arguments[name === "createElementNS" ? 1 : 0]).text.toLowerCase() : "";
      };
      const linked = (tag, value, at) => {
        if (!isOutside(textOf(value).text)) return;
        if (tag === "" || LINKS.has(tag)) links.push(at);
        else found("network", at);
      };
      const keeps = (name, value, at) => {
        const { text, whole, isText } = textOf(value);
        const id = name && whole && isText ? secretIn(name, text) : null;
        if (id) found(id, at);
      };
      const isWeak = (node) => {
        let weak = false;
        const look = (given) => {
          const one = bare(given);
          if (one?.type === "ObjectExpression") for (const each of one.properties) if (each.type === "Property") look(each.value);
          if (one?.type === "Identifier" && setTo(one)) look(setTo(one));
          const { text, whole, isText } = textOf(one);
          if (whole && isText && WEAK.test(text)) weak = true;
        };
        node.arguments.forEach(look);
        return weak;
      };
      const imported = (source, node, how = "import") => {
        if (typeof source?.value !== "string") return;
        const from = source.value;
        if (isOutside(from) || isCode(from)) found("remote", node);
        else if (builds && isBuiltin(from)) {
          if (!BUILTINS_KEPT.has(from.replace(/^node:/, ""))) found("machine", node);
        } else led(from, line(node), how);
      };
      const isTypeOnly = (node) =>
        node.importKind === "type" || node.exportKind === "type" || (node.specifiers?.length > 0 && node.specifiers.every((one) => one.importKind === "type" || one.exportKind === "type"));

      return {
        "Program:exit"(program) {
          if (isTangled) found("hidden", program);
          if (clicks) for (const one of links) found("leaves", one);
          const names = new Set(sourceCode.scopeManager.scopes.flatMap((scope) => scope.variables.filter((one) => one.defs.length > 0).map((one) => one.name)));
          if (names.size >= MANY_NAMES && [...names].filter((one) => one.length <= 2).length > names.size / 2) found("minified", program);
          for (const one of sourceCode.getAllComments()) {
            const [, from] = /@jsxImportSource\s+(\S+)/.exec(one.value) ?? [];
            if (from) led(from, line(one), "import");
          }
          for (const scope of sourceCode.scopeManager.scopes) {
            for (const { identifier: node, resolved, isValueReference } of scope.references) {
              if (!isValueReference) continue;
              if (isHanded(node)) found("window", node);
              if (resolved?.defs.length > 0) continue;
              const parent = above(node);
              if (parent?.type === "BinaryExpression" && parent.operator === "instanceof") continue;
              if (parent?.type === "TSTypeQuery") continue;
              uses(node.name, node);
              if (node.name === "require" || (builds && node.name === "module")) found("machine", node);
              if (RUNNERS.has(node.name) && isLoose(node)) found("hidden", node);
              if (node.name === "open" && parent?.type === "CallExpression" && parent.callee === node) found("leaves", node);
            }
          }
        },
        ImportDeclaration: (node) => imported(node.source, node, isTypeOnly(node) ? "type" : "import"),
        ExportNamedDeclaration: (node) => imported(node.source, node, isTypeOnly(node) ? "type" : "import"),
        ExportAllDeclaration: (node) => imported(node.source, node, isTypeOnly(node) ? "type" : "import"),
        TSImportEqualsDeclaration(node) {
          if (node.moduleReference.type === "TSExternalModuleReference") imported(node.moduleReference.expression, node);
        },
        ImportExpression(node) {
          const { text, whole, isText } = textOf(node.source);
          if (whole && isText) imported({ value: text }, node);
          else loads(node.source, node);
        },
        MemberExpression(node) {
          const name = nameOf(node);
          if (isHanded(node)) found("window", node);
          const parent = above(node);
          const calls = parent?.type === "CallExpression" && bare(parent.callee) === node;
          if (isWindow(node.object)) {
            if (name === null) found("hidden", node);
            else uses(name, node);
            if (name === "open" && calls) found("leaves", node);
            if (RUNNERS.has(name) && isLoose(node)) found("hidden", node);
          } else if (name === null && (isDocument(node.object) || isNavigator(node.object))) found("hidden", node);
          else if (ANYWHERE.has(name)) found(ANYWHERE.get(name), node);
          else if (name === "fetch" && bare(node.object).type !== "ThisExpression") {
            const of = bare(node.object);
            found(of.type === "MemberExpression" && OF_EVENTS.has(nameOf(of)) ? "network" : "fetches", node);
          }
          if (name === "cookie" && isDocument(node.object)) found("storage", node);
          if (name === "storage" && isNavigator(node.object)) found("storage", node);
          if (name === "constructor") {
            const isFine = (parent?.type === "NewExpression" && bare(parent.callee) === node) || parent?.type === "BinaryExpression" || (parent?.type === "MemberExpression" && nameOf(parent) === "name");
            const of = bare(node.object);
            const isMade = /Function/.test(of?.type ?? "") || (of?.type === "MemberExpression" && nameOf(of) === "constructor") || (of?.type === "CallExpression" && of.callee.type === "MemberExpression" && nameOf(of.callee) === "getPrototypeOf");
            if (!isFine || isMade) found("eval", node);
          }
          if (TRUSTED.has(name)) found("escape", node);
          if (builds && node.object.type === "Identifier" && node.object.name === "process" && ["binding", "dlopen", "_linkedBinding", "getBuiltinModule", "mainModule"].includes(name)) found("machine", node);
          if (name === "glob" && node.object.type === "MetaProperty" && calls) {
            const patterns = bare(parent.arguments[0]);
            for (const one of patterns?.type === "ArrayExpression" ? patterns.elements : [patterns]) {
              const { text, whole } = textOf(one);
              if (!whole) found("unknown-code", node);
              else led(text.replace(/^!/, ""), line(node), "glob");
            }
          }
        },
        "CallExpression, NewExpression"(node) {
          const callee = bare(node.callee);
          const name = callee?.type === "MemberExpression" ? nameOf(callee) : callee?.type === "Identifier" ? callee.name : null;
          const [first, second] = node.arguments;
          if (name === "click" || name === "submit" || name === "requestSubmit" || name === "dispatchEvent") clicks = true;
          if (TIMERS.has(name) && first && textOf(first).isText) found("eval", node);
          if ((name === "Worker" || name === "SharedWorker") && node.type === "NewExpression" && (callee.type === "MemberExpression" || isGlobal(callee))) loads(first, node);
          if (name === "addModule" && first) loads(first, node);
          if (name === "Audio" && first) given("src", first, node);
          if (name === "URL" && besideOf(node)) led(besideOf(node), line(node), "beside");
          if (callee?.type === "MemberExpression" && isGlobal(bare(callee.object), "Reflect") && (isWindow(first) || isDocument(first) || isNavigator(first))) found("hidden", node);
          if ((name === "write" || name === "writeln") && callee.type === "MemberExpression" && isDocument(callee.object)) found("inline", node);
          if (WRITES.has(name)) marked(name === "insertAdjacentHTML" ? second : first, node);
          if ((name === "assign" || name === "replace") && callee.type === "MemberExpression" && isLocation(callee.object)) found("leaves", node);
          if (MAKERS.has(name)) {
            const tag = textOf(name === "createElementNS" ? second : first).text.toLowerCase();
            if (tag === "script") found("inline", node);
            else if (FRAMES.has(tag)) found("frame", node);
          }
          if ((name === "setAttribute" || name === "setAttributeNS") && node.arguments.length > 1) {
            const [key, value] = node.arguments.slice(-2);
            const attribute = textOf(key).text.toLowerCase().replace(/^xlink:/, "");
            if (/^on[a-z]+$/.test(attribute)) found("inline", node);
            if (attribute === "href" && callee.type === "MemberExpression") linked(madeBy(callee.object), value, node);
            given(attribute, value, node);
          }
          if (first && textOf(first).text === "network.fetch") asked(node);
          if (CRYPTO.has(name) && isWeak(node)) found("weak", node);
        },
        AssignmentExpression(node) {
          const left = bare(node.left);
          if (isLocation(left)) found("leaves", node);
          if (left.type === "ObjectPattern") return;
          if (left.type !== "MemberExpression") {
            if (left.type === "Identifier") keeps(left.name, node.right, node);
            return;
          }
          const name = nameOf(left);
          if (name && isLocation(left.object) && name !== "hash") found("leaves", node);
          if (name) given(name, node.right, node);
          if (name === "href") linked(madeBy(left.object), node.right, node);
          keeps(name, node.right, node);
        },
        ObjectPattern(node) {
          const from = node.parent.type === "VariableDeclarator" ? node.parent.init : node.parent.type === "AssignmentExpression" ? node.parent.right : null;
          for (const one of node.properties) {
            const name = one.type === "Property" ? nameOf(one) : null;
            if (isWindow(from)) name === null ? found("hidden", one) : uses(name, one);
            else if (name === "cookie" && isDocument(from)) found("storage", one);
            else if (ANYWHERE.has(name)) found(ANYWHERE.get(name), one);
          }
        },
        PropertyDefinition(node) {
          keeps(nameOf(node), node.value, node);
        },
        AssignmentPattern(node) {
          if (node.left.type === "Identifier") keeps(node.left.name, node.right, node);
        },
        VariableDeclarator(node) {
          if (node.id.type === "Identifier") keeps(node.id.name, node.init, node);
        },
        Property(node) {
          if (node.parent.type !== "ObjectExpression") return;
          const name = nameOf(node);
          const { text, whole } = textOf(node.value);
          if (name === null) return;
          keeps(name, node.value, node);
          if (Object.hasOwn(TURNED_OFF, name) && TURNED_OFF[name].map(String).includes(text)) found("escape", node);
          if (name === "modulusLength" && whole && Number(text) < 2048) found("weak", node);
          if (name === "iterations" && whole && Number(text) < 100_000 && node.parent.properties.some((one) => one.type === "Property" && /pbkdf2/i.test(textOf(one.value).text))) found("weak", node);
          if (name === "__html") marked(node.value, node);
          else if (LOADS.has(name)) given(name, node.value, node);
          if (plainly(name) === "href") linked(madeBy(node.parent.parent), node.value, node);
          if (SINKS.has(name) || name === "dangerouslySetInnerHTML") found("html", node);
          if (builds && (ELSEWHERE.has(name) || (name === "configFile" && !(whole && text === "false")))) found("settings", node);
        },
        JSXOpeningElement(node) {
          const isOwn = node.name.type === "JSXIdentifier" && /^[a-z]/.test(node.name.name);
          const tag = isOwn ? node.name.name.toLowerCase() : node.name.type === "JSXIdentifier" ? textOf(node.name).text.toLowerCase() : "";
          if (tag === "script") found("inline", node);
          else if (FRAMES.has(tag)) found("frame", node);
          for (const one of node.attributes) {
            if (one.type !== "JSXAttribute" || !one.value) continue;
            const name = plainly(one.name.type === "JSXNamespacedName" ? `${one.name.namespace.name}:${one.name.name.name}` : one.name.name);
            const value = one.value.type === "JSXExpressionContainer" ? one.value.expression : one.value;
            if (name === "dangerouslySetInnerHTML") found("html", one);
            if (name === "href" && tag !== "" && !LINKS.has(tag)) linked(tag, value, one);
            given(name, value, one);
          }
        },
        "Literal, TemplateLiteral, BinaryExpression[operator='+']"(node) {
          const parent = above(node);
          if (node.type === "BinaryExpression" && parent?.type === "BinaryExpression" && parent.operator === "+") return;
          if (parent?.type === "TSLiteralType" || /^(?:Import|Export)/.test(parent?.type ?? "")) return;
          const { text, whole, isText } = textOf(node);
          if (!isText) return;
          addressed(text, whole, node, false);
          if (builds && text) named(text, line(node));
          if (/^(?:text|application)\/(?:x-)?(?:java|ecma)script$/i.test(text)) found("inline", node);
          if (/^[A-Za-z0-9+/_=-]{400,}$/.test(text)) found("blob", node);
        },
        TemplateElement: (node) => addressed(node.value.cooked ?? "", node.tail, node, false),
        JSXText: (node) => addressed(node.value, true, node, false),
      };
    },
  };
}
