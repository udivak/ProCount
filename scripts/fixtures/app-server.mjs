import { createServer } from "vite";
import { userId } from "./trends.mjs";
export const api = "http://127.0.0.1:54321";
const fixtureEntry = "virtual:trends-fixture";
export const server = await createServer({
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
        const root = createRoot(document.getElementById("root"));
        window.fixtureUser = user => root.render(React.createElement(App, {
          key: user, session: { user: { id: user, email: "fixture@example.test" } },
        }));
        window.fixtureUser(new URLSearchParams(location.search).get("user") || ${JSON.stringify(userId)});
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
export const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>
<script type="module" src="/@id/__x00__virtual:trends-fixture"></script></html>`;
