// Run with Playwright installed: node --test tests/test_web.cjs
// Set CHROMIUM_PATH to use a local Chromium-compatible browser.
const { chromium } = require("playwright");
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const { execFileSync } = require("node:child_process");
const {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  unlinkSync,
  rmdirSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { pathToFileURL } = require("node:url");
const root = path.resolve(__dirname, "..");
const origin = "http://127.0.0.1:41921/";
let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => browser?.close());

// Fixed oracle independent of the public demo. Each decreasing series has
// multiple PBs. The last session has no valid scores.
function fixture() {
  const metadata = {};
  const sample = { sampleVersion: "test-v1" };
  for (const [index, size] of [500, 100, 51, 50, 1, 5].entries()) {
    const id = index + 1;
    const from = Date.parse("2025-12-31T15:59Z") / 1000;
    metadata[id] = { rank: id, name: "Practice", date: [from, from + (size - 1) * 60] };
    sample[`session${id}`] = Array.from({ length: size }, (_, i) => [
      [id === 6 ? -1 : 0, 15000 - i],
      "U",
      id === 1 && i < 16 ? "note" : "",
      from + i * 60,
    ]);
  }
  sample.properties = { sessionData: JSON.stringify(metadata) };
  return sample;
}

async function openPage(t, setup, beforeLoad, { real = false, context, base = origin } = {}) {
  const page = await (context ?? browser).newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(base)) return route.abort();
    const file = path.resolve(root, new URL(url).pathname.slice(new URL(base).pathname.length));
    if (!file.startsWith(root + path.sep)) return route.abort();
    return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  if (!real)
    await page.route("**/assets/example/preview.json", (route) =>
      route.fulfill({ json: fixture() }),
    );
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  if (setup) await page.addInitScript(setup);
  if (beforeLoad) await beforeLoad(page);
  await page.goto(`${base}index.html`);
  if (!beforeLoad && !setup) await page.waitForSelector('main:not([aria-busy="true"]) canvas');
  return page;
}

async function analyze(page, name = "ok.txt", count = 1) {
  await page.evaluate(
    async ({ name, count }) => {
      const data = {};
      for (let i = 1; i <= count; i++) {
        data[`session${i}`] = [[[0, 12345], "U", "note", 1704067200]];
      }
      const files = new DataTransfer();
      files.items.add(new File([JSON.stringify(data)], name));
      document.querySelector("#file2").files = files.files;
      await window.run();
    },
    { name, count },
  );
}

test("only successful reports survive documents, language changes and aborted runs", async (t) => {
  const page = await openPage(t);
  assert.equal(await page.title(), "csTimer 分析师");
  assert.ok(await page.isVisible("canvas"));
  await analyze(page);
  await page.click('footer [data-act="help"]');
  await page.click('[data-act="readme"]');
  await page.waitForSelector('#document img[src$="-ZH.png"]');
  await page
    .locator("#document img")
    .first()
    .evaluate((image) => image.decode());
  await page.keyboard.press("Escape");
  await page.click('[data-act="lang"]');
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await page.setInputFiles("#file2", {
    name: "bad.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("{"),
  });
  await page.getByText(/Invalid JSON/).waitFor();
  await page.reload();
  await page.waitForSelector(".metrics");
  assert.equal(await page.innerText("#file2-label"), "ok.txt");
  assert.match(await page.innerText(".metrics"), /Best/);
  assert.equal(await page.title(), "csTimer Analyzer");
  assert.match(await page.innerText(".metrics"), /12\.345/);
});

test("denied preferences and a stalled database cannot block analysis", async (t) => {
  const page = await openPage(t, () => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => {
      throw new DOMException("denied", "SecurityError");
    };
    IDBFactory.prototype.open = () => new EventTarget();
  });
  await analyze(page);
  await page.waitForSelector(".metrics");
  assert.ok(await page.isVisible("#saveStatus"));
  await page.keyboard.press("Escape");
  await page.click('[data-act="lang"]');
  await page.waitForFunction(() => document.title === "csTimer Analyzer");
});

test("aborted writes and quota errors keep the view and previous snapshot", async (t) => {
  const page = await openPage(t);
  await analyze(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = put;
      const request = put.apply(this, args);
      request.addEventListener("success", () => this.transaction.abort());
      return request;
    };
  });
  await analyze(page, "abort.txt", 2);
  assert.match(await page.innerText(".context"), /2 个分组/);
  assert.ok(await page.isVisible("#saveStatus"));
  await analyze(page);
  assert.equal(await page.locator("#saveStatus").count(), 0);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
  });
  await analyze(page, "quota.txt", 3);
  assert.match(await page.innerText(".context"), /3 个分组/);
  assert.ok(await page.isVisible("#saveStatus"));
  await page.click("[data-id=group]");
  await page.click("[data-act=next]");
  await page.click("[data-act=lang]");
  assert.match(await page.innerText("#saveStatus"), /not saved/);
  await page.click("#saveStatus [data-act=export]");
  await page.waitForSelector("#exportForm");
  assert.match((await downloadExport(page)).toString(), /id="snapshot"/);
  await page.click("[data-act=lang]");
  await page.reload();
  await page.waitForSelector(".metrics");
  assert.equal(await page.innerText("#file2-label"), "ok.txt");
  assert.match(await page.innerText(".context"), /1 个分组/);
  assert.equal(await page.locator("#saveStatus").count(), 0);
});

test("a UTF-8 import error clears when opening the changelog", async (t) => {
  const page = await openPage(t);
  await page.click('[data-act="lang"]');
  await page.setInputFiles("#file2", {
    name: "bad.txt",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([255]),
  });
  await page.waitForSelector("#error-message");
  assert.match(await page.innerText("#error-message"), /UTF-8/);
  await page.click("[data-act=changes]");
  await page.waitForSelector("#document h1");
  assert.ok(await page.isHidden("#error-message"));
});

test("session search keeps its full focus ring while the list scrolls on narrow screens", async (t) => {
  const page = await openPage(t);
  await page.setViewportSize({ width: 375, height: 800 });
  await analyze(page, `${"a".repeat(120)}.txt`, 36);
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.click(".groupName");
    assert.equal(await page.locator("#choices button").count(), 36);
    await page.focus("#search");
    const focus = await page.evaluate(() => {
      const search = document.querySelector("#search");
      const style = getComputedStyle(search);
      const clearance =
        search.getBoundingClientRect().top -
        document.querySelector(".head").getBoundingClientRect().bottom;
      const list = document.querySelector("#choices");
      list.scrollTop = list.scrollHeight;
      return {
        clearance,
        ring: parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth),
        scrolled: list.scrollTop > 0,
        stationary: document.querySelector("dialog").scrollTop === 0,
      };
    });
    assert.ok(focus.ring > 0 && focus.clearance > focus.ring && focus.scrolled && focus.stationary);
    await page.fill("#search", "#12");
    assert.equal(await page.locator("#choices button").count(), 1);
    await page.press("#search", "Enter");
    assert.match(await page.innerText(".arrows"), /12 \/ 36/);
  }
  await page.keyboard.press("ArrowRight");
  assert.match(await page.innerText(".arrows"), /13 \/ 36/);
  await page.click('footer [data-act="help"]');
  await page.click('[data-act="readme"]');
  await page.waitForSelector("#document img");
});

test("download and Wasm failures are localized and retryable", async (t) => {
  const page = await openPage(t, null, (page) =>
    page.route("**/*.wasm", (route) => route.abort(), { times: 1 }),
  );
  await page.waitForSelector("#error-message");
  assert.match(await page.innerText("#error-message"), /模块加载失败/);
  await analyze(page);
  assert.ok(await page.isVisible(".metrics"));
  await page.route("**/assets/example/preview.json", (route) => route.abort(), { times: 1 });
  await page.click('header [data-act="import"]');
  await page.click('dialog [data-act="sample"]');
  await page.waitForSelector("#modalError");
  assert.match(await page.innerText("#modalError"), /下载失败/);
  assert.ok(await page.isVisible(".metrics"));
  await page.keyboard.press("Escape");
  await page.click('[data-act="feedback"]');
  await page.waitForSelector("#document h1");
  assert.ok(await page.isHidden("#error-message"));
});

test("late restores cannot overwrite a newer report and cached HTML remains filtered", async (t) => {
  const page = await openPage(t);
  await page.evaluate(async () => {
    const { saveReport } = await import("./js/db.js");
    await saveReport({
      label: "old.txt",
      title: "Report",
      locale: "en",
      parts: [new Blob(['<a id="session99">old</a><form>ignored</form>'])],
    });
  });
  await page.addInitScript(() => {
    const text = Blob.prototype.text;
    Blob.prototype.text = async function () {
      await new Promise((resolve) => {
        window.finishRestore = resolve;
      });
      return text.call(this);
    };
  });
  await page.reload();
  await page.waitForFunction(() => !!window.finishRestore);
  await analyze(page, "new.txt");
  await page.evaluate(() => window.finishRestore());
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await page.innerText("#file2-label"), "new.txt");
  assert.equal(await page.locator("#session99").count(), 0);
  await page.evaluate(async () => {
    const { saveReport } = await import("./js/db.js");
    await saveReport(
      '<a id="session1">old</a><form>ignored</form><img src="https://example.org/hidden.png">',
    );
  });
  await page.reload();
  await page.waitForSelector("#session1");
  assert.equal(await page.locator("#markdown-content form, #markdown-content img").count(), 0);
  assert.equal(await page.innerText("#session1"), "old");
});

test("file validation accepts generic MIME types and rejects wrong extensions and oversized files", async (t) => {
  const page = await openPage(t);
  const results = await page.evaluate(async () => {
    const { validateFile } = await import("./js/ui-manager.js");
    const files = ["text/plain", "", "text/plain;charset=utf-8", "application/octet-stream"].map(
      (type) => new File(["{}"], "a.TXT", { type }),
    );
    files.push(new File(["{}"], "a.json"), { name: "big.txt", size: 256 * 1024 * 1024 + 1 });
    return files.map((file) => {
      try {
        validateFile(file);
        return "valid";
      } catch (error) {
        return error.message;
      }
    });
  });
  assert.deepEqual(results, ["valid", "valid", "valid", "valid", "invalidFileType", "tooLarge"]);
});

test("multi-chart fixture can be restored from a completed snapshot", async (t) => {
  const page = await openPage(t);
  const initial = await page.evaluate(() =>
    performance.getEntriesByType("resource").map((r) => r.name),
  );
  assert.ok(!initial.some((url) => /tally\.so|woff/.test(url)));
  assert.equal(initial.filter((url) => url.endsWith("/assets/example/preview.json")).length, 1);
  assert.equal(await page.innerText("h1"), "Practice");
  assert.equal(await page.innerText('[data-act="choose"].selected'), "ao100");
  assert.ok(await page.isHidden("#error-message"));
  assert.match(await page.innerText(".context"), /6 个分组 · 707 次复原/);
  assert.deepEqual(await page.locator("[data-act=choose]").allTextContents(), [
    "单次",
    "ao12",
    "ao100",
    "成功率 · 近 12",
  ]);
  await page.route("**/*.wasm", (route) => route.abort());
  await page.route("**/assets/example/preview.json", (route) => route.abort());
  await page.reload();
  await page.waitForSelector("canvas");
  assert.equal(await page.innerText("#file2-label"), "example.txt");
  const result = await page.evaluate(() => {
    const get = (s) => document.querySelector(s),
      all = (s) => [...document.querySelectorAll(s)];
    const sessions = [];
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    const rgb = accent
      .slice(1)
      .match(/../g)
      .map((byte) => Number.parseInt(byte, 16));
    for (let i = 0; i < 6; i++) {
      const charts = [];
      sessions.push(charts);
      if (!get(".arrows").textContent.includes(`${String(i + 1).padStart(2, "0")} / 06`))
        throw Error("Wrong session");
      for (const tab of all("nav button")) {
        tab.click();
        const key = tab.dataset.id;
        if (key === "recent" && all(".range").length !== 4) throw Error("date ranges");
        if (key === "notes" && +tab.querySelector("small").textContent !== (i === 0 ? 16 : 0))
          throw Error("Wrong comment count");
        for (const btn of all('.stats [data-act="choose"]')) {
          const ref = btn.dataset.id;
          const target = get(`[data-act="choose"][data-id="${ref}"]`);
          if (!target.matches(".selected")) target.click();
          const c = get("#canvas");
          if (c) {
            const label = `${key}/${target.textContent}`;
            charts.push(label);
            if (c.width < 1 || c.height < 1) throw Error("size");
            const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
            // Axis labels and grid lines alone also produce nontransparent pixels.
            let ink = false;
            for (let k = 0; k < pixels.length; k += 4) {
              if (pixels[k + 3] > 160 && rgb.every((v, j) => Math.abs(pixels[k + j] - v) < 4)) {
                ink = true;
                break;
              }
            }
            if (!ink) throw Error(`Missing data ink in session ${i + 1} ${label}`);
          } else if (!get("#panel .empty, #panel details")) throw Error("missing UI");
        }
      }
      get('[data-act="next"]').click();
    }
    return sessions;
  });
  const full = [
    "trend/单次",
    "trend/ao12",
    "trend/ao100",
    "trend/成功率 · 近 12",
    "group/单次 · 500 ms",
    "pb/单次",
    "pb/ao5",
  ];
  const short = full.filter((label) => label !== "trend/ao100");
  assert.deepEqual(result, [full, full, short, short, ["trend/单次", "group/单次 · 500 ms"], []]);
});

