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

async function openPage(t, setup) {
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
  await page.goto(`${origin}index.html`);
  return page;
}

async function analyze(page, name = "ok.txt", options = "summary", count = 1) {
  await page.evaluate(
    async ({ name, options, count }) => {
      const data = {};
      for (let i = 1; i <= count; i++) {
        data[`session${i}`] = [[[0, 12345], "U", "note", 1704067200]];
      }
      const files = new DataTransfer();
      files.items.add(new File([JSON.stringify(data)], name));
      document.querySelector("#file2").files = files.files;
      document.querySelector("#options").value = options;
      await window.run();
    },
    { name, options, count },
  );
}

test("only successful reports survive documents, language changes and aborted runs", async (t) => {
  const page = await openPage(t);
  assert.equal(await page.title(), "csTimer 分析师");
  assert.doesNotMatch(await page.innerText("#file2-label"), /<br/);
  await analyze(page);
  await page.click("#readme-button");
  await page.waitForSelector('#markdown-content img[src$="-ZH.png"]');
  await page.click("#locale-button");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await analyze(page, "aborted.txt", "dnfasok");
  assert.match(await page.innerText("#markdown-content"), /Analysis aborted/);
  assert.equal(await page.locator('#markdown-content a[href^="#session"]').count(), 0);
  await page.setInputFiles("#file2", {
    name: "bad.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("{"),
  });
  await page.getByText(/Invalid JSON/).waitFor();
  await page.reload();
  await page.waitForSelector("#session1");
  assert.equal(await page.innerText("#file2-label"), "ok.txt");
  assert.equal(await page.innerText("#navigator-header"), "分析报告");
  assert.equal(await page.title(), "csTimer Analyzer");
  assert.match(await page.innerText("#markdown-content"), /12\.345/);
});

test("denied preferences and a stalled database cannot block analysis", async (t) => {
  const page = await openPage(t, () => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => {
      throw new DOMException("denied", "SecurityError");
    };
    IDBFactory.prototype.open = () => new EventTarget();
  });
  await analyze(page);
  await page.waitForSelector("#session1");
  assert.ok(await page.isVisible("#error-message"));
  await page.click("#locale-button");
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
  await analyze(page, "abort.txt", "summary", 2);
  assert.ok(await page.isVisible("#session2"));
  assert.ok(await page.isVisible("#error-message"));
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("quota", "QuotaExceededError");
    };
  });
  await analyze(page, "quota.txt", "summary", 3);
  assert.ok(await page.isVisible("#session3"));
  assert.ok(await page.isVisible("#error-message"));
  await page.reload();
  await page.waitForSelector("#session1");
  assert.equal(await page.innerText("#file2-label"), "ok.txt");
  assert.equal(await page.locator("#session2").count(), 0);
});

test("options persist immediately, reset stays reset, errors clear on success", async (t) => {
  const page = await openPage(t);
  await page.fill("#options", "summary");
  await page.reload();
  assert.equal(await page.inputValue("#options"), "summary");
  await page.fill("#options", "commented");
  await page.click("#reset-options");
  await page.click("#locale-button");
  await page.waitForFunction(() => document.title === "csTimer Analyzer");
  assert.match(await page.inputValue("#options"), /The options for analysis/);
  await page.setInputFiles("#file2", {
    name: "bad.txt",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([255]),
  });
  await page.waitForSelector("#error-message");
  assert.match(await page.innerText("#error-text"), /UTF-8/);
  await page.click("#changelog-button");
  await page.waitForSelector("#markdown-content h1");
  assert.ok(await page.isHidden("#error-message"));
});

test("navigation stays linear and usable on narrow screens without external icons", async (t) => {
  const page = await openPage(t);
  await page.setViewportSize({ width: 375, height: 800 });
  assert.ok(await page.isHidden("#toc-navigator"));
  await page.evaluate(() => {
    window.added = 0;
    new MutationObserver((records) => {
      for (const record of records) window.added += record.addedNodes.length;
    }).observe(document.querySelector("#toc-list"), { childList: true });
  });
  await analyze(page, `${"a".repeat(120)}.txt`, "summary", 36);
  const links = page.locator("#toc-list a");
  assert.equal(await links.count(), 39);
  assert.equal(await page.evaluate(() => window.added), 39);
  assert.ok(await links.first().isHidden());
  await page.click("#toggle-toc");
  assert.ok(await links.first().isVisible());
  await page.click("#toggle-toc");
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await page.click("#readme-button");
  await page.waitForSelector("#markdown-content img");
});

test("download and Wasm failures are localized and retryable", async (t) => {
  const page = await openPage(t);
  await page.route("**/*.wasm", (route) => route.abort(), { times: 1 });
  await analyze(page);
  assert.match(await page.innerText("#error-text"), /模块加载失败/);
  await analyze(page);
  assert.ok(await page.isVisible("#session1"));
  await page.route("**/example.txt", (route) => route.abort(), { times: 1 });
  await page.click("#use-example");
  await page.waitForSelector("#error-message");
  assert.match(await page.innerText("#error-text"), /下载失败/);
  assert.ok(await page.isVisible("#session1"));
  await page.click("#feedback-button");
  await page.waitForSelector("#markdown-content h1");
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
  await page.click("#use-example");
  await page.waitForSelector("#session14", { timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector("#use-example").disabled);
  assert.ok(await page.isHidden("#error-message"));
  await page.reload();
  await page.waitForSelector("#session14");
  assert.equal(await page.innerText("#file2-label"), "example.txt");
  const images = page.locator("#markdown-content img");
  assert.equal(await images.count(), 54);
  await images.evaluateAll((items) => Promise.all(items.map((image) => image.decode())));
});
