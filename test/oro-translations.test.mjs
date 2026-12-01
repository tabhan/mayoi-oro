// Oro translations: the keys of the translation files in every nesting form, the strings that
// use them in YAML, Twig, PHP, JavaScript and HTML templates, the domain each place uses,
// hover, references and translations.json.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";
import { countTypes, placeOf, translationItems, typeChoices, definitionItems } from "../plugin/oro-items.mjs";


const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");
const trans = require("../src/server/translations.js");

const B = "src/Acme/TransBundle/";
const T = B + "Resources/translations/";
const MSG = T + "messages.en.yml", FR = T + "messages.fr.yml", JS = T + "jsmessages.en.yml", WF = T + "workflows.en.yml", VAL = T + "validators.en.yml";
const NAV = B + "Resources/config/oro/navigation.yml", GRID = B + "Resources/config/oro/datagrids.yml";
const FLOW = B + "Resources/config/oro/workflows.yml", VALID = B + "Resources/config/validation.yml";
const TWIG = B + "Resources/views/Trans/index.html.twig", TWIG_JS = B + "Resources/views/Trans/js.html.twig";
const PHP = B + "Provider/Labels.php", SCRIPT = B + "Resources/public/js/hello.js", HTML = B + "Resources/public/templates/hello.html";

let root, index, yaml, twig, js, html;

before(async () => {
  root = fixtureRepo({ name: "oro" });
  index = new Index(root);
  await index.build();
  const start = (mode, settings) => new Client(runServerResolver("tabhan-oro." + mode, root, settings), root);
  yaml = start("yaml"); twig = start("twig"); html = start("html");
  js = start("javascript", { javascriptPath: "no-such-typescript-language-server" });
  await Promise.all([yaml, twig, html, js].map((c) => c.initialize()));
  for (const f of [MSG, JS, NAV, GRID, FLOW, VALID]) yaml.open(f, "yaml");
  twig.open(TWIG, "twig"); twig.open(TWIG_JS, "twig");
  js.open(SCRIPT, "javascript"); html.open(HTML, "html");
});

after(() => { for (const c of [yaml, twig, js, html]) c?.kill(); });

const def = async (c, rel, needle, off = 3, n = 0) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n)));
const text = (rel) => readFileSync(join(root, rel), "utf8");
// The answer of the server's own lookup for a position, without a running server (PHP).
const platform = require("../src/server/platform.js");
const cursor = require("../src/server/cursor.js");
const lookup = require("../src/server/lookup.js");
function phpDef(needle, n = 0) {
  const src = text(PHP), lines = src.split("\n");
  let seen = 0;
  for (let line = 0; line < lines.length; line++) {
    const i = lines[line].indexOf(needle);
    if (i < 0 || seen++ !== n) continue;
    const pos = { line, character: i + 3 };
    const t = platform.target("php", src, pos, join(root, PHP), index, cursor.phpTarget(src, pos));
    return places(root, lookup.definitions(index, t, join(root, PHP)));
  }
  throw new Error("not found: " + needle);
}

test("flatten: nested keys, dotted keys, mixes of both, quoted keys and block scalars", () => {
  const got = trans.flatten(text(MSG)).map((d) => [d.name, d.line + 1, d.character, d.length, d.value]);
  assert.deepEqual(got, [
    ["acme.trans.nested.label", 4, 12, 5, "Nested label"],
    ["acme.trans.quoted.key", 5, 16, 3, "Quoted 'value'"],
    ["acme.trans.block", 6, 8, 5, "First line\nSecond line"],
    ["acme.trans.folded", 9, 8, 6, "Folded text"],
    ["acme.trans.mixed.label", 13, 8, 5, "Mixed label"],
    ["acme.trans.dotted.label", 14, 18, 5, "Dotted label"],
    ["acme.trans.half.label", 16, 9, 5, "Half label"],
    ["acme.trans.shared.title", 17, 11, 5, "Messages title"],
  ]);
  assert.deepEqual(trans.flatten("a.b:\n    c.d:\n        e: X\n    f: 'Y: z' # note\ng: \"Z\"\n").map((d) => [d.name, d.value]),
    [["a.b.c.d.e", "X"], ["a.b.f", "Y: z"], ["g", "Z"]]);
  // A text on the next line, a text over several lines (a colon in it is no key), an empty key.
  const multi = "a:\n    next:\n        The text\n    long: \"First part\n        second: part\"\n    plain: One\n        two\n    empty:\n    after: Z\n";
  assert.deepEqual(trans.flatten(multi).map((d) => [d.name, d.line + 1, d.value]),
    [["a.next", 2, "The text"], ["a.long", 4, "First part second: part"], ["a.plain", 6, "One two"], ["a.after", 9, "Z"]]);
});

