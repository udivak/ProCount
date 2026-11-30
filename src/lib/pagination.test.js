import test from "node:test";
import assert from "node:assert/strict";
import { readAll } from "./pagination.js";

function queryFor(read) {
  return () => ({
    cursor: null,
    size: null,
    order() { return this; },
    gt(key, cursor) { this.cursor = cursor; return this; },
    limit(size) { this.size = size; return this; },
    then(resolve, reject) { return Promise.resolve(read(this.cursor, this.size)).then(resolve, reject); },
  });
}

const fixture = () => Array.from({ length: 2037 }, (_, id) => ({ id, name: "same" }));

test("reads every row once even when the first sort key is the same", async () => {
  const rows = fixture();
  const loaded = await readAll(queryFor((cursor, size) => ({
    data: rows.slice((cursor ?? -1) + 1, (cursor ?? -1) + 1 + size),
  })));
  assert.deepEqual(loaded, rows);
});

test("a failed later page rejects the whole read", async () => {
  await assert.rejects(readAll(queryFor((cursor, size) => cursor === null
    ? { data: fixture().slice(0, size) } : { error: { message: "page failed" } })), /page failed/);
});

test("rows cannot shift across a page boundary when a previous page changes", async () => {
  const original = fixture();
  let rows = original;
  const loaded = await readAll(queryFor((cursor, size) => {
    const data = rows.filter(row => cursor == null || row.id > cursor).slice(0, size);
    if (cursor === null) rows = [{ id: -1, name: "new" }, ...rows];
    return { data };
  }));
  assert.deepEqual(loaded, original);
});
