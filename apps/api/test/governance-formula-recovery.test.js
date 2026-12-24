const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("@flarex/database");
const { GovernanceWorkspaceService } = require("../dist/governance/governance-workspace.service");
const { MetricFormulaService } = require("../dist/governance/metric-formula.service");

const columns = [{ id: "amount", name: "amount", dataType: "decimal(18,2)", isPartition: false }];
function fixture() {
  const metrics = [
    { id: "valid", name: "金额", formula: "SUM(amount)", unit: "元" },
    { id: "broken", name: "错误比率", formula: "SUM(amount", unit: "%" },
    { id: "unknown", name: "失效字段", formula: "SUM(missing)", unit: "" },
  ];
  const service = new GovernanceWorkspaceService({}, new MetricFormulaService(), {}, {
    governanceOptions: async () => ({ dataDomains: [], permissionRelations: [] }),
  });
  const draft = service.normalizeDraft({
    selectedColumns: ["amount"],
    table: { businessName: "金额表", description: "测试金额", grain: "amount" },
    columns: [{ metaColumnId: "amount", metricName: "金额", semanticType: "METRIC", aggregation: "SUM" }],
    metrics,
  }, columns, { name: "facts", comment: null });
  const task = {
    id: "task", metaTableId: "table", status: "REVIEWING", selectedColumns: ["amount"],
    metaTable: { id: "table", name: "facts", comment: null, metaProject: { name: "dw" }, semantic: null },
    review: { tableDraft: draft.table, columnDrafts: draft.columns, metricDrafts: metrics },
  };
  service.task = async () => task;
  return { service, task, draft, metrics };
}

function mockDatabase(t, task) {
  const original = { findMany: prisma.metaColumn.findMany, transaction: prisma.$transaction };
  let writes = 0;
  prisma.metaColumn.findMany = async () => columns;
  prisma.$transaction = async callback => {
    writes++;
    return callback({
      governanceTask: { update: async () => {} },
      governanceReview: { upsert: async record => { task.review = record.update; } },
    });
  };
  t.after(() => { prisma.metaColumn.findMany = original.findMany; prisma.$transaction = original.transaction; });
  return () => writes;
}

test("reading an existing draft preserves invalid formulas and reports per-metric issues without writing", async t => {
  const { service, task, metrics } = fixture();
  const writes = mockDatabase(t, task);
  const before = JSON.stringify(task);
  const result = await service.get("task");
  assert.deepEqual(result.draft.metrics, metrics);
  assert.equal(result.metricIssues.length, 2);
  assert.deepEqual(result.metricIssues.map(issue => issue.metricId), ["broken", "unknown"]);
  assert.match(result.metricIssues[0].message, /错误比率.*SQL 表达式/);
  assert.equal(result.metricIssues[0].formula, "SUM(amount");
  assert.ok(result.metricIssues[0].position >= 0);
  assert.match(result.metricIssues[1].message, /失效字段.*missing/);
  assert.equal(JSON.stringify(task), before);
  assert.equal(writes(), 0);
});

test("saving and publishing still reject invalid formulas before any database writes", async t => {
  const { service, task, draft } = fixture();
  const writes = mockDatabase(t, task);
  const invalid = error => error.getStatus() === 400 && error.getResponse().code === "FORMULA_INVALID"
    && error.getResponse().metricId === "broken" && /错误比率/.test(error.message);
  await assert.rejects(() => service.update("task", draft), invalid);
  await assert.rejects(() => service.publish("task", { member_no: "member", name: "发布人" }), invalid);
  assert.equal(writes(), 0);
});

test("a user can correct or remove invalid metrics and save the same existing task", async t => {
  const { service, task, draft } = fixture();
  const writes = mockDatabase(t, task);
  const corrected = { ...draft, metrics: [draft.metrics[0], { ...draft.metrics[1], formula: "SUM(amount) / NULLIF(SUM(amount), 0)" }] };
  const result = await service.update("task", corrected);
  assert.equal(result.id, "task");
  assert.deepEqual(result.draft.metrics, corrected.metrics);
  assert.deepEqual(result.metricIssues, []);
  assert.equal(writes(), 1);
});

test("unexpected validator failures are not hidden as repairable formula issues", async t => {
  const { service, task } = fixture();
  const writes = mockDatabase(t, task);
  service.formulas = { validateAndResolve() { throw new Error("validator unavailable"); } };
  await assert.rejects(() => service.get("task"), /validator unavailable/);
  assert.equal(writes(), 0);
});
