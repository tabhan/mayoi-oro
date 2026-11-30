// Symfony service navigation: parsers, index, and the yaml/xml servers driven
// through the real resolver from plugin.json.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fixtureRepo, runServerResolver } from "./helpers.mjs";
import { Client, places } from "./client.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");

let root, yaml, xml, index;

before(async () => {
  root = fixtureRepo({ name: "symfony" });
  index = new Index(root);
  await index.build();
  yaml = new Client(runServerResolver("tabhan-symfony.yaml", root), root);
  xml = new Client(runServerResolver("tabhan-symfony.xml", root), root);
  await Promise.all([yaml.initialize(), xml.initialize()]);
  yaml.open("config/services.yaml", "yaml");
  yaml.open("config/packages/extra.yaml", "yaml");
  xml.open("vendor/acme/demo-bundle/src/Resources/config/services.xml", "xml");
});

after(() => { yaml?.kill(); xml?.kill(); });

const SVC = "config/services.yaml";
const XML = "vendor/acme/demo-bundle/src/Resources/config/services.xml";
const def = async (c, rel, needle, off, n) => places(root, await c.request("textDocument/definition", c.at(rel, needle, off, n)));

test("resolver writes the server into the storage folder and excludes it from Git", () => {
  const r = runServerResolver("tabhan-symfony.yaml", root);
  assert.equal(r.args.at(-2), "yaml");
  assert.ok(r.args.at(-3).startsWith(join(root, ".mayoi/tabhan-symfony/server-")));
  assert.deepEqual(r.args.slice(0, -3), ["--max-semi-space-size=4", "--expose-gc"], "node options come first");
  assert.equal(readdirSync(join(root, ".mayoi/tabhan-symfony")).filter((f) => f.startsWith("server-")).length, 1);
  assert.ok(readFileSync(join(root, ".git/info/exclude"), "utf8").includes("/.mayoi/tabhan-symfony/"));
});

test("index finds bundles from src/, vendor and config/bundles.php", () => {
  assert.deepEqual(index.bundles.map((b) => b.name), ["AcmeDemoBundle"]);
  assert.equal(index.classOf("acme.mailer"), "Acme\\DemoBundle\\Mailer\\Mailer");
  assert.equal(index.classOf("app.newsletter_alias"), "App\\Service\\Newsletter");
  assert.equal(index.classOf("app.extra"), "Acme\\DemoBundle\\Mailer\\Mailer");
  assert.equal(index.classOf("acme.transport"), "stdClass");
});

test("yaml: class name opens the PHP class", async () => {
  assert.deepEqual(await def(yaml, SVC, "App\\Service\\Newsletter", 5), ["src/Service/Newsletter.php:5"]);
});

test("yaml: @service opens its definition in another format", async () => {
  assert.deepEqual(await def(yaml, SVC, "@acme.mailer", 3), [XML + ":7"]);
});

test("yaml: alias, parent and service id key", async () => {
  assert.deepEqual(await def(yaml, SVC, "'@app.newsletter'", 4), ["config/services.yaml:15"]);
  assert.deepEqual(await def(yaml, "config/packages/extra.yaml", "acme.mailer", 2), [XML + ":7"]);
  // The id key of a service goes to its class.
  assert.deepEqual(await def(yaml, SVC, "app.newsletter:", 2), ["src/Service/Newsletter.php:5"]);
});

test("yaml: %parameter%, method in calls and factory, import resource", async () => {
  assert.deepEqual(await def(yaml, SVC, "%app.sender%", 3), ["config/services.yaml:5"]);
  assert.deepEqual(await def(yaml, SVC, "setLogger", 2), ["src/Service/Newsletter.php:9"]);
  assert.deepEqual(await def(yaml, SVC, "'create'", 2), ["src/Service/Newsletter.php:13"]);
  assert.deepEqual(await def(yaml, SVC, "packages/extra.yaml", 2), ["config/packages/extra.yaml:1"]);
});

test("yaml: a routing resource starting with @Bundle opens the file", async () => {
  yaml.open("config/routes.yaml", "yaml");
  assert.deepEqual(await def(yaml, "config/routes.yaml", "@AcmeDemoBundle/Resources", 5),
    ["vendor/acme/demo-bundle/src/Resources/config/routing.xml:1"]);
});

test("yaml: unknown names give nothing", async () => {
  assert.deepEqual(await def(yaml, SVC, "autowire", 2), []);
  assert.deepEqual(await def(yaml, SVC, "@?logger", 4), []);
});

