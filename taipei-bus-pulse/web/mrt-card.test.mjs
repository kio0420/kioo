// Tests for mrt-card.js (node --test): the 捷運站資訊卡 closes by itself when the search
// changes, and its 關閉 button still works. A small stand-in for the page's DOM and fetch;
// no network (the YouBike feed answers with an empty list).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// mrt-trtc.json is in every copy; rail-extra.json and mrt-stations.json are published from the
// gamma copy (build_pages GAMMA_DATA), as in mrt-station.test.mjs.
const FILES = {
  "./mrt-trtc.json": new URL("./mrt-trtc.json", import.meta.url),
  "./rail-extra.json": new URL("../web-gamma/rail-extra.json", import.meta.url),
  "./mrt-stations.json": new URL("../web-gamma/mrt-stations.json", import.meta.url),
};

class FakeEl extends EventTarget {
  constructor(id) {
    super();
    this.id = id;
    this.hidden = true;
    this.innerHTML = "";
  }
  scrollIntoView() {}
}

let els;
beforeEach(() => {
  els = new Map();
  globalThis.document = {
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, new FakeEl(id));
      return els.get(id);
    },
  };
  globalThis.fetch = async (url) => {
    const file = FILES[url];
    const body = file ? readFileSync(file, "utf8") : "[]";
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  };
});

const { initMrtCard } = await import("./mrt-card.js");

function setup() {
  const closes = [];
  const card = initMrtCard({ getMap: () => null, onClose: () => closes.push(1) });
  const search = new FakeEl("search");
  card.bindSearch(search);
  return { card, search, closes, el: document.getElementById("mrt-card") };
}

// A click on an element inside the card, as the page's delegated listener sees it.
function clickInside(el, selector) {
  const target = { closest: (sel) => (sel === selector ? {} : null) };
  const ev = new Event("click");
  Object.defineProperty(ev, "target", { value: target });
  el.dispatchEvent(ev);
}

test("typing a new search closes an open card", async () => {
  const { card, search, closes, el } = setup();
  await card.show("台北車");
  assert.equal(el.hidden, false);
  assert.ok(card.isOpen());
  search.dispatchEvent(new Event("input"));
  assert.equal(el.hidden, true);
  assert.equal(card.isOpen(), false);
  assert.equal(closes.length, 1);
});

test("the 關閉 button still closes the card", async () => {
  const { card, el } = setup();
  await card.show("台北車");
  assert.equal(el.hidden, false);
  clickInside(el, "[data-close]");
  assert.equal(el.hidden, true);
  assert.equal(card.isOpen(), false);
});

test("a search typed while the card is still loading keeps it from opening", async () => {
  const { card, search, el } = setup();
  const pending = card.show("台北車"); // still waiting for the station files
  search.dispatchEvent(new Event("input"));
  await pending;
  assert.equal(el.hidden, true);
  assert.equal(card.isOpen(), false);
});

test("closing with no card open does nothing", async () => {
  const { card, search, closes } = setup();
  await card.ready;
  search.dispatchEvent(new Event("input"));
  card.close();
  assert.equal(closes.length, 0);
});

test("choosing another station after a search opens that one", async () => {
  const { card, search, el } = setup();
  await card.show("台北車");
  search.dispatchEvent(new Event("input"));
  await card.show("淡水");
  assert.equal(el.hidden, false);
  assert.match(el.innerHTML, /淡水/);
});
