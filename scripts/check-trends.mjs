import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "vite";
import { food, nutrition, userId } from "./fixtures/trends.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const api = "http://127.0.0.1:54321";
const fixtureEntry = "virtual:trends-fixture";
const server = await createServer({
  plugins: [{
    name: "trends-fixture",
    resolveId(id) { if (id === fixtureEntry) return "\0" + id; },
    load(id) {
      if (id !== "\0" + fixtureEntry) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import App from "/src/App.jsx";
        import "/src/index.css";
        const user = new URLSearchParams(location.search).get("user") || ${JSON.stringify(userId)};
        createRoot(document.getElementById("root")).render(React.createElement(App, {
          key: user, session: { user: { id: user, email: "fixture@example.test" } },
        }));
      `;
    },
  }],
  envFile: false,
  define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(api),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("synthetic-key"),
  },
  optimizeDeps: { include: ["react", "react-dom/client"] },
  server: { host: "127.0.0.1", port: 0, hmr: false },
});
const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>
<script type="module" src="/@id/__x00__virtual:trends-fixture"></script></html>`;
let browser;
try {
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    headless: true,
    args: ["--disable-background-networking"],
    ...(process.env.CHROME_EXECUTABLE_PATH ? { executablePath: process.env.CHROME_EXECUTABLE_PATH } : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    timezoneId: "Asia/Jerusalem", serviceWorkers: "block",
  });
  page.setDefaultTimeout(3000);
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-12-05T12:00:00+02:00"));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) {
      if (url.pathname === "/trends-fixture") {
        return route.fulfill({ contentType: "text/html", body: await server.transformIndexHtml(url.pathname, html) });
      }
      return route.continue();
    }
    if (url.origin !== api) return route.abort();
    requests.push(url);
    const resource = url.pathname.replace("/rest/v1/", "");
    const resources = {
      entries: [...nutrition, food("2026-11-22", 50, 500)], foods: [],
      profile: { protein_goal_g: 150, name: "בדיקה" },
      "rpc/connector_clients": [], "rpc/analytics_protein_streak": 0,
    };
    if (!Object.hasOwn(resources, resource)) {
      errors.push(`Unexpected request ${url.pathname}`);
      return route.fulfill({ status: 404, json: {} });
    }
    return route.fulfill({ json: resources[resource] });
  });
  await page.goto(base + "/trends-fixture");
  await page.getByRole("button", { name: "מגמות", exact: true }).click().catch(error => {
    throw new Error(`Unable to open trends: ${errors.join(", ")}`, { cause: error });
  });
  await page.getByText("109", { exact: true }).waitFor();
  await page.getByText("תיעדת אוכל ב־4 מתוך 5 ימי מעקב").waitFor();
  await page.getByRole("button", { name: "כל השבוע" }).click();
  await page.getByText("103", { exact: true }).waitFor();
  await page.getByText("2 מתוך 5", { exact: true }).waitFor();
  await page.getByText("פירוט לפי יום").click();
  await page.getByText("ללא תיעוד", { exact: true }).first().waitFor();
  await page.getByText("0 גרם", { exact: true }).waitFor();
  await page.getByText("80 גרם", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "מגמות", exact: true }).click();
  await page.getByText("103", { exact: true }).waitFor();
  await page.getByRole("button", { name: "א׳–ה׳" }).click();
  await page.getByRole("button", { name: "4 שבועות" }).click();
  await page.getByText("97", { exact: true }).waitFor();
  await page.getByRole("button", { name: "הוסף מזון" }).click();
  await page.getByRole("button", { name: "סגור", exact: true }).click();
  assert.ok(!requests.some(url => url.pathname.endsWith("analytics_protein_streak")));
  assert.deepEqual(errors, []);
  console.log("PASS N1 nutrition average and tracking coverage via bottom navigation");
} finally {
  await browser?.close();
  await server.close();
}