test("local reanalysis applies saved options and treats names and comments as text", async (t) => {
  const page = await openPage(t);
  const text = '<img src=x onerror="throw Error(1)">';
  const file = {
    properties: { sessionData: JSON.stringify({ 1: { rank: 1, name: text } }) },
    session1: [
      [[0, 10000], "U", text, 1704067200],
      [[-1, 12000], "R", "", 1704153600],
    ],
  };
  await page.setInputFiles("#file2", {
    name: "<b>test</b>.txt",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.waitForFunction(
    () =>
      document.querySelector("#file2-label").textContent === "<b>test</b>.txt" &&
      document.querySelector("main").ariaBusy === "false",
  );
  await page.click('[data-id="notes"]');
  assert.equal(await page.innerText("h1"), text);
  assert.equal(await page.innerText(".clip"), text);
  assert.equal(await page.locator("main img").count(), 0);
  assert.match(await page.locator(".metrics dd").nth(2).innerText(), /10\.000/);
  await page.click('[data-act="info"]');
  await page.check("#flag");
  await page.click("#recalculate");
  await page.waitForSelector('main[aria-busy="false"] .states .accent');
  assert.match(await page.locator(".metrics dd").nth(2).innerText(), /11\.000/);
  await page.reload();
  await page.waitForSelector("canvas");
  await page.click('[data-id="notes"]');
  assert.equal(await page.locator("main img").count(), 0);
  assert.equal(await page.innerText("#file2-label"), "<b>test</b>.txt");
  await page.click('[data-act="info"]');
  assert.ok(await page.isChecked("#flag"));
  assert.equal(await page.innerText("#recalculate"), "选择文件并重算");
  await page.keyboard.press("Escape");
  await page.click('[data-id="trend"]');
  await page.click(".stats .add");
  await page.click('[data-type="mo"]');
  await page.click('[data-preset="12"]');
  const chooser = page.waitForEvent("filechooser");
  await page.click("#statForm [type=submit]");
  await (await chooser).setFiles({
    name: "<b>test</b>.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal(await page.innerText(".stats .selected"), "mo12");
});

test("a slow automatic example allows touch import and never replaces a local example.txt", async (t) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 812 },
  });
  t.after(() => context.close());
  let requested;
  const page = await openPage(
    t,
    null,
    (p) => {
      requested = p.waitForRequest("**/preview.json");
      return p.route("**/preview.json", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        await route.fallback();
      });
    },
    { context },
  );
  const request = await requested;
  await page.tap("header [data-act=import]");
  const chooser = page.waitForEvent("filechooser");
  await page.tap("dialog [data-act=browse]");
  const aborted = page.waitForEvent("requestfailed", (r) => r === request);
  await (await chooser).setFiles({
    name: "example.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(JSON.stringify({ session1: [[[0, 12345], "U", "", 1704067200]] })),
  });
  await aborted;
  for (let i = 0; i < 2; i++) {
    if (i) await page.reload();
    await page.waitForSelector("canvas");
    assert.equal(await page.innerText("#file2-label"), "example.txt");
    assert.match(await page.innerText(".metrics"), /12\.345/);
    assert.equal(await page.locator(".sampleImport").count(), 0);
  }
});

test("cancelling a file picker leaves the automatic example running", async (t) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const page = await openPage(t, null, (p) =>
    p.route("**/preview.json", async (route) => {
      await gate;
      await route.fallback();
    }),
  );
  await page.waitForSelector("main[aria-busy=true]");
  await page.click("header [data-act=import]");
  const chooser = page.waitForEvent("filechooser");
  await page.click("dialog [data-act=browse]");
  await chooser;
  await page.dispatchEvent("#file2", "cancel");
  release();
  await page.waitForSelector("canvas");
  assert.ok(await page.isHidden("dialog"));
  assert.equal(await page.innerText("#file2-label"), "example.txt");
  assert.match(await page.innerText(".context"), /707/);
});

test("a legacy example is reanalyzed, local images keep a reimport action", async (t) => {
  const page = await openPage(t);
  const save = (title) =>
    page.evaluate(async (title) => {
      const { saveReport } = await import("./js/db.js");
      await saveReport({
        label: "example.txt",
        locale: "en",
        title,
        parts: ['<a id="session1">old</a>'],
      });
    }, title);
  await save("Report");
  await page.reload();
  await page.waitForSelector("#legacy");
  assert.ok(await page.isVisible('[data-act="browse"]'));
  assert.equal(await page.locator("canvas").count(), 0);
  await save("Report (example file)");
  await page.reload();
  await page.waitForSelector("canvas");
  assert.equal(await page.locator("#legacy").count(), 0);
});

test("a failed cache read shows the demo without overwriting the previous report", async (t) => {
  const page = await openPage(t);
  await analyze(page, "personal.txt");
  await page.addInitScript(() => {
    if (sessionStorage.failed) return;
    sessionStorage.failed = "yes";
    IDBObjectStore.prototype.get = () => {
      throw new DOMException("unavailable", "UnknownError");
    };
  });
  await page.reload();
  await page.waitForSelector("canvas");
  assert.equal(await page.innerText("#file2-label"), "example.txt");
  assert.match(await page.innerText("#saveStatus"), /仅在本页/);
  await page.reload();
  await page.waitForSelector(".metrics");
  assert.equal(await page.innerText("#file2-label"), "personal.txt");
});

test("pointer, touch and keys inspect the same Rust solve axis on trend, histogram and PB charts", async (t) => {
  const page = await openPage(t);
  const file = {
    session1: [
      [[0, 10500], "U", "", 1704016800],
      [[-1, 12000], "R", "", 1704103200],
      [[0, 10000], "L", "", 1704189600],
    ],
  };
  await page.setInputFiles("#file2", {
    name: "axis.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await page.waitForFunction(
    () =>
      document.querySelector("#file2-label").textContent === "axis.txt" &&
      document.querySelector("main").ariaBusy === "false",
  );
  assert.ok(await page.isVisible('[data-act="choose"][data-id="0"].selected'));
  const tip = page.locator("#tip");
  const point = async (type, at) =>
    page.locator("canvas").evaluate(
      (c, { type, at }) => {
        const box = c.getBoundingClientRect();
        c.dispatchEvent(
          new PointerEvent(type === "mouse" ? "pointermove" : "pointerdown", {
            pointerType: type,
            clientX: box.left + at * box.width,
          }),
        );
      },
      { type, at },
    );
  await point("mouse", 0);
  assert.match(await tip.innerText(), /#1 .*10\.500/s);
  await page.focus("canvas");
  await page.keyboard.press("ArrowRight");
  assert.match(await tip.innerText(), /#2 .*—/s);
  await page.keyboard.press("ArrowRight");
  assert.match(await tip.innerText(), /#3 .*10\.000/s);
  await page.keyboard.press("Escape");
  assert.ok(await tip.isHidden());
  await page.click('[data-id="group"]');
  await point("touch", 0);
  assert.match(await tip.innerText(), /10 ≤ t < 10\.5 s.*1 \/ 2.*有效单次/s);
  await point("touch", 1);
  assert.match(await tip.innerText(), /10\.5 ≤ t < 11 s.*1 \/ 2.*有效单次/s);
  await page.click('[data-id="pb"]');
  await point("touch", 0.5);
  assert.match(await tip.innerText(), /截至 #2 .*10\.500.*创于 #1.*已保持 1 次/s);
  await page.focus("canvas");
  await page.keyboard.press("Enter");
  assert.deepEqual(
    await page.locator("details[open]").evaluateAll((rows) => rows.map((r) => r.dataset.pb)),
    ["1"],
  );
  await point("touch", 0);
  assert.match(await tip.innerText(), /首次 PB/);
  await point("touch", 1);
  assert.match(await tip.innerText(), /#3 .*10\.000.*本次刷新.*0\.500/s);
});

async function confirmStat(page) {
  await page.click("#statForm [type=submit]");
  await page.waitForSelector("dialog", { state: "hidden" });
  await page.waitForSelector('main[aria-busy="false"]');
}

test("stat tags are removable down to zero without removing tabs and changes persist", async (t) => {
  const page = await openPage(t);
  const tags = page.locator("[data-act=choose]");
  const remove = page.locator("[data-act=remove]");
  const add = page.locator("[data-act=add]");
  assert.equal(await remove.first().evaluate((el) => getComputedStyle(el).opacity), "0");
  await tags.first().hover();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".remove")).opacity === "1",
  );
  for (let i = 0; i < 4; i++) {
    await tags.first().hover();
    await remove.first().click();
    await page.waitForSelector('main[aria-busy="false"]');
  }
  assert.equal(await tags.count(), 0);
  assert.equal(await page.locator("nav button").count(), 5);
  assert.ok(await add.isVisible());
  await page.reload();
  await page.waitForSelector(".stats .add");
  assert.equal(await tags.count(), 0);
  await add.click();
  await page.click('[data-type="ao"]');
  const scale = page.locator("#scale");
  await scale.press("Home");
  assert.equal(await scale.inputValue(), "1");
  assert.equal(await page.innerText("#preview"), "单次");
  await scale.press("ArrowRight");
  assert.ok(await page.isDisabled("#statForm [type=submit]"));
  assert.match(await page.innerText("#preview"), /ao2/);
  for (const n of [5, 12, 50, 100, 200]) {
    await page.click(`#scaleRow [data-preset="${n}"]`);
    assert.equal(await scale.inputValue(), String(n));
    assert.equal(await page.innerText("#preview"), `ao${n}`);
  }
  await confirmStat(page);
  assert.deepEqual(await tags.allTextContents(), ["ao200"]);
  await page.click('[data-act="next"]');
  assert.deepEqual(await tags.allTextContents(), ["ao200"]);
  await add.click();
  await page.click('[data-type="ao"]');
  await page.click('[data-preset="200"]');
  assert.ok(await page.isDisabled("#statForm [type=submit]"));
  await page.click('[data-type="mo"]');
  await scale.press("Home");
  await scale.press("ArrowRight");
  await confirmStat(page);
  assert.deepEqual(await tags.allTextContents(), ["ao200", "mo2"]);
  assert.equal(await page.innerText(".stats .selected"), "mo2");
  await page.click("[data-id=pb]");
  assert.deepEqual(await tags.allTextContents(), ["单次", "ao5"]);
  await add.click();
  await page.click('[data-type="mo"]');
  await page.click('[data-preset="12"]');
  await confirmStat(page);
  assert.equal(await page.innerText(".stats .selected"), "mo12");
  await page.reload();
  await page.waitForSelector(".stats");
  assert.deepEqual(await tags.allTextContents(), ["ao200", "mo2"]);
  await page.click("[data-id=pb]");
  assert.deepEqual(await tags.allTextContents(), ["单次", "ao5", "mo12"]);
  await page.click("[data-id=recent]");
  assert.equal(await page.locator(".range").count(), 4);
});

test("distribution controls synchronize seconds and keep automatic spacing distinct", async (t) => {
  const page = await openPage(t);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.click("[data-id=group]");
  assert.equal(await page.innerText(".stats .selected"), "单次 · 500 ms");
  await page.click(".stats .add");
  assert.ok(await page.isHidden("#scale"));
  const interval = page.locator("#interval");
  await interval.press("Home");
  assert.equal(await interval.inputValue(), "0.1");
  await interval.press("End");
  assert.equal(await interval.inputValue(), "10");
  for (const value of [0.2, 0.5, 1, 2, 5, 10]) {
    await page.click(`#intervalRow [data-preset="${value}"]`);
    assert.equal(await interval.inputValue(), String(value));
    assert.equal(await page.innerText("#intervalValue"), `${value.toFixed(1)} s`);
  }
  await page.click('#intervalRow [data-preset="0.5"]');
  assert.ok(await page.isDisabled("#statForm [type=submit]"));
  await page.check("#auto");
  assert.ok(await interval.isDisabled());
  assert.ok(await page.isDisabled("#intervalRow button"));
  await page.uncheck("#auto");
  assert.equal(await interval.inputValue(), "0.5");
  await page.check("#auto");
  await confirmStat(page);
  assert.equal(await page.innerText(".stats .selected"), "单次 · 自动");
  assert.match(await page.innerText(".caption"), /\d+ ms/);
  await page.click(".stats .add");
  await page.click("[data-type=ao]");
  await page.click('#scaleRow [data-preset="12"]');
  await page.click('#intervalRow [data-preset="0.2"]');
  await confirmStat(page);
  assert.equal(await page.innerText(".stats .selected"), "ao12 · 200 ms");
  assert.match(await page.innerText(".caption"), /200 ms/);
  await page.reload();
  await page.click("[data-id=group]");
  assert.deepEqual(await page.locator("[data-act=choose]").allTextContents(), [
    "单次 · 500 ms",
    "单次 · 自动",
    "ao12 · 200 ms",
  ]);
});

test("recent count and percentage follow the current session, including one solve", async (t) => {
  const page = await openPage(t);
  await page.click("[data-id=recent]");
  await page.click(".add");
  const count = page.locator("#count");
  await count.press("Home");
  assert.equal(await count.inputValue(), "1");
  await count.press("End");
  assert.equal(await count.inputValue(), "500");
  for (const n of [50, 100, 200, 500]) {
    await page.click(`#countRow [data-preset="${n}"]`);
    assert.equal(await count.inputValue(), String(n));
    assert.equal(await page.isDisabled("#statForm [type=submit]"), n === 200);
  }
  await confirmStat(page);
  assert.equal(await page.innerText(".range small"), "500 条记录");
  await page.click(".add");
  await page.click("[data-type=percent]");
  const percent = page.locator("#percent");
  await percent.press("Home");
  assert.equal(await percent.inputValue(), "1");
  for (const n of [5, 10, 20, 50]) {
    await page.click(`#percentRow [data-preset="${n}"]`);
    assert.equal(await page.innerText("#percentValue"), `${n}%`);
    assert.equal(await page.isDisabled("#statForm [type=submit]"), n === 10);
  }
  await percent.press("End");
  assert.equal(await percent.inputValue(), "100");
  await confirmStat(page);
  assert.equal(await page.innerText(".range small"), "500 条记录");
  await analyze(page);
  await page.click("[data-id=recent]");
  assert.equal(await page.locator(".range").count(), 6);
  await page.click(".add");
  assert.equal(await count.getAttribute("max"), "1");
  assert.equal(await page.locator("#countRow button").count(), 0);
  await confirmStat(page);
  assert.equal(await page.innerText(".range h3"), "最近 1 次");
  assert.equal(await page.innerText(".range small"), "1 条记录");
});

test("recent dates include both endpoints, preserve Latest across languages and allow clearing", async (t) => {
  const page = await openPage(t);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.setInputFiles("#file2", {
    name: "dates.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        session1: Array.from({ length: 51 }, (_, i) => [
          [0, 10000],
          "",
          "",
          1704110400 + i * 86400,
        ]),
      }),
    ),
  });
  await page.getByText("dates.txt", { exact: true }).first().waitFor();
  await page.click("[data-id=recent]");
  const tags = page.locator(".range h3");
  assert.equal(await page.locator(".range small").nth(1).innerText(), "6 条记录");
  await page.click(".add");
  assert.deepEqual(await page.locator("#countRow [data-preset]").allTextContents(), ["50"]);
  await page.click("[data-type=date]");
  assert.equal(await page.locator("input[type=date]").count(), 2);
  await page.fill("#start", "2024-01-02");
  await page.fill("#end", "2024-01-01");
  assert.ok(await page.isDisabled("#statForm [type=submit]"));
  await page.fill("#end", "2024-01-02");
  await confirmStat(page);
  assert.equal(await page.innerText(".range small"), "1 条记录");
  await page.click(".add");
  await page.click("[data-type=date]");
  await page.fill("#start", "2024-01-02");
  await page.fill("#end", "2024-01-02");
  assert.ok(await page.isDisabled("#statForm [type=submit]"));
  await page.check("#latest");
  assert.ok(await page.isDisabled("#end"));
  await page.fill("#start", "");
  assert.ok(await page.isDisabled("#statForm [type=submit]"));
  await page.fill("#start", "2024-01-02");
  await confirmStat(page);
  assert.equal(await page.innerText(".range small"), "50 条记录");
  assert.equal(await tags.first().innerText(), "2024-01-02 – 最新");
  await page.reload();
  await page.click("[data-id=recent]");
  await page.click("[data-act=lang]");
  assert.equal(await tags.first().innerText(), "2024-01-02 – Latest");
  for (let i = 0; i < 6; i++) {
    await tags.first().hover();
    await page.locator("[data-act=edit]").first().click();
    await page.click(".deleteStat");
    await page.waitForSelector('main[aria-busy="false"]');
  }
  await page.reload();
  await page.click("[data-id=recent]");
  assert.equal(await tags.count(), 0);
  assert.ok(await page.isVisible(".add"));
});

