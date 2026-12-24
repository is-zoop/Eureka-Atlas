const assert = require("node:assert/strict");
const test = require("node:test");
const { analyzeMetricFormula } = require("../dist/common/metric-formula");

const expression = "IF(data_type='amount', SUM(amount), IF(data_type IN ('num', 'rate'), SUM(arg1) / NULLIF(SUM(arg2), 0), NULL))";

test("distinguishes SQL literals, operators, and aggregate field references", () => {
  assert.deepEqual(analyzeMetricFormula(expression).columns, [
    { name: "data_type", aggregated: false },
    { name: "amount", aggregated: true },
    { name: "data_type", aggregated: false },
    { name: "arg1", aggregated: true },
    { name: "arg2", aggregated: true },
  ]);
  assert.deepEqual(analyzeMetricFormula('IF(data_type="amount", SUM(amount), NULL)').columns, [
    { name: "data_type", aggregated: false }, { name: "amount", aggregated: true },
  ]);
});

test("walks supported CASE, CAST, DISTINCT, boolean and null expressions", () => {
  const result = analyzeMetricFormula("ROUND(CAST(SUM(CASE WHEN data_type NOT IN ('num', 'rate') AND amount IS NOT NULL THEN amount ELSE 0 END) AS DECIMAL(38,18)), 2) / NULLIF(COUNT(DISTINCT shop), 0)");
  assert.deepEqual(result.columns, [
    { name: "data_type", aggregated: true }, { name: "amount", aggregated: true },
    { name: "amount", aggregated: true }, { name: "shop", aggregated: true },
  ]);
  assert.deepEqual(analyzeMetricFormula("SUM(IF(NOT (amount BETWEEN 1 AND 2) OR TRUE, -amount, 1e3)) + COUNT(*)").columns,
    [{ name: "amount", aggregated: true }, { name: "amount", aggregated: true }]);
});

test("does not inspect literal contents for SQL syntax or field names", () => {
  for (const literal of ["'SELECT; -- /* amount'", "'it''s amount'", '"say \\"amount\\""', "'it\\'s amount'"]) {
    assert.deepEqual(analyzeMetricFormula(`SUM(IF(data_type=${literal}, amount, 0))`).columns,
      [{ name: "data_type", aggregated: true }, { name: "amount", aggregated: true }]);
  }
});

test("rejects non-expression SQL, comments, subqueries, windows and unsupported functions", () => {
  for (const formula of [
    "SUM(amount); SELECT 1", "SUM(amount) -- comment", "SUM(amount) /* comment */", "SUM(amount) FROM other",
    "SUM(amount) WHERE TRUE", "SUM(amount) GROUP BY shop", "SUM(amount) ORDER BY shop", "SUM(amount) LIMIT 1",
    "SUM(amount) UNION SELECT 1", "SUM(amount), SUM(arg1)", "SUM(amount) AS injected",
    "(SELECT amount)", "SUM(amount) + (SELECT arg1 FROM other)", "SUM(amount) OVER ()",
    "unknown_fn(amount)", "schema.ROUND(amount)", "SUM(SUM(amount))", "other.amount", "*", "?", "SUM(amount",
  ]) assert.throws(() => analyzeMetricFormula(formula), undefined, formula);
});

test("requires the explicit false branch for MaxCompute IF", () => {
  assert.throws(() => analyzeMetricFormula("IF(data_type='amount', SUM(amount))"), /IF 函数需要三个参数/);
});
