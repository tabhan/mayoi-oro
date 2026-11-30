// Pick boxes over large lists: the hand-off to window.pick, slices and timings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inSlices, pickLarge, timer } from "../plugin/pick.mjs";

// window.pick as Mayoi's prelude has it (internal/plugin/prelude.js), over a call that records.
function fakeWindow(answer) {
  const w = {
    sent: null,
    maps: 0,
    async pick(items, opts) {
      const list = items.map((it) => { w.maps++; return typeof it === "string" ? { label: it } : it; });
      w.sent = JSON.stringify({
        items: list.map(({ label, description, detail, icon }) => { w.maps++; return { label, description, detail, icon }; }),
        placeholder: opts?.placeholder,
      });
      const i = await answer;
      return i == null ? undefined : items[i];
    },
  };
  return w;
}

test("pickLarge sends what window.pick sends, without a loop over the items", async () => {
  const items = [{ label: "A\\B", description: "src/A/B.php" }, { label: "C", description: "c \"x\"", detail: "d" }, { label: "E" }];
  const plain = fakeWindow(1), large = fakeWindow(1);
  assert.equal(await plain.pick(items, { placeholder: "p" }), items[1]);
  assert.equal(plain.maps, 6);
  assert.equal(await pickLarge(large, items, { placeholder: "p" }), items[1]);
  assert.equal(large.maps, 0);
  assert.equal(large.sent, plain.sent);
  assert.equal(await pickLarge(fakeWindow(null), items, {}), undefined);
});

test("pickLarge leaves the list as it was", async () => {
  const items = [{ label: "a" }, { label: "b" }];
  const p = pickLarge(fakeWindow(0), items, {});
  assert.ok(!Object.prototype.hasOwnProperty.call(items, "map"), "map is the list's own again as the call returns");
  assert.deepEqual(items.map((i) => i.label), ["a", "b"]);
  assert.deepEqual(Object.keys(items), ["0", "1"]);
  await p;
  // A window.pick that throws leaves it clean too.
  assert.throws(() => pickLarge({ pick() { throw new Error("x"); } }, items, {}));
  assert.ok(!Object.prototype.hasOwnProperty.call(items, "map"));
});

test("inSlices: every item in order, a break between slices", async () => {
  const list = Array.from({ length: 12 }, (_, i) => i);
  let turns = 0;
  const tick = setInterval(() => turns++, 0);
  const out = await inSlices(list, (n, i) => n * 2 + (i === n ? 0 : 100), 5);
  clearInterval(tick);
  assert.deepEqual(out, list.map((n) => n * 2));
  assert.ok(turns >= 1, "the event loop turned");
  assert.deepEqual(await inSlices([], (n) => n), []);
});

test("timer: laps and the total", () => {
  let now = 1000;
  const t = timer(() => now);
  now += 120; t.lap("read");
  now += 40; t.lap("parse");
  now += 5;
  assert.equal(t.text(), "read 120 ms, parse 40 ms; 165 ms");
  assert.equal(timer(() => 5).text(), "0 ms");
});
