// Run with Playwright installed: node --test tests/test_web.cjs
// Set CHROMIUM_PATH to use a local Chromium-compatible browser.
const { chromium } = require("playwright");
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const origin = "http://127.0.0.1:41921/";
let browser;

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => browser?.close());

async function openPage(t, setup, beforeLoad) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const file = path.resolve(root, new URL(url).pathname.slice(1));
    return file.startsWith(root + path.sep) ? route.fulfill({ path: file }) : route.abort();
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  if (setup) await page.addInitScript(setup);
  if (beforeLoad) await beforeLoad(page);
  await page.goto(`${origin}index.html`);
  if (!beforeLoad && !setup) await page.waitForSelector('main[aria-busy="false"] canvas');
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
  assert.ok(await page.isVisible("#error-message"));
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
      const request = put.apply(this, args);
      request.addEventListener("success", () => this.transaction.abort());
      return request;
    };
  });
  await analyze(page, "abort.txt", 2);
  assert.match(await page.innerText(".context"), /2 个分组/);
  assert.ok(await page.isVisible("#error-message"));
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
  });
  await analyze(page, "quota.txt", 3);
  assert.match(await page.innerText(".context"), /3 个分组/);
  assert.ok(await page.isVisible("#error-message"));
  await page.reload();
  await page.waitForSelector(".metrics");
  assert.equal(await page.innerText("#file2-label"), "ok.txt");
  assert.match(await page.innerText(".context"), /1 个分组/);
});