test("files: <domain>.<locale>.yml of bundles; the index knows every key with domain and locale", () => {
  assert.deepEqual(trans.fileInfo("/x/Resources/translations/jsmessages.en.yml"), { domain: "jsmessages", locale: "en" });
  assert.deepEqual(trans.fileInfo("/x/translations/messages+intl-icu.de_DE.yaml"), { domain: "messages", locale: "de_DE" });
  assert.equal(trans.fileInfo("/x/Resources/config/oro/datagrids.yml"), null);
  const defs = index.platformDefs("trans", "acme.trans.shared.title").map((d) => d.domain + " " + d.locale + " " + d.value).sort();
  assert.deepEqual(defs, ["jsmessages en JS title", "messages en Messages title", "validators en Validator title", "workflows en Workflow title"]);
});

test("yaml: a label of navigation.yml and of a datagrid column open the key's line, en first", async () => {
  assert.deepEqual(await def(yaml, NAV, "acme.trans.nested.label"), [MSG + ":4", FR + ":1"]);
  assert.deepEqual(await def(yaml, GRID, "acme.trans.dotted.label"), [MSG + ":14"]);
  const r = await yaml.request("textDocument/definition", yaml.at(NAV, "acme.trans.nested.label"));
  assert.deepEqual(r[0].range, { start: { line: 3, character: 12 }, end: { line: 3, character: 17 } }, "the last segment of the key");
  assert.deepEqual(await def(yaml, GRID, "acme.trans.not.a.key"), [], "not a known key");
  assert.deepEqual(await def(yaml, GRID, "acme-trans-grid"), [GRID + ":2"], "a grid name stays a grid");
});

test("yaml: a key of a choices map is a label, translated", async () => {
  assert.deepEqual(await def(yaml, GRID, "acme.trans.dotted.label: sent"), [MSG + ":14"]);
  assert.deepEqual(await def(yaml, GRID, "acme.trans.unknown.choice"), [], "not a known key");
  const t = (await yaml.request("textDocument/hover", yaml.at(GRID, "acme.trans.dotted.label: sent")));
  assert.match(JSON.stringify(t), /Dotted label/);
});

test("yaml domains: messages by default, workflows in workflow files, validators for constraint messages", async () => {
  assert.deepEqual(await def(yaml, GRID, "'acme.trans.shared.title'", 4), [MSG + ":17"]);
  assert.deepEqual(await def(yaml, FLOW, "acme.trans.shared.title"), [WF + ":5"]);
  assert.deepEqual(await def(yaml, VALID, "acme.trans.shared.title"), [VAL + ":2"]);
});

test("twig: |trans with and without arguments and domain, trans_default_domain and {% trans %}", async () => {
  assert.deepEqual(await def(twig, TWIG, "'acme.trans.nested.label'"), [MSG + ":4", FR + ":1"]);
  assert.deepEqual(await def(twig, TWIG, "'acme.trans.shared.title'"), [VAL + ":2"], "the domain argument");
  assert.deepEqual(await def(twig, TWIG, "\"acme.trans.shared.title\""), [MSG + ":17"], "arguments without a domain");
  assert.deepEqual(await def(twig, TWIG, "acme.trans.half.label"), [MSG + ":16"], "{% trans %}key{% endtrans %}");
  assert.deepEqual(await def(twig, TWIG, "'acme.trans.not.a.key'"), []);
  assert.deepEqual(await def(twig, TWIG_JS, "'acme.trans.shared.title'"), [JS + ":4"], "trans_default_domain");
});

