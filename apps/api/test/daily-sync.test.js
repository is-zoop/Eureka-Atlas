const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DailySyncService, scheduledDay } = require("../dist/metadata/daily-sync.service");
const { MetadataSyncService } = require("../dist/metadata/metadata-sync.service");
const { storageDay } = require("../dist/metadata/storage-history.service");

test("manual sync returns immediately and captures today's storage after synchronization finishes", async () => {
  const startedAt = new Date("2026-12-13T19:00:00Z");
  const metadata = Promise.withResolvers();
  const captured = Promise.withResolvers();
  const service = new MetadataSyncService(
    { getWithCredentials: async () => ({ syncStatus: "IDLE" }) },
    { create: () => ({}) },
    { capture: (...args) => { captured.resolve(args); return Promise.resolve(); } },
  );
  service.prepareSync = async () => ({ startedAt, spaces: [], client: {} });
  service.sync = () => metadata.promise;
  const result = await service.startSync("source", [{ catalog: "db" }]);
  assert.equal(result.status, "STARTED");
  assert.equal((await service.startSync("source", [{ catalog: "db" }])).status, "RUNNING");
  metadata.resolve();
  assert.deepEqual(await captured.promise, [storageDay(startedAt), "source", startedAt, false]);
});

test("daily sync uses Shanghai dates and catches up only on the same scheduled day", () => {
  const configured = new Date("2026-12-10T00:00:00Z");
  assert.equal(scheduledDay(new Date("2026-12-13T18:59:59Z"), "03:00", configured), null);
  assert.equal(scheduledDay(new Date("2026-12-13T19:00:00Z"), "03:00", configured), "2026-12-14");
  assert.equal(scheduledDay(new Date("2026-12-14T02:00:00Z"), "03:00", configured), "2026-12-14");
  assert.equal(scheduledDay(new Date("2026-12-14T02:00:00Z"), "03:00", new Date("2026-12-14T01:00:00Z")), null);
  assert.equal(scheduledDay(new Date("2026-12-14T19:00:00Z"), "03:00", new Date("2026-12-14T01:00:00Z")), "2026-12-15");
});

test("daily job claims once and continues when a source fails or is busy", async () => {
  const now = new Date("2026-12-13T19:00:00Z");
  const calls = [];
  const settings = { readDailySync: async () => ({ time: "03:00", enabled: true, updatedAt: new Date(0) }) };
  const metadata = { startSync: async (id, spaces, day) => {
    calls.push([id, spaces, day]);
    if (id === "fail") throw Error("offline");
    if (id === "busy") return { status: "RUNNING" };
    return { status: "STARTED" };
  } };
  const history = {
    async claim(day) {
      calls.push(day);
      return ["fail", "busy", "ok", "ok"].map((sourceId, index) => ({ sourceId, catalog: "db", schema: String(index) }));
    },
    async finish(day) { calls.push(["finished", day]); },
  };
  const service = new DailySyncService(settings, metadata, history);
  await Promise.all([service.tick(now), service.tick(now)]);
  await service.tick(now);
  assert.deepEqual(calls, [
    "2026-12-14",
    ["fail", [{ catalog: "db", schema: "0" }], "2026-12-14"],
    ["busy", [{ catalog: "db", schema: "1" }], "2026-12-14"],
    ["ok", [{ catalog: "db", schema: "2" }, { catalog: "db", schema: "3" }], "2026-12-14"],
    ["finished", "2026-12-14"],
  ]);
});
