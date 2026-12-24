/* eslint-disable @typescript-eslint/no-require-imports -- Node component tests do not automate a browser. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function flatten(node) {
  if (Array.isArray(node)) return node.flatMap(flatten);
  if (!node || typeof node !== "object") return [];
  return [node, ...flatten(node.props?.children)];
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  if (node == null || typeof node === "boolean") return "";
  return typeof node === "object" ? text(node.props?.children) : String(node);
}
function fixture(id) {
  const table = { dataDomain: "销售管理", businessName: "人工名称", description: "人工描述", grain: "", permissionColumnId: null, permissionRelation: null, queryConfig: { storage: null, default_stat_date: { field_id: null, format: "" } } };
  return { id: "task-" + id, status: "REVIEWING", table: { id, name: "table_" + id }, allColumns: [], selectedColumns: [], draft: { table, columns: [], metrics: [] }, metricIssues: [], ai: { table: { ...table, businessName: "AI 名称" }, columns: [], metrics: [{ id: "suggestion", name: "AI 指标", formula: "SUM(amount)" }] }, published: { table: null, columns: 0 } };
}
function harness(workspaceFor = fixture, refreshSchema) {
  let tableId = "A", search = "", stateIndex = 0, effectIndex = 0;
  const states = [], effectDeps = [], pending = [];
  const react = {
    Suspense: "Suspense",
    useMemo: fn => fn(),
    useRef(initial) {
      const index = stateIndex++;
      states[index] ??= { current: initial };
      return states[index];
    },
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial;
      return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
    },
    useEffect(fn, deps) {
      const index = effectIndex++, old = effectDeps[index];
      if (!old || deps.some((value, i) => value !== old[i])) { pending.push(fn); effectDeps[index] = deps; }
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "../app/governance/tables/[tableId]/page.tsx"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  const localRequire = name => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return require(name);
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "next/navigation") return { useParams: () => ({ tableId }), useRouter: () => ({ replace() {} }), useSearchParams: () => new URLSearchParams(search) };
    if (name === "@/lib/api") return { api: async (url, options) => {
      if (url === "/settings/governance-options") return { dataDomains: [], permissionRelations: [] };
      if (url.endsWith("/generations/active")) return null;
      if (url.endsWith("/refresh-schema")) return refreshSchema(url, options);
      return workspaceFor(tableId);
    } };
    return new Proxy({}, { get: (_, property) => property === "__esModule" ? false : String(property) });
  };
  new Function("module", "exports", "require", code)(mod, mod.exports, localRequire);
  return {
    render() {
      stateIndex = 0; effectIndex = 0;
      const child = mod.exports.default().props.children;
      return child.type(child.props);
    },
    async flush() { for (const fn of pending.splice(0)) fn(); await new Promise(resolve => setImmediate(resolve)); },
    select(id, params = "") { tableId = id; search = params; },
  };
}

test("the governance toolbar refreshes fields in place and puts save after AI generation", async () => {
  const order = { id: "order", name: "order_id", dataType: "STRING", isPartition: false };
  const date = { id: "date", name: "old_date", dataType: "DATE", isPartition: true };
  const amount = { id: "amount", name: "amount", dataType: "DECIMAL", isPartition: false };
  let finishRefresh;
  const response = new Promise(resolve => { finishRefresh = resolve; });
  const view = harness(id => {
    const workspace = fixture(id);
    workspace.allColumns = [order, date];
    workspace.selectedColumns = [order.id, date.id];
    workspace.draft.table.grain = "order_id, old_date";
    workspace.draft.table.permissionColumnId = date.id;
    workspace.draft.table.permissionRelation = "旧关系";
    workspace.draft.table.queryConfig = { storage: "DATE_INCREMENTAL", default_stat_date: { field_id: date.id, format: "yyyyMMdd" } };
    return workspace;
  }, async (url, options) => {
    assert.equal(url, "/metadata/tables/A/refresh-schema");
    assert.equal(options.method, "POST");
    return response;
  });
  const toolbar = tree => flatten(flatten(tree).find(node => node.type === "Menubar")).filter(node => node.type === "Button");
  view.render(); await view.flush();
  let tree = view.render();
  assert.deepEqual(toolbar(tree).map(text), ["返回", "更新 Schema", "生成 AI 建议", "保存草稿", "发布正式语义"]);
  flatten(tree).find(node => node.type === "Input" && node.props.value === "人工名称").props.onChange({ target: { value: "未保存的名称" } });
  tree = view.render();
  const pending = toolbar(tree)[1].props.onClick();
  assert.ok(toolbar(view.render()).slice(1).every(node => node.props.disabled));
  finishRefresh({ columns: [{ ...order, dataType: "BIGINT" }, amount] });
  await pending;
  tree = view.render();
  const nodes = flatten(tree);
  assert.ok(nodes.some(node => node.type === "Input" && node.props.value === "未保存的名称"));
  assert.deepEqual(nodes.filter(node => node.type === "CommandItem").map(node => node.props.value.trim()), ["order_id BIGINT", "amount DECIMAL"]);
  assert.deepEqual(nodes.filter(node => node.type === "Checkbox" && node.props["aria-label"]?.startsWith("选择 ")).map(node => node.props.checked), [true, false]);
  assert.deepEqual(nodes.find(node => node.type === "MultiCombobox" && node.props.placeholder === "选择粒度字段").props.value, ["order"]);
  assert.equal(nodes.find(node => node.type === "Combobox" && node.props.searchPlaceholder === "选择权限字段").props.value, "");
  assert.equal(nodes.find(node => node.type === "Combobox" && node.props.searchPlaceholder === "选择默认统计日期").props.value, "");
  assert.ok(text(tree).includes("Schema 已更新，共 2 个字段"));
});

test("existing suggestions start hidden, toggle all suggestion areas, and reset when opening another table", async () => {
  const view = harness();
  view.render(); await view.flush();
  let tree = view.render(); await view.flush();
  const button = label => flatten(tree).find(node => node.type === "Button" && text(node) === label);
  const metricEditor = () => flatten(tree).find(node => node.type === "CalculatedMetrics");
  assert.ok(button("显示 AI 建议"));
  assert.equal(flatten(tree).filter(node => typeof node.type === "function" && node.type.name === "AiHint").length, 0);
  assert.deepEqual(metricEditor().props.suggestions, []);
  button("显示 AI 建议").props.onClick(); tree = view.render();
  assert.ok(button("隐藏 AI 建议"));
  assert.ok(flatten(tree).some(node => typeof node.type === "function" && node.type.name === "AiHint"));
  assert.equal(metricEditor().props.suggestions.length, 1);
  assert.ok(flatten(tree).some(node => node.type === "Input" && node.props.value === "人工名称"));
  button("隐藏 AI 建议").props.onClick(); tree = view.render();
  assert.deepEqual(metricEditor().props.suggestions, []);
  button("显示 AI 建议").props.onClick(); tree = view.render();
  view.select("B"); view.render(); await view.flush(); tree = view.render(); await view.flush();
  assert.ok(button("显示 AI 建议"));
  assert.deepEqual(metricEditor().props.suggestions, []);
  const generation = flatten(tree).find(node => node.type === "AiGenerationDialog");
  await generation.props.onCompleted(); tree = view.render();
  assert.ok(button("隐藏 AI 建议"));
  assert.equal(metricEditor().props.suggestions.length, 1);
});

test("permission field is explicitly optional and clearing it removes the mapping without opening its dialog", async () => {
  const view = harness(id => {
    const workspace = fixture(id);
    workspace.allColumns = [{ id: "shop", name: "shop_id", dataType: "STRING", isPartition: false }];
    workspace.selectedColumns = ["shop"];
    workspace.draft.table.permissionColumnId = "shop";
    workspace.draft.table.permissionRelation = "平台店铺名称";
    workspace.draft.columns = [{ metaColumnId: "shop", metricName: "店铺", semanticType: "DIMENSION", aggregation: "", unit: "", groupable: true, candidateValueQueryable: true, labelDescription: "" }];
    return workspace;
  });
  view.render(); await view.flush();
  let tree = view.render(); await view.flush();
  assert.ok(flatten(tree).some(node => node.type === "FieldLabel" && text(node) === "权限字段（选填）"));
  const picker = () => flatten(tree).find(node => node.type === "Combobox" && node.props.searchPlaceholder === "选择权限字段");
  assert.deepEqual(picker().props.options[0], { value: "", label: "不设置权限字段" });
  assert.equal(picker().props.value, "shop");
  assert.ok(flatten(tree).some(node => node.type === "button" && text(node) === "平台店铺名称"));
  picker().props.onValueChange(""); tree = view.render();
  assert.equal(picker().props.value, "");
  assert.equal(flatten(tree).some(node => node.type === "button" && text(node) === "平台店铺名称"), false);
  assert.equal(flatten(tree).find(node => node.type === "Dialog").props.open, false);
  picker().props.onValueChange("shop"); tree = view.render();
  assert.equal(flatten(tree).find(node => node.type === "Dialog").props.open, true);
});

test("formula issues keep the workspace visible with an actionable link to the affected metrics", async () => {
  const issue = { metricId: "broken", formula: "SUM(amount", message: "计算指标「金额」：公式语法无效", position: 10 };
  const view = harness(id => {
    const workspace = fixture(id);
    workspace.draft.metrics = [{ id: "broken", name: "金额", formula: issue.formula, unit: "元" }];
    workspace.metricIssues = [issue];
    return workspace;
  });
  view.render(); await view.flush();
  let tree = view.render(); await view.flush();
  assert.ok(flatten(tree).some(node => node.type === "Input" && node.props.value === "人工名称"));
  assert.ok(text(tree).includes("有 1 个计算指标的公式需要修正"));
  flatten(tree).find(node => node.type === "Button" && text(node) === "查看问题指标").props.onClick();
  tree = view.render();
  assert.equal(flatten(tree).find(node => node.type === "Tabs").props.value, "metrics");
  const editor = flatten(tree).find(node => node.type === "CalculatedMetrics");
  assert.deepEqual(editor.props.issues, [issue]);
  editor.props.onChange([{ ...editor.props.metrics[0], formula: "SUM(amount)" }]);
  tree = view.render();
  assert.equal(text(tree).includes("公式需要修正"), false);
  assert.deepEqual(flatten(tree).find(node => node.type === "CalculatedMetrics").props.issues, []);
});

test("a workspace load failure remains visible with retry instead of a disappearing toast and blank page", async () => {
  const view = harness(() => { throw new Error("服务不可用"); });
  view.render(); await view.flush();
  const tree = view.render();
  assert.ok(flatten(tree).some(node => node.type === "Alert" && node.props.variant === "destructive"));
  assert.ok(text(tree).includes("无法加载治理工作台"));
  assert.ok(text(tree).includes("服务不可用"));
  assert.ok(flatten(tree).some(node => node.type === "Button" && text(node) === "重试"));
  assert.equal(flatten(tree).some(node => node.type === "FloatingAlert"), false);
});

test("table relationships render inside their tab and keep the field selection panel visible", async () => {
  const view = harness(id => {
    const workspace = fixture(id);
    workspace.draft.table.relationships = [];
    return workspace;
  });
  view.render();
  await view.flush();
  const tabs = flatten(view.render()).find(node => node.type === "Tabs");
  tabs.props.onValueChange("relationships");
  const tree = view.render();
  assert.ok(text(tree).includes("选择字段"));
  const panel = flatten(tree).find(node => node.type === "TabsContent" && node.props.value === "relationships");
  const canvas = flatten(panel).find(node => node.type === "TableRelationships");
  assert.deepEqual(canvas.props.relationships, []);
  const relation = { targetTableId: "shops", cardinality: "MANY_TO_ONE", keys: [{ sourceColumnId: "shop", targetColumnId: "id" }] };
  canvas.props.onChange([relation]);
  const updated = flatten(view.render()).find(node => node.type === "TableRelationships");
  assert.deepEqual(updated.props.relationships, [relation]);
});

test("an incoming relationship link opens the source workspace on the matching relationship", async () => {
  const published = { targetTableId: "B", cardinality: "MANY_TO_ONE", keys: [{ sourceColumnId: "shop", targetColumnId: "id" }] };
  const other = { ...published, targetTableId: "C" };
  const view = harness(id => {
    const workspace = fixture(id);
    workspace.draft.table.relationships = id === "A" ? [other] : [];
    if (id === "A") workspace.published.table = { relationships: [other, published] };
    return workspace;
  });
  view.select("B");
  view.render();
  await view.flush();
  view.select("A", "editRelationship=B");
  assert.ok(!flatten(view.render()).some(node => node.type === "TableRelationships"));
  await view.flush();
  const tree = flatten(view.render());
  assert.equal(tree.find(node => node.type === "Tabs").props.value, "relationships");
  const canvas = tree.find(node => node.type === "TableRelationships");
  assert.equal(canvas.props.tableId, "A");
  assert.deepEqual(canvas.props.relationships, [other]);
  assert.equal(canvas.props.linkedRelationship.targetId, "B");
  assert.deepEqual(canvas.props.linkedRelationship.published, published);
});

