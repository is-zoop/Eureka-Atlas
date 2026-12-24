const test = require("node:test");
const assert = require("node:assert/strict");
const { prisma, Prisma } = require("@flarex/database");
const { DashboardService } = require("../dist/metadata/dashboard.service");

function captureQueries(t) {
  const original = prisma.$queryRaw;
  const queries = [];
  prisma.$queryRaw = async (strings, ...values) => {
    queries.push(Prisma.sql(strings, ...values));
    return [];
  };
  t.after(() => { prisma.$queryRaw = original; });
  return queries;
}

test("dashboard counts distinct published bindings on active assets and keeps byte totals exact", async t => {
  const queries = captureQueries(t);
  await new DashboardService().overview();
  const sql = queries[0].sql;
  assert.match(sql, /t.status = 'ACTIVE' AND p.status = 'ACTIVE'/);
  assert.match(sql, /d.status = 'PUBLISHED' AND c.status = 'ACTIVE'/);
  assert.match(sql, /m.status = 'PUBLISHED'/);
  assert.match(sql, /SELECT DISTINCT a."spaceId", b\.\*/);
  assert.match(sql, /a."governanceStatus" = 'COMPLETED'/);
  assert.match(sql, /THEN t."storageBytes" END/);
  assert.match(sql, /sum\("storageBytes"\)::text/);
  assert.match(sql, /rank <= 3 AND "storageBytes" IS NOT NULL/);
});

test("dashboard drilldown parameterizes scope and search, validates sort columns, and ranks before filtering", async t => {
  const queries = captureQueries(t);
  const service = new DashboardService();
  await service.tables({ sourceId: "source-id", spaceId: "space-id", termId: "term-id", q: "exact_%", filter: "others", sort: "unknown-column", direction: "invalid" });
  const { sql, values } = queries[0];
  for (const value of ["source-id", "space-id", "term-id", "exact_%"]) {
    assert.ok(values.includes(value));
    assert.ok(!sql.includes(value));
  }
  assert.ok(sql.indexOf("row_number()") < sql.indexOf("rank > 3"));
  assert.doesNotMatch(sql, /unknown-column|invalid/);
  assert.match(sql, /ORDER BY f\."storageBytes" DESC NULLS LAST, id/);
  await service.tables({ filter: "missing", sort: "metrics", direction: "asc" });
  const missing = queries[1].sql;
  assert.match(missing, /type = 'TABLE' AND "storageBytes" IS NULL/);
  assert.match(missing, /ORDER BY metrics ASC NULLS LAST, id/);
});
