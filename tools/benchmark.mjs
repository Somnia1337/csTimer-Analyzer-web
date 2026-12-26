// Run from the repository root. Browser-generated inputs avoid Playwright upload overhead.
import path from "node:path";
import { chromium } from "playwright";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const origin = "http://127.0.0.1:41921/";
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const file = path.resolve(new URL(url).pathname.slice(1));
    return file.startsWith(process.cwd() + path.sep)
      ? route.fulfill({ path: file })
      : route.abort();
  });
  await page.goto(`${origin}index.html`);
  await page.waitForSelector("main:not([aria-busy=true]) canvas");
  console.log("Chromium", browser.version(), "· ms");
  const results = [];
  for (const count of [50000, 250000])
    for (const groups of [1, 10]) {
      const rows = await page.evaluate(
        async ({ count, groups }) => {
          const data = {};
          for (let k = 1; k <= groups; k++)
            data[`session${k}`] = Array.from({ length: count / groups }, (_, i) => [
              [i === 0 || i === 2 ? -1 : 0, 12000 + (i % 500)],
              "U",
              "",
              1704067200 + i,
            ]);
          const dt = new DataTransfer();
          dt.items.add(new File([JSON.stringify(data)], "bench.txt"));
          document.querySelector("#file2").files = dt.files;
          const rows = [];
          for (let pass = 0; pass < 4; pass++) {
            performance.clearMeasures();
            const start = performance.now();
            await window.run();
            const entry = (name) => performance.getEntriesByName(`report.${name}`).at(-1);
            const full = entry("full");
            if (!full || !entry("save") || !entry("render"))
              throw Error(document.querySelector("#error-message").textContent || "Incomplete run");
            if (pass)
              rows.push({
                count,
                groups,
                pass,
                analysis: full.duration,
                longest: full.detail.longest,
                transfer: entry("transfer")?.duration,
                save: entry("save").duration,
                render: entry("render").duration,
                total: performance.now() - start,
              });
          }
          return rows;
        },
        { count, groups },
      );
      results.push(...rows);
    }
  console.table(
    results.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, v]) => [key, v == null ? "—" : +v.toFixed(1)]),
      ),
    ),
  );
} finally {
  await browser.close();
}
