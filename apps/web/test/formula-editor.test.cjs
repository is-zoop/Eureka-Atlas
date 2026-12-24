/* eslint-disable @typescript-eslint/no-require-imports -- Exercise CodeMirror configuration without a browser. */
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { EditorState } = require("@codemirror/state");
const viewModule = require("@codemirror/view");
const autocompleteModule = require("@codemirror/autocomplete");

const source = fs.readFileSync(path.join(__dirname, "../components/governance/formula-editor.tsx"), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function flatten(tree) {
  if (Array.isArray(tree)) return tree.flatMap(flatten);
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...flatten(tree.props?.children)];
}

function harness() {
  const themes = [], effects = [], views = [], completionConfigs = [];
  const EditorView = new Proxy(viewModule.EditorView, {
    get(target, key) {
      if (key === "theme") return spec => { themes.push(spec); return target.theme(spec); };
      return Reflect.get(target, key);
    },
    construct(_target, [config]) {
      const view = { ...config, destroy() {}, dispatch(transaction) { this.state = transaction.state ?? this.state.update(transaction).state; } };
      views.push(view);
      return view;
    },
  });
  const localRequire = name => {
    if (name === "react") return { useEffect: effect => effects.push(effect), useRef: current => ({ current }) };
    if (name === "@codemirror/view") return { ...viewModule, EditorView };
    if (name === "@codemirror/autocomplete") return { ...autocompleteModule, autocompletion(config) { completionConfigs.push(config); return autocompleteModule.autocompletion(config); } };
    if (name === "@/components/ui/tooltip") return { Tooltip: "Tooltip", TooltipContent: "TooltipContent", TooltipProvider: "TooltipProvider", TooltipTrigger: "TooltipTrigger" };
    return require(name);
  };
  const mod = { exports: {} };
  new Function("module", "exports", "require", code)(mod, mod.exports, localRequire);
  return {
    themes, completionConfigs,
    render(component, props) {
      const tree = mod.exports[component](props);
      for (const item of flatten(tree)) if (item.props?.ref) item.props.ref.current = {};
      for (const effect of effects) effect();
      return { tree, view: views.at(-1) };
    },
  };
}

test("formula display and input use the same readable monospace typography on the actual scroller", () => {
  const { themes } = harness();
  for (const theme of themes) {
    assert.equal(theme[".cm-scroller"].fontFamily, "var(--font-mono)");
    assert.equal(theme[".cm-scroller"].fontSize, "14px");
    assert.equal(theme[".cm-scroller"].lineHeight, "24px");
    assert.equal(theme[".cm-scroller"].fontVariantLigatures, "none");
    assert.equal(theme["&"].height, undefined, "fixed heights must not clip multiline formulas");
  }
});

test("completion spacing overrides the full CodeMirror base selector and scrolls a single bounded list", () => {
  const theme = harness().themes[0];
  const list = theme[".cm-tooltip.cm-tooltip-autocomplete > ul"];
  const item = theme[".cm-tooltip.cm-tooltip-autocomplete > ul > li"];
  assert.equal(list.fontFamily, "var(--font-mono)");
  assert.equal(list.fontSize, "14px");
  assert.equal(list.maxHeight, "280px");
  assert.equal(list.overflowY, "auto");
  assert.ok(list.maxWidth.includes("100vw"));
  assert.equal(item.minHeight, "34px");
  assert.equal(item.lineHeight, "24px");
  assert.equal(item.padding, "5px 10px");
  assert.equal(theme[".cm-tooltip-autocomplete .cm-completionDetail"].flexShrink, "0");
});

test("read-only display wraps long formulas without changing the formula text", () => {
  const value = "IF(data_type = 'amount',\n  SUM(sls_xq_data_value),\n  SUM(arg1) / NULLIF(SUM(arg2), 0))";
  const { tree, view } = harness().render("FormulaDisplay", { value });
  assert.equal(view.state.doc.toString(), value);
  assert.equal(view.state.facet(EditorState.readOnly), true);
  assert.ok(view.state.facet(viewModule.EditorView.contentAttributes).some(attrs => attrs.class === "cm-lineWrapping"));
  const tooltip = flatten(tree).find(item => item.type === "TooltipContent");
  assert.match(tooltip.props.className, /font-mono.*leading-6/);
  assert.equal(tooltip.props.children, value);
});

test("formula input remains editable and grows rather than clipping its content", () => {
  const value = "SUM(sls_acture_amt) / NULLIF(SUM(sls_uv), 0)";
  const { tree, view } = harness().render("FormulaEditor", { value, onChange() {}, fields: [], insertion: null });
  assert.equal(view.state.doc.toString(), value);
  assert.equal(view.state.facet(EditorState.readOnly), false);
  assert.ok(flatten(tree).some(item => /min-h-9/.test(item.props?.className ?? "")));
});

test("IN is offered as an operator alongside existing function and field completions", () => {
  const ui = harness();
  const { view } = ui.render("FormulaEditor", { value: "IN", onChange() {}, fields: [{ id: "shop", name: "shop_fin_name", dataType: "string" }], insertion: null });
  const result = ui.completionConfigs[0].override[0](new autocompleteModule.CompletionContext(view.state, 2, false));
  const option = result.options.find(item => item.label === "IN");
  assert.equal(option.type, "keyword");
  assert.equal(option.detail, "集合判断");
  assert.match(option.info, /data_type IN \('num', 'rate'\)/);
  assert.equal(result.options.find(item => item.label === "MIN").apply, "MIN()");
  assert.equal(result.options.find(item => item.label === "shop_fin_name").type, "variable");
});

test("IN completion preserves its left operand and places the cursor inside the value list", () => {
  for (const value of ["IN", "data_type I", "data_type IN", "data_type in", "data_type NOT IN"]) {
    const ui = harness();
    const { view } = ui.render("FormulaEditor", { value, onChange() {}, fields: [], insertion: null });
    const result = ui.completionConfigs[0].override[0](new autocompleteModule.CompletionContext(view.state, value.length, false));
    const option = result.options.find(item => item.label === "IN");
    option.apply(view, option, result.from, value.length);
    const expected = value.slice(0, result.from) + "IN ()";
    assert.equal(view.state.doc.toString(), expected);
    assert.equal(view.state.selection.main.empty, true);
    assert.equal(view.state.selection.main.head, expected.length - 1);
  }
});