test("php: ->trans() with its domain argument, array options and attribute arguments", () => {
  assert.deepEqual(phpDef("'acme.trans.dotted.label'"), [MSG + ":14"]);
  assert.deepEqual(phpDef("'acme.trans.shared.title'", 0), [VAL + ":2"], "the third argument");
  assert.deepEqual(phpDef("'acme.trans.shared.title'", 1), [MSG + ":17"]);
  assert.deepEqual(phpDef("'acme.trans.mixed.label'"), [MSG + ":13"]);
  assert.deepEqual(phpDef("'acme.trans.quoted.key'"), [MSG + ":5"]);
  assert.equal(trans.thirdArg(", ['a' => f(1, 2)], 'validators')"), "validators");
  assert.equal(trans.thirdArg(", [], $domain)"), null);
  assert.equal(trans.thirdArg(")"), null);
  const dom = (line) => trans.domainsOf("php", "<?php\n" + line, line, 1, line.indexOf("'acme") + 1, line.lastIndexOf("'"), "/p/src/A.php", index);
  assert.deepEqual(dom("    $message = 'acme.trans.shared.title';"), ["messages"], "a variable is no constraint option");
  assert.deepEqual(dom("    new NotBlank(message: 'acme.trans.shared.title');"), ["validators"]);
  assert.deepEqual(dom("    ['message' => 'acme.trans.shared.title']"), ["validators"]);
});

test("javascript: __('key') and _.__('key') use the configured JavaScript domains", async () => {
  assert.deepEqual(trans.jsDomains(index), ["jsmessages", "validators", "workflows"], "app.yml adds workflows");
  assert.deepEqual(trans.jsDomains({ _platform: new Map() }), ["jsmessages", "validators"], "TranslationBundle's default");
  assert.deepEqual(await def(js, SCRIPT, "__('acme.trans.js.hello')", 6), [JS + ":3"]);
  assert.deepEqual(await def(js, SCRIPT, "_.__('acme.trans.flow.label')", 8), [WF + ":3"], "a workflows key from JavaScript");
  assert.deepEqual(await def(js, SCRIPT, "'acme.trans.shared.title'"), [JS + ":4", VAL + ":2", WF + ":5"], "not the messages one");
  assert.deepEqual(await def(js, SCRIPT, "plain: 'acme.trans.js.hello'", 10), [], "only in a translator call");
  const h = await js.request("textDocument/hover", js.at(SCRIPT, "'acme.trans.shared.title'", 3));
  assert.equal(h.contents.value, "**translation** `acme.trans.shared.title`\n- `en` jsmessages: “JS title” — `" + JS + ":4`\n"
    + "- `en` validators: “Validator title” — `" + VAL + ":2`\n- `en` workflows: “Workflow title” — `" + WF + ":5`");
});

test("html templates: keys in <% %> open and hover as JavaScript's; other domains only as a fallback", async () => {
  assert.deepEqual(await def(html, HTML, "_.__('acme.trans.js.hello')", 8), [JS + ":3"]);
  assert.deepEqual(await def(html, HTML, "'acme.trans.shared.title'"), [JS + ":4", VAL + ":2", WF + ":5"]);
  assert.deepEqual(await def(html, HTML, "'acme.trans.nested.label'"), [MSG + ":4", FR + ":1"], "no JavaScript domain has it: any domain");
  assert.deepEqual(await def(html, HTML, "class=\"hello\"", 8), []);
  const h = await html.request("textDocument/hover", html.at(HTML, "'acme.trans.nested.label'", 3));
  assert.equal(h.contents.value, "**translation** `acme.trans.nested.label`\n- `en` messages: “Nested label” — `" + MSG + ":4`\n"
    + "- `fr` messages: “Libellé imbriqué” — `" + FR + ":1`");
});

test("in a translations file: a key lists its definitions and its uses, HTML templates included", async () => {
  const refs = await def(yaml, MSG, "label: Nested label", 1);
  assert.deepEqual(refs.slice(0, 2), [MSG + ":4", FR + ":1"]);
  assert.deepEqual(refs.slice(2).sort(), [NAV + ":5", HTML + ":4", TWIG + ":1"].sort());
  const js1 = await def(yaml, JS, "hello: Hello", 1);
  assert.deepEqual(js1.sort(), [JS + ":3", HTML + ":2", SCRIPT + ":5", SCRIPT + ":8"].sort());
  const r = await yaml.request("textDocument/references", { ...yaml.at(GRID, "acme.trans.dotted.label"), context: { includeDeclaration: true } });
  assert.deepEqual(places(root, r).sort(), [MSG + ":14", GRID + ":5", GRID + ":17", PHP + ":13"].sort());
});