test("older reports recover recent labels without reanalysis", async (t) => {
  const page = await openPage(t);
  await analyze(page);
  await page.evaluate(async () => {
    const { loadReport, saveReport } = await import("./js/db.js");
    const saved = await loadReport();
    delete saved.report.schema;
    delete saved.report.config.recent;
    const ranges = saved.report.groups[0].sections.filter((s) => s.kind === "recent");
    ranges[2].key = "2026-01-01 ~ 现在";
    await saveReport(saved);
  });
  await page.reload();
  await page.click("[data-id=recent]");
  assert.deepEqual(await page.locator(".range h3").allTextContents(), [
    "最近 200 次",
    "最近 10%",
    "2026-01-01 – 最新",
    "2025-01-01 – 2025-12-31",
  ]);
});

test("public example totals come from the input, default charts and notes work offline", async (t) => {
  const original = JSON.parse(readFileSync(path.join(root, "example.txt")));
  const ranks = JSON.parse(original.properties.sessionData);
  const sessions = Object.keys(original)
    .filter((k) => /^session\d+$/.test(k) && original[k].length)
    .sort((a, b) => ranks[a.slice(7)].rank - ranks[b.slice(7)].rank);
  const rows = sessions.flatMap((k) => original[k]);
  const page = await openPage(t, null, null, { real: true });
  const assertExample = async () => {
    const label = await page.innerText(".context");
    assert.ok(
      label.includes(`${sessions.length} 个分组 · ${rows.length.toLocaleString("en-US")} 次复原`),
    );
    assert.ok(
      (await page.innerText(".dates")).includes(
        original[sessions[0]].length.toLocaleString("en-US"),
      ),
    );
    const totals = await page.evaluate(async () => {
      const { report } = await import("./js/scripts.js");
      return report.groups.map((g) => g.sections.find((s) => s.kind === "notes").rows.length);
    });
    assert.deepEqual(
      totals,
      sessions.map((k) => original[k].filter((row) => row[2].trim()).length),
    );
  };
  await assertExample();
  assert.deepEqual(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((e) => e.name.includes("/assets/example/") || e.name.endsWith("/example.txt"))
        .map((e) => e.name.split("/").pop()),
    ),
    ["preview.json"],
  );
  await page.route("**/*.wasm", (r) => r.abort());
  await page.route("**/assets/example/**", (r) => r.abort());
  await page.reload();
  await page.waitForSelector("canvas");
  await assertExample();
  assert.ok(
    await page.locator("canvas").evaluate((c) =>
      c
        .getContext("2d")
        .getImageData(0, 0, c.width, c.height)
        .data.some((v) => v > 0),
    ),
  );
  await page.click("[data-act=next]");
  await page.click("[data-act=prev]");
  await page.click("[data-id=notes]");
  const note = original[sessions[0]].find((row) => row[2].trim());
  if (note) {
    await page.fill("#searchNotes", note[2].trim());
    assert.ok(await page.locator("#notes summary").count());
  }
});

test("stale tab edits cannot replace a newer report and can load it", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const a = await openPage(t, null, null, { context });
  await analyze(a, "first.txt", 2);
  const b = await openPage(t, null, null, { context });
  await analyze(b, "second.txt", 2);
  await a.locator(".stats .stat").first().hover();
  await a.locator(".remove").first().click();
  await a.getByText("载入最新报告").waitFor();
  assert.equal(await a.innerText("#file2-label"), "first.txt");
  assert.equal(await a.locator(".remove").count(), 3);
  await b.reload();
  await b.waitForSelector(".stats");
  assert.equal(await b.innerText("#file2-label"), "second.txt");
  await a.click("[data-id=group]");
  await a.click("[data-act=next]");
  await a.click("[data-act=lang]");
  assert.match(await a.innerText("#saveStatus"), /Another tab/);
  await a.getByText("Load latest report").click();
  await a.waitForSelector(".stats");
  assert.equal(await a.innerText("#file2-label"), "second.txt");
  assert.equal(await a.locator("#saveStatus").count(), 0);
  await Promise.all(
    [a, b].map(async (p) => {
      await p.locator(".stats .stat").first().hover();
      await p.locator(".remove").first().click();
      await p.waitForSelector("main[aria-busy=false] .stats");
    }),
  );
  assert.equal(
    (await a.locator("#saveStatus button").count()) +
      (await b.locator("#saveStatus button").count()),
    1,
  );
});

test("pending automatic example cannot overwrite an explicit import in a different tab", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  let release, started;
  const end = new Promise((resolve) => {
    release = resolve;
  });
  const begin = new Promise((resolve) => {
    started = resolve;
  });
  const a = await openPage(
    t,
    null,
    (p) =>
      p.route("**/preview.json", async (r) => {
        started();
        await end;
        await r.fallback();
      }),
    { context },
  );
  await begin;
  const b = await openPage(t, null, null, { context });
  await analyze(b, "winner.txt");
  release();
  await a.waitForSelector("#saveStatus button");
  await a.reload();
  await a.waitForSelector(".stats");
  assert.equal(await a.innerText("#file2-label"), "winner.txt");
});

test("replacing a demo requires consent, cancelling preserves the original snapshot", async (t) => {
  const p = await openPage(t);
  const changed = fixture();
  changed.sampleVersion = "test-v2";
  changed.session1.pop();
  await p.route("**/preview.json", (r) => r.fulfill({ json: changed }));
  for (const accept of [false, true]) {
    await p.reload();
    await p.click(".add");
    await p.click("#statForm [type=submit]");
    await p.waitForSelector("#replaceReport");
    assert.match(await p.innerText("dialog"), /707 次复原.*706 次复原/s);
    if (accept) await p.click("#replaceReport");
    else await p.keyboard.press("Escape");
    await p.waitForSelector("main[aria-busy=false]");
    assert.ok((await p.innerText(".context")).includes(accept ? "706" : "707"));
    assert.equal(await p.locator(".stat").count(), accept ? 5 : 4);
  }
  await p.reload();
  await p.waitForSelector(".stats");
  assert.equal(await p.locator(".stat").count(), 5);
});

test("same-name changes are detected, reordering preserves source session id", async (t) => {
  const p = await openPage(t);
  const file = fixture();
  const input = () => ({
    name: "same.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await p.setInputFiles("#file2", input());
  await p.getByText("same.txt", { exact: true }).waitFor();
  await p.waitForSelector("main[aria-busy=false]");
  await p.reload();
  await p.click("[data-act=next]");
  await p.click(".add");
  const ranks = JSON.parse(file.properties.sessionData);
  ranks[1].rank = 2;
  ranks[2].rank = 1;
  file.properties.sessionData = JSON.stringify(ranks);
  const picker = p.waitForEvent("filechooser");
  await p.click("#statForm [type=submit]");
  await (await picker).setFiles(input());
  await p.click("#replaceReport");
  await p.waitForSelector("main[aria-busy=false]");
  assert.match(await p.innerText(".arrows"), /01 \/ 06/);
  assert.match(await p.innerText(".dates"), /^100 次/);
});

test("custom PB scrambles fetch one session on demand, reject mismatches and retry", async (t) => {
  // First two mo12 windows improve without setting a single or ao5 PB.
  const demo = fixture();
  demo.session1 = demo.session1
    .slice(0, 13)
    .map((r, i) => [[0, i === 0 ? 18000 : 15000], i >= 11 ? "~" : "U", "", r[3]]);
  const shard = {
    version: demo.sampleVersion,
    id: 1,
    moves: ["U", "R"],
    rows: [...Array(11).fill(null), "##", "$#"],
  };
  const p = await openPage(t, null, (p) =>
    p.route("**/preview.json", (r) => r.fulfill({ json: demo })),
  );
  await p.waitForSelector("main[aria-busy=false] canvas");
  let attempts = 0;
  await p.route(/\/assets\/example\/\d+\.json$/, (r) => {
    attempts++;
    if (attempts === 1) return r.abort();
    if (attempts === 2) return r.fulfill({ json: { ...shard, version: "stale" } });
    if (attempts === 3) return r.fulfill({ json: { ...shard, id: 2 } });
    return r.fulfill({ json: shard });
  });
  await p.click("[data-id=pb]");
  await p.click(".add");
  await p.click("[data-type=mo]");
  await p.click('[data-preset="12"]');
  await confirmStat(p);
  const deferred = p.locator("details:has(code[data-solve])");

  const code = deferred.first().locator("code");
  const i = Number(await code.getAttribute("data-solve"));
  assert.equal(attempts, 0);
  await deferred.first().locator("summary").click();
  const retry = code.locator("button");
  await retry.click();
  await retry.click();
  await retry.click();
  await p.waitForFunction(
    () =>
      !document.querySelector("details[open] code button") &&
      !document.querySelector("details[open] code").textContent.includes("加载"),
  );
  assert.equal(i, 13);
  assert.equal(await code.textContent(), "R U");
  assert.equal(attempts, 4);
  await deferred.nth(1).locator("summary").click();
  await p.waitForFunction(
    () => document.querySelectorAll("details[open] code[data-solve]:not(:empty)").length >= 2,
  );
  assert.equal(attempts, 4);
  assert.equal(await deferred.nth(1).locator("code").textContent(), "U U");
});

test("full example.txt imports independently of the deployed preview", async (t) => {
  const page = await openPage(t);
  const file = path.join(root, "example.txt");
  const input = JSON.parse(readFileSync(file));
  const meta = JSON.parse(input.properties.sessionData);
  const keys = Object.keys(input)
    .filter((k) => /^session\d+$/.test(k) && input[k].length)
    .sort((a, b) => meta[a.slice(7)].rank - meta[b.slice(7)].rank);
  await page.setInputFiles("#file2", file);
  await page.waitForFunction(
    async () => !(await (await import("./js/db.js")).loadReport()).example,
  );
  await page.waitForSelector("main[aria-busy=false] .metrics");
  const count = keys.reduce((n, k) => n + input[k].length, 0);
  assert.ok(
    (await page.innerText(".context")).includes(
      `${keys.length} 个分组 · ${count.toLocaleString("en-US")} 次复原`,
    ),
  );
  await page.click("[data-id=recent]");
  await page.click(".add");
  assert.equal(await page.getAttribute("#count", "max"), String(input[keys[0]].length));
});

test("a snapshot without a revision can be edited once and failed reanalysis preserves it", async (t) => {
  const p = await openPage(t);
  await analyze(p, "old.txt");
  await p.evaluate(async () => {
    const saved = await (await import("./js/db.js")).loadReport();
    delete saved.revision;
    delete saved.report.sourceId;
    const { DB } = (await import("./js/constants.js")).CONFIG;
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(DB.NAME);
      req.onsuccess = () => {
        const tx = req.result.transaction(DB.STORE_NAME, "readwrite");
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
        tx.objectStore(DB.STORE_NAME).put(saved, DB.KEY);
      };
    });
  });
  await p.reload();
  await p.locator(".stat").last().hover();
  await p.locator(".remove").last().click();
  await p.waitForSelector("main[aria-busy=false]");
  const before = await p.evaluate(async () => (await import("./js/db.js")).loadReport());
  assert.equal(before.revision, 2);
  assert.equal(before.report.config.trend.length, 3);
  await p.click(".add");
  const picker = p.waitForEvent("filechooser");
  await p.click("#statForm [type=submit]");
  await (await picker).setFiles({
    name: "old.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("{"),
  });
  await p.waitForSelector("#modalError");
  assert.deepEqual(await p.evaluate(async () => (await import("./js/db.js")).loadReport()), before);
});

async function loadFixture(page, data, name) {
  await page.setInputFiles("#file2", {
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.waitForFunction(
    (label) =>
      document.querySelector("#file2-label").textContent === label &&
      document.querySelector("main").ariaBusy === "false",
    name,
  );
}

test("padded and exact ranks, keyboard navigation and IME use the displayed rank", async (t) => {
  const page = await openPage(t);
  const row = [[[0, 1234], "", "", 1704067200]];
  await loadFixture(
    page,
    {
      session1: row,
      session2: row,
      properties: {
        sessionData: JSON.stringify({
          1: { rank: 10, name: "Other" },
          2: { rank: 1, name: "Match" },
        }),
      },
    },
    "ranks.txt",
  );
  await page.click(".groupName");
  for (const q of ["01", "#01", "#1", "1"]) {
    await page.fill("#search", q);
    assert.equal(await page.locator("#choices .grow").first().innerText(), "Match");
    if (q.startsWith("#")) assert.equal(await page.locator("#choices button").count(), 1);
  }
  await page.dispatchEvent("#search", "keydown", { key: "Enter", isComposing: true });
  assert.ok(await page.isVisible("dialog"));
  await page.press("#search", "ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(await page.innerText("h1"), "Other");
  await page.click(".groupName");
  await page.fill("#search", "#01");
  await page.press("#search", "Enter");
  assert.equal(await page.innerText("h1"), "Match");
});

test("partial analysis agrees with a full recompute and survives reload", async (t) => {
  const page = await openPage(t);
  await page.click(".stats .add");
  await page.click("[data-type=mo]");
  await page.click('[data-preset="12"]');
  await confirmStat(page);
  const snapshot = () =>
    page.evaluate(async () => JSON.stringify((await import("./js/scripts.js")).report.groups));
  const partial = await snapshot();
  assert.equal(await page.evaluate(() => performance.getEntriesByName("report.delta").length), 1);
  await page.click(".states [data-act=info]");
  await page.click("#recalculate");
  await page.waitForSelector('main[aria-busy="false"] canvas');
  assert.equal(await snapshot(), partial);
  await page.reload();
  await page.waitForSelector("canvas");
  assert.equal(await snapshot(), partial);
});

test("empty ranges explain warmup, DNF limits and nearby practice dates", async (t) => {
  const page = await openPage(t);
  const session1 = Array.from({ length: 200 }, (_, i) => [
    [i < 100 ? 0 : -1, 10000],
    "",
    "",
    1704067200 + i,
  ]);
  await loadFixture(
    page,
    { session1, session2: session1.slice(100), session3: session1.slice(0, 1) },
    "gaps.txt",
  );
  const canvas = page.locator("canvas");
  await canvas.hover({ position: { x: 1, y: 50 } });
  assert.match(await page.innerText("#tip"), /还需 99 次/);
  await page.focus("canvas");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("End");
  assert.match(await page.innerText("#tip"), /#101–200.*DNF 100.*允许 5/s);
  await page.keyboard.press("Enter");
  assert.match(await page.innerText("dialog"), /#101 .*DNF.*#200 .*DNF/s);
  await page.keyboard.press("Escape");
  await page.click('.stats [data-act=choose][data-id="0"]');
  await page.click('[data-act=range][data-id="100"]');
  assert.match(await page.innerText(".empty"), /近 100/);
  await page.click(".empty + button");
  assert.ok(await page.isVisible("canvas"));
  await page.click("[data-act=next]");
  await page.click('.stats [data-id="1"]');
  assert.match(await page.innerText(".empty"), /89 个完整窗口.*DNF/);
  await page.click('.stats [data-id="0"]');
  assert.match(await page.innerText(".empty"), /均为 DNF/);
  await page.click("[data-act=next]");
  await page.click('.stats [data-id="2"]');
  assert.match(await page.innerText(".empty"), /还需 99 次/);
  await page.click(".empty + button");
  assert.ok(await page.isVisible("canvas"));
  await page.click("[data-id=recent]");
  assert.match(await page.innerText("#panel"), /最近练习日/);
  await page.click("[data-act=day]");
  assert.match(await page.innerText("dialog"), /#1 .*10\.000/);
});

test("constant solves and one-bin histograms have bounded tick counts", async (t) => {
  const page = await openPage(t);
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype,
      draw = proto.fillText;
    window.labels = [];
    proto.fillText = function (...args) {
      if (this.textAlign === "right") window.labels.push(args[0]);
      return draw.apply(this, args);
    };
  });
  for (const ms of [0, 100, 499, 500, 10000]) {
    await loadFixture(
      page,
      { session1: Array.from({ length: 3 }, () => [[0, ms], "", "", 1704067200]) },
      `${ms}.txt`,
    );
    const ticks = () =>
      page.evaluate(() => {
        window.labels = [];
        document.querySelector("nav .selected").click();
        return window.labels;
      });
    const labels = await ticks();
    assert.ok(labels.length >= 4 && labels.length <= 7, JSON.stringify(labels));
    await page.click("[data-id=group]");
    assert.deepEqual(await ticks(), ["0", "1", "2", "3"]);
    await page.locator("canvas").hover();
    assert.match(await page.innerText("#tip"), /3 \/ 3/);
  }
});

test("distribution includes +2 at the upper boundary and labels empty bins", async (t) => {
  const page = await openPage(t);
  await loadFixture(
    page,
    {
      session1: [
        [[0, 10000], "", "", 1704067200],
        [[2000, 9000], "", "", 1704067201],
      ],
    },
    "penalty.txt",
  );
  await page.click("[data-id=group]");
  await page.focus("canvas");
  await page.keyboard.press("ArrowLeft");
  assert.match(await page.innerText("#tip"), /10\.5 ≤ t < 11 s.*0 \/ 2/s);
  await page.keyboard.press("ArrowRight");
  assert.match(await page.innerText("#tip"), /11 ≤ t < 11\.5 s.*1 \/ 2/s);
});

test("touch pins an exact solve, keys retain focus, and leaving the chart clears it", async (t) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 375, height: 800 },
  });
  t.after(() => context.close());
  const page = await openPage(t, null, null, { context });
  const canvas = page.locator("canvas");
  await page.focus(".stats [data-act=choose]");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "单次");
  for (let i = 0; i < 16 && !(await canvas.evaluate((c) => c === document.activeElement)); i++)
    await page.keyboard.press("Tab");
  assert.ok(await canvas.evaluate((c) => c === document.activeElement));
  await page.keyboard.press("Shift+Tab");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.act), "range");
  await canvas.tap();
  const jump = page.locator("#cursor input");
  await jump.fill("410");
  await page.setViewportSize({ width: 375, height: 500 });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.ok(await jump.evaluate((el) => el === document.activeElement && el.value === "410"));
  await jump.press("Enter");
  assert.match(await page.innerText("#reading"), /#410.*单次/);
  await page.tap("#cursor [aria-label=下一次]");
  assert.equal(await jump.inputValue(), "411");
  await page.tap("#cursor [aria-label=上一次]");
  assert.equal(await jump.inputValue(), "410");
  await page.setViewportSize({ width: 375, height: 800 });
  await page.tap("h1");
  await page.keyboard.press("Escape");
  assert.ok(await jump.isHidden());
  await canvas.press("Home");
  assert.equal(await jump.inputValue(), "1");
  await canvas.press("End");
  assert.equal(await jump.inputValue(), "500");
  await canvas.press("Escape");
  assert.ok(await page.isHidden("#tip"));
  await canvas.tap();
  await page.click('[data-act=range][data-id="100"]');
  assert.ok(await page.isHidden("#cursor"));
  assert.equal(await page.evaluate(() => document.activeElement.dataset.act), "range");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
});

