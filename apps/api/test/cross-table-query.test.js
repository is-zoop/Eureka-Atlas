const assert = require("node:assert/strict");
const test = require("node:test");
const { DatabaseSync } = require("node:sqlite");
const { prisma } = require("@flarex/database");
const { QueryCompilerService } = require("../dist/query/query-compiler.service");
const { QueryExecutionService } = require("../dist/query/query-execution.service");
const { AskRunService } = require("../dist/ask/ask-run.service");
const { partitionKey } = require("../dist/query/query-relationships");
const { searchSemanticPackages } = require("../dist/semantic/semantic-asset-search");

const sourceInfo = { id: "warehouse", project: "retail", type: "MAXCOMPUTE" };
const left = {
  table: { id: "orders", name: "orders", business_name: "订单明细", grain: ["ds", "shop_id"],
    query_config: { storage: "DATE_INCREMENTAL", default_stat_date: { field_id: "date", format: "yyyyMMdd" } } },
  source: sourceInfo, content_version: "orders-v1", metrics: [], completeness: { status: "COMPLETE", issues: [] },
  fields: [
    { id: "amount", column: "amount", name: "销售额", normalized_type: "DECIMAL", type: "METRIC", aggregation: "SUM", unit: "元" },
    { id: "date", column: "ds", name: "统计日期", normalized_type: "INTEGER", type: "PARTITION", is_partition: true },
  ],
  relationships: [{
    targetTableId: "shops", cardinality: "MANY_TO_ONE",
    keys: [{ sourceColumnId: "order-shop", targetColumnId: "shop-id" }],
    filters: [{ table: "TARGET", columnId: "shop-partition", operator: "EQ", value: { kind: "PARTITION", aggregate: "MAX" } }],
  }],
};
const right = {
  table: { id: "shops", name: "shops", business_name: "店铺档案", grain: ["shop_id"],
    query_config: { storage: null, default_stat_date: { field_id: null, format: "" } } },
  source: sourceInfo, content_version: "shops-v2", metrics: [], relationships: [], completeness: { status: "COMPLETE", issues: [] },
  fields: [{ id: "type", column: "shop_type", name: "店铺类型", normalized_type: "STRING", type: "DIMENSION", groupable: true }],
};
const keys = [
  { id: "order-shop", metaTableId: "orders", name: "shop_id", normalizedType: "STRING", isPartition: false },
  { id: "shop-id", metaTableId: "shops", name: "shop_id", normalizedType: "STRING", isPartition: false },
  { id: "shop-partition", metaTableId: "shops", name: "snapshot", normalizedType: "INTEGER", isPartition: true },
];
const input = { table_id: "orders", metric_ids: ["amount"], dimension_ids: ["type"],
  date_range: { start: "2026-12-01", end: "2026-12-10" }, order_by: [{ field_id: "amount", direction: "DESC" }] };
const plan = { targets: [{ relationship: left.relationships[0], target: right, fields: right.fields, snapshot: null }],
  columns: new Map(keys.map((field) => [field.id, field])), partitionValues: new Map([[partitionKey("shop-partition", "MAX"), "10"]]),
  sourceSnapshot: null };
const compiler = new QueryCompilerService();

test("joined SQL preserves main metrics, uses configured partition and blocks actual fanout", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`ATTACH DATABASE ':memory:' AS retail;
    CREATE TABLE retail.orders (shop_id TEXT, amount NUMERIC, ds INTEGER);
    CREATE TABLE retail.shops (shop_id TEXT, shop_type TEXT, snapshot INTEGER);
    INSERT INTO retail.orders VALUES ('A', 10, 20261205), ('B', 20, 20261207), ('A', 999, 20261130);
    INSERT INTO retail.shops VALUES ('A', '旗舰店', 10), ('A', '旧分类', 9);`);
  const compiled = compiler.compileQuery(left, input, { relationships: plan });
  assert.equal(compiled.standardOuterJoin, true);
  assert.match(compiled.sql, /LEFT JOIN \(SELECT .* WHERE `snapshot` = 10\)/);
  assert.match(compiled.sql, /b\.`shop_id` = atlas_right_0\.`shop_id`/);
  const service = new QueryExecutionService({}, {}, compiler);
  const parse = (sql = compiled.sql) => {
    const rows = db.prepare(sql).all();
    const header = Object.keys(rows[0]).join("\t");
    const raw = [header, ...rows.map((row) => Object.values(row).map((value) => value ?? "NULL").join("\t"))].join("\n");
    return service.parseResult(raw, sql, compiled.outputs).result;
  };
  assert.deepEqual(parse().rows, [[null, "20"], ["旗舰店", "10"]]);
  assert.deepEqual(parse().columns.map((column) => column.id), ["type", "amount"]);
  const empty = compiler.compileQuery(left, { ...input, filters: [{ field_id: "type", operator: "EQ", values: ["不存在"] }] }, { relationships: plan });
  assert.deepEqual(parse(empty.sql).rows, []);
  db.exec("INSERT INTO retail.shops VALUES ('A', '重复店铺', 10);");
  assert.throws(() => parse(), /匹配到多条右表记录/);
  assert.throws(() => parse(empty.sql), /匹配到多条右表记录/);
});

