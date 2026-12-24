const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("@flarex/database");
const { GovernanceWorkspaceService } = require("../dist/governance/governance-workspace.service");

test("lists only published incoming relationships in their original direction", async (t) => {
  const original = prisma.metaTable;
  t.after(() => { prisma.metaTable = original; });
  const scope = { id: { not: "B" }, metaProjectId: "project", status: "ACTIVE" };
  const source = { id: "A", name: "orders", semantic: { businessName: "订单" } };
  const draftOnly = { id: "C", name: "returns", semantic: null };
  let published = [
    { targetTableId: "D", cardinality: "ONE_TO_ONE", keys: [{ sourceColumnId: "customer", targetColumnId: "id" }] },
    { targetTableId: "B", cardinality: "MANY_TO_ONE", keys: [{ sourceColumnId: "shop", targetColumnId: "id" }] },
  ];
  prisma.metaTable = {
    findUnique: async ({ where }) => {
      assert.deepEqual(where, { id: "B" });
      return { id: "B", name: "shops", metaProjectId: "project", status: "ACTIVE" };
    },
    findMany: async ({ where, select }) => {
      if (!where.semantic) {
        assert.deepEqual(where, scope);
        return [source, draftOnly];
      }
      assert.deepEqual(where, { ...scope, semantic: { is: { relationships: { array_contains: [{ targetTableId: "B" }] } } } });
      assert.deepEqual(select.semantic.select, { businessName: true, relationships: true });
      return published.some((entry) => entry.targetTableId === "B")
        ? [{ ...source, semantic: { ...source.semantic, relationships: published } }]
        : [];
    },
  };
  const service = new GovernanceWorkspaceService();
  assert.deepEqual(await service.relationshipCatalog("B"), {
    sourceName: "shops",
    targets: [{ id: "A", name: "orders", businessName: "订单" }, { id: "C", name: "returns", businessName: null }],
    incoming: [{ source: { id: "A", name: "orders", businessName: "订单" }, cardinality: "MANY_TO_ONE" }],
  });
  published = published.filter((entry) => entry.targetTableId !== "B");
  assert.deepEqual((await service.relationshipCatalog("B")).incoming, []);
});

test("saves composite table relationships and rechecks them before formal publication", async (t) => {
  const originals = { metaColumn: prisma.metaColumn, metaTable: prisma.metaTable, $transaction: prisma.$transaction };
  t.after(() => Object.assign(prisma, originals));
  const columns = [
    { id: "order", name: "order_id", dataType: "BIGINT", normalizedType: "INTEGER" },
    { id: "source-platform", name: "platform", dataType: "STRING", normalizedType: "STRING" },
    { id: "source-shop", name: "shop_id", dataType: "BIGINT", normalizedType: "INTEGER" },
  ];
  let targetColumns = [
    { id: "target-platform", normalizedType: "STRING" },
    { id: "target-shop", normalizedType: "INTEGER" },
    { id: "target-date", normalizedType: "STRING", isPartition: true },
  ];
  const task = {
    id: "task", metaTableId: "source", selectedColumns: ["order"], review: null, columnSuggestions: [],
    metaTable: { id: "source", metaProjectId: "project", name: "orders", metaProject: { name: "project" } },
  };
  const metadata = {
    findMany: async ({ where }) => {
      assert.equal(where.metaProjectId, "project");
      assert.equal(where.status, "ACTIVE");
      assert.deepEqual(where.id, { in: ["shops"], not: "source" });
      return [{ id: "shops", columns: targetColumns }];
    },
  };
  const noop = async () => {};
  prisma.metaColumn = { findMany: async () => columns };
  prisma.metaTable = metadata;
  prisma.$transaction = async (run) => run({
    metaTable: metadata,
    governanceTask: { update: noop },
    governanceReview: { upsert: async ({ update }) => { task.review = update; } },
    tableSemantic: { upsert: async ({ create }) => { task.metaTable.semantic = create; } },
    columnSemantic: { upsert: noop, deleteMany: noop },
    semanticMetric: { deleteMany: noop },
  });
  const service = new GovernanceWorkspaceService(
    { generateForTable: noop }, {}, { getTableCatalogIds: async () => ({ metrics: [], dimensions: [] }), syncForTable: noop },
    { governanceOptions: async () => ({ dataDomains: [], permissionRelations: [] }) },
  );
  service.task = async () => task;
  const relation = {
    targetTableId: "shops", cardinality: "MANY_TO_ONE",
    keys: [
      { sourceColumnId: "source-platform", targetColumnId: "target-platform", operator: "NOT_CONTAINS" },
      { sourceColumnId: "source-shop", targetColumnId: "target-shop" },
    ],
    filters: [
      { table: "TARGET", columnId: "target-date", operator: "EQ", value: { kind: "PARTITION", aggregate: "MAX" } },
      { table: "SOURCE", columnId: "source-platform", operator: "NEQ", value: { kind: "LITERAL", value: "测试平台" } },
    ],
  };
  const input = {
    selectedColumns: ["order"],
    table: { businessName: "订单明细", description: "一行一笔订单", grain: "order_id", relationships: [relation] },
    columns: [{ metaColumnId: "order", metricName: "订单编号", semanticType: "DIMENSION" }],
  };
  const publisher = { member_no: "member", name: "治理人员" };
  const saved = await service.update(task.id, input);
  assert.deepEqual(saved.draft.table.relationships, [relation]);
  assert.equal(saved.published.table, null);

  const validTargetColumns = targetColumns;
  targetColumns = targetColumns.slice(0, 1);
  await assert.rejects(service.publish(task.id, publisher), /关联字段已失效/);
  assert.equal(task.metaTable.semantic, undefined);
  targetColumns = validTargetColumns;

  const published = await service.publish(task.id, publisher);
  assert.deepEqual(published.published.table.relationships, [relation]);
  for (const cardinality of ["ONE_TO_ONE", "ONE_TO_MANY", "MANY_TO_MANY"]) {
    const edited = { ...relation, cardinality };
    const result = await service.publish(task.id, publisher, { ...input, table: { ...input.table, relationships: [edited] } });
    assert.deepEqual(result.draft.table.relationships, [edited]);
    assert.deepEqual(result.published.table.relationships, [edited]);
  }
  const invalidCardinality = { ...relation, cardinality: "INVALID" };
  await assert.rejects(service.update(task.id, { ...input, table: { ...input.table, relationships: [invalidCardinality] } }), /请选择有效的关联基数/);
  const snapshotOnly = { ...relation, keys: [], filters: [{ ...relation.filters[0], value: { kind: "PARTITION", aggregate: "MIN" } }] };
  const snapshot = await service.publish(task.id, publisher, { ...input, table: { ...input.table, relationships: [snapshotOnly] } });
  assert.deepEqual(snapshot.published.table.relationships, [snapshotOnly]);
  const invalidSnapshot = { ...snapshotOnly, filters: [{ ...snapshotOnly.filters[0], columnId: "target-platform" }] };
  await assert.rejects(service.update(task.id, { ...input, table: { ...input.table, relationships: [invalidSnapshot] } }), /只能用于可排序的分区字段/);
  const invalidOperator = { ...relation, keys: [{ ...relation.keys[1], operator: "CONTAINS" }] };
  await assert.rejects(service.update(task.id, { ...input, table: { ...input.table, relationships: [invalidOperator] } }), /仅适用于文本字段/);
  const cleared = await service.publish(task.id, publisher, { ...input, table: { ...input.table, relationships: [] } });
  assert.deepEqual(cleared.published.table.relationships, []);
});
