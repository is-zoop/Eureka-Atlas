const assert = require("node:assert/strict");
const test = require("node:test");
const { MetricFormulaService } = require("../dist/governance/metric-formula.service");

const fields = [
  { id: "a", column: "a" },
  { id: "b", column: "B" },
  { id: "c", column: "C" },
  { id: "other", column: "other_field" },
];

test("resolves selected physical fields from a MaxCompute expression", () => {
  const result = new MetricFormulaService().validateAndResolve(
    "SUM(IF(a > 0, B, 0)) / SUM(C)",
    fields.slice(0, 3),
    fields,
  );
  assert.deepEqual(result.dependencies, [
    { meta_column_id: "a", column: "a" },
    { meta_column_id: "b", column: "B" },
    { meta_column_id: "c", column: "C" },
  ]);
  assert.equal(result.formula, "SUM(IF(a > 0, B, 0)) / SUM(C)");
});

test("rejects SQL statements and unselected physical fields", () => {
  const service = new MetricFormulaService();
  assert.throws(() => service.validateAndResolve("SELECT a", fields, fields));
  assert.throws(() => service.validateAndResolve("SUM(other_field)", fields.slice(0, 3), fields));
  assert.throws(() => service.validateAndResolve("SUM(a", fields, fields));
});

test("ignores literal words when resolving dependencies and preserves their case", () => {
  const service = new MetricFormulaService();
  const formula = "sum(IF(a IN ('other_field', 'sum', 'IF'), B, 0))";
  const result = service.validateAndResolve(formula, fields.slice(0, 2), fields);
  assert.equal(result.formula, formula);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.dependencies, [{ meta_column_id: "a", column: "a" }, { meta_column_id: "b", column: "B" }]);
  const doubleQuoted = 'SUM(IF(a="other_field", B, NULL))';
  assert.equal(service.validateAndResolve(doubleQuoted, fields.slice(0, 2), fields).formula, doubleQuoted);
  assert.equal(JSON.parse(JSON.stringify({ formula: doubleQuoted })).formula, doubleQuoted);
});

test("rejects actual unknown fields and functions during governance, not only at query time", () => {
  const service = new MetricFormulaService();
  for (const formula of ["SUM(missing)", "custom(a)", "SUM(a) OVER ()", "IF(a=1, SUM(B))", "SUM(a) FROM x", "SUM(a), SUM(B)"]) {
    assert.throws(() => service.validateAndResolve(formula, fields, fields), (error) => error.getResponse().code === "FORMULA_INVALID", formula);
  }
  // A word inside a string must not satisfy the requirement to reference a field.
  assert.throws(() => service.validateAndResolve("ROUND(1) + IF('a'='a', 1, 0)", fields, fields), /至少需要引用/);
  assert.deepEqual(service.validateAndResolve("SUM(`B`)", fields, fields).dependencies, [{ meta_column_id: "b", column: "B" }]);
});
