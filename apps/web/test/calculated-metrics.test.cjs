/* eslint-disable @typescript-eslint/no-require-imports -- Component tests do not require a browser. */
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
function harness(validate = async body => ({ formula: body.formula, warnings: [] })) {
  let cursor = 0;
  const states = [], calls = [];
  const metrics = [
    { id: "valid", name: "正常金额", formula: "SUM(amount)", unit: "元" },
    { id: "broken", name: "错误金额", formula: "SUM(amount", unit: "元" },
  ];
  const issue = { metricId: "broken", formula: "SUM(amount", message: "计算指标「错误金额」：公式语法无效", position: 10 };
  const props = { tableId: "table", selectedColumns: ["amount"], metrics, issues: [issue], fields: [{ id: "amount", name: "amount" }], insertion: null, onChange(metrics) { props.metrics = metrics; }, onEditingChange() {} };
  const react = {
    useRef: current => ({ current }), useEffect() {},
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = initial;
      return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "../components/governance/calculated-metrics.tsx"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = { exports: {} };
  const localRequire = name => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return require(name);
    if (name === "@/lib/api") return { api: async (url, options) => { calls.push(url); return validate(JSON.parse(options.body)); } };
    return new Proxy({}, { get: (_, key) => key === "__esModule" ? false : String(key) });
  };
  new Function("module", "exports", "require", code)(mod, mod.exports, localRequire);
  return { props, calls, render() { cursor = 0; return mod.exports.CalculatedMetrics(props); } };
}
const button = (tree, label) => flatten(tree).find(node => node.type === "Button" && text(node) === label);
const metricRows = tree => flatten(tree).filter(node => node.type === "tr" && node.key != null);

test("invalid stored formulas are visible inline and remain editable and removable", async () => {
  const ui = harness();
  let tree = ui.render();
  const [valid, broken] = metricRows(tree);
  assert.equal(flatten(valid).some(node => node.props?.role === "alert"), false);
  assert.equal(flatten(broken).find(node => node.props?.role === "alert").props.children, ui.props.issues[0].message);
  assert.ok(flatten(broken).some(node => node.props?.["aria-label"] === "删除指标 错误金额"));
  button(broken, "编辑").props.onClick();
  tree = ui.render();
  flatten(tree).find(node => node.type === "FormulaEditor").props.onChange("SUM(amount) / 2");
  tree = ui.render();
  button(tree, "保存").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  tree = ui.render();
  assert.equal(ui.props.metrics[1].formula, "SUM(amount) / 2");
  assert.equal(flatten(tree).some(node => node.props?.role === "alert"), false);
  assert.equal(flatten(tree).some(node => node.type === "FormulaEditor"), false);
  assert.equal(ui.calls.length, 1);
});

test("cancelling an edit restores the stored formula issue rather than hiding it", () => {
  const ui = harness();
  let tree = ui.render();
  button(metricRows(tree)[1], "编辑").props.onClick();
  tree = ui.render();
  flatten(tree).find(node => node.type === "FormulaEditor").props.onChange("SUM(amount)");
  tree = ui.render();
  button(tree, "取消").props.onClick();
  tree = ui.render();
  assert.equal(ui.props.metrics[1].formula, "SUM(amount");
  assert.equal(flatten(metricRows(tree)[1]).find(node => node.props?.role === "alert").props.children, ui.props.issues[0].message);
});

test("failed formula validation stays attached to the metric being edited", async () => {
  const ui = harness(async () => { throw Object.assign(new Error("括号未闭合"), { position: 10 }); });
  let tree = ui.render();
  button(metricRows(tree)[1], "编辑").props.onClick();
  tree = ui.render();
  button(tree, "保存").props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  tree = ui.render();
  const editor = flatten(tree).find(node => node.type === "FormulaEditor");
  assert.equal(editor.props.error, "第 11 个字符：括号未闭合");
  assert.equal(ui.props.metrics[1].formula, "SUM(amount");
  assert.ok(text(metricRows(tree)[0]).includes("正常金额"));
});