test("navigation edges and selected tab follow overflow without scrolling the page", async (t) => {
  const page = await openPage(t);
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 740 });
    for (let i = 0; i < 2; i++) {
      await page.click("[data-act=lang]");
      for (const id of ["notes", "trend"]) {
        const result = await page.evaluate((id) => {
          const nav = document.querySelector("nav"),
            tab = nav.querySelector(`[data-id="${id}"]`),
            y = scrollY;
          tab.click();
          const box = nav.getBoundingClientRect(),
            rect = tab.getBoundingClientRect();
          return [
            rect.left >= box.left - 1,
            rect.right <= box.right + 1,
            y === scrollY,
            document.documentElement.scrollWidth === innerWidth,
            nav.style.getPropertyValue(id === "trend" ? "--start" : "--end") === "black",
          ];
        }, id);
        assert.ok(result.every(Boolean), JSON.stringify({ width, id, result }));
      }
    }
  }
});

test("precise numeric editors validate, sync presets and add a range above the list", async (t) => {
  const p = await openPage(t);
  await p.click(".stats .add");
  await p.click("#scaleValue");
  for (const n of [2, 0, 201, 12, 3.5]) {
    await p.fill("#scaleExact", String(n));
    assert.ok(await p.isDisabled("#statForm [type=submit]"));
  }
  await p.click('[data-preset="5"]');
  assert.equal(await p.inputValue("#scaleExact"), "5");
  assert.ok(await p.isEnabled("#statForm [type=submit]"));
  await p.keyboard.press("Escape");
  await p.click("[data-id=group]");
  await p.click(".stats .add");
  await p.click("#intervalValue");
  await p.fill("#intervalExact", "0.7");
  assert.equal(await p.inputValue("#interval"), "0.7");
  assert.match(await p.innerText("#preview"), /700 ms/);
  await p.keyboard.press("Escape");
  await p.click("[data-id=recent]");
  await p.click(".add");
  await p.click("#countValue");
  await p.fill("#countExact", "365");
  assert.equal(await p.inputValue("#count"), "365");
  await confirmStat(p);
  assert.equal(await p.locator(".stats").count(), 0);
  assert.deepEqual((await p.locator(".range h3").allTextContents()).slice(0, 2), [
    "最近 365 次",
    "最近 200 次",
  ]);
  await p.click("[data-act=next]");
  assert.match(await p.innerText(".range small"), /本组仅 100/);
  assert.equal(await p.locator(".range").count(), 5);
});

test("undo restores all sessions without a source and is invalidated by an import", async (t) => {
  const p = await openPage(t);
  const snapshot = () =>
    p.evaluate(async () => JSON.stringify((await import("./js/scripts.js")).report.groups));
  const before = await snapshot();
  await p.reload();
  await p.waitForSelector("canvas");
  const remove = async () => {
    await p.locator(".stats .stat").nth(1).hover();
    await p.locator(".stats .remove").nth(1).click();
    await p.waitForSelector("main[aria-busy=false] .undo");
  };
  await remove();
  assert.equal(await p.evaluate(() => document.activeElement.textContent), "ao100");
  await p.click("[data-act=undo]");
  await p.waitForSelector("main[aria-busy=false] canvas");
  assert.equal(await snapshot(), before);
  await p.reload();
  await p.waitForSelector("canvas");
  assert.equal(await snapshot(), before);
  await remove();
  await analyze(p, "replacement.txt");
  assert.ok(await p.isHidden(".undo"));
});

test("cancel interrupts a single large session without publishing or changing the revision", async (t) => {
  const p = await openPage(t);
  await analyze(p, "prior.txt");
  const snapshot = () => p.evaluate(async () => (await import("./js/db.js")).loadReport());
  const before = await snapshot();
  const elapsed = await p.evaluate(async () => {
    const files = new DataTransfer();
    const record = '[[0,12000],"U","",1704067200]';
    files.items.add(
      new File(['{"session1":[', `${record},`.repeat(249999), record, "]}"], "slow.txt"),
    );
    document.querySelector("#file2").files = files.files;
    const toast = document.querySelector("#toast");
    let clicked;
    const observer = new MutationObserver(() => {
      if (toast.hidden || !toast.textContent.includes("分析第 1 / 1 组")) return;
      observer.disconnect();
      clicked = performance.now();
      toast.querySelector("button").click();
    });
    observer.observe(toast, { subtree: true, childList: true });
    await window.run();
    observer.disconnect();
    if (clicked == null || document.querySelector("main").ariaBusy !== "false" || !toast.hidden)
      throw Error("Cancel unavailable");
    return performance.now() - clicked;
  });
  t.diagnostic(`Cancel to idle: ${elapsed.toFixed(1)} ms`);
  assert.ok(elapsed < 100);
  assert.equal(await p.innerText("#file2-label"), "prior.txt");
  assert.deepEqual(await snapshot(), before);
  await analyze(p, "retry.txt");
  assert.equal(await p.innerText("#file2-label"), "retry.txt");
  await p.reload();
  await p.waitForSelector("canvas");
  assert.equal(await p.innerText("#file2-label"), "retry.txt");
});

test("closing a slow analysis dialog terminates its worker before publishing", async (t) => {
  const p = await openPage(t);
  const [worker] = p.workers();
  await worker.evaluate(() => {
    File.prototype.arrayBuffer = () => new Promise(() => {});
  });
  await p.click(".stats .add");
  await p.click("#statForm [type=submit]");
  await p.waitForSelector("dialog #toast button");
  assert.match(await p.innerText("#toast"), /读取文件/);
  const closed = worker.waitForEvent("close", { timeout: 3000 });
  await p.keyboard.press("Escape");
  await closed;
  await p.waitForSelector("main[aria-busy=false]");
  assert.equal(await p.locator(".stat").count(), 4);
  await p.reload();
  await p.waitForSelector("canvas");
  assert.equal(await p.locator(".stat").count(), 4);
});

test("undo in another tab cannot overwrite a newer saved report", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  const a = await openPage(t, null, null, { context });
  await a.locator(".stat").first().hover();
  await a.locator(".remove").first().click();
  await a.waitForSelector(".undo");
  const b = await openPage(t, null, null, { context });
  await analyze(b, "newer.txt");
  await a.click("[data-act=undo]");
  await a.waitForSelector("#saveStatus button");
  assert.equal(await a.locator(".stat").count(), 4);
  await a.reload();
  await a.waitForSelector(".metrics");
  assert.equal(await a.innerText("#file2-label"), "newer.txt");
  assert.equal(await a.locator(".stat").count(), 3);
  assert.match(await a.innerText(".empty"), /还需 11/);
});