test("yaml: hover and references of a service", async () => {
  const h = await yaml.request("textDocument/hover", yaml.at(SVC, "@acme.mailer", 3));
  assert.match(h.contents.value, /acme\.mailer.*Acme\\DemoBundle\\Mailer\\Mailer/);
  const refs = places(root, await yaml.request("textDocument/references", yaml.at(SVC, "@acme.mailer", 3)));
  assert.deepEqual(refs.sort(), [XML + ":7", XML + ":13", "config/packages/extra.yaml:4", "config/services.yaml:17"].sort());
});

test("yaml: edits in an open document are used before saving", async () => {
  const rel = "config/packages/extra.yaml";
  const text = readFileSync(join(root, rel), "utf8") + "    app.fresh:\n        class: App\\Service\\Newsletter\n";
  yaml.send({ method: "textDocument/didChange", params: { textDocument: { uri: yaml.uri(rel), version: 2 }, contentChanges: [{ text }] } });
  writeFileSync(join(root, "config/packages/uses.yaml"), "services:\n    x:\n        parent: app.fresh\n");
  const fresh = await yaml.request("textDocument/definition", { textDocument: { uri: yaml.uri(rel) }, position: { line: 4, character: 8 } });
  assert.deepEqual(places(root, fresh), ["src/Service/Newsletter.php:5"]);
});

test("xml: class, service reference, alias and call method", async () => {
  assert.deepEqual(await def(xml, XML, 'class="Acme', 8), ["vendor/acme/demo-bundle/src/Mailer/Mailer.php:5"]);
  assert.deepEqual(await def(xml, XML, 'id="acme.transport"', 5), ["vendor/acme/demo-bundle/src/Resources/config/transport.php:7"]);
  assert.deepEqual(await def(xml, XML, 'alias="acme.mailer"', 8), [XML + ":7"]);
  assert.deepEqual(await def(xml, XML, "setTransport", 2), ["vendor/acme/demo-bundle/src/Mailer/Mailer.php:7"]);
});

test("xml: a service id goes to its class; a class-named id to the class", async () => {
  assert.deepEqual(await def(xml, XML, 'id="acme.mailer"', 5), ["vendor/acme/demo-bundle/src/Mailer/Mailer.php:5"]);
  assert.deepEqual(await def(xml, XML, 'id="Acme', 6), ["vendor/acme/demo-bundle/src/Mailer/Mailer.php:5"]);
});

test("php config: definitions, aliases and references are indexed", () => {
  const t = index.service("acme.transport_alias")[0];
  assert.equal(t.alias, "acme.transport");
  assert.ok(index.serviceRefs.get("logger").some((r) => r.file.endsWith("transport.php")));
  assert.ok(index.paramRefs.get("acme.mailer.class").length === 1);
});

test("class declaration entries: explicit services and resource prototypes", () => {
  const e = index.classEntries("App\\Service\\Newsletter").map((d) => d.type + ":" + d.id);
  assert.deepEqual(e.sort(), ["prototype:App\\", "service:_app.abstract", "service:app.factory_made", "service:app.newsletter"].sort());
  const m = index.classEntries("Acme\\DemoBundle\\Mailer\\Mailer").map((d) => d.id);
  assert.deepEqual(m.sort(), ["Acme\\DemoBundle\\Mailer\\Mailer", "acme.mailer", "app.extra"].sort());
  assert.ok(existsSync(join(root, "src/Service/Newsletter.php")));
});

test("resolver finds node through nvm when the editor's PATH lacks it", () => {
  const r = runServerResolver("tabhan-symfony.xml", root, {}, { HOME: process.env.HOME, PATH: "/usr/bin:/bin" });
  assert.match(r.command, /node$/);
  assert.deepEqual(r.args.slice(-2), ["xml", root]);
});

test("resource excludes keep a class out of the prototype", () => {
  assert.deepEqual(index.classEntries("App\\Entity\\User"), []);
  const { globRe, expandBraces } = require("../src/server/index.js");
  assert.deepEqual(expandBraces("../src/{Entity,Kernel.php}"), ["../src/Entity", "../src/Kernel.php"]);
  assert.ok(globRe("/a/src/*/Dto").test("/a/src/X/Dto/Y.php"));
});

test("parameter references come from YAML, XML and PHP", () => {
  assert.ok(index.paramRefs.get("app.sender").some((r) => r.file.endsWith("services.yaml")));
});

