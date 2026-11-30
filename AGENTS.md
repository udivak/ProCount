# AGENTS.md

This file provides guidance to coding agents (Codex, Cursor, and other AGENTS.md-aware tools) when working with code in this repository. It is kept in sync with `CLAUDE.md` — the two files are identical apart from this header, so edit both together.

## What this is

ProCount — a personal, **single-user** PWA for daily protein, calorie, and water tracking. Hebrew, RTL, dark mode, iPhone-first. All UI strings are Hebrew literals written inline; RTL is global (`index.html` has `dir="rtl"`), with `dir="ltr"` overrides only on technical fields (email, numeric inputs). React + Vite, **plain JS (no TypeScript)**, **inline styles only** — no UI framework, no CSS-in-JS; one global `src/index.css` holds resets/animations, font is `Heebo`.

## Commands

```sh
npm run dev        # Vite dev server → :5173
npm run build      # production build → dist/
npm run preview    # serve the built app → :4173
npm test           # pure-function tests: src/lib/*.test.js + supabase/functions/mcp/*.test.js
```

- Eight colocated test files currently cover the pure helpers in `src/lib/`; one at a time: `node --test src/lib/meal.test.js`
- One test by name: `node --test --test-name-pattern="streak" src/lib/*.test.js`
- Edge-function validation and guidance tests run on **Deno**, a separate runtime: `deno test supabase/functions/analyze-food-photo/`
- Dev needs `.env.local` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the anon key is public — RLS protects the data). Backend redeploy steps live in `supabase/README.md`.

## Architecture

**The frontend is a thin client over Supabase.** There is no app server: the PWA talks to Postgres directly through `supabase-js` and to one Edge Function for AI photo and manual nutrition estimates. A second Edge Function, `mcp`, serves an MCP connector with opt-in logging for Claude/ChatGPT. `Root.jsx`, `Login.jsx`, and `OAuthConsent.jsx` are the only UI files besides the store that call the Supabase client, for session/authentication and OAuth permission consent; keep application-data queries and mutations in the store.

Render path: `main.jsx` → `Root.jsx` (auth gate and standalone-viewport recovery; renders `Login` or `App`) → `App.jsx` (the shell: header, bottom nav, FAB, sheets/overlays/dialogs, selected day, meal type, Trends range, undo state, and a `useMemo` view-model). Screens plus `FoodEditor.jsx`, `ItemDetailModal.jsx`, and `ConfirmDialog.jsx` are presentational: receive data and callbacks, and do not perform data access. `MealPlan.jsx` is intentionally static guidance, not profile- or entry-derived data. Destructive actions route through `ConfirmDialog`; food and water entry deletes also expose a six-second undo.

**`src/store.js` (`useData` hook) is the single application-data layer.** On mount it loads the last `RANGE_DAYS` (35) of entries, all foods, and the profile in one `Promise.all`. Creation, food edits, and meal moves wait for Supabase's returned row before updating state. Entry deletion is optimistic but reconciles ambiguous failures with a lookup and restores the snapshot when needed; food deletion and profile edits remain optimistic without general rollback. Preserve those mutation semantics. `App.jsx` only consumes the hook's return value.

**`src/lib/` contains the pure behavior boundaries.** Keep database-independent rules there and covered by their colocated Node tests: local dates (`date`), nutrition and water totals (`nutrition`), meal selection/moves (`meal`), duplicate-safe writes and food search (`write`), deletion reconciliation (`delete`), request staleness/locks (`request`), submission locking (`submission`), and standalone viewport recovery (`viewport`). `App.jsx` coordinates these helpers; do not duplicate their guards in screens.

**Dates are local, never UTC (design §4).** The "today" boundary follows the device timezone. Each entry carries `eaten_on` — a `YYYY-MM-DD` the *client* assigns — so retroactive logging onto past days and day-navigation work without server involvement. All helpers in `src/lib/date.js` build dates from local Y/M/D; do **not** reach for `toISOString()`. The day-nav window is clamped to `RANGE_DAYS`.

**Nutrition math is pure and dependency-free** in `src/lib/nutrition.js` — it aggregates `entries` by `eaten_on` (`dailyTotals`, `remainingProtein`, `pct`, `dailyPace`, `streak`, `weekSeries`, `weeklyAverageSeries`, `entriesByMeal`, `proteinSuggestion`, …) and derives detail-modal values (`proteinPer100g`, `gramsPerServing`, which parses a gram amount from the free-text Hebrew `unit`). The meal suggestion may combine one or two catalog foods and permits at most 10g over the remaining protein target. It is the unit-tested core (`nutrition.test.js`, alongside `date.test.js`). Keep both libs import-free so they stay runnable under `node --test`.