test("no text option editor remains and errors clear on success", async (t) => {
  const page = await openPage(t);
  assert.equal(await page.locator("textarea, [data-act=options]").count(), 0);
  await page.click("footer [data-act=help]");
  assert.doesNotMatch(await page.innerText("dialog"), /group\(|recent\(|dnfasok|pbs\(/);
  await page.keyboard.press("Escape");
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
  await page.route("**/example.txt", (route) => route.abort(), { times: 1 });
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
  await page.waitForLoadState("networkidle");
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

test("multi-chart example can be restored from a completed snapshot", async (t) => {
  const page = await openPage(t);
  const initial = await page.evaluate(() =>
    performance.getEntriesByType("resource").map((r) => r.name),
  );
  assert.ok(!initial.some((url) => /tally\.so|woff/.test(url)));
  assert.equal(initial.filter((url) => url.endsWith("/example.txt")).length, 1);
  assert.equal(await page.innerText("h1"), "3x3x3");
  assert.equal(await page.innerText('[data-act="choose"].selected'), "ao100");
  assert.ok(await page.isHidden("#error-message"));
  assert.match(await page.innerText(".context"), /14 个分组 · 14,841 次复原/);
  assert.deepEqual(await page.locator("[data-act=choose]").allTextContents(), [
    "单次",
    "ao12",
    "ao100",
  ]);
  await page.route("**/*.wasm", (route) => route.abort());
  await page.route("**/example.txt", (route) => route.abort());
  await page.reload();
  await page.waitForSelector("canvas");
  assert.equal(await page.innerText("#file2-label"), "example.txt");
  const click = (act, id) => page.click(`[data-act="${act}"][data-id="${id}"]`);
  const result = await page.evaluate(() => {
    const get = (s) => document.querySelector(s),
      all = (s) => [...document.querySelectorAll(s)];
    let total = 0,
      notes = 0;
    for (let i = 0; i < 14; i++) {
      if (!get(".arrows").textContent.includes(`${String(i + 1).padStart(2, "0")} / 14`))
        throw Error("Wrong session");
      if (all("nav button").length !== 5) throw Error("tabs");
      for (const tab of all("nav button")) {
        tab.click();
        const key = tab.dataset.id;
        if (key === "recent" && all(".range").length !== 4) throw Error("date ranges");
        if (key === "notes") notes += +tab.querySelector("small").textContent;
        for (const btn of all('[data-act="choose"]')) {
          const ref = btn.dataset.id;
          get(`[data-act="choose"][data-id="${ref}"]`).click();
          if (key === "recent") {
            if (get(".range h3").textContent !== btn.textContent) throw Error("wrong range");
            continue;
          }
          const c = get("#canvas");
          if (c) {
            total++;
            if (c.width < 1 || c.height < 1) throw Error("size");
            const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
            if (!pixels.some((v) => v > 0)) throw Error("blank chart");
          } else if (!get("#panel .empty, #panel details")) throw Error("missing UI");
        }
      }
      get('[data-act="next"]').click();
    }
    return { notes, total };
  });

  assert.equal(result.total, 68);
  assert.equal(result.notes, 268);
  await click("tab", "notes");
  await page.locator("#notes summary").first().click();
  assert(await page.locator("#notes details[open] code").count());
  await click("more", 1);
  await page.fill("#searchNotes", "no.such.note.9999");
  assert(await page.locator("#notes .empty").count());
  await click("tab", "trend");
  await click("range", 100);
  await click("choose", 0);
  await page.locator("canvas").hover();
  assert(await page.isVisible("#tip"));

  await page.focus("canvas");
  await page.keyboard.press("ArrowLeft");
  assert.ok(await page.isVisible("#tip"));
  await page.click('[data-act="theme"]');
  await page.click('[data-id="light"]');
  await page.click('[data-act="lang"]');
  await page.reload();
  await page.waitForSelector('html.light[lang="en"] canvas');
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

test("a delayed automatic example never replaces an imported report", async (t) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const page = await openPage(t, null, (page) =>
    page.route("**/example.txt", async (route) => {
      await gate;
      await route.fallback();
    }),
  );
  await page.waitForSelector(".empty");
  await analyze(page, "local.txt");
  release();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.innerText("#file2-label"), "local.txt");
  await page.reload();
  await page.waitForSelector("canvas");
  assert.equal(await page.innerText("#file2-label"), "local.txt");
  assert.ok(
    !(await page.evaluate(() =>
      performance.getEntriesByType("resource").some((r) => r.name.endsWith("example.txt")),
    )),
  );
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
  await page.click('[data-act="choose"][data-id="0"]');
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
  assert.match(await tip.innerText(), /10 – 10\.5 s.*1 次/s);
  await point("touch", 1);
  assert.match(await tip.innerText(), /10\.5 – 11 s.*1 次/s);
  await page.click('[data-id="pb"]');
  await point("touch", 0.5);
  assert.match(await tip.innerText(), /#2 .*10\.500/s);
  await point("touch", 1);
  assert.match(await tip.innerText(), /#3 .*10\.000/s);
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
  for (let i = 0; i < 3; i++) {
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
  await page.click(".stats .add");
  const count = page.locator("#count");
  await count.press("Home");
  assert.equal(await count.inputValue(), "1");
  await count.press("End");
  assert.equal(await count.inputValue(), "7850");
  for (const n of [50, 100, 200, 500]) {
    await page.click(`#countRow [data-preset="${n}"]`);
    assert.equal(await count.inputValue(), String(n));
    assert.equal(await page.isDisabled("#statForm [type=submit]"), n === 200);
  }
  await confirmStat(page);
  assert.equal(await page.innerText(".range small"), "500 条记录");
  await page.click(".stats .add");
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
  assert.equal(await page.innerText(".range small"), "7,850 条记录");
  await analyze(page);
  await page.click("[data-id=recent]");
  assert.equal(await page.locator(".range").count(), 6);
  await page.click(".stats .add");
  assert.equal(await count.getAttribute("max"), "1");
  assert.equal(await page.locator("#countRow button").count(), 0);
  await confirmStat(page);
  assert.equal(await page.innerText(".stats .selected"), "最近 1 次");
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
  const tags = page.locator("[data-act=choose]");
  await tags.nth(1).click();
  assert.equal(await page.innerText(".range small"), "6 条记录");
  await page.click(".stats .add");
  assert.deepEqual(await page.locator("#countRow button").allTextContents(), ["50"]);
  await page.click("[data-type=date]");
  assert.equal(await page.locator("input[type=date]").count(), 2);
  await page.fill("#start", "2024-01-02");
  await page.fill("#end", "2024-01-01");
  assert.ok(await page.isDisabled("#statForm [type=submit]"));
  await page.fill("#end", "2024-01-02");
  await confirmStat(page);
  assert.equal(await page.innerText(".range small"), "1 条记录");
  await page.click(".stats .add");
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
  assert.equal(await tags.last().innerText(), "2024-01-02 – 最新");
  await page.reload();
  await page.click("[data-id=recent]");
  await page.click("[data-act=lang]");
  assert.equal(await tags.last().innerText(), "2024-01-02 – Latest");
  for (let i = 0; i < 6; i++) {
    await tags.first().hover();
    await page.locator(".stats .remove").first().click();
    await page.waitForSelector('main[aria-busy="false"]');
  }
  await page.reload();
  await page.click("[data-id=recent]");
  assert.equal(await tags.count(), 0);
  assert.ok(await page.isVisible(".stats .add"));
});

test("older reports recover recent labels without reanalysis", async (t) => {
  const page = await openPage(t);
  await analyze(page);
  await page.evaluate(async () => {
    const { loadReport, saveReport } = await import("./js/db.js");
    const saved = await loadReport();
    delete saved.report.config.recent;
    const ranges = saved.report.groups[0].sections.filter((s) => s.kind === "recent");
    ranges[2].key = "2026-01-01 ~ 现在";
    await saveReport(saved);
  });
  await page.reload();
  await page.click("[data-id=recent]");
  assert.deepEqual(await page.locator("[data-act=choose]").allTextContents(), [
    "最近 200 次",
    "最近 10%",
    "2026-01-01 – 最新",
    "2025-01-01 – 2025-12-31",
  ]);
});
