/* eslint-disable @typescript-eslint/no-require-imports -- Node unit tests. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { summarize, percent, compareBytes } = require("../components/dashboard/summary.ts");
const { formatStorage } = require("../lib/storage.ts");

const shared = { kind: "metric", id: "m1", name: "支付金额", tables: 1 };
const spaces = [
  { id: "a", name: "sales", sourceId: "s1", terms: [shared, { kind: "dimension", id: "d1", name: "店铺", tables: 2 }],
    statuses: {
      COMPLETED: { total: 2, physical: 2, known: 2, storageBytes: "9007199254740993" },
      DRAFT: { total: 1, physical: 0, known: 0, storageBytes: null },
    } },
  { id: "b", name: "sales", sourceId: "s2", terms: [shared, { kind: "metric", id: "m2", name: "件数", tables: 1 }],
    statuses: {
      COMPLETED: { total: 1, physical: 1, known: 1, storageBytes: "0" },
      UNGOVERNED: { total: 3, physical: 2, known: 0, storageBytes: null },
    } },
];
test("dashboard keeps same-name spaces distinct and deduplicates published terms by catalog id", () => {
  const result = summarize(spaces);
  assert.deepEqual([result.total, result.done, result.raw, result.draft, result.pending], [7, 3, 3, 1, 4]);
  assert.equal(percent(result.done, result.total), "42.86%");
  assert.equal(result.metrics, 2);
  assert.equal(result.dimensions, 1);
  assert.equal(summarize([spaces[0]]).metrics, 1);
  assert.equal(summarize([spaces[1]]).dimensions, 0);
});

test("dashboard distinguishes measured zero and unknown, excludes views from missing counts and preserves bigint precision", () => {
  const result = summarize(spaces);
  assert.deepEqual([result.physical, result.known, result.missing], [5, 3, 2]);
  assert.equal(result.bytes, 9007199254740993n);
  assert.equal(result.status("UNGOVERNED").bytes, null);
  assert.equal(formatStorage(summarize([spaces[1]]).bytes), "0 B");
  assert.equal(formatStorage(null), "未统计");
  assert.ok(compareBytes({ bytes: 0n }, { bytes: null }) < 0);
  assert.equal(percent(0n, 0n), "—");
  assert.equal(percent(1, 2412), "0.04%");
  assert.equal(percent(1, 100000), "<0.01%");
  assert.equal(percent(99999, 100000), ">99.99%");
  assert.equal(summarize([]).bytes, null);
});