**Meal defaults are client-side and history-aware.** Opening the add sheet selects breakfast from 05:00–11:59, lunch from 12:00–16:59, and dinner otherwise. Foods logged as snacks during the last 14 local dates are forced back to `snack`, matched first by `food_id` and also by normalized name for manual/photo entries. The already-loaded 35-day window is the only history source; keep this rule in `src/lib/meal.js`.

## Data model & RLS (`supabase/migrations/`)

- **`foods` is a shared catalog, NOT per-user.** Migration `0002` dropped its `user_id`; any authenticated user reads/writes all foods (fine for a single-user app). Don't filter foods by user.
- **`entries` and `profile` are per-user**, scoped by an `own rows` policy (`user_id = auth.uid()`). `entries.source` ∈ `('manual','saved','ai')`; `food_id` is a soft link (nulled when a food is deleted). `entries.meal_type` is a non-null `breakfast`, `lunch`, `dinner`, or `snack` value (migration `0006`); older client rows with no value are treated as snacks by `entriesByMeal`.
- **Water uses dated entries, not the food catalog.** Water rows have `entry_kind = 'water'`, a positive `water_ml`, zero protein/calories, and no `food_id`; existing/food rows use `entry_kind = 'food'` and `water_ml = null`. The database enforces this shape. `profile.water_goal_ml` defaults to 3000.
- **`entries.grams` is nullable on purpose** (migration `0004`): it records how much was eaten so `ItemDetailModal` can show amount + protein-per-100g. Legacy and non-gram entries stay null and the UI renders `—`. Migration `0005` backfilled past quick-add rows by reconstructing servings from the protein ratio — read its header comment before trusting old `grams` values.
- **`profile`** holds `protein_goal_g`, `water_goal_ml`, `name` (used in the header greeting), and the AI-quota fields. There is **no signup trigger** — the row is created lazily by the client's first `upsert` (saving a goal, water goal, or name) or by `consume_ai_call` on first AI use, whichever happens first. Any code that reads the profile must tolerate a missing row.
- The **AI daily cap is enforced server-side**: `consume_ai_call(limit)` (SECURITY INVOKER RPC, UTC day) atomically reserves one of 30 calls. Counting client-dated entries would be spoofable; this isn't.

## MCP server (`supabase/functions/mcp/`)

Streamable HTTP MCP for Claude/ChatGPT, with OAuth via Supabase Auth and user JWT verification in `withSupabase`. Keep `verify_jwt = false` at the gateway. Reads use RLS and GET RPCs. OAuth tokens remain blocked from direct table writes. `log_water`, `log_meal`, `log_workout`, `save_exercise`, `save_workout_template`, `update_workout_session`, `set_workout_session_status`, `add_completed_workout_exercise`, and `delete_food_entry` write through the bounded `connector_write` RPC. Its SECURITY DEFINER implementation lives in the unexposed `private` schema with an empty search_path and explicit JWT, per-client permission, and ownership checks. Supabase-managed auth schema privileges require the private implementation to be owned by postgres; keep the public wrapper SECURITY INVOKER and never add arbitrary SQL or user_id inputs.

`connector_permissions` defaults to no writes, is managed only by first-party sessions, and is checked on every call. `private.connector_requests` stores payloads/results in the same transaction for concurrent retry deduplication; retain the same request_id on retries and reject payload changes. Do not delete this audit history during ordinary cleanup. Workout logging snapshots an existing owned template and records only reported sets. Workout catalog/template changes require `workout_catalog`; session corrections, adding exercises to completed strength sessions, and reversible cancellation require `workout_edit`. Both grants default false. `delete_food_entry` uses `meals` and requires explicit confirmation of one owned journal row and its exact `entry_version` from detailed nutrition. The catalog is unaffected by journal deletion. Removed sets retain private tombstones so restored UUIDs never reuse old revisions. Same-day workout creation is serialized across the PWA and MCP; a distinct second session needs an explicit override. `source_system` + `source_workout_id` deduplicate imports per user across OAuth clients; a changed source payload conflicts.

Consent and Settings manage separate water/meals/workouts/workout_catalog/workout_edit grants. `get_connector_capabilities`, `get_workout_session`, and `get_write_result` use bounded `connector_read`; request recovery is scoped to the current user/client and current grant. First-party set/status RPCs lock the parent session to serialize with MCP edits/cancellation. Session patches require both session and affected child revisions. `shape.js` reuses pure app helpers; deploy with `supabase functions deploy mcp --use-api --no-verify-jwt`. Today uses Asia/Jerusalem. Test DB behavior using `supabase/tests/connector_write.sql` (transaction rolls back). Never run `supabase config push`: it would reset auth configuration absent from config.toml.

