const assert = require("node:assert/strict");
const test = require("node:test");
const { normalizeAiMetricFormula } = require("../dist/governance/ai-metric-formula");
const { MetricFormulaService } = require("../dist/governance/metric-formula.service");

const fields = ["repeat_order_count", "repeat_member_count", "member_repeat_rate", "member_paid_amount", "member_paid_count", "paybyrcnt", "payamt", "has_purchase_uby_cnt", "store_repeat_rate", "member_repeat_amount"].map(column => ({ id: column, column }));

test("the eight reported formulas lose their formatting backticks and pass field/syntax validation", () => {
  const formulas = [
    "`SUM(`repeat_order_count`) / NULLIF(SUM(`repeat_member_count`), 0)`",
    "`SUM(`repeat_member_count`) / NULLIF(SUM(`repeat_member_count/member_repeat_rate`), 0)`",
    "`SUM(`member_paid_amount`) / NULLIF(SUM(`member_paid_count`), 0)`",
    "`SUM(`member_paid_count`) / NULLIF(SUM(`payByrCnt`), 0)`",
    "`SUM(`member_paid_amount`) / NULLIF(SUM(`payAmt`), 0)`",
    "`SUM(`has_purchase_uby_cnt`) / NULLIF(SUM(`has_purchase_uby_cnt/store_repeat_rate`), 0)`",
    "`SUM(`member_repeat_amount`) / NULLIF(SUM(`repeat_member_count`), 0)`",
    "`SUM(`payAmt`) / NULLIF(SUM(`payByrCnt`), 0)`",
  ];
  for (const formula of formulas) {
    const normalized = normalizeAiMetricFormula(formula);
    assert.equal(normalized, formula.replaceAll("`", ""));
    assert.equal(new MetricFormulaService().validateAndResolve(normalized, fields, fields).formula, normalized);
  }
});

test("SQL Markdown fences are removed without discarding the formula or changing whitespace within it", () => {
  for (const language of ["", "sql", "SQL", "hive", "maxcompute", "odps"]) {
    const expression = "SUM(member_paid_amount)\n  / NULLIF(SUM(member_paid_count), 0)";
    assert.equal(normalizeAiMetricFormula("```" + language + "\n" + expression + "\n```"), expression);
  }
  assert.equal(normalizeAiMetricFormula("```sql\r\nSUM(`payamt`)\r\n```"), "SUM(payamt)");
});

test("SQL string contents, including literal backticks, doubled quotes and escaped quotes are unchanged", () => {
  for (const literal of ["'a`b'", '"a`b"', "'it''s `text`'", "'it\\'s `text`'", '"say \\"`text`\\""']) {
    const formula = `\`SUM(IF(\`payamt\` > 0, ${literal}, 0))\``;
    assert.equal(normalizeAiMetricFormula(formula), `SUM(IF(payamt > 0, ${literal}, 0))`);
  }
});

test("normalization never fixes missing fields, missing parentheses, SQL injection or business calculations", () => {
  const service = new MetricFormulaService();
  for (const formula of ["`SUM(`missing`)`", "`SUM(`payamt`)` ; DROP TABLE x", "```sql\nSUM(`payamt`\n```", "`custom(`payamt`)`", "`SUM(`pay amt`)`", "`IF(payamt > 0, SUM(payamt))`", "`SELECT payamt FROM x`", "`SUM(payamt) -- comment`", "`SUM(payamt), SUM(paybyrcnt)`"]) {
    assert.throws(() => service.validateAndResolve(normalizeAiMetricFormula(formula), fields, fields), undefined, formula);
  }
});