test("broken input does not break the index", async () => {
  const { parse } = require("../src/server/xml.js");
  assert.doesNotThrow(() => parse('<container><services><service id="a&#99999999999;" class="X"/></services></container>'));
  const dir = join(root, "config/packages/deep");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "new.yaml"), "services:\n    app.deep:\n        class: App\\Service\\Newsletter\n");
  await index.refresh(true);
  assert.equal(index.classOf("app.deep"), "App\\Service\\Newsletter", "new file in a new nested folder");
});

test("a class missing at first is found once it exists", async () => {
  assert.equal(index.autoload.file("App\\Service\\Later"), null);
  writeFileSync(join(root, "src/Service/Later.php"), "<?php\nnamespace App\\Service;\nclass Later {}\n");
  assert.ok(index.autoload.file("App\\Service\\Later"));
});

test("php: strings in indented attributes and after escaped quotes", () => {
  const { phpTarget } = require("../src/server/cursor.js");
  const line = "    #[Autowire(service: 'app.newsletter')]";
  assert.deepEqual(phpTarget(line, { line: 0, character: line.indexOf("app.") + 2 }), { kind: "maybeService", id: "app.newsletter" });
  const l2 = "$a = 'it\\'s'; $b = 'app.newsletter';";
  assert.deepEqual(phpTarget(l2, { line: 0, character: l2.indexOf("app.") + 2 }), { kind: "maybeService", id: "app.newsletter" });
});

test("yaml: ids starting with _ and methods from traits", async () => {
  assert.deepEqual(await def(yaml, SVC, "parent: _app", 10), ["config/services.yaml:29"]);
  assert.deepEqual(await def(yaml, SVC, "useLogger", 2), ["src/Service/LoggerTrait.php:7"]);
});

test("routes: YAML, XML, attributes with class and import prefixes, default names", () => {
  const r = (n) => index.route(n).map((d) => [d.fullPath, d.controller]);
  assert.deepEqual(r("app_legacy"), [["/legacy/{id}", "App\\Controller\\HomeController::legacy"]]);
  assert.deepEqual(index.route("app_legacy")[0].methods, ["GET", "POST"]);
  assert.deepEqual(r("acme_hello"), [["/hello/{name}", "Acme\\DemoBundle\\Mailer\\Mailer::setTransport"]]);
  assert.deepEqual(r("app_home"), [["/", "App\\Controller\\HomeController::index"]]);
  assert.deepEqual(r("admin_dashboard_index"), [["/admin/dashboard/", "App\\Controller\\Admin\\DashboardController::index"]]);
  // No name: Symfony's default, under the import's name prefix.
  assert.deepEqual(r("admin_app_admin_dashboard_stats"), [["/admin/dashboard/stats", "App\\Controller\\Admin\\DashboardController::stats"]]);
  assert.equal(index.routesOf("App\\Controller\\HomeController::legacy").length, 1);
});

test("yaml: a route's name opens its controller method", async () => {
  yaml.open("config/routes.yaml", "yaml");
  assert.deepEqual(await def(yaml, "config/routes.yaml", "app_legacy:", 2), ["src/Controller/HomeController.php:18"]);
  assert.deepEqual(await def(yaml, "config/routes.yaml", "HomeController::legacy", 18), ["src/Controller/HomeController.php:18"]);
});

