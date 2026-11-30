// OroCommerce / OroPlatform behaviour (src/server/platform.js).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fixtureRepo } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { Index } = require("../src/server/index.js");

let index;

before(async () => {
  index = new Index(fixtureRepo({ name: "oro" }));
  await index.build();
});

test("routes: oro_auto loads every bundle's Resources/config/oro/routing.yml", () => {
  const r = (n) => index.route(n).map((d) => [d.fullPath, d.controller]);
  assert.deepEqual(r("oro_user_profile"), [["/user/profile", "Oro\\Bundle\\UserBundle\\Controller\\UserController::profileAction"]]);
  assert.deepEqual(r("acme_shop_list"), [["/shop/list", "Acme\\ShopBundle\\Controller\\ShopController::listAction"]]);
});