test("translations.json and the search box: key as label, [locale domain] text as description", async () => {
  const data = trans.list(index);
  assert.deepEqual(data.map((f) => f.slice(0, 3)), [[JS, "en", "jsmessages"], [MSG, "en", "messages"], [VAL, "en", "validators"],
    [WF, "en", "workflows"], [FR, "fr", "messages"]]);
  const items = await translationItems(data);
  assert.deepEqual(items.find((i) => i.label === "acme.trans.nested.label"),
    { label: "acme.trans.nested.label", description: "[en messages] Nested label", detail: MSG + ":4" });
  assert.deepEqual(placeOf(MSG + ":4"), { file: MSG, line: 3 });
  assert.deepEqual(placeOf("C:/x/messages.en.yml:12"), { file: "C:/x/messages.en.yml", line: 11 });
  assert.equal(items.find((i) => i.label === "acme.trans.block").description, "[en messages] First line Second line");
  assert.equal(items.length, 15);
  let pauses = 0;
  const big = [["f.yml", "en", "messages", Array.from({ length: 6000 }, (_, i) => ["k" + i, i, "v"])], ["g.yml", "en", "messages", [["k", 0, "v"]]]];
  assert.equal((await translationItems(big, async () => { pauses++; })).length, 6001);
  assert.equal(pauses, 1, "a pause every 5000 keys");
  // The servers write the same items, ready for the pick box.
  assert.deepEqual(require("../src/server/symbols.js").translationItems(data), items);
  // The server writes it to the storage folder.
  let stored = null;
  for (let i = 0; i < 100 && !stored; i++) {
    try { stored = JSON.parse(readFileSync(join(root, ".mayoi/tabhan-oro/translations.json"), "utf8")); } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
  }
  assert.deepEqual(stored, data);
  let ready = null;
  for (let i = 0; i < 100 && !ready; i++) {
    try { ready = JSON.parse(readFileSync(join(root, ".mayoi/tabhan-oro/translations.items.json"), "utf8")); } catch (e) { await new Promise((r) => setTimeout(r, 100)); }
  }
  assert.deepEqual(ready, items);
  // Classes and translations are choices of their own, not part of All types.
  const all = definitionItems([{ type: "datagrid", name: "g", file: "f.yml", line: 1 }], [{ name: "r", path: "/r", methods: ["GET"], controller: "", file: "r.yml", line: 0 }]);
  const counts = Object.assign(countTypes(all.filter((i) => i.type !== "route"), ["datagrid", "operation"]), countTypes(all.filter((i) => i.type === "route"), ["route"]));
  assert.deepEqual(counts, { datagrid: 1, operation: 0, route: 1 });
  const row = (c) => [c.label, c.description];
  assert.deepEqual(typeChoices(counts, "translation").map(row), [["translation", "keys and texts, every locale"],
    ["All types", ""], ["ACL", ""], ["JS module", ""], ["action group", ""], ["bundle", ""], ["datagrid", "1"], ["menu", ""], ["operation", "0"],
    ["route", "1"], ["template", ""], ["workflow", ""], ["PHP class", "every class, interface, trait and enum, vendor included"],
    ["File (incl. vendor)", "every file, vendor included"]]);
  // Before any index file was read the box has every type, without counts; once all were, All types has the sum.
  assert.deepEqual(typeChoices(null, null).map(row).slice(0, 3), [["All types", ""], ["ACL", ""], ["JS module", ""]]);
  assert.equal(typeChoices(undefined, "gone").length, 14);
  const full = { ACL: 1, "JS module": 2, "action group": 3, bundle: 4, datagrid: 5, menu: 6, operation: 7, route: 8, template: 9, workflow: 10 };
  assert.deepEqual(typeChoices(full, "route").map(row).slice(0, 2), [["route", "8"], ["All types", "55"]]);
  assert.ok(typeChoices(Object.assign({ "new kind": 2 }, full), null).some((c) => c.label === "new kind" && c.description === "2"));
});
