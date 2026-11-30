import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRefreshGuard } from './refresh.js';
test('background reads cannot overwrite a write, even after it finishes', async () => {
  const guard = createRefreshGuard();
  const before = guard.capture();
  let finish;
  const write = guard.mutate(() => new Promise(resolve => { finish = resolve; }));
  const during = guard.capture();
  assert.equal(before(), false); assert.equal(during(), false);
  finish(); await write;
  assert.equal(during(), false); assert.equal(guard.capture()(), true);
});
test('only latest refresh applies and failed writes release the guard', async () => {
  const guard = createRefreshGuard(), first = guard.capture(), second = guard.capture();
  assert.equal(first(), false); assert.equal(second(), true);
  await assert.rejects(guard.mutate(() => { throw Error('failure'); }));
  assert.equal(second(), false); assert.equal(guard.capture()(), true);
});

test("an initial read retries after an overlapping mutation without applying its stale rows", async () => {
  const guard = createRefreshGuard();
  const snapshots = [];
  let finishRead, finishWrite, calls = 0;
  const read = guard.readLatest(
    () => ++calls === 1 ? new Promise(resolve => { finishRead = resolve; }) : Promise.resolve(["existing", "saved"]),
    ({ data }) => snapshots.push(data),
  );
  await Promise.resolve();
  const write = guard.mutate(() => new Promise(resolve => { finishWrite = resolve; }));
  finishRead(["existing"]);
  await Promise.resolve();
  assert.deepEqual(snapshots, []);
  finishWrite();
  await Promise.all([write, read]);
  assert.deepEqual(snapshots, [["existing", "saved"]]);
});

test("a superseded read cannot apply its result after a newer read", async () => {
  const guard = createRefreshGuard();
  const snapshots = [];
  let finishOld;
  const old = guard.readLatest(() => new Promise(resolve => { finishOld = resolve; }), result => snapshots.push(result.data));
  await Promise.resolve();
  await guard.readLatest(async () => "new", result => snapshots.push(result.data));
  finishOld("old");
  await old;
  assert.deepEqual(snapshots, ["new"]);
});