test("adjacent practice and PB windows match a fixed five-solve finish", async (t) => {
  const p = await openPage(t);
  const rows = fixture().session1;
  const finish = [13417, 11358, 16152, 12007, 12734];
  for (const [i, row] of rows.entries()) {
    row[0][1] = i < 300 ? 16000 : i < 495 ? 14000 : finish[i - 495];
    row[1] = `R ${i}`;
  }
  await loadFixture(p, { session1: rows }, "finish.txt");
  await p.setViewportSize({ width: 320, height: 780 });
  await p.click("[data-id=recent]");
  await p.click("[data-act=adjacent]");
  const text = await p.innerText(".adjacent");
  for (const label of [
    "#101–300",
    "#301–500",
    "16.000",
    "13.978",
    "−2.022",
    "14.000",
    "0 / 200",
    "199 / 200",
    "+99.5",
  ])
    assert.ok(text.includes(label), text);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.equal(await p.locator(".range").count(), 4);
  await p.click("[data-id=pb]");
  await p.click('.stats [data-act=choose][data-id="1"]');
  await p.click('details[data-pb="500"] summary');
  await p.click('details[data-pb="500"] [data-act=window]');
  assert.match(
    await p.innerText("dialog"),
    /12\.719.*0\.422.*13\.417.*11\.358.*去掉最快.*16\.152.*去掉最慢.*12\.007.*12\.734/s,
  );
  await p.click("[data-act=moves]");
  await p.waitForFunction(
    (s) => document.querySelector(".solve code")?.textContent === s,
    rows[495][1],
  );
  assert.deepEqual(
    await p.locator(".solve code").allTextContents(),
    rows.slice(-5).map((r) => r[1]),
  );
  await p.click("[data-act=locate]");
  assert.match(await p.innerText("#tip"), /#500.*12\.734/s);
  assert.equal(await p.locator(".stat").count(), 4);
});

test("success windows survive removal of singles, DNF policy changes and reload", async (t) => {
  const p = await openPage(t);
  const rows = Array.from({ length: 52 }, (_, i) => [
    [i === 50 ? 2000 : i === 51 ? 0 : -1, 10000],
    "U",
    "",
    1704067200 + i,
  ]);
  await loadFixture(p, { session1: rows }, "success.txt");
  await p.locator(".stat").first().hover();
  await p.locator(".remove").first().click();
  await p.waitForSelector(".undo");
  await p.click(".stats .add");
  await p.click("[data-type=sr]");
  assert.equal(await p.inputValue("#scale"), "50");
  await confirmStat(p);
  assert.match(await p.innerText(".caption"), /4.0%/);
  const check = async () => {
    await p.locator("canvas").press("Home");
    assert.match(await p.innerText("#tip"), /窗口未满/);
    await p.fill("#cursor input", "50");
    await p.press("#cursor input", "Enter");
    assert.match(await p.innerText("#tip"), /0 \/ 50.*0.0%.*中位数 —/s);
    await p.locator("canvas").press("End");
    assert.match(await p.innerText("#tip"), /2 \/ 50.*4.0%.*11\.000/s);
  };
  await check();
  await p.click(".states [data-act=info]");
  await p.check("#flag");
  await p.click("#recalculate");
  await p.waitForSelector("main[aria-busy=false] .accent");
  await check();
  await p.reload();
  await p.click('.stats [data-act=choose][data-id="3"]');
  await check();
});

test("PB window after reload checks the original file and locates a temporary single trend", async (t) => {
  const p = await openPage(t);
  const file = {
    session1: [5000, 5000, 8000, 9000, 10000].map((v, i) => [
      [i === 1 ? 2000 : 0, v],
      `U${i}`,
      "",
      1704067200 + i,
    ]),
  };
  await loadFixture(p, file, "local.txt");
  await p.locator(".stat").first().hover();
  await p.locator(".remove").first().click();
  await p.waitForSelector(".undo");
  await p.reload();
  await p.click("[data-id=pb]");
  await p.click('.stats [data-act=choose][data-id="1"]');
  await p.click('details[data-pb="5"] summary');
  await p.click("[data-act=window]");
  assert.match(await p.innerText("dialog"), /首次 PB.*7\.000 \+2/s);
  const pick = async (data) => {
    const event = p.waitForEvent("filechooser");
    await p.click("[data-act=moves]");
    await (await event).setFiles({
      name: "local.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  };
  await pick({ ...file, changed: true });
  await p.waitForSelector("#modalError");
  assert.equal(await p.locator(".solve code").count(), 0);
  await pick(file);
  await p.waitForSelector(".solve code");
  assert.deepEqual(await p.locator(".solve code").allTextContents(), [
    "U0",
    "U1",
    "U2",
    "U3",
    "U4",
  ]);
  await p.click("[data-act=locate]");
  assert.match(await p.innerText("#tip"), /#5 .*10\.000/s);
  assert.equal(await p.locator(".stat").count(), 3);
});

test("session-only tags match rank and name across imports, including changed internal IDs", async (t) => {
  const p = await openPage(t);
  const data = (id, rank, name) => {
    const rows = Array.from({ length: 55 }, (_, i) => [[0, 20000 - i], "R", "", 1704067200 + i]);
    return {
      properties: {
        sessionData: JSON.stringify({ 1: { rank: 2, name: "Other" }, [id]: { rank, name } }),
      },
      session1: rows,
      [`session${id}`]: rows,
    };
  };
  await loadFixture(p, data(3, 9, "Blind"), "a.txt");
  await p.click("[data-act=next]");
  await p.click(".add");
  await p.click("[data-type=sr]");
  await p.check("#onlyGroup");
  await confirmStat(p);
  assert.equal(await p.innerText(".scoped .selected"), "成功率 · 近 50");
  await p.click(".scoped .selected");
  assert.ok(await p.isDisabled("#onlyGroup"));
  assert.ok(await p.isChecked("#onlyGroup"));
  assert.equal(await p.inputValue("#scale"), "50");
  await p.click('[data-preset="12"]');
  assert.ok(await p.isDisabled("#statForm [type=submit]"));
  await p.click('[data-preset="5"]');
  await confirmStat(p);
  assert.equal(await p.innerText(".scoped .selected"), "成功率 · 近 5");
  await p.click("[data-act=prev]");
  assert.equal(await p.locator(".scoped").count(), 0);
  await p.click(".add");
  await p.click("[data-type=sr]");
  await p.click('[data-preset="5"]');
  assert.ok(await p.isDisabled("#statForm [type=submit]"));
  await p.check("#onlyGroup");
  await confirmStat(p);
  await p.click(".scoped .selected");
  await p.click(".deleteStat");
  await p.waitForSelector(".undo");
  assert.equal(await p.locator(".scoped").count(), 0);
  await p.click("[data-act=next]");
  assert.equal(await p.locator(".scoped").count(), 1);
  await p.click("[data-act=undo]");
  await p.waitForSelector("main[aria-busy=false]");
  await p.reload();
  await p.waitForSelector(".scoped");
  await loadFixture(p, data(7, 9, "Blind"), "b.txt");
  await p.click("[data-act=next]");
  assert.equal(await p.innerText(".scoped [data-act=choose]"), "成功率 · 近 5");
  await loadFixture(p, data(7, 9, "Renamed"), "c.txt");
  assert.ok(await p.isVisible(".scoped"));
  await p.click("[data-act=next]");
  assert.equal(await p.locator(".scoped").count(), 0);
  await loadFixture(p, data(7, 9, "Blind"), "d.txt");
  await p.click("[data-act=next]");
  assert.equal(await p.locator(".scoped").count(), 0);
});

test("editing a shared tag preserves its position, scope, and original data on cancel", async (t) => {
  const p = await openPage(t);
  const tags = p.locator(".stats [data-act=choose]");
  await tags.nth(1).click();
  await tags.nth(1).click();
  assert.equal(await p.inputValue("#scale"), "12");
  assert.ok(await p.isDisabled("#onlyGroup"));
  assert.ok(!(await p.isChecked("#onlyGroup")));
  await p.click("[data-type=mo]");
  await p.keyboard.press("Escape");
  assert.equal(await tags.nth(1).innerText(), "ao12");
  await tags.nth(1).click();
  await p.click("[data-type=mo]");
  await confirmStat(p);
  assert.deepEqual(await tags.allTextContents(), ["单次", "mo12", "ao100", "成功率 · 近 12"]);
  await p.click("[data-act=next]");
  assert.equal(await tags.nth(1).innerText(), "mo12");
  await p.click(".stats .selected");
  await p.click(".deleteStat");
  await p.waitForSelector(".undo");
  await p.click("[data-act=prev]");
  assert.equal(await tags.count(), 3);
  await p.click("[data-act=undo]");
  await p.waitForSelector("main[aria-busy=false]");
  assert.equal(await tags.nth(1).innerText(), "mo12");
});

test("scoped Wasm statistics edit in place and survive full reanalysis only in their session", async (t) => {
  const p = await openPage(t);
  await p.click("[data-act=next]");
  for (const kind of ["trend", "group", "pb", "recent"]) {
    await p.click(`nav [data-id=${kind}]`);
    await p.click(".add");
    await p.check("#onlyGroup");
    if (kind === "group") await p.check("#auto");
    else if (kind === "recent") await p.click("[data-type=percent]");
    else {
      await p.click("[data-type=mo]");
      await p.click('[data-preset="12"]');
    }
    await confirmStat(p);
    await p.click(kind === "recent" ? ".scoped [data-act=edit]" : ".scoped .selected");
    assert.ok(await p.isChecked("#onlyGroup"));
    assert.ok(await p.isDisabled("#onlyGroup"));
    if (kind === "group") {
      assert.ok(await p.isChecked("#auto"));
      await p.uncheck("#auto");
      await p.click('#intervalRow [data-preset="1"]');
    } else if (kind === "recent") {
      assert.equal(await p.inputValue("#percent"), "5");
      await p.click("[data-type=date]");
      await p.fill("#start", "2025-01-01");
      await p.check("#latest");
    } else {
      assert.equal(await p.inputValue("#scale"), "12");
      await p.click('[data-preset="5"]');
    }
    await confirmStat(p);
    assert.equal(await p.locator(".scoped").count(), 1);
  }
  await p.click(".states [data-act=info]");
  await p.click("#recalculate");
  await p.waitForSelector("main[aria-busy=false]");
  await p.reload();
  await p.waitForSelector("canvas");
  for (const kind of ["trend", "group", "pb", "recent"]) {
    await p.click(`nav [data-id=${kind}]`);
    assert.equal(await p.locator(".scoped").count(), 0);
    await p.click("[data-act=next]");
    assert.equal(await p.locator(".scoped").count(), 1);
    if (kind === "recent") {
      await p.click(".scoped [data-act=edit]");
      assert.equal(await p.inputValue("#start"), "2025-01-01");
      assert.ok(await p.isChecked("#latest"));
      await p.keyboard.press("Escape");
    }
    await p.click("[data-act=prev]");
  }
});

test("diagnostics translate source positions while valid solves retain export order", async (t) => {
  const p = await openPage(t);
  await loadFixture(
    p,
    { session8: [[[0, 12000], "", "", 1735776000], null, [[0, 18000], "", "", 1735689600], null] },
    "rows.txt",
  );
  await p.click("details.warning summary");
  assert.match(await p.innerText("details.warning"), /session8 跳过 2 条记录，首条为源文件第 2 条/);
  assert.match(await p.innerText("p.warning:not(#error-message)"), /按导出顺序/);
  await p.locator("canvas").press("End");
  assert.match(await p.innerText("#tip"), /#2.*18\.000/s);
  await p.click("[data-act=lang]");
  for (let i = 0; i < 2; i++) {
    await p.click("details.warning summary");
    assert.match(
      await p.innerText("details.warning"),
      /session8 skipped 2 record.*source record #2/,
    );
    if (!i) await p.reload();
  }
});

test("restoring Shanghai results in UTC updates local days and recent dates offline", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  let cdp;
  const p = await openPage(
    t,
    null,
    async (page) => {
      cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Shanghai" });
    },
    { context },
  );
  await p.waitForSelector("canvas");
  const stamps = ["2025-12-31T15:00Z", "2025-12-31T17:00Z", "2025-12-31T17:00Z"];
  await loadFixture(
    p,
    { session1: stamps.map((v, i) => [[0, 12000 + i], "", "", Date.parse(v) / 1000]) },
    "zone.txt",
  );
  assert.equal(await p.locator("p.warning:not(#error-message)").count(), 0);
  assert.match(await p.innerText(".dates"), /练习 2 \/ 2/);
  await p.click("[data-id=recent]");
  assert.match(await p.locator(".range").nth(2).innerText(), /2 条记录/);

  await cdp.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await p.route("**/*.wasm", (r) => r.abort());
  await p.reload();
  await p.waitForSelector("canvas");
  assert.match(await p.innerText(".dates"), /练习 1 \/ 1/);
  await p.locator("canvas").press("End");
  assert.match(await p.innerText("#tip"), /2025\.12\.31/);
  await p.click("[data-id=recent]");
  assert.match(await p.locator(".range").nth(2).innerText(), /0 条记录/);
  assert.match(await p.locator(".range").nth(3).innerText(), /3 条记录/);
});

test("a missing earlier rank cannot displace a scoped tab or exact search result", async (t) => {
  const p = await openPage(t);
  const data = fixture();
  await p.click(".add");
  await p.click("[data-type=sr]");
  await p.check("#onlyGroup");
  await confirmStat(p);
  const metadata = JSON.parse(data.properties.sessionData);
  delete metadata[1].rank;
  metadata[1].name = "Other";
  metadata[2].rank = 1;
  data.properties.sessionData = JSON.stringify(metadata);
  await loadFixture(p, data, "rank-gap.txt");
  await p.click(".groupName");
  await p.fill("#search", "#01");
  await p.press("#search", "Enter");
  assert.equal(await p.innerText("h1"), "Practice");
  assert.match(await p.innerText(".scoped"), /成功率 · 近 50/);
  await p.click("[data-act=next]");
  assert.equal(await p.innerText("h1"), "Other");
  assert.equal(await p.locator(".scoped").count(), 0);
});

test("trend guides use full-session metrics through zoom and omit success rates", async (t) => {
  const p = await openPage(t);
  await p.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const original = proto.fillText;
    window.guide = [];
    proto.fillText = function (text, x, y, ...rest) {
      if (this.textAlign === "left") window.guide.push(text);
      return original.call(this, text, x, y, ...rest);
    };
  });
  const data = fixture();
  data.session1[0][0][1] = 65000;
  await loadFixture(p, data, "guide.txt");
  const guide = () => p.evaluate(() => window.guide.splice(0).slice(-2));
  assert.deepEqual(await guide(), ["全组去尾平均", "14.751"]);
  await p.click('[data-act=range][data-id="100"]');
  assert.deepEqual(await guide(), ["全组去尾平均", "14.751"]);
  await p.click('.stats [data-id="0"]');
  assert.deepEqual(await guide(), ["全组平均用时", "14.851"]);
  await p.evaluate(() => {
    window.guide = [];
  });
  await p.click('.stats [data-id="3"]');
  assert.deepEqual(await guide(), []);
  await p.click(".stats .add");
  await p.click("[data-type=mo]");
  await p.click('[data-preset="12"]');
  await confirmStat(p);
  assert.deepEqual(await guide(), ["全组平均用时", "14.851"]);
});

test("one bar has three independent percentile targets, including after reload", async (t) => {
  const p = await openPage(t);
  const rows = [10000, 10050, 10300, 10400].map((ms) => [[0, ms], "", "", 1704067200]);
  rows.push([[-1, 15000], "", "", 1704067201]);
  await loadFixture(p, { session1: rows }, "one-bin.txt");
  await p.reload();
  await p.click("[data-id=group]");
  const canvas = p.locator("canvas");
  for (const [percent, time] of [
    [25, "10.025"],
    [50, "10.175"],
    [75, "10.350"],
  ]) {
    const width = await canvas.evaluate((c) => c.clientWidth);
    const x = 42 + (width - 42 - 17) * (0.06 + (0.88 * percent) / 100);
    await canvas.hover({ position: { x, y: 70 } });
    const tip = await p.innerText("#tip");
    assert.ok(
      tip.includes(`第 ${percent} 百分位`) && tip.includes(time) && tip.includes("4 次有效单次"),
      tip,
    );
  }
  await canvas.focus();
  for (const [i, time] of ["10.025", "10.175", "10.350"].entries()) {
    await p.keyboard.press("Tab");
    const button = p.locator("#quartiles button").nth(i);
    assert.ok(await button.evaluate((el) => el === document.activeElement));
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    assert.equal(await button.textContent(), `P${25 * (i + 1)} ${time}`);
    assert.ok((await p.innerText("#tip")).includes(time));
    assert.ok((await p.innerText("#reading")).includes(time));
    assert.equal(await p.getAttribute("#cursor", "data-mark"), String(25 * (i + 1)));
  }
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("#quartiles [aria-pressed=true]").count(), 0);
  await canvas.press("Home");
  assert.match(await p.innerText("#tip"), /4 \/ 4/);
  await canvas.press("Escape");
  assert.ok(await p.isHidden("#tip"));
});

test("touch pins exact quartiles even when a long tail packs all cuts into one pixel", async (t) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 375, height: 790 },
  });
  t.after(() => context.close());
  const p = await openPage(t, null, null, { context });
  const rows = [10000, 10010, 10020, 10030, 10040, 10050, 10060, 510000].map((ms) => [
    [0, ms],
    "",
    "",
    1,
  ]);
  await loadFixture(p, { session1: rows }, "long-tail.txt");
  await p.click("[data-id=group]");
  await p.locator("canvas").tap({ position: { x: 42, y: 56 } });
  const tip = await p.innerText("#tip");
  for (const value of ["10.015", "10.035", "10.055"]) assert.ok(tip.includes(value), tip);
  assert.ok(await p.isVisible("#cursor"));
});