## AI estimate flow (`supabase/functions/analyze-food-photo/`)

`store.js` compresses a camera or gallery image to ~1024px JPEG base64 and posts it with an optional raw photo description to `analyze-food-photo` under the user's JWT; the same function accepts `mode: "text"` for explicit manual nutrition completion. The Edge Function keeps `OPENAI_API_KEY` server-side, rejects missing configuration before reserving `consume_ai_call(30)`, and makes one non-streaming OpenAI Responses call to `gpt-6.1-sol` with medium reasoning, `store: false`, and a strict JSON schema. Photo content combines one `input_image` and labeled untrusted food description; manual content includes `foodName`, `unit`, `quantity`, and optional `totalGrams`, then returns nutrition for one unit only. All results remain editable and persist only through the existing explicit add/save flow; failures retain the manual fallback. `validate.ts` independently validates response shape and non-negativity; `guidance.ts` bounds and constructs request content. Both have colocated Deno tests.

`mode: "chat"` returns a Hebrew response, clarification flag, and a complete editable food/water draft; it never writes. It validates device-local today against server time in the supplied timezone and reads bounded context under the caller JWT (35 dates, 1,000 rows/foods with exact-count truncation checks; optional explicit narrower date range). Shared item validation lives in `src/lib/chat.js`. History is transient App memory (20 messages/20,000 text characters/4 JPEGs/30 draft items, 4 MiB body). Each request counts toward the shared 30/day UTC cap. Output budgets are 4,096 tokens for photo/text and 12,000 for chat; no automatic inference retries.

`NutritionChat` is presentational; App owns conversation/revisions/abort/submission locks. Only the explicit approval button freezes UUIDs and writes through store `addChatEntries` using `insertOrFind`, exact returned-row/readback checks, and refreshGuard. The store rereads relevant dates before writes and stops on changed context. Partial success removes saved cards and retains the original attempt IDs for retry; uncertain rows must be looked up before editing or starting over. Semantic duplicates written immediately after the preflight read remain possible; refresh during a save loses the in-memory attempt and requires checking the journal. AI entries display "הערכת AI". No chat tables, catalog writes, or auth/MCP changes.

Deploy the compatible Edge Function first (`supabase functions deploy analyze-food-photo --use-api` to bundle shared src/lib helpers), then frontend after approval. A frontend-only rollback keeps backend compatibility; remove chat UI before reverting backend.

## Git workflow

- Start every code change on a separate descriptive branch from the latest `origin/master`. Run `git fetch origin master` before creating the branch. `master` is the permanent base for this repository; do not look for `main`.
- Never create a worktree without explaining why and receiving user approval.

## Conventions

## Local Graphify

- Use the existing local graph in `graphify-out/graph.json` first for architecture, dependencies, code paths, and change-impact investigation: run `graphify query`, `graphify path`, or `graphify affected` from this checkout before broad repository searches. Reuse the findings and inspect the cited current source before editing.
- Do not rebuild the graph at session startup or for routine queries. If the graph is missing, unavailable, or stale for the code in question, use targeted source searches; rebuild only when the task needs an updated graph.
- To rebuild, use `npm run graphify`. The script sources the entire ignored `.env.local` in a subshell, extracts `OPENAI_API_KEY`, and explicitly passes that key to Graphify; rebuilding sends source chunks to OpenAI. Never add the key or graph output to Git.

- **Never create a branch named `codex/**`.** Use a descriptive feature, fix, or chore prefix instead.
- `// ponytail:` comments mark deliberate simplifications and name the upgrade path — read them before "fixing" something that looks too minimal.
- The PWA registration and Hebrew RTL manifest live in `vite.config.js`; keep the listed icon assets and `registerType: "autoUpdate"` behavior intact unless the release behavior is intentionally changing.
- Supabase MCP is connected; the ProCount project id is `ghttttnwebaozbadlonp` (the org also has an unrelated "World Cup 2026 ML Pipeline" project — don't confuse them). Schema changes go through `supabase/migrations/` (or `apply_migration` for the live DB), not ad-hoc SQL.
- Functional spec: `Docs/2026-06-18-procount-design.md` — the source of the `design §N` references in code comments. Visual design reference: `design_handoff_procount/`.
