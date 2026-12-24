const assert = require("node:assert/strict");
const test = require("node:test");
const { GovernanceService } = require("../dist/governance/governance.service");
const { GovernanceWorkspaceController } = require("../dist/governance/governance.controller");
const { GovernanceWorkspaceService } = require("../dist/governance/governance-workspace.service");
const { prisma } = require("@flarex/database");

const originals = { metaTable: prisma.metaTable, metaColumn: prisma.metaColumn, governanceTask: prisma.governanceTask, aiColumnSuggestion: prisma.aiColumnSuggestion, columnSemantic: prisma.columnSemantic, semanticPackage: prisma.semanticPackage };
const restore = () => Object.assign(prisma, originals);
const activeTable = { id: "table-1", name: "orders", status: "ACTIVE", comment: null };
const creator = { member_no: "member-A", name: " 创建人甲 " };
const fields = [{ id: "column-1", name: "id", dataType: "BIGINT" }, { id: "column-2", name: "region", dataType: "STRING" }];
const workspaceInput = {
  tableId: " table-1 ",
  selectedColumns: ["column-1", "column-2", "column-1"],
  columns: fields.map((field) => ({ metaColumnId: field.id, semanticType: "DIMENSION" })),
};

test("creates governance tasks with the authenticated member and name even when the body supplies another creator", async () => {
  const created = [];
  prisma.metaTable = { findUnique: async () => activeTable };
  prisma.metaColumn = { findMany: async () => fields };
  prisma.governanceTask = { create: async ({ data }) => { created.push(data); return { id: `task-${created.length}` }; } };
  try {
    const service = new GovernanceWorkspaceService({}, {}, {}, { governanceOptions: async () => ({ dataDomains: [], permissionRelations: [] }) });
    service.get = async id => ({ id });
    const controller = new GovernanceWorkspaceController(service, {});
    const body = { ...workspaceInput, createdBy: "fake-member", createdByName: "伪造用户" };
    assert.throws(() => controller.create({}, body), error => error.getStatus() === 401);
    const first = await controller.create({ authUser: creator }, body);
    const second = await controller.create({ authUser: { member_no: "member-B", name: "创建人乙" } }, body);
    assert.deepEqual([first.id, second.id], ["task-1", "task-2"]);
    assert.deepEqual(created[0].selectedColumns, ["column-1", "column-2"]);
    assert.deepEqual(created.map(item => [item.createdBy, item.createdByName]), [["member-A", "创建人甲"], ["member-B", "创建人乙"]]);
  } finally { restore(); }
});

test("rejects empty and foreign column selections", async () => {
  const service = new GovernanceWorkspaceService({}, {}, {}, {});
  prisma.metaTable = { findUnique: async () => activeTable };
  prisma.metaColumn = { findMany: async () => fields };
  try {
    await assert.rejects(() => service.create(creator, { ...workspaceInput, selectedColumns: [] }), /请至少选择一个字段/);
    await assert.rejects(() => service.create(creator, { ...workspaceInput, selectedColumns: ["other-table-column"] }), /选择的字段必须属于当前表/);
  } finally { restore(); }
});

test("lists newest tasks first and returns selected detail fields in saved order", async () => {
  const table = { id: "table-1", name: "orders", type: "TABLE", comment: null, metaProject: { name: "paiwo_smart" } };
  let listQuery;
  const newTask = { id: "new", selectedColumns: ["b", "a"], status: "PENDING", createdBy: "member-A", createdByName: "创建人甲", createdAt: new Date("2026-09-02"), updatedAt: new Date("2026-09-02"), metaTable: table };
  const oldTask = { ...newTask, id: "old", createdBy: "local-user", createdByName: null };
  prisma.governanceTask = {
    findMany: async (query) => { listQuery = query; return [newTask, oldTask]; },
    findUnique: async () => ({ ...newTask, id: "detail", metaTableId: "table-1" }),
  };
  prisma.metaColumn = { findMany: async () => [{ id: "a", name: "first", dataType: "STRING", ordinal: 0, isPartition: false }, { id: "b", name: "second", dataType: "BIGINT", ordinal: 1, isPartition: false }] };
  prisma.aiColumnSuggestion = { count: async () => 0 };
  prisma.columnSemantic = { count: async () => 0 };
  prisma.semanticPackage = { findUnique: async () => null };
  try {
    const service = new GovernanceService(); const list = await service.list(); const detail = await service.get("detail");
    assert.deepEqual(listQuery.orderBy, { createdAt: "desc" }); assert.equal(list[0].columnCount, 2); assert.deepEqual(detail.columns.map((column) => column.id), ["b", "a"]);
    assert.deepEqual(list.map(task => task.createdByName), ["创建人甲", null]);
  } finally { restore(); }
});