test("relationship planning honors selected tables, published versions and numeric partition extrema", async (t) => {
  const original = prisma.metaColumn;
  t.after(() => { prisma.metaColumn = original; });
  let reads = 0;
  const service = new QueryExecutionService({ get: async (id) => { assert.equal(id, "shops"); reads++; return right; } }, {}, compiler);
  prisma.metaColumn = { findMany: async ({ where }) => {
    assert.deepEqual(where.metaTableId.in, ["orders", "shops"]);
    assert.equal(where.status, "ACTIVE");
    return keys;
  } };
  service.clientFor = async () => ({ listPartitions: async () => ["snapshot='9'", "snapshot='10'"] });
  assert.equal(await service.planRelationships(left, { ...input, dimension_ids: [] }, ["orders"], {}), undefined);
  await assert.rejects(service.planRelationships(left, input, ["orders"], {}), /当前已选的直接关联表/);
  assert.equal(reads, 0);
  await assert.rejects(service.planRelationships(left, input, ["orders", "shops"], { shops: "old" }), /正式语义已更新/);
  const resolved = await service.planRelationships(left, input, ["orders", "shops"], { shops: right.content_version });
  assert.equal(resolved.partitionValues.get(partitionKey("shop-partition", "MAX")), "10");
  const contains = { ...left, relationships: [{ ...left.relationships[0], keys: [{ ...left.relationships[0].keys[0], operator: "CONTAINS" }] }] };
  const nonEqui = await service.planRelationships(contains, input, ["orders", "shops"], {});
  assert.match(compiler.compileQuery(contains, input, { relationships: nonEqui }).sql, /MAPJOIN\(atlas_right_0\).*INSTR/s);
});

test("Ask semantic search discovers published right-table dimensions only inside the supplied scope", () => {
  const terms = { metrics: ["销售额"], dimensions: ["店铺类型"] };
  const findMain = (packages) => searchSemanticPackages(packages, terms, true).items.find((item) => item.table_id === "orders");
  assert.equal(findMain([left]).coverage.status, "PARTIAL");
  const candidate = findMain([left, right]);
  assert.equal(candidate.coverage.status, "FULL");
  assert.equal(candidate.coverage.dimensions[0].matches[0].table_id, "shops");
});

test("joined projections leave source columns available to published formulas without alias collisions", () => {
  const source = { ...left, fields: [{ ...left.fields[0], column: "atlas_related_1" }, left.fields[1]],
    metrics: [{ id: "formula", name: "计算销售额", formula: "SUM(atlas_related_1)", unit: "元" }] };
  const compiled = compiler.compileQuery(source, { ...input, metric_ids: ["formula"], order_by: [] }, { relationships: plan });
  assert.match(compiled.sql, /atlas_right_0\.`shop_type` AS atlas_related_1_/);
  assert.match(compiled.sql, /SUM\(atlas_related_1\)/);
});

test("native Ask tools submit a cross-table plan and save the actual joined table", async (t) => {
  const { Type } = await import("typebox");
  const run = { tableIds: ["orders", "shops"], packageVersions: {} };
  const originals = { askRun: prisma.askRun, $executeRaw: prisma.$executeRaw };
  t.after(() => Object.assign(prisma, originals));
  prisma.askRun = { findUniqueOrThrow: async () => run };
  prisma.$executeRaw = async (_, tableId, version) => { run.packageVersions[tableId] = version; };

  const scope = { tableIds: run.tableIds, packages: new Map([["orders", left], ["shops", right]]) };
  const scopes = { resolve: async () => scope, package: async (_, id) => scope.packages.get(id) };
  let saved;
  const native = new AskRunService(scopes, {}, {
    planRelationships: async (pkg, request, selected, versions) => {
      assert.equal(pkg, left);
      assert.deepEqual(request.dimension_ids, ["type"]);
      assert.deepEqual(selected, ["orders", "shops"]);
      assert.deepEqual(versions, { orders: "orders-v1", shops: "shops-v2" });
      return plan;
    },
    submitPackage: async (_, pkg, request, admission, join) => {
      assert.equal(join, plan);
      const compiled = compiler.compileQuery(pkg, request, { relationships: join });
      return { id: "joined-query", status: "SUCCEEDED", sql: compiled.sql, result: { columns: compiled.outputs, rows: [] } };
    },
  }, { publish: async () => {} }, {});
  native.assertRunOwnership = async () => {};
  native.linkQuery = async () => {};
  native.waitForQuery = async (_, __, id) => ({ id, status: "SUCCEEDED", result: { columns: [], rows: [] } });
  native.saveResult = async (_, __, ___, ____, _____, joinedTables) => { saved = joinedTables; };
  const tools = native.tools("run", "member", { guard: { totalTools: 1 }, abort: new AbortController() }, Type, scope);
  const byName = (name) => tools.find((tool) => tool.name === name);
  assert.deepEqual((await byName("get_semantic_package").execute("", { table_id: "orders" })).details.relationships, left.relationships);
  await byName("get_semantic_package").execute("", { table_id: "shops" });
  const result = await byName("query_data").execute("", input);
  assert.equal(result.details.query_id, "joined-query");
  assert.equal(result.details.joined_tables[0].physical_name, "shops");
  assert.deepEqual(saved, result.details.joined_tables);
});
