/**
 * Colourbond step-down regressions, including the 150/200 mm sleeper.
 *
 * Runs the shipped base64 chunks (the same bytes the page loads) in jsdom.
 *   npm install --no-save jsdom
 *   node --test test/stepdown-sleeper.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function decodeChunks(prefix, count) {
  let b64 = "";
  for (let i = 0; i < count; i++) b64 += readFileSync(join(root, `${prefix}${i}.txt`), "utf8");
  b64 = b64.replace(/\s+/g, "");
  const bin = Buffer.from(b64, "base64");
  return new TextDecoder("utf-8").decode(bin);
}

function loaderCount(file, pattern) {
  const text = readFileSync(join(root, file), "utf8");
  const m = text.match(pattern);
  assert.ok(m, `${file} is missing ${pattern}`);
  return { text, n: Number(m[1]) };
}

function boot() {
  const indexLoader = loaderCount("index.html", /var n = (\d+);/);
  const appLoader = loaderCount("app.js", /var n=(\d+);/);
  assert.match(indexLoader.text, /\?v=13/);
  assert.match(appLoader.text, /\?v=13/);
  assert.equal(readdirSync(root).filter((f) => /^index\.x\d+\.txt$/.test(f)).length, indexLoader.n);
  assert.equal(readdirSync(root).filter((f) => /^app\.x\d+\.txt$/.test(f)).length, appLoader.n);

  const html = decodeChunks("index.x", indexLoader.n);
  const app = decodeChunks("app.x", appLoader.n);
  assert.match(html, /id="sd-plinth-200"/);
  assert.match(html, /styles\.css\?v=13/);
  assert.match(html, /app\.js\?v=13/);
  assert.match(app, /stepPlinthPx/);

  const dom = new JSDOM(html.replace(/<script\b[\s\S]*?<\/script>/gi, ""), {
    url: "http://localhost:8080/fencing-calculator/",
    runScripts: "outside-only",
  });
  dom.window.eval(app);
  return { dom, html, app, window: dom.window, document: dom.window.document };
}

function fire(el, type) {
  el.dispatchEvent(new el.ownerDocument.defaultView.Event(type, { bubbles: true }));
}

function setStep(document, { fall = "240", count = "5", unit = "mm", mode = "posts" } = {}) {
  if (unit === "m") fire(document.getElementById("unit-m"), "click");
  else fire(document.getElementById("unit-mm"), "click");
  if (mode === "bays") fire(document.getElementById("count-bays"), "click");
  else fire(document.getElementById("count-posts"), "click");
  const fallEl = document.getElementById("fall");
  const countEl = document.getElementById("count");
  fallEl.value = fall;
  countEl.value = count;
  fire(fallEl, "input");
  fire(countEl, "input");
}

function plinthRects(document) {
  return [...document.querySelectorAll("#diagram rect")].filter((r) => r.getAttribute("fill") === "#c4a574");
}

function panelRects(document) {
  return [...document.querySelectorAll("#diagram rect")].filter((r) => r.getAttribute("fill") === "#2d6348");
}

function groundPoints(document) {
  const line = document.querySelector("#diagram polyline");
  assert.ok(line, "ground line");
  return line.getAttribute("points");
}

function num(el, attr) {
  return Number(el.getAttribute(attr));
}

test("loaders are v13 and the chunks round-trip to the sleeper control", () => {
  const { window, document } = boot();
  assert.deepEqual(Array.from(window.stepDownCalc.options), [150, 200]);
  assert.equal(window.stepDownCalc.defaultPlinthMm, 150);
  assert.equal(window.stepDownCalc.panelMm, 1800);
  assert.equal(document.getElementById("sd-plinth-150").classList.contains("is-active"), true);
  assert.equal(document.getElementById("sd-plinth-200").classList.contains("is-active"), false);
  assert.equal(document.getElementById("sd-plinth-150").getAttribute("aria-pressed"), "true");
});

test("240 mm fall over 5 posts is a 60 mm step at both sleeper heights", () => {
  const { document, window } = boot();
  setStep(document);
  assert.equal(document.getElementById("step-display").textContent, "60 mm");
  assert.match(document.getElementById("step-sub").textContent, /4 equal steps across 5 posts/);
  assert.equal(document.getElementById("rounding-note").hidden, true);
  assert.match(document.getElementById("result-meta").textContent, /150 mm sleeper/);
  assert.match(document.getElementById("diagram-caption").textContent, /150 mm timber plinth/);
  assert.match(document.getElementById("diagram").textContent, /150 plinth/);

  const scale = window.stepDownCalc.scale();
  const expected150 = Math.max(5, 150 * scale);
  assert.equal(window.stepDownCalc.plinthPx(150), expected150);
  assert.ok(Math.abs(scale - (Math.max(48, 14 + 132 * 0.78 - 14 - 4) / 1950)) < 1e-12);

  fire(document.getElementById("sd-plinth-200"), "click");
  assert.equal(document.getElementById("step-display").textContent, "60 mm");
  assert.equal(document.getElementById("rounding-note").hidden, true);
  assert.match(document.getElementById("result-meta").textContent, /200 mm sleeper/);
  assert.match(document.getElementById("diagram-caption").textContent, /200 mm timber plinth/);
  assert.match(document.getElementById("diagram").textContent, /200 plinth/);
  assert.equal(document.getElementById("sd-plinth-200").getAttribute("aria-pressed"), "true");
  assert.equal(document.getElementById("sd-plinth-150").getAttribute("aria-pressed"), "false");
  assert.equal(window.stepDownCalc.plinthPx(200), Math.max(5, 200 * scale));
  assert.ok(window.stepDownCalc.plinthPx(200) > window.stepDownCalc.plinthPx(150));
});

test("bays mode, metres, and a non-dividing fall keep the same step when the sleeper changes", () => {
  const { document } = boot();
  setStep(document, { fall: "0.24", count: "4", unit: "m", mode: "bays" });
  assert.equal(document.getElementById("step-display").textContent, "0.06 m  ·  60 mm");
  fire(document.getElementById("sd-plinth-200"), "click");
  assert.equal(document.getElementById("step-display").textContent, "0.06 m  ·  60 mm");

  setStep(document, { fall: "250", count: "5" });
  const at200 = document.getElementById("step-display").textContent;
  assert.equal(at200, "63 mm");
  assert.equal(document.getElementById("rounding-note").hidden, false);
  assert.match(document.getElementById("rounding-note").textContent, /62\.5 mm/);
  fire(document.getElementById("sd-plinth-150"), "click");
  assert.equal(document.getElementById("step-display").textContent, at200);
});

test("150 mm and 200 mm diagrams keep the thin ground and sit the sleeper flush on it", () => {
  const { document, window } = boot();
  setStep(document);
  const ground150 = groundPoints(document);
  const view150 = document.getElementById("diagram").getAttribute("viewBox");
  const plinth150 = plinthRects(document);
  const panel150 = panelRects(document);
  assert.equal(plinth150.length, 4);
  assert.equal(panel150.length, 4);
  assert.equal(view150, "0 0 400 180");
  for (const rect of plinth150) assert.equal(rect.getAttribute("fill"), "#c4a574");

  const groundYs = ground150.split(" ").map((pair) => Number(pair.split(",")[1]));
  const highGround = groundYs[0];
  const px150 = window.stepDownCalc.plinthPx(150);
  const firstPanelBottom = num(panel150[0], "y") + num(panel150[0], "height");
  const firstPlinthTop = num(plinth150[0], "y");
  const firstPlinthBottom = firstPlinthTop + num(plinth150[0], "height");
  const midGround = (groundYs[0] + groundYs[1]) / 2;
  assert.ok(Math.abs(firstPanelBottom - firstPlinthTop) < 1e-6, "panel sits on the sleeper");
  assert.ok(Math.abs(highGround - firstPlinthTop - px150) < 1e-6, "sleeper depth is 150 mm at the high post");
  assert.ok(Math.abs(firstPlinthBottom - midGround) < 1e-6, "sleeper bottom meets the ground midpoint");
  assert.ok(firstPlinthTop > 0 && highGround < 160, "ground stays a band under the fence");

  fire(document.getElementById("sd-plinth-200"), "click");
  const ground200 = groundPoints(document);
  const plinth200 = plinthRects(document);
  const panel200 = panelRects(document);
  assert.equal(ground200, ground150, "ground line does not move when the sleeper changes");
  assert.equal(document.getElementById("diagram").getAttribute("viewBox"), view150);
  const px200 = window.stepDownCalc.plinthPx(200);
  const delta = px200 - px150;
  assert.ok(Math.abs(num(panel200[0], "height") - num(panel150[0], "height")) < 1e-6, "1800 mm panel scale stays put");
  assert.ok(Math.abs(num(plinth150[0], "height") + delta - num(plinth200[0], "height")) < 1e-9);
  assert.ok(Math.abs(num(plinth150[0], "y") - delta - num(plinth200[0], "y")) < 1e-9);
  assert.ok(Math.abs(num(plinth200[0], "y") + num(plinth200[0], "height") - firstPlinthBottom) < 1e-6, "still flush to the same ground");
  assert.ok(Math.abs(highGround - num(plinth200[0], "y") - px200) < 1e-6);
});

test("equal post height clearance follows the sleeper and still warns", () => {
  const { document, window } = boot();
  setStep(document);
  const eq = document.getElementById("sd-eqpost");
  eq.checked = true;
  fire(eq, "change");
  assert.equal(document.getElementById("sd-eqpost-wrap").hidden, false);

  const cells = () => [...document.querySelectorAll("#drop-body tr")].map((tr) => tr.lastElementChild.textContent.replace(/\s+/g, " ").trim());
  assert.deepEqual(cells(), ["150 mm", "90 mm", "90 mm", "90 mm", "90 mm"]);
  const note = document.getElementById("sd-posttop-note");
  assert.equal(note.className, "assumption-note");
  assert.match(note.textContent, /1,800 mm panel on a 150 mm plinth/);
  assert.match(note.textContent, /150 mm above the ground at each bay/);
  assert.equal(document.getElementById("diagram-caption").textContent.includes("every post 2,100 mm"), true);

  const expected150 = Array.from(window.stepDownCalc.clearances(5, 60, 60, 2100, 150));
  assert.deepEqual(expected150, [150, 90, 90, 90, 90]);

  fire(document.getElementById("sd-plinth-200"), "click");
  assert.deepEqual(cells(), ["100 mm", "40 mm", "40 mm", "40 mm", "40 mm"]);
  assert.match(note.textContent, /200 mm plinth/);
  assert.match(note.textContent, /200 mm above the ground/);
  assert.match(document.getElementById("sd-eqpost-hint").textContent, /1800 panel \+ 200 plinth \+ 100 above/);
  assert.deepEqual(Array.from(window.stepDownCalc.clearances(5, 60, 60, 2100, 200)), [100, 40, 40, 40, 40]);
  assert.equal(document.getElementById("step-display").textContent, "60 mm");

  document.getElementById("sd-eqpost-height").value = "1900";
  fire(document.getElementById("sd-eqpost-height"), "input");
  assert.equal(note.className, "rounding-note");
  assert.match(note.textContent, /below the higher panel top/);
  assert.match(note.textContent, /2,060 mm/);
  assert.match(note.textContent, /200 mm plinth/);

  fire(document.getElementById("sd-plinth-150"), "click");
  document.getElementById("sd-eqpost-height").value = "1900";
  fire(document.getElementById("sd-eqpost-height"), "input");
  assert.match(note.textContent, /2,010 mm/);
  assert.match(note.textContent, /150 mm plinth/);
});

test("timber posts and equal height still draw with a 200 mm sleeper", () => {
  const { document } = boot();
  setStep(document);
  const timber = document.getElementById("sd-timber");
  timber.checked = true;
  fire(timber, "change");
  fire(document.getElementById("sd-plinth-200"), "click");
  const eq = document.getElementById("sd-eqpost");
  eq.checked = true;
  fire(eq, "change");
  const caption = document.getElementById("diagram-caption").textContent;
  assert.match(caption, /200 mm timber plinth/);
  assert.match(caption, /100 mm timber posts \+ Colourbond posts/);
  assert.match(caption, /2,100 mm above its ground/);
  assert.ok(document.querySelector('#diagram rect[fill="#a87d4f"]'), "timber post");
  assert.equal(plinthRects(document).length, 4);
  assert.equal(document.getElementById("step-display").textContent, "60 mm");
  assert.equal(document.getElementById("sd-timber-wrap").hidden, false);
});

test("invalid or empty sleeper height is rejected once the run is filled in", () => {
  const { document, window } = boot();
  assert.equal(window.stepDownCalc.parsePlinth(""), null);
  assert.equal(window.stepDownCalc.parsePlinth("   "), null);
  assert.equal(window.stepDownCalc.parsePlinth(null), null);
  assert.equal(window.stepDownCalc.parsePlinth("180"), null);
  assert.equal(window.stepDownCalc.parsePlinth("200mm"), null);
  assert.equal(window.stepDownCalc.parsePlinth("0"), null);
  assert.equal(window.stepDownCalc.parsePlinth("200"), 200);
  assert.equal(window.stepDownCalc.parsePlinth("150"), 150);

  window.stepDownSetPlinth("");
  assert.equal(document.getElementById("empty-state").hidden, false);
  assert.equal(document.getElementById("error-state").hidden, true);
  assert.equal(document.getElementById("sd-plinth-150").classList.contains("is-active"), false);
  assert.equal(document.getElementById("sd-plinth-200").classList.contains("is-active"), false);

  setStep(document);
  assert.equal(document.getElementById("error-state").hidden, false);
  assert.equal(document.getElementById("error-title").textContent, "Sleeper height");
  assert.match(document.getElementById("error-body").textContent, /150 mm or 200 mm/);
  assert.equal(document.getElementById("results").hidden, true);

  window.stepDownSetPlinth("200");
  assert.equal(document.getElementById("results").hidden, false);
  assert.equal(document.getElementById("step-display").textContent, "60 mm");
  assert.match(document.getElementById("diagram-caption").textContent, /200 mm timber plinth/);
});

test("existing step-down validation is unchanged", () => {
  const { document } = boot();
  setStep(document, { fall: "", count: "" });
  assert.equal(document.getElementById("empty-state").hidden, false);

  setStep(document, { fall: "-10", count: "5" });
  assert.match(document.getElementById("error-title").textContent, /negative/);

  setStep(document, { fall: "240", count: "1" });
  assert.match(document.getElementById("error-title").textContent, /at least 2 posts/);

  setStep(document, { fall: "240", count: "5.5" });
  assert.match(document.getElementById("error-title").textContent, /Whole posts/);

  setStep(document, { fall: "0", count: "5" });
  assert.equal(document.getElementById("step-display").textContent, "0 mm");
  assert.equal(plinthRects(document).length, 4);
});

test("Colourbond materials take-off does not invent a sleeper quantity", () => {
  const { document } = boot();
  document.querySelector('[data-tool="materials"]').click();
  const length = document.getElementById("mat-length");
  const cover = document.getElementById("mat-cover");
  const maxbay = document.getElementById("mat-maxbay");
  const rails = document.getElementById("mat-rails");
  length.value = "12";
  cover.value = "762";
  maxbay.value = "2.4";
  rails.value = "2";
  fire(length, "input");
  const grid = document.getElementById("mat-qty-grid").textContent;
  assert.match(grid, /Panels/);
  assert.match(grid, /Posts/);
  assert.match(grid, /Rail pieces/);
  assert.doesNotMatch(grid, /sleeper|plinth/i);
});

test("timber paling plinth stays a board count, not the Colourbond sleeper height", () => {
  const { document } = boot();
  document.querySelector('[data-tool="timber"]').click();
  const length = document.getElementById("tf-length");
  length.value = "10";
  fire(length, "input");
  const plinth = document.getElementById("tf-plinth");
  plinth.checked = true;
  fire(plinth, "change");
  const grid = document.getElementById("tf-qty-grid").textContent;
  assert.match(grid, /Plinth boards/);
  assert.match(grid, /1 per bay/);
  assert.doesNotMatch(grid, /200 mm/);
});
