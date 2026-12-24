/* eslint-disable @typescript-eslint/no-require-imports -- Node component tests do not automate a browser. */
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../app/assets/sources/import-tables-dialog.tsx"), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return node && typeof node === "object" ? [node, ...nodes(node.props?.children)] : [];
}

function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  if (node == null || typeof node === "boolean") return "";
  return typeof node === "object" ? text(node.props.children) : String(node);
}

function renderDialog(api) {
  const state = [];
  let index;
  let effect;
  let previous;
  let cleanup;
  const model = { exports: {} };
  const react = {
    useState(initial) {
      const slot = index++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], (value) => { state[slot] = typeof value === "function" ? value(state[slot]) : value; }];
    },
    useEffect(fn, deps) {
      if (!previous || deps.some((value, i) => value !== previous[i])) {
        effect = fn;
        previous = deps;
      }
    },
  };
  new Function("module", "exports", "require", code)(model, model.exports, name => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return require(name);
    if (name === "@/lib/api") return { api };
    return new Proxy({}, { get: (_, key) => String(key) });
  });
  return () => {
    index = 0;
    const tree = model.exports.ImportTablesDialog({ spaceId: "space-A", spaceName: "sales", sourceName: "rds", disabled: false });
    if (effect) {
      cleanup?.();
      cleanup = effect();
      effect = null;
    }
    return tree;
  };
}

test("searches one space, imports only selected tables and keeps failures selected for retry", async () => {
  const calls = [];
  const render = renderDialog(async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/unimported-tables")) return [{ name: "orders" }, { name: "orders_daily" }, { name: "customers" }];
    return { imported: ["orders"], skipped: [], failed: [{ name: "customers", message: "源表无访问权限" }] };
  });
  const select = (tree, name) => nodes(nodes(tree).find(node => node.type === "label" && text(node) === name)).find(node => node.type === "Checkbox");
  const button = (tree, name) => nodes(tree).find(node => node.type === "Button" && text(node) === name);
  const dialog = render();
  assert.equal(calls.length, 0);
  assert.equal(button(dialog, "导入新表").props["aria-label"], "导入新表：sales");
  dialog.props.onOpenChange(true);
  render();
  await new Promise(resolve => setImmediate(resolve));
  let tree = render();
  assert.equal(calls[0].url, "/metadata/spaces/space-A/unimported-tables");
  select(tree, "orders").props.onCheckedChange(true);
  nodes(tree).find(node => node.type === "Input").props.onChange({ target: { value: "custom" } });
  tree = render();
  assert.equal(select(tree, "orders"), undefined);
  select(tree, "customers").props.onCheckedChange(true);
  await button(render(), "导入所选 2 张表").props.onClick();
  assert.equal(calls[1].url, "/metadata/spaces/space-A/import-tables");
  assert.equal(calls[1].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[1].options.body), { tableNames: ["orders", "customers"] });
  tree = render();
  assert.ok(text(tree).includes("源表无访问权限"));
  assert.equal(select(tree, "customers").props.checked, true);
  nodes(tree).find(node => node.type === "Input").props.onChange({ target: { value: "" } });
  tree = render();
  assert.equal(select(tree, "orders"), undefined);
  assert.equal(select(tree, "orders_daily").props.checked, false);
});