test("routes.json lists the routes for Go to Route", async () => {
  const file = join(root, ".mayoi/tabhan-symfony/routes.json");
  for (let i = 0; i < 40 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
  const list = JSON.parse(readFileSync(file, "utf8"));
  const home = list.find((r) => r.name === "app_home");
  assert.deepEqual(home, { name: "app_home", path: "/", methods: [], controller: "App\\Controller\\HomeController::index",
    file: "src/Controller/HomeController.php", line: 8 });
});

test("routes: Symfony's default names, constants, groups, localized paths, when@env, XML, file imports", () => {
  const R = require("../src/server/routes.js");
  assert.equal(R.defaultName("Oro\\Bundle\\EmailBundle\\Controller\\EmailTemplateController", "createAction", 0), "oro_email_emailtemplate_create");
  assert.equal(R.defaultName("App\\Controller\\Twice", "twice", 1), "app_twice_twice_1");
  const php = `<?php
namespace App\\Controller;
/** The class does things. */
class Ctl
{
    const ROUTE = 'ctl_dialog';
    #[Route('/d', name: self::ROUTE)]
    public function dialogAction() {}
    #[Route('/u1')]
    #[Route('/u2')]
    public function twice() {}
    #[IsGranted('x'), Route('/combined', name: 'comb')]
    public function c() {}
    #[Route(['en' => '/loc', 'fr' => '/lieu'], name: 'loc')]
    public function l() {}
}`;
  const a = R.attributeRoutes(php).routes.map((r) => [r.id, r.path, r.controller.split("::")[0]]);
  assert.deepEqual(a, [["ctl_dialog", "/d", "App\\Controller\\Ctl"], ["app_ctl_twice", "/u1", "App\\Controller\\Ctl"],
    ["app_ctl_twice_1", "/u2", "App\\Controller\\Ctl"], ["comb", "/combined", "App\\Controller\\Ctl"], ["loc", "/loc", "App\\Controller\\Ctl"]]);
  const y = R.yamlRoutes("home:\n  controller: A::b\n  path: /\nloc:\n  path:\n    en: /about\n    fr: /a-propos\n  controller: A::c\nwhen@dev:\n  wdt:\n    path: /_wdt\n    controller: A::d\n", "routes.yaml").routes;
  assert.deepEqual(y.map((r) => [r.id, r.path]), [["home", "/"], ["loc", "/about"], ["wdt", "/_wdt"]]);
  const x = R.xmlRoutes('<routes><route id="a" path="/a"/><route id="b" path="/b"><default key="_controller">X::y</default></route></routes>').routes;
  assert.deepEqual(x.map((r) => [r.id, r.controller]), [["a", ""], ["b", "X::y"]]);
});

test("routing files: controllers as services open the service's class and method", async () => {
  const R = "config/routes.yaml";
  yaml.open(R, "yaml");
  assert.deepEqual(await def(yaml, R, "app.newsletter::create", 3), ["src/Service/Newsletter.php:13"]);
  assert.deepEqual(await def(yaml, R, "controller: app.newsletter", 15), ["src/Service/Newsletter.php:5"]);
  assert.deepEqual(await def(yaml, R, "HomeController::legacy", 3), ["src/Controller/HomeController.php:18"]);
  const X = "vendor/acme/demo-bundle/src/Resources/config/routing.xml";
  xml.open(X, "xml");
  assert.deepEqual(await def(xml, X, "acme.mailer::setTransport", 3), ["vendor/acme/demo-bundle/src/Mailer/Mailer.php:7"]);
});

test("routes: only what the root routing files import", () => {
  assert.equal(index.route("acme_never_imported").length, 0, "a bundle routing file nobody imports");
  assert.equal(index.route("acme_hello").length, 1, "imported by config/routes.yaml");
});

test("routes: a file imported twice, glob and brace imports, empty paths", async () => {
  const { mkdtempSync, mkdirSync: mk } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const p = mkdtempSync(join(tmpdir(), "tabhan-routes-"));
  const w = (rel, text) => { mk(join(p, rel, ".."), { recursive: true }); writeFileSync(join(p, rel), text); };
  w("composer.json", '{"autoload":{"psr-4":{"App\\\\":"src/"}}}');
  w("config/routes.yaml", [
    "one:\n    resource: shared.yaml\n    prefix: /one",
    "two:\n    resource: shared.yaml\n    prefix: /two\n    name_prefix: two_",
    "g:\n    resource: 'extra/a_*.yaml'\n    prefix: /g",
    "br:\n    resource: 'extra/{b,c}.yaml'\n    prefix: /br",
    "api:\n    resource: ../src/Controller/\n    type: attribute\n    prefix: /api\n    name_prefix: api_",
    "v2:\n    resource: ../src/Controller/\n    type: attribute\n    prefix: /v2\n    name_prefix: v2_",
  ].join("\n") + "\n");
  w("config/shared.yaml", "shared_r:\n    path: ''\n    controller: App\\Controller\\H::i\n");
  for (const n of ["a_1", "a_2", "b", "c", "z"]) w("config/extra/" + n + ".yaml", "r_" + n + ":\n    path: /" + n + "\n    controller: X::y\n");
  w("src/Controller/H.php", "<?php\nnamespace App\\Controller;\nclass H {\n    #[Route('/h', name: 'h')]\n    public function i() {}\n}\n");
  const ix = new Index(p);
  await ix.build();
  const all = [...ix.routes.values()].flat().map((r) => r.id + " " + r.fullPath).sort();
  assert.deepEqual(all, ["api_h /api/h", "r_a_1 /g/a_1", "r_a_2 /g/a_2", "r_b /br/b", "r_c /br/c", "shared_r /one/",
    "two_shared_r /two/", "v2_h /v2/h"]);
});

test("controller values: plain service ids, escaped YAML strings, PHP ->controller()", () => {
  const { controllerTarget, yamlTarget, phpTarget } = require("../src/server/cursor.js");
  assert.deepEqual(controllerTarget("my_ctl::index"), { kind: "method", service: "my_ctl", name: "index" });
  assert.deepEqual(controllerTarget("my_ctl:index"), { kind: "method", service: "my_ctl", name: "index" });
  const y = 'r:\n    controller: "App\\\\Foo::bar"\n';
  assert.deepEqual(yamlTarget(y, { line: 1, character: 22 }), { kind: "method", cls: "App\\Foo", name: "bar" });
  const ph = "$routes->add('a', '/a')->controller('App\\\\Inv');";
  assert.deepEqual(phpTarget(ph, { line: 0, character: ph.indexOf("Inv") }).name, "__invoke");
});

test("twig: templates, overrides, routes, functions, filters and tests", async () => {
  const tw = new Client(runServerResolver("tabhan-symfony.twig", root), root);
  try {
    await tw.initialize();
    const T = "templates/home/index.html.twig";
    tw.open(T, "twig");
    const d = async (needle, off, n) => places(root, await tw.request("textDocument/definition", tw.at(T, needle, off, n)));
    assert.deepEqual(await d("base.html.twig", 2), ["templates/base.html.twig:1"]);
    assert.deepEqual(await d("@AcmeDemo/mail", 3), ["templates/bundles/AcmeDemoBundle/mail.html.twig:1",
      "vendor/acme/demo-bundle/src/Resources/views/mail.html.twig:1"]);
    assert.deepEqual(await d("@!AcmeDemo/mail", 3), ["vendor/acme/demo-bundle/src/Resources/views/mail.html.twig:1"]);
    assert.deepEqual(await d("app_home", 2), ["src/Controller/HomeController.php:9"]);
    assert.deepEqual(await d("greet", 2), ["src/Twig/AppExtension.php:27"]);
    assert.deepEqual(await d("shout", 2), ["src/Twig/AppExtension.php:32"]);
    assert.deepEqual(await d("odd_number", 2), ["src/Twig/AppExtension.php:24"]);
    assert.deepEqual(await d("missing_fn", 2), []);
    const h = await tw.request("textDocument/hover", tw.at(T, "@AcmeDemo/mail", 3));
    assert.match(h.contents.value, /templates\/bundles\/AcmeDemoBundle\/mail\.html\.twig.*used/);
    // Who uses base.html.twig and index.html.twig.
    const refs = places(root, await tw.request("textDocument/references", { ...tw.at(T, "base.html.twig", 2), context: { includeDeclaration: true } }));
    assert.deepEqual(refs, ["templates/home/index.html.twig:1"]);
    writeFileSync(join(root, "templates/other.html.twig"), "{% extends 'home/index.html.twig' %}\n");
    tw.open("templates/other.html.twig", "twig");
    const r2 = places(root, await tw.request("textDocument/references", { ...tw.at("templates/other.html.twig", "home/index", 2), context: {} })).sort();
    assert.deepEqual(r2, ["src/Controller/HomeController.php:20", "templates/other.html.twig:1"]);
  } finally { tw.kill(); }
});

test("yaml and php: template names open the template", async () => {
  const { phpTarget } = require("../src/server/cursor.js");
  const l = "$this->render('home/index.html.twig');";
  assert.deepEqual(phpTarget(l, { line: 0, character: l.indexOf("home") }), { kind: "template", name: "home/index.html.twig" });
});

test("twig review: self::class callables, include(), apostrophes and attributes in usages", () => {
  const tw = require("../src/server/twig.js");
  const ext = tw.extensions("<?php\nnamespace Twig\\Extension;\nfinal class CoreExtension {\n  function getFunctions() { return [new TwigFunction('merge', [self::class, 'merge']), new TwigFunction(name: 'n', callable: 'x')]; }\n  #[Other('x'), AsTwigFilter('af')]\n  public function a() {}\n}\n");
  assert.deepEqual(ext.map((d) => [d.id, d.cls, d.method]), [["merge", "Twig\\Extension\\CoreExtension", "merge"], ["n", undefined, undefined],
    ["af", "Twig\\Extension\\CoreExtension", "a"]]);
  assert.deepEqual(tw.twigTarget("{{ include('x') }}", { line: 0, character: 4 }), { kind: "twigFunction", id: "include" });
  const u = tw.usages("<p>Don't</p>\n{% import '@OroUI/macros.html.twig' as UI %}\n<a href=\"{{ path('r1') }}\">", true);
  assert.deepEqual(u.map((x) => x.type + ":" + x.id), ["template:@OroUI/macros.html.twig", "route:r1"]);
});