test("Recent compares in place, drags, edits and restores its order without the source", async (t) => {
  const p = await openPage(t);
  await p.setViewportSize({ width: 1100, height: 1500 });
  await p.click("[data-id=recent]");
  const titles = () => p.locator(".range h3").allTextContents();
  const initial = await titles();
  const rows = p.locator(".range");
  const actions = rows.nth(1).locator(".rangeActions");
  assert.equal(await actions.evaluate((el) => getComputedStyle(el).opacity), "0");
  await rows.nth(1).hover();
  assert.equal(await actions.evaluate((el) => getComputedStyle(el).opacity), "1");
  await actions.locator("[data-act=adjacent]").click();
  assert.match(await rows.nth(1).innerText(), /#451–500/);
  await rows.first().locator("[data-act=adjacent]").click();
  assert.equal(await p.locator(".adjacent:visible").count(), 2);
  assert.deepEqual(await titles(), initial);
  await rows.first().locator("[data-act=adjacent]").click();
  await rows.nth(1).locator("[data-act=adjacent]").click();
  await rows.nth(1).locator(".grip").dragTo(rows.nth(3).locator(".grip"));
  await p.waitForSelector("main[aria-busy=false]");
  const expected = [initial[0], initial[2], initial[3], initial[1]];
  assert.deepEqual(await titles(), expected);
  await rows.last().locator("[data-act=edit]").click();
  assert.equal(await p.inputValue("#percent"), "10");
  await p.click('#percentRow [data-preset="20"]');
  await confirmStat(p);
  expected[3] = "最近 20%";
  assert.deepEqual(await titles(), expected);
  await p.route("**/*.wasm", (r) => r.abort());
  await p.reload();
  await p.click("[data-id=recent]");
  assert.deepEqual(await titles(), expected);
  await rows.last().locator(".grip").press("ArrowUp");
  await p.waitForSelector("main[aria-busy=false]");
  assert.deepEqual(await titles(), [initial[0], initial[2], expected[3], initial[3]]);
  await p.click("[data-act=next]");
  assert.deepEqual(await titles(), [initial[0], initial[2], expected[3], initial[3]]);
});

test("Recent touch controls reorder a local item without changing other sessions", async (t) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 375, height: 900 },
  });
  t.after(() => context.close());
  const p = await openPage(t, null, null, { context });
  await p.tap("[data-id=recent]");
  await p.tap(".add");
  await p.check("#onlyGroup");
  await p.tap("[data-type=percent]");
  await confirmStat(p);
  const handle = p.locator(".scoped .grip");
  await handle.scrollIntoViewIfNeeded();
  assert.equal(await handle.evaluate((el) => getComputedStyle(el).opacity), "1");
  const cdp = await context.newCDPSession(p);
  const box = await handle.boundingBox();
  const next = await p.locator(".grip").nth(1).boundingBox();
  for (const [type, y] of [
    ["touchStart", box.y + 15],
    ["touchMove", next.y + 15],
    ["touchEnd", 0],
  ]) {
    await cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: y ? [{ x: box.x + 15, y }] : [],
    });
  }
  await p.waitForFunction(() =>
    document.querySelectorAll(".range")[1]?.classList.contains("scoped"),
  );
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 375);
  await p.click("[data-act=next]");
  assert.equal(await p.locator(".scoped").count(), 0);
  assert.equal(await p.innerText(".range h3"), "最近 200 次");
});

test("comment pagination, text and scramble search keep the original solve numbers", async (t) => {
  const p = await openPage(t);
  const rows = Array.from({ length: 31 }, (_, i) => [
    [i === 0 ? -1 : 0, 12000 + i],
    i === 15 ? "R U F" : "U",
    i === 0 ? "First <note>" : `session ${i + 1}`,
    1704067200 + i,
  ]);
  await loadFixture(
    p,
    { session1: rows, session2: [[[0, 10000], "U", "", 1704067200]] },
    "comments.txt",
  );
  await p.click("nav [data-id=notes]");
  const numbers = () => p.locator("#notes summary small").allTextContents();
  const prev = p.locator('.pager [data-id="-1"]'),
    next = p.locator('.pager [data-id="1"]');
  assert.equal(await p.innerText("#results"), "31 条注释");
  assert.ok(await prev.isDisabled());
  assert.equal(await prev.getAttribute("aria-label"), "上一页");
  assert.equal(await next.getAttribute("aria-label"), "下一页");
  for (const end of [31, 16, 1]) {
    const expected = Array.from({ length: Math.min(end, 15) }, (_, i) => `#${end - i}`);
    assert.deepEqual(await numbers(), expected);
    if (end === 16) {
      assert.equal(await p.innerText("#notes summary:focus small"), "#16");
      assert.equal(await p.innerText("#pageStatus"), "第 2 页，共 3 页");
    }
    if (end > 1) await next.press("Enter");
  }
  assert.ok(await next.isDisabled());
  await prev.click();
  assert.equal(await p.innerText(".pager span"), "2 / 3");
  await p.fill("#searchNotes", "r u f");
  assert.deepEqual(await numbers(), ["#16"]);
  assert.equal(await p.locator(".pager").count(), 0);
  await p.click("#notes summary");
  assert.equal(await p.innerText("#notes code"), "R U F");
  await p.fill("#searchNotes", "FIRST");
  assert.deepEqual(await numbers(), ["#1"]);
  assert.match(await p.innerText("#notes summary"), /DNF.*First <note>/s);
  await p.fill("#searchNotes", "not found");
  assert.match(await p.innerText("#notes .empty"), /没有匹配/);
  await p.fill("#searchNotes", "");
  assert.equal(await p.innerText(".pager span"), "1 / 3");
  await p.click("[data-act=lang]");
  assert.equal(await prev.getAttribute("aria-label"), "Previous page");
  assert.equal(await next.getAttribute("aria-label"), "Next page");
  await next.press("Enter");
  assert.equal(await p.innerText("#pageStatus"), "Page 2 of 3");
  await p.click("[data-act=lang]");
  await p.click("[data-act=next]");
  assert.match(await p.innerText("#panel .empty"), /没有注释/);
});

test("dropping a file validates it in the import dialog and keeps local data offline", async (t) => {
  const p = await openPage(t);
  const outbound = [];
  p.on("request", (req) => outbound.push(req.url()));
  await p.click("[data-act=import]");
  const zone = p.locator("dialog [data-drop]");
  const drop = async (name) => {
    const dataTransfer = await p.evaluateHandle((name) => {
      const transfer = new DataTransfer();
      const data = { session1: [[[0, 3600000], "SECRET-SCRAMBLE", "private note", 1704067200]] };
      transfer.items.add(new File([JSON.stringify(data)], name, { type: "text/plain" }));
      return transfer;
    }, name);
    await zone.dispatchEvent("dragover", { dataTransfer });
    assert.ok(await zone.evaluate((el) => el.classList.contains("drag")));
    await zone.dispatchEvent("drop", { dataTransfer });
    await dataTransfer.dispose();
    assert.ok(await p.isHidden("[data-drop].drag"));
  };
  await drop("bad.csv");
  await p.waitForSelector("#modalError");
  assert.match(await p.innerText("#modalError"), /\.txt/);
  assert.equal(await p.innerText("#file2-label"), "example.txt");
  await drop("private.txt");
  await p.waitForSelector("dialog", { state: "hidden" });
  await p.waitForSelector("main[aria-busy=false] canvas");
  assert.equal(await p.innerText("#file2-label"), "private.txt");
  assert.match(await p.innerText(".metrics"), /1:00:00\.000/);
  await p.click("[data-id=notes]");
  await p.click("#notes summary");
  assert.equal(await p.innerText("#notes code"), "SECRET-SCRAMBLE");
  assert.deepEqual(outbound, []);
  await p.reload();
  await p.waitForSelector("canvas");
  assert.equal(await p.innerText("#file2-label"), "private.txt");
});

test("system theme changes redraw the current chart and explicit preferences survive reload", async (t) => {
  const p = await openPage(t);
  const theme = async (mode) => {
    await p.click("[data-act=theme]");
    await p.click(`[data-act=color][data-id=${mode}]`);
  };
  await p.emulateMedia({ colorScheme: "light" });
  await theme("auto");
  await p.waitForSelector("html.light canvas");
  await p.click("[data-id=group]");
  const image = () => p.locator("canvas").evaluate((c) => c.toDataURL());
  const light = await image();
  await p.emulateMedia({ colorScheme: "dark" });
  await p.waitForSelector("html:not(.light) canvas");
  assert.ok(light !== (await image()));
  assert.equal(await p.getAttribute("nav .selected", "data-id"), "group");
  await theme("light");
  await p.click("[data-act=lang]");
  await p.reload();
  await p.waitForSelector("html.light[lang=en] canvas");
  await p.click("[data-act=theme]");
  assert.equal(await p.getAttribute("dialog .selected", "data-id"), "light");
  await p.keyboard.press("Escape");
  await theme("dark");
  await p.emulateMedia({ colorScheme: "light" });
  await p.waitForFunction(() => matchMedia("(prefers-color-scheme: light)").matches);
  assert.equal(await p.locator("html.light").count(), 0);
});

test("static subpath serves the real example, module, docs and screenshots without root URLs", async (t) => {
  const base = `${origin}csTimer-Analyzer-web/`;
  const urls = [];
  const p = await openPage(t, null, (page) => page.on("request", (r) => urls.push(r.url())), {
    real: true,
    base,
  });
  await p.waitForSelector("canvas");
  for (const suffix of ["-ZH", ""]) {
    if (!suffix) await p.click("[data-act=lang]");
    await p.click("footer [data-act=help]");
    await p.click("[data-act=readme]");
    const img = p.locator(`#document img[src$="report${suffix}.png"]`);
    await img.evaluate((el) => el.decode());
    assert.equal(await img.evaluate((el) => el.src), `${base}assets/report${suffix}.png`);
    await p.keyboard.press("Escape");
  }
  for (const file of [
    "css/style.css",
    "js/index.js",
    "pkg/cstimer_analyzer_web_bg.wasm",
    "assets/example/preview.json",
    "README-ZH.md",
    "README.md",
  ])
    assert.ok(urls.includes(base + file), file);
  assert.deepEqual(
    urls.filter((url) => url.startsWith(origin) && !url.startsWith(base)),
    [],
  );
});

test("both languages fit the five panels and statistic dialogs on phone and desktop", async (t) => {
  const p = await openPage(t);
  for (const [width, height] of [
    [320, 568],
    [768, 800],
    [1280, 760],
  ]) {
    await p.setViewportSize({ width, height });
    for (const lang of ["zh-CN", "en"]) {
      if ((await p.getAttribute("html", "lang")) !== lang) await p.click("[data-act=lang]");
      const names =
        lang === "en"
          ? ["Trends", "Distribution", "PB history", "Recent", "Comments"]
          : ["趋势", "分布", "PB 历史", "近期", "注释"];
      const tabs = p.locator("nav button");
      assert.equal(await tabs.count(), names.length);
      for (const [i, key] of ["trend", "group", "pb", "recent", "notes"].entries()) {
        const at = `${width} ${lang} ${key}`;
        const tab = p.locator(`nav [data-id=${key}]`);
        await tab.click();
        assert.ok((await tab.innerText()).startsWith(names[i]), at);
        assert.equal(await p.locator("nav .selected").count(), 1, at);
        assert.equal(await p.getAttribute("nav .selected", "data-id"), key, at);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width, at);
        const overflow = await p
          .locator("#panel canvas, #panel button, #panel input, #panel h3")
          .evaluateAll((controls) =>
            controls
              .filter((el) => {
                const r = el.getBoundingClientRect();
                return r.width && (r.left < -1 || r.right > innerWidth + 1);
              })
              .map((el) => el.outerHTML.slice(0, 100)),
          );
        assert.deepEqual(overflow, [], at);
        if (key === "notes") continue;
        const add = p.locator("#panel .add");
        await add.click();
        if (key === "recent") await p.click("[data-type=date]");
        const dialog = p.locator("dialog[open]");
        assert.ok(
          await dialog.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.left >= 0 &&
              r.top >= 0 &&
              r.right <= innerWidth + 1 &&
              r.bottom <= innerHeight + 1 &&
              el.scrollWidth <= el.clientWidth + 1 &&
              el.contains(document.activeElement)
            );
          }),
          at,
        );
        await p.keyboard.press("Escape");
        await p.waitForSelector("dialog", { state: "hidden" });
        assert.ok(await add.evaluate((el) => el === document.activeElement), at);
      }
    }
  }
});

