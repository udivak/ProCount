import test from "node:test";
import assert from "node:assert/strict";
import * as pagination from "./pagination.js";

test("reads every row once even when the first sort key is the same", async () => {
  const rows = Array.from({ length: 2037 }, (_, id) => ({ id, name: "same" }));
  const loaded = await pagination.readAll(() => ({
    range: async (from, to) => ({ data: rows.slice(from, to + 1) }),
  }));
  assert.deepEqual(loaded, rows);
});

test("a failed later page rejects the whole read", async () => {
  const rows = Array.from({ length: 1000 }, (_, id) => ({ id }));
  await assert.rejects(pagination.readAll(() => ({
    range: async (from) => from === 0 ? { data: rows } : { error: { message: "page failed" } },
  })), /page failed/);
});