test("Escape cancels a Recent drag without saving or collapsing open comparisons", async (t) => {
  const p = await openPage(t);
  await p.setViewportSize({ width: 1000, height: 1150 });
  await p.click("nav [data-id=recent]");
  const rows = p.locator(".range");
  const state = () =>
    p.evaluate(async () => {
      const { loadReport } = await import("./js/db.js");
      return {
        order: Array.from(document.querySelectorAll(".range h3"), (h) => h.textContent),
        revision: (await loadReport()).revision,
      };
    });
  const before = await state();
  await rows.nth(1).locator("[data-act=adjacent]").click();
  const from = await rows.first().locator(".grip").boundingBox(),
    to = await rows.nth(1).locator(".grip").boundingBox();
  await p.mouse.move(from.x + 10, from.y + 10);
  await p.mouse.down();
  await p.mouse.move(to.x + 10, to.y + 10, { steps: 5 });
  await p.waitForSelector(".range.insertAfter");
  await p.keyboard.press("Escape");
  await p.mouse.up();
  assert.equal(await p.locator(".dragging,.insertAfter,.insertBefore").count(), 0);
  assert.deepEqual(await state(), before);
  assert.equal(
    await rows.nth(1).locator("[data-act=adjacent]").getAttribute("aria-expanded"),
    "true",
  );
  assert.match(await rows.nth(1).locator(".adjacent").innerText(), /#451–500/);
});

async function downloadExport(page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#saveExport")]);
  return readFileSync(await download.path());
}

test("HTML export opens from disk offline and strips private fields before serialization", async (t) => {
  const page = await openPage(t);
  const sample = fixture();
  const meta = JSON.parse(sample.properties.sessionData);
  meta[1].name = "A</script><script>window.injected=true</script>";
  meta[2].name = "Unselected session";
  sample.properties.sessionData = JSON.stringify(meta);
  sample.session1[0][1] = "secret scramble";
  sample.session1[0][2] = "secret comment";
  await page.setInputFiles("#file2", {
    name: "private-source.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(JSON.stringify(sample)),
  });
  await page.getByText("private-source.txt").waitFor();
  await page.click("[data-act=export]");
  await page.uncheck("[name=dates]");
  const file = await downloadExport(page);
  assert.doesNotMatch(
    file.toString(),
    /Unselected session|private-source|secret |"dates":|"at":|2025-12-31|<script>window.injected/,
  );
  const errors = [];
  const offline = await openOffline(t, file, errors);
  assert.equal(await offline.innerText("h1"), meta[1].name);
  assert.equal(await offline.evaluate(() => window.injected), undefined);
  assert.equal(await offline.isVisible("[data-act=add]"), false);
  assert.equal(await offline.isVisible("#nav [data-id=notes]"), false);
  await offline.press("#canvas", "End");
  assert.match(await offline.innerText("#tip"), /#500/);
  await offline.click("[data-id=group]");
  await offline.press("#canvas", "Home");
  assert.match(await offline.innerText("#tip"), /有效/);
  await offline.click("[data-id=recent]");
  await offline.locator("[data-act=adjacent]").first().click();
  assert.match(await offline.innerText(".adjacent >> nth=0"), /P90/);
  await offline.click("[data-act=lang]");
  await offline.click("[data-id=pb]");
  await offline.click(".stats [data-id='1']");
  await offline.locator("details summary").first().click();
  await offline.locator("[data-act=window]").first().click();
  await offline.waitForSelector(".solve");
  assert.deepEqual(errors, []);
});

test("HTML selection and optional comments and scrambles are embedded without editing the report", async (t) => {
  const page = await openPage(t);
  await page.click("[data-act=export]");
  await page.uncheck("[name=session][value='0']");
  assert.ok(await page.isDisabled("#saveExport"));
  await page.click("#allGroups");
  await page.check("[name=notes]");
  await page.check("[name=moves]");
  const html = (await downloadExport(page)).toString();
  const data = JSON.parse(html.match(/id="snapshot">(.+?)<\/script>/s)[1]);
  assert.equal(data.groups.length, 6);
  const row = data.groups[0].sections.find((s) => s.kind === "notes").rows[0];
  assert.equal(row.msg, "note");
  assert.equal(row.scr, "U");
  assert.equal(row.at, data.groups[0].dates[0]);
  assert.equal(await page.locator("#nav [data-id=notes] small").innerText(), "16");
});

test("PNG export preserves pin, uses selected dimensions, and leaves the interactive canvas intact", async (t) => {
  const page = await openPage(t);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.click(".stats [data-id='0']");
  await page.press("#canvas", "End");
  const original = await page.locator("#canvas").evaluate((c) => c.toDataURL());
  await page.click("[data-act=export]");
  await page.click("#pngMode");
  assert.ok(await page.isChecked("[name=pin]"));
  assert.deepEqual(await page.locator("[name=ratio] option").allTextContents(), [
    "16:9 · 2560 × 1440",
    "4:3 · 2400 × 1800",
  ]);
  assert.deepEqual(await page.locator("[name=palette] option").allTextContents(), [
    "暗色",
    "亮色",
    "深海",
    "森林",
    "紫藤",
  ]);
  const labels = async () => page.evaluate(() => window.drawnLabels);
  await page.evaluate(() => {
    window.drawnLabels = [];
    const ctx = document.querySelector("#preview").getContext("2d");
    const draw = ctx.fillText.bind(ctx);
    ctx.fillText = (...args) => {
      window.drawnLabels.push(args[0]);
      draw(...args);
    };
  });
  await page.fill("[name=title]", "PB!");
  assert.match((await labels()).join(" "), /全组平均用时/);
  await page.evaluate(() => {
    window.drawnLabels = [];
  });
  await page.uncheck("[name=guides]");
  assert.doesNotMatch((await labels()).join(" "), /全组平均用时|20\d\d\.\d\d\.\d\d/);
  assert.match((await labels()).join(" "), /#500/);
  await page.selectOption("[name=palette]", "2");
  await page.fill("[name=signature]", "署名 · Alice");
  assert.ok((await labels()).includes("署名 · Alice"));
  await page.evaluate(() => {
    window.drawnLabels = [];
  });
  await page.uncheck("[name=brand]");
  assert.ok(await page.isDisabled("[name=signature]"));
  assert.ok(!(await labels()).includes("署名 · Alice"));
  await page.check("[name=brand]");
  assert.ok((await labels()).includes("署名 · Alice"));
  await page.selectOption("[name=ratio]", "4:3");
  assert.ok(await page.locator("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth));
  const png = await downloadExport(page);
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  assert.equal(png.readUInt32BE(16), 2400);
  assert.equal(png.readUInt32BE(20), 1800);
  assert.equal(await page.locator("#canvas").evaluate((c) => c.toDataURL()), original);
  for (const tab of ["group", "pb", "recent"]) {
    await page.click(`[data-id=${tab}]`);
    await page.click("[data-act=export]");
    await page.click("#pngMode");
    assert.equal(await page.isDisabled("#saveExport"), tab === "recent");
    if (tab !== "recent") {
      const image = await downloadExport(page);
      assert.equal(image.readUInt32BE(16), 2560);
      assert.equal(image.readUInt32BE(20), 1440);
      assert.ok(image.length > 10000);
    }
  }
});

for (const base of [origin, `${origin}csTimer-Analyzer-web/`]) {
  test(`export loads on demand, applies styles and retries missing viewer resources at ${base}`, async (t) => {
    const requests = [];
    const page = await openPage(t, null, (p) => p.on("request", (r) => requests.push(r.url())), {
      base,
      real: true,
    });
    await page.waitForSelector("#canvas");
    assert.ok(!requests.some((url) => /\/export\/|export\.css|report\.js|viewer\.js/.test(url)));
    const styles = page.waitForResponse(`${base}css/export.css`);
    await page.click("[data-act=export]");
    const css = await styles;
    assert.ok(css.ok(), `${css.url()} returned ${css.status()}`);
    await page.waitForFunction(() => {
      const list = document.querySelector(".exportSessions");
      return (
        list && getComputedStyle(list).overflowY === "auto" && list.scrollHeight > list.clientHeight
      );
    });
    assert.ok(!requests.some((url) => url.includes("viewer.js")));
    await page.route("**/assets/viewer.js*", (r) => r.abort(), { times: 1 });
    await page.click("#saveExport");
    await page.waitForSelector("#modalError:not(:empty)");
    assert.ok(await page.isEnabled("#saveExport"));
    await page.click("#allGroups");
    const html = (await downloadExport(page)).toString();
    assert.equal(JSON.parse(html.match(/id="snapshot">(.+?)<\/script>/s)[1]).groups.length, 14);
    assert.ok(
      requests.includes(
        `${base}assets/viewer.js?v=${await page.getAttribute("#main", "data-version")}`,
      ),
    );
    assert.ok(requests.every((url) => !url.startsWith(origin) || url.startsWith(base)));
  });
}

test("alias diagnostics identify the skipped key across languages and reload", async (t) => {
  const p = await openPage(t);
  const row = (ms, moves) => [[0, ms], moves, "", 1704067200];
  await loadFixture(
    p,
    {
      session01: [row(9000, "D"), row(8000, "R")],
      session2: [row(21000, "B")],
      session1: [row(12000, "U")],
    },
    "aliases.txt",
  );
  assert.match(await p.innerText(".metrics"), /12\.000/);
  await p.click("details.warning summary");
  assert.match(await p.innerText("details.warning"), /跳过 session01 的 2 条记录，保留 session1/);
  await p.click("[data-act=lang]");
  await p.reload();
  await p.click("details.warning summary");
  assert.match(
    await p.innerText("details.warning"),
    /Skipped session01 .*2 records.*Kept session1/,
  );
  await p.click("[data-act=next]");
  assert.match(await p.innerText(".metrics"), /21\.000/);
});

test("touch trend fits the first screen and scrolls only the statistics strip", async (t) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 812 },
  });
  t.after(() => context.close());
  const page = await openPage(t, null, null, { context, real: true });
  assert.match(await page.innerText("#file2-label"), /示例数据 · 导入我的成绩/);
  const canvas = await page.locator("#canvas").boundingBox();
  assert.ok(canvas.y + canvas.height <= 812, JSON.stringify(canvas));
  assert.equal(await page.locator(".stats .remove:visible").count(), 0);
  const stats = page.locator(".stats");
  await page.setViewportSize({ width: 320, height: 812 });
  await page.tap("[data-act=lang]");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  const strip = page.locator(".statStrip");
  const add = stats.locator(".add");
  const x = (await add.boundingBox()).x;
  await strip.evaluate((e) => {
    e.scrollLeft = e.scrollWidth;
  });
  assert.ok(await strip.evaluate((e) => e.scrollLeft > 0));
  assert.equal((await add.boundingBox()).x, x);
  await add.tap();
  await page.tap("[data-type=mo]");
  await page.tap('#scaleRow [data-preset="50"]');
  await page.tap("#statForm [type=submit]");
  const selected = stats.locator(".selected");
  await page.getByText("mo50", { exact: true }).and(selected).waitFor();
  const inView = () =>
    selected.evaluate((el) => {
      const r = el.getBoundingClientRect(),
        box = el.closest(".statStrip").getBoundingClientRect();
      return r.left >= box.left && r.right <= box.right + 1;
    });
  assert.ok(await inView());
  await selected.tap();
  await page.tap('#scaleRow [data-preset="100"]');
  await page.tap("#statForm [type=submit]");
  await page.getByText("mo100", { exact: true }).and(selected).waitFor();
  assert.ok(await inView());
  await selected.tap();
  await page.tap(".deleteStat");
  await page.waitForSelector(".undo");
  assert.equal(await stats.locator(".stat").count(), 4);
  await page.tap("[data-act=undo]");
  await page.getByText("mo100", { exact: true }).and(selected).waitFor();
  assert.ok(await inView());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});

async function openOffline(t, file, errors = []) {
  const offline = await browser.newPage({ offline: true });
  t.after(() => offline.close());

  offline.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  offline.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  offline.setDefaultTimeout(4000);
  const dir = mkdtempSync(path.join(tmpdir(), "cstimer-"));
  const html = path.join(dir, "report.html");
  writeFileSync(html, file);
  t.after(() => {
    unlinkSync(html);
    rmdirSync(dir);
  });
  await offline.goto(pathToFileURL(html).href);
  assert.deepEqual(errors, []);
  return offline;
}

function practice(days) {
  return {
    properties: {
      sessionData: JSON.stringify({
        1: { rank: 1, name: "Practice", date: [1672531200, 1735603200] },
      }),
    },
    session1: days.map((d, i) => [[0, 12000 + i], "", "", 1704110400 + (d - 1) * 86400]),
  };
}
async function addDay(p, day) {
  await p.click(".add");
  await p.click("[data-type=date]");
  await p.fill("#start", day);
  await p.fill("#end", day);
  await confirmStat(p);
}
test("solve numbers match in window and nearest day after removal, reload and offline export", async (t) => {
  const p = await openPage(t);
  const data = practice(Array(13).fill(1));
  for (const i of [0, 2]) data.session1[i][0][0] = -1;
  await loadFixture(p, data, "numbers.txt");
  async function details(page) {
    const lines = (await page.innerText("dialog .num")).split("\n");
    assert.deepEqual(
      lines.filter((l) => l.includes("DNF")).map((l) => l.split(" ")[0]),
      ["#1", "#3"],
    );
    assert.match(lines[1], /^#2 .*12\.001$/);
    assert.match(lines[3], /^#4 .*12\.003$/);
    await page.keyboard.press("Escape");
  }
  async function windowDetails(page) {
    await page.click("[data-id=trend]");
    const tag = page.locator("[data-act=choose]").filter({ hasText: /ao12/i }).first();
    if ((await tag.getAttribute("aria-pressed")) === "false") await tag.click();
    for (const key of ["End", "ArrowLeft", "Enter"]) await page.press("#canvas", key);
    await details(page);
  }
  await windowDetails(p);
  await p.click("[data-id=recent]");
  await addDay(p, "2024-01-02");
  async function nearest(page) {
    await page.locator("[data-act=day]").first().click();
    await details(page);
  }
  await nearest(p);
  await p.click("[data-id=trend]");
  await p.locator("[data-act=choose]").first().hover();
  await p.locator("[data-act=remove]").first().click();
  await p.waitForSelector(".undo");
  await windowDetails(p);
  await p.reload();
  await windowDetails(p);
  await p.click("[data-id=recent]");
  await nearest(p);
  await p.click("[data-act=export]");
  const offline = await openOffline(t, await downloadExport(p));
  await windowDetails(offline);
  await offline.click("[data-id=recent]");
  await nearest(offline);
});

test("overlap explains percentages with edit on site only", async (t) => {
  const p = await openPage(t);
  await p.click("[data-id=recent]");
  await p.click(".add");
  await p.click("[data-type=percent]");
  await p.press("#percent", "End");
  await confirmStat(p);
  async function compare(page) {
    const row = page.locator(".range").first();
    await row.hover();
    await row.locator("[data-act=adjacent]").click();
    assert.match(await row.innerText(".adjacent"), /两段会重叠/);
    return row.locator(".adjacent [data-act=edit]");
  }
  await (await compare(p)).click();
  assert.equal(await p.inputValue("#percent"), "100");
  await p.keyboard.press("Escape");
  await p.click("[data-act=export]");
  const offline = await openOffline(t, await downloadExport(p));
  await offline.click("[data-id=recent]");
  assert.equal(await (await compare(offline)).count(), 0);
});

test("interleaved practice days show actual dates, counts and one penalty after DNF", async (t) => {
  const p = await openPage(t);
  const data = practice([1, 2, 1, 2]);
  data.session1[0][0][0] = -1;
  data.session1[1][0][0] = 2000;
  await loadFixture(p, data, "days.txt");
  assert.match(await p.innerText(".dates"), /2 \/ 2 天/);
  await p.click("[data-id=recent]");
  await p.click(".add");
  await p.click("[data-type=date]");
  assert.equal(await p.inputValue("#start"), "2024-01-01");
  assert.equal(await p.inputValue("#end"), "2024-01-02");
  await p.fill("#start", "2024-01-02");
  await confirmStat(p);
  const row = p.locator(".range").first();
  await row.hover();
  await row.locator("[data-act=adjacent]").click();
  const text = await row.innerText(".adjacent");
  for (const d of [1, 2]) assert.ok(text.includes(`2024-01-0${d} · 2 条记录`), text);
  assert.doesNotMatch(text, /#1–3|#2–4/);
  await addDay(p, "2024-01-03");
  await p.locator("[data-act=day]").first().click();
  assert.match(await p.innerText("dialog .num"), /#2 .*14\.001 \+2/);
});

test("PNG bounds use only displayed solves even with reversed and interior dates", async (t) => {
  const p = await openPage(t);
  async function preview(expected) {
    await p.click("[data-act=export]");
    await p.click("#pngMode");
    await p.evaluate(() => {
      const ctx = document.querySelector("#preview").getContext("2d");
      const draw = ctx.fillText.bind(ctx);
      ctx.fillText = (...args) => {
        if (String(args[0]).includes(" – #")) window.metaLine = args[0];
        draw(...args);
      };
    });
    await p.check("[name=date]");
    assert.ok((await p.evaluate(() => window.metaLine)).includes(expected));
    await p.uncheck("[name=date]");
    assert.doesNotMatch(await p.evaluate(() => window.metaLine), /2024/);
    await p.keyboard.press("Escape");
  }
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await loadFixture(p, practice(Array.from({ length: 13 }, (_, i) => 13 - i)), "reverse.txt");
  await preview("2024.01.01 – 2024.01.13");
  const days = Array(101).fill(10);
  days[0] = 1;
  days[50] = 4;
  days[70] = 12;
  await loadFixture(p, practice(days), "interior.txt");
  await p.click('[data-act=range][data-id="100"]');
  await preview("2024.01.04 – 2024.01.12");
  await cdp.send("Emulation.setTimezoneOverride", { timezoneId: "Pacific/Auckland" });
  await p.reload();
  await p.waitForSelector("#canvas");
  assert.ok((await p.innerText(".dates")).includes("2024.01.02 – 2024.01.13"));
  await p.click('[data-act=range][data-id="0"]');
  await preview("2024.01.02 – 2024.01.13");
});

test("rolling days show the full local span and respect offline date privacy", async (t) => {
  const context = await browser.newContext({ timezoneId: "Asia/Shanghai" });
  t.after(() => context.close());
  const p = await openPage(t, null, null, { context, real: true });
  await p.click("[data-id=recent]");
  await p.click(".add");
  await p.click("[data-type=rolling]");
  await confirmStat(p);
  const row = p.locator(".range").first();
  assert.match(await row.innerText(".rangeLabel"), /近 7 天.*\d{4}-\d\d-\d\d.*4 天.*54 条记录/s);
  await row.hover();
  await row.locator("[data-act=adjacent]").click();
  assert.match(await row.innerText(".adjacent"), /84/);
  const cells = await row.locator("tbody tr").first().locator("td").allTextContents();
  assert.deepEqual(cells.slice(0, 2), ["6", "4"]);
  await p.reload();
  await p.click("[data-id=recent]");
  assert.match(await row.innerText(".rangeLabel"), /54 条记录/);
  await row.hover();
  await row.locator("[data-act=edit]").click();
  await p.check("#rollingRow [value='30']");
  await confirmStat(p);
  assert.match(await row.innerText("h3"), /30 天/);
  await p.click("[data-act=export]");
  await p.uncheck("[name=dates]");
  const file = await downloadExport(p);
  const snapshot = JSON.parse(file.toString().match(/id="snapshot">(.+?)<\/script>/s)[1]);
  assert.ok(snapshot.config.recent.every((x) => !x.key.includes("-")));
  assert.ok(
    snapshot.groups.every((g) => g.sections.every((s) => !s.uid?.startsWith("recent:last-"))),
  );
  const offline = await openOffline(t, file);
  await offline.click("[data-id=recent]");
  assert.equal(await offline.locator(".range").count(), 2);
});

test("filtered comments locate a solve and return to the same comment without a singles tag", async (t) => {
  const p = await openPage(t);
  const data = practice(Array(38).fill(1));
  for (const [i, row] of data.session1.entries()) {
    row[0][0] = i === 0 ? -1 : i === 1 ? 0 : 2000;
    row[2] = i === 37 ? "" : i === 36 ? "skip" : "turn";
  }
  await loadFixture(p, data, "notes.txt");
  await p.locator("[data-act=choose]").first().hover();
  await p.locator("[data-act=remove]").first().click();
  await p.waitForSelector(".undo");
  async function roundTrip(page) {
    await page.click("[data-id=notes]");
    await page.fill("#searchNotes", "turn");
    const filter = page.locator("[data-act=noteFilter]");
    await filter.filter({ hasText: "DNF" }).click();
    assert.equal(await page.innerText("#notes summary small"), "#1");
    await page.fill("#searchNotes", "missing");
    assert.equal(await page.locator("#notes summary").count(), 0);
    await page.fill("#searchNotes", "turn");
    await filter.filter({ hasText: "OK" }).click();
    assert.equal(await page.innerText("#notes summary small"), "#2");
    await filter.filter({ hasText: "+2" }).click();
    assert.equal(await page.innerText("#results"), "34 条注释");
    await page.click('.pager [data-id="1"]');
    const item = page.locator("#notes details").nth(2);
    await item.locator("summary").click();
    await item.locator("[data-act=noteLocate]").click();
    assert.match(await page.innerText("#tip"), /#19\b/);
    await page.click("[data-act=backNotes]");
    assert.equal(await page.inputValue("#searchNotes"), "turn");
    assert.equal(await page.innerText("[data-act=noteFilter].selected"), "+2");
    assert.equal(await page.innerText(".pager span"), "2 / 3");
    assert.equal(await page.innerText("#notes details[open] summary small"), "#19");
    assert.ok(
      await item.locator("[data-act=noteLocate]").evaluate((el) => el === document.activeElement),
    );
  }
  await roundTrip(p);
  await p.click("[data-act=export]");
  await p.check("[name=notes]");
  await roundTrip(await openOffline(t, await downloadExport(p)));
});

test("offline viewer bundles indirect single-quoted imports and rejects missing or stale dependencies", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "viewer-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(path.join(root, "js"), path.join(dir, "js"), { recursive: true });
  cpSync(path.join(root, "index.html"), path.join(dir, "index.html"));
  mkdirSync(path.join(dir, "assets"));
  const build = (...args) =>
    execFileSync(process.execPath, [path.join(root, "tools/viewer.mjs"), ...args], {
      cwd: dir,
      stdio: "pipe",
    });
  const file = path.join(dir, "js/export/viewer.js");
  const dependency = path.join(dir, "js/probe.js");
  writeFileSync(file, `import './probe.js';\n${readFileSync(file, "utf8")}`);
  writeFileSync(path.join(dir, "js/export/probe.js"), "import '../probe.js';");
  writeFileSync(dependency, "document.body.dataset.probe='bundled';");
  build();
  build("--check");
  const p = await openPage(t);
  await p.route("**/assets/viewer.js*", (r) =>
    r.fulfill({ path: path.join(dir, "assets/viewer.js") }),
  );
  await p.click("[data-act=export]");
  const offline = await openOffline(t, await downloadExport(p));
  assert.equal(await offline.getAttribute("body", "data-probe"), "bundled");
  await offline.waitForSelector("#canvas");
  writeFileSync(dependency, "document.body.dataset.probe='changed';");
  assert.throws(() => build("--check"), /Stale offline viewer/);
  unlinkSync(dependency);
  assert.throws(() => build("--check"), /Could not resolve/);
});

test("rolling range survives a new local file, dates include year boundaries and ignored gaps", async (t) => {
  const p = await openPage(t);
  await loadFixture(p, practice([1, 4, 2]), "first.txt");
  await p.click("[data-id=recent]");
  await p.click(".add");
  await p.click("[data-type=rolling]");
  await confirmStat(p);
  const label = p.locator(".rangeLabel").first();
  assert.match(await label.innerText(), /2023-12-29 – 2024-01-04.*3 天.*3 条记录/s);
  await loadFixture(p, practice([1, 4, 2, 50, 47]), "later.txt");
  await p.click("[data-id=recent]");
  assert.match(await label.innerText(), /2024-02-13 – 2024-02-19.*2 天.*2 条记录/s);
  await p.click("[data-act=export]");
  const offline = await openOffline(t, await downloadExport(p));
  await offline.click("[data-id=recent]");
  assert.equal(await offline.innerText(".rangeLabel"), await label.innerText());
});

test("a scoped 30-day range survives deletion, undo and reload without leaking to other sessions", async (t) => {
  const p = await openPage(t);
  await p.click("nav [data-id=recent]");
  await p.click(".add");
  await p.click("[data-type=rolling]");
  await p.check("#rollingRow [value='30']");
  await p.check("#onlyGroup");
  await confirmStat(p);
  const row = p.locator(".range.scoped");
  assert.match(await row.innerText(), /近 30 天.*500 条记录/s);
  await p.click("[data-act=next]");
  assert.equal(await row.count(), 0);
  await p.click("[data-act=prev]");
  await row.hover();
  await row.locator("[data-act=edit]").click();
  assert.ok(await p.isDisabled("#onlyGroup"));
  assert.ok(await p.isChecked("#rollingRow [value='30']"));
  await p.click(".deleteStat");
  await p.waitForSelector(".undo");
  assert.equal(await row.count(), 0);
  await p.click("[data-act=undo]");
  await p.waitForSelector("main[aria-busy=false]");
  await p.reload();
  await p.click("nav [data-id=recent]");
  assert.match(await row.innerText(), /近 30 天.*500 条记录/s);
  await p.click("[data-act=next]");
  assert.equal(await row.count(), 0);
});

test("keyboard navigation returns to a DNF comment without a chart and clears filters on session change", async (t) => {
  const p = await openPage(t);
  const data = fixture();
  data.session1 = data.session6.map((row, i) => [row[0], "U", i === 1 ? "blind" : "other", row[3]]);
  data.session2[0][2] = "next";
  await loadFixture(p, data, "blind.txt");
  await p.click("nav [data-id=notes]");
  await p.fill("#searchNotes", "blind");
  await p.press("[data-act=noteFilter][data-id=DNF]", "Enter");
  await p.press("#notes summary", "Enter");
  await p.press("[data-act=noteLocate]", "Enter");
  assert.ok(await p.isVisible("[data-act=backNotes]:focus"));
  await p.press("nav [data-id=notes]", "Enter");
  assert.equal(await p.inputValue("#searchNotes"), "blind");
  assert.equal(await p.innerText("[data-act=noteFilter].selected"), "DNF");
  assert.equal(await p.innerText("#notes details[open] summary small"), "#2");
  assert.ok(await p.isVisible("[data-act=noteLocate]:focus"));
  await p.click("[data-act=next]");
  assert.equal(await p.inputValue("#searchNotes"), "");
  assert.equal(await p.innerText("[data-act=noteFilter].selected"), "有注释的记录");
  assert.match(await p.innerText("#notes summary"), /next/);
});

test("HTML export rejects a mismatched viewer version and preserves selections for retry", async (t) => {
  const p = await openPage(t);
  const downloads = [];
  p.on("download", (d) => downloads.push(d.suggestedFilename()));
  await p.route(
    "**/assets/viewer.js*",
    (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: "// csTimer viewer 0.0.0\n",
      }),
    { times: 1 },
  );
  await p.click("[data-act=export]");
  await p.check("[name=notes]");
  await p.click("#saveExport");
  await p.waitForSelector("#modalError:not(:empty)");
  assert.deepEqual(downloads, []);
  assert.ok(await p.isEnabled("#saveExport"));
  assert.ok(await p.isChecked("[name=notes]"));
  const offline = await openOffline(t, await downloadExport(p));
  await offline.click("nav [data-id=notes]");
  assert.equal(await offline.innerText("#results"), "16 条注释");
  assert.equal(downloads.length, 1);
});

test("numeric session names govern scoped tags even when their rank stays fixed", async (t) => {
  const p = await openPage(t);
  const data = practice([1, 2, 3]);
  async function load(name, file) {
    data.properties.sessionData = JSON.stringify({
      1: { rank: 2, name, date: [1704110400, 1704283200] },
    });
    await loadFixture(p, data, file);
    assert.equal(await p.innerText(".groupName h1"), String(name));
  }
  await load(7, "one.txt");
  await p.click(".add");
  await p.click("[data-type=sr]");
  await p.check("#onlyGroup");
  await confirmStat(p);
  await load(7, "same.txt");
  assert.equal(await p.locator(".scoped").count(), 1);
  await load(8, "other.txt");
  assert.equal(await p.locator(".scoped").count(), 0);
});

test("undated solves survive reload and offline export without invented practice days", async (t) => {
  const p = await openPage(t);
  const data = practice([1, 2, 3, 4]);
  data.session1[0] = [[0, 8.001 * 1000], null, "memo", null];
  data.session1[2] = [[0, 9000]];
  data.session2 = [[[0, 12000], null, "other", null], [[0, 11000]]];
  data.properties.sessionData = JSON.stringify({ 1: { rank: 1 }, 2: { rank: 2 } });
  await loadFixture(p, data, "undated.txt");
  await p.click("nav [data-id=recent]");
  await p.click(".add");
  await p.click("[data-type=rolling]");
  await confirmStat(p);
  await p.reload();
  async function check(page) {
    assert.match(await page.innerText(".dates"), /4 次复原.*2024.01.02.*2024.01.04.*2 \/ 3 天/s);
    await page.click("details.warning summary");
    assert.match(await page.innerText("details.warning"), /session1 已保留 2 条无日期记录/);
    await page.click("nav [data-id=notes]");
    assert.equal(await page.innerText("#notes summary time"), "—");
    assert.match(await page.innerText("#notes summary"), /8\.001/);
    await page.click("nav [data-id=recent]");
    assert.match(await page.locator(".rangeLabel").first().innerText(), /近 7 天.*2 天.*2 条记录/s);
    assert.match(await page.locator(".rangeLabel").nth(1).innerText(), /4 条记录/);
    await page.click("[data-act=next]");
    assert.equal(await page.innerText(".dates"), "2 次复原");
    assert.match(await page.innerText("#panel"), /本组没有带日期的记录/);
    assert.equal(await page.locator("[data-act=day]").count(), 0);
    const row = page.locator(".range").first();
    await row.hover();
    await row.locator("[data-act=adjacent]").click();
    assert.match(await row.innerText(), /无练习记录/);
    assert.doesNotMatch(await page.innerText("main"), /1970|NaN|Invalid Date/);
    await page.click("[data-act=prev]");
  }
  await check(p);
  await p.click("[data-act=export]");
  await p.check("[name=notes]");
  await p.click("#allGroups");
  await check(await openOffline(t, await downloadExport(p)));
  await p.click("[data-act=export]");
  await p.uncheck("[name=dates]");
  const file = await downloadExport(p);
  const snapshot = JSON.parse(file.toString().match(/id="snapshot">(.+?)<\/script>/s)[1]);
  assert.deepEqual(snapshot.errors, []);
  assert.ok(snapshot.groups.every((g) => !("dates" in g)));
});

test("older reports with skipped rows require reimport before looking up affected PB scrambles", async (t) => {
  const p = await openPage(t);
  await loadFixture(p, practice([1, 2, 3, 4, 5]), "old.txt");
  await p.evaluate(async () => {
    const { loadReport, saveReport } = await import("./js/db.js");
    const saved = await loadReport();
    saved.report.schema = 1;
    saved.report.errors = [{ code: "error.shape", id: 1, first: 1, count: 1 }];
    await saveReport(saved);
  });
  await p.reload();
  await p.click("nav [data-id=pb]");
  await p.click('.stats [data-act=choose][data-id="1"]');
  await p.click('details[data-pb="5"] summary');
  await p.click("[data-act=window]");
  await p.click("[data-act=moves]");
  assert.match(await p.innerText("#modalError"), /重新导入文件/);
  assert.equal(await p.locator(".solve code").count(), 0);
});
