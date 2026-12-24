const assert = require("node:assert/strict");
const test = require("node:test");
const { createHmac } = require("node:crypto");

process.env.DATA_SOURCE_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const { CredentialCryptoService } = require("../dist/datasource/credential-crypto.service");
const { MaxComputeClient } = require("../dist/metadata/maxcompute.client");
const { normalizeType } = require("../dist/metadata/datasource-adapter");
const { DataSourceAdapterFactory } = require("../dist/metadata/database-adapters");
const { MetadataSyncService } = require("../dist/metadata/metadata-sync.service");
const { NotFoundException } = require("@nestjs/common");
const { Prisma, prisma } = require("@flarex/database");

function mockAssetList(t, { items = [], total = items.length, spaces = [], sources = [] } = {}) {
  const originals = { $queryRaw: prisma.$queryRaw, metaTable: prisma.metaTable, metaProject: prisma.metaProject, dataSource: prisma.dataSource };
  t.after(() => Object.assign(prisma, originals));
  const queries = [];
  prisma.$queryRaw = async (strings, ...values) => {
    const query = Prisma.sql(strings, ...values);
    queries.push(query);
    return query.sql.includes("AS total FROM assets") ? [{ total }] : items;
  };
  prisma.metaTable = {};
  prisma.metaProject = { findMany: async () => spaces.map(name => ({ name })) };
  prisma.dataSource = { findMany: async () => sources };
  return { service: new MetadataSyncService({}), queries };
}

test("encrypts credentials and detects modified ciphertext", () => {
  const crypto = new CredentialCryptoService();
  const ciphertext = crypto.encrypt("secret-value");
  assert.notEqual(ciphertext, "secret-value");
  assert.equal(crypto.decrypt(ciphertext), "secret-value");
  const modified = Buffer.from(ciphertext, "base64");
  modified[modified.length - 1] ^= 1;
  assert.throws(() => crypto.decrypt(modified.toString("base64")));
});

test("normalizes common relational database types", () => {
  assert.equal(normalizeType("varchar(255)"), "STRING");
  assert.equal(normalizeType("NUMBER(18,2)"), "DECIMAL");
  assert.equal(normalizeType("timestamp with time zone"), "DATETIME");
  assert.equal(normalizeType("bytea"), "BINARY");
});

test("recognizes native MaxCompute STRING without misclassifying complex types", () => {
  for (const type of ["string", "STRING", " String "]) assert.equal(normalizeType(type), "STRING");
  assert.equal(normalizeType("array<string>"), "UNKNOWN");
  assert.equal(normalizeType("map<string,string>"), "UNKNOWN");
  assert.equal(normalizeType("struct<name:string>"), "UNKNOWN");
});

test("MySQL uses explicit aliases for table and column metadata labels", async () => {
  const adapter = new DataSourceAdapterFactory().create({ type: "MYSQL", connectionConfig: {}, credentials: {} });
  const space = { name: "sales", catalog: "sales", schema: "" };
  adapter.pool = async (catalog) => {
    assert.equal(catalog, space.catalog);
    return {
      query: async (sql, values) => {
        assert.deepEqual(values, ["sales", "orders"]);
        const view = /FROM information_schema\.(tables|columns)/.exec(sql)[1];
        const rows = view === "tables"
          ? [{ TABLE_TYPE: "VIEW", TABLE_COMMENT: "订单" }]
          : [
              { COLUMN_NAME: "order_id", COLUMN_TYPE: "bigint unsigned", COLUMN_COMMENT: "订单号", IS_NULLABLE: "NO", COLUMN_DEFAULT: null, COLUMN_KEY: "PRI", CHARACTER_MAXIMUM_LENGTH: null, NUMERIC_PRECISION: 20, NUMERIC_SCALE: 0 },
              { COLUMN_NAME: "currency", COLUMN_TYPE: "varchar(3)", COLUMN_COMMENT: "", IS_NULLABLE: "YES", COLUMN_DEFAULT: "CNY", COLUMN_KEY: "", CHARACTER_MAXIMUM_LENGTH: 3, NUMERIC_PRECISION: null, NUMERIC_SCALE: null },
            ];
        // MySQL 8 returns the uppercase dictionary label unless SELECT names an alias.
        const aliases = new Map([...sql.matchAll(/([A-Z_]+) AS ([a-z_]+)/g)].map(([, column, alias]) => [column, alias]));
        return [rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [aliases.get(key) ?? key, value])))];
      },
      end: async () => {},
    };
  };

  const table = await adapter.getTableMetadata(space, "orders");
  assert.equal(table.type, "VIEW");
  assert.equal(table.comment, "订单");
  assert.deepEqual(table.columns.map(({ name, dataType }) => [name, dataType]), [["order_id", "bigint unsigned"], ["currency", "varchar(3)"]]);
  assert.equal(table.columns[0].isPrimaryKey, true);
  assert.equal(table.columns[0].comment, "订单号");
  assert.equal(table.columns[0].length, undefined);
  assert.equal(table.columns[0].scale, 0);
  assert.equal(table.columns[1].isNullable, true);
  assert.equal(table.columns[1].defaultValue, "CNY");
  assert.equal(table.columns[1].length, 3);
});

test("MySQL rejects unreadable or malformed columns before synchronization can save them", async () => {
  const adapter = new DataSourceAdapterFactory().create({ type: "MYSQL", connectionConfig: {}, credentials: {} });
  const space = { name: "sales", catalog: "sales", schema: "" };
  for (const columns of [[], [{ column_name: "", column_type: "int" }], [{ column_name: "id", column_type: "" }]]) {
    adapter.pool = async () => ({
      query: async (sql) => sql.includes("information_schema.tables") ? [[{ table_type: "BASE TABLE" }]] : [columns],
      end: async () => {},
    });
    await assert.rejects(adapter.getTableMetadata(space, "orders"), /字段/);
  }
});

test("parses table columns and partition keys without reading data", async () => {
  const client = new MaxComputeClient({ endpoint: "http://example.test/api", defaultProject: "paiwo_smart", accessKey: "ak", secretKey: "sk" });
  client.request = async () => ({ Table: { Name: "orders", Type: "TABLE", Comment: "orders", LastModifiedTime: "1735689600000", Schema: { Columns: { Column: [{ Name: "id", Type: "BIGINT", Comment: "identifier" }] }, PartitionKeys: { Column: { Name: "ds", Type: "STRING", Comment: "date" } } } } });
  const table = await client.getTable("orders");
  assert.deepEqual(table.columns.map((column) => [column.name, column.isPartition]), [["id", false], ["ds", true]]);
  assert.equal(table.comment, "orders");
  assert.equal(table.columns[1].normalizedType, "STRING");
});

test("parses MaxCompute schema XML nested inside a table response", async () => {
  const client = new MaxComputeClient({ endpoint: "http://example.test/api", defaultProject: "paiwo_smart", accessKey: "ak", secretKey: "sk" });
  client.request = async () => ({ Table: { Name: "orders", Schema: { "#text": "<Schema><Columns><Column><Name>id</Name><Type>BIGINT</Type></Column></Columns><PartitionKeys><Column><Name>ds</Name><Type>STRING</Type></Column></PartitionKeys></Schema>" } } });
  const table = await client.getTable("orders");
  assert.deepEqual(table.columns.map((column) => [column.name, column.dataType, column.isPartition]), [["id", "BIGINT", false], ["ds", "STRING", true]]);
});

test("parses MaxCompute schema JSON nested inside a table response", async () => {
  const client = new MaxComputeClient({ endpoint: "http://example.test/api", defaultProject: "paiwo_smart", accessKey: "ak", secretKey: "sk" });
  client.request = async () => ({ Table: { Name: "orders", Schema: { "@_format": "Json", "#text": JSON.stringify({ columns: [{ name: "id", type: "BIGINT", comment: "identifier" }], partitionKeys: [{ name: "ds", type: "STRING" }] }) } } });
  const table = await client.getTable("orders");
  assert.deepEqual(table.columns.map((column) => [column.name, column.dataType, column.isPartition]), [["id", "BIGINT", false], ["ds", "STRING", true]]);
});

test("collects paginated MaxCompute storage for the previous Shanghai calendar day", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-31T16:15:00Z") });
  const client = new MaxComputeClient({ region: "cn-shanghai" });
  const calls = [];
  client.openApiClient = () => ({
    listStorageTablesInfo: async (project, request) => {
      assert.equal(project, "sales");
      assert.equal(request.schema, "reporting");
      assert.equal(request.region, "cn-shanghai");
      assert.equal(request.date, "20261231");
      calls.push(request.pageNumber);
      const entries = request.pageNumber === 1 ? [
        { tableName: "orders", schemaName: "reporting", totalStorage: 1.5, totalStorageUnit: "GB" },
        { tableName: "orders", schemaName: "other", totalStorage: 100, totalStorageUnit: "GB" },
      ] : [{ tableName: "empty", schemaName: "reporting", totalStorage: 0, totalStorageUnit: "B" }];
      return { body: { httpCode: 200, data: { pageSize: 2, totalCount: 3, storageTableInfoList: entries } } };
    },
  });
  assert.deepEqual(await client.listTableStorage("sales", "reporting"), new Map([["orders", 1610612736n], ["empty", 0n]]));
  assert.deepEqual(calls, [1, 2]);
});

test("an empty MaxCompute daily response is an unavailable sample, not zero storage", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T19:00:00Z") });
  const client = new MaxComputeClient({ region: "cn-shanghai" });
  client.openApiClient = () => ({
    listStorageTablesInfo: async () => ({ body: { data: { totalCount: 0, storageTableInfoList: [] } } }),
  });
  await assert.rejects(client.listTableStorage("sales", ""), /尚未返回 2026-12-14/);
});

test("collects SQLite table and index pages together without treating views as tables", async (t) => {
  const { join } = require("node:path");
  const Database = require("better-sqlite3");
  const root = process.env.SQLITE_DATA_SOURCE_ROOT;
  process.env.SQLITE_DATA_SOURCE_ROOT = process.cwd();
  t.after(() => {
    if (root === undefined) delete process.env.SQLITE_DATA_SOURCE_ROOT;
    else process.env.SQLITE_DATA_SOURCE_ROOT = root;
  });
  const adapter = new DataSourceAdapterFactory().create({ type: "SQLITE", connectionConfig: { filePath: join(process.cwd(), "test.db") }, credentials: {} });
  const db = new Database(":memory:");
  db.exec("PRAGMA page_size = 4096; CREATE TABLE orders (id INTEGER PRIMARY KEY, amount INTEGER); CREATE INDEX amount_idx ON orders(amount); CREATE VIEW report AS SELECT * FROM orders");
  adapter.open = async () => db;
  assert.deepEqual(await adapter.listTableStorage(), new Map([["orders", 8192n]]));
});

test("signs the complete MaxCompute /api resource path", async () => {
  const originalFetch = global.fetch;
  try {
    global.fetch = async (url, options) => {
      assert.equal(String(url), "https://example.test/api/projects/paiwo_smart?curr_project=paiwo_smart");
      const date = options.headers.Date;
      const expected = createHmac("sha1", "sk").update(`GET\n\n\n${date}\n/projects/paiwo_smart?curr_project=paiwo_smart`).digest("base64");
      assert.equal(options.headers.Authorization, `ODPS ak:${expected}`);
      return { ok: true, status: 200, text: async () => "<Project><Name>paiwo_smart</Name></Project>" };
    };
    const client = new MaxComputeClient({ endpoint: "https://example.test/api", defaultProject: "paiwo_smart", accessKey: "ak", secretKey: "sk" });
    assert.equal((await client.getProject()).name, "paiwo_smart");
  } finally {
    global.fetch = originalFetch;
  }
});

test("asset list and detail use the same update time and semantic publisher", async (t) => {
  const semantics = [
    { id: "semantic-A", publishedBy: "member-B", publishedByName: "发布人乙", businessName: "订单明细", description: "已发布的订单业务描述" },
    { id: "semantic-old", publishedBy: "local-user", publishedByName: null, businessName: "历史订单", description: "" },
    null,
  ];
  const rows = semantics.map((semantic, i) => ({
    id: "table-" + i, name: "table_" + i, type: "MANAGED_TABLE", comment: null,
    sourceUpdatedAt: new Date("2026-09-01"), updatedAt: new Date("2026-09-02"),
    storageBytes: [9007199254740993n, 0n, null][i],
    metaProject: { name: "project", catalog: "project", schema: "project", dataSourceId: "source" },
    semantic, semanticPackage: null, governanceTasks: [], _count: { columns: 2 },
  }));
  const { service, queries } = mockAssetList(t, { items: rows.map(row => ({
    id: row.id,
    lastUpdatedBy: row.semantic?.publishedByName ?? null,
    businessName: row.semantic?.businessName ?? null,
    businessDescription: row.semantic?.description ?? null,
    storageBytes: row.storageBytes,
    updatedAt: row.sourceUpdatedAt,
  })) });
  prisma.metaTable.findUnique = async query => {
    assert.equal(query.include.semantic.select.publishedByName, true);
    return rows.find(row => row.id === query.where.id);
  };
  const list = await service.listTables({ sortBy: "storageBytes", sortDirection: "desc" });
  assert.match(queries[1].sql, /ORDER BY "storageBytes" DESC NULLS LAST/);
  assert.match(queries[1].sql, /COALESCE\(t\."sourceUpdatedAt", t\."updatedAt"\) AS "updatedAt"/);
  assert.deepEqual(list.items.map(item => item.lastUpdatedBy), ["发布人乙", null, null]);
  assert.deepEqual(list.items.map(item => item.businessName), ["订单明细", "历史订单", null]);
  assert.deepEqual(list.items.map(item => item.businessDescription), ["已发布的订单业务描述", "", null]);
  assert.deepEqual(list.items.map(item => item.storageBytes), ["9007199254740993", "0", null]);
  for (const item of list.items) {
    const detail = await service.getTable(item.id);
    assert.equal(detail.lastUpdatedBy, item.lastUpdatedBy);
    assert.equal(detail.updatedAt.toISOString(), item.updatedAt.toISOString());
  }
});

test("sync refreshes storage when the source schema is unchanged and keeps the last sample on collection failure", async (t) => {
  const space = { name: "sales", catalog: "sales", schema: "" };
  const modifiedAt = new Date("2026-12-11T00:00:00Z");
  const table = { id: "orders-id", name: "orders", status: "ACTIVE", sourceUpdatedAt: modifiedAt, updatedAt: modifiedAt, storageBytes: 128n };
  const original = { metaTable: prisma.metaTable, metaProject: prisma.metaProject, dataSource: prisma.dataSource, dataSourceSyncSpace: prisma.dataSourceSyncSpace };
  t.after(() => Object.assign(prisma, original));
  const writeStorage = t.mock.fn(async ({ data }) => Object.assign(table, data));
  const updateSource = t.mock.fn(async () => {});
  prisma.metaTable = { findMany: async () => [table], updateMany: async () => ({ count: 0 }), update: writeStorage };
  prisma.metaProject = { findUnique: async () => ({ id: "project" }), upsert: async () => ({ id: "project" }) };
  prisma.dataSource = { update: updateSource };
  prisma.dataSourceSyncSpace = { update: async () => {} };
  const service = new MetadataSyncService({ markSynced: async () => {} });
  const adapter = {
    listTables: async () => [{ name: "orders", updatedAt: modifiedAt }],
    listTableStorage: async () => new Map([["orders", 0n]]),
    getTableMetadata: async () => assert.fail("unchanged table schema should be skipped"),
  };
  await service.sync("source", [space], adapter, "");
  assert.equal(writeStorage.mock.callCount(), 1);
  assert.equal(table.storageBytes, 0n);
  assert.equal(table.updatedAt, modifiedAt);
  assert.equal(updateSource.mock.calls.at(-1).arguments[0].data.syncStatus, "SUCCEEDED");

  adapter.listTableStorage = async () => { throw new Error("read denied"); };
  await service.sync("source", [space], adapter, "");
  assert.equal(writeStorage.mock.callCount(), 1);
  assert.equal(table.storageBytes, 0n);
  assert.equal(updateSource.mock.calls.at(-1).arguments[0].data.syncStatus, "PARTIAL_FAILED");
});

test("refreshes one table from its stored source and commits the table and field changes together", async (t) => {
  const project = { id: "project", dataSourceId: "source", name: "sales / reporting", catalog: "sales", schema: "reporting" };
  const row = {
    id: "orders", name: "orders", metaProjectId: project.id, metaProject: project,
    semantic: { id: "published", publishedByName: "owner" }, semanticPackage: { id: "package" }, governanceTasks: [],
  };
  const source = { syncStatus: "IDLE" };
  const requests = [];
  const writes = [];
  const findMany = t.mock.fn(async ({ where }) => {
    assert.deepEqual(where, { metaTableId: "orders", status: "ACTIVE" });
    return [{ id: "retained", name: "order_id", length: null }, { id: "added", name: "currency", length: 4294967295n }];
  });
  const originals = { metaTable: prisma.metaTable, metaColumn: prisma.metaColumn, $transaction: prisma.$transaction };
  t.after(() => Object.assign(prisma, originals));
  prisma.metaTable = { findUnique: async ({ where }) => where.id === row.id ? row : null };
  prisma.metaColumn = { findMany };
  prisma.$transaction = async (operation) => operation({
    metaTable: {
      upsert: async (input) => {
        writes.push(input);
        assert.deepEqual(input.where.metaProjectId_name, { metaProjectId: project.id, name: "orders" });
        assert.equal(input.update.comment, null);
        Object.assign(row, input.update);
        return { id: row.id };
      },
    },
    metaColumn: {
      findMany: async () => [{ name: "order_id" }, { name: "old_status" }],
      updateMany: async (input) => {
        writes.push(input);
        assert.deepEqual(input.where, { metaTableId: "orders", status: "ACTIVE", name: { notIn: ["order_id", "currency"] } });
        assert.deepEqual(input.data, { status: "DEPRECATED" });
        return { count: 1 };
      },
      upsert: async (input) => { writes.push(input); },
    },
  });
  const service = new MetadataSyncService({
    getWithCredentials: async (id) => { assert.equal(id, "source"); return source; },
  }, {
    create: (connection) => {
      assert.equal(connection, source);
      return {
        getTableMetadata: async (space, name) => {
          requests.push({ space, name });
          return {
            name, type: "TABLE",
            columns: [
              { name: "order_id", dataType: "BIGINT", normalizedType: "INTEGER", isPartition: false },
              { name: "currency", dataType: "LONGTEXT", normalizedType: "STRING", isPartition: false, length: 4294967295 },
            ],
          };
        },
      };
    },
  });

  const result = await service.refreshTableSchema("orders");
  assert.deepEqual(requests, [{ space: { name: "sales / reporting", catalog: "sales", schema: "reporting" }, name: "orders" }]);
  assert.equal(writes.length, 4);
  assert.equal(writes[2].where.metaTableId_name.name, "order_id");
  assert.equal(writes[2].update.defaultValue, null);
  assert.equal(writes[3].create.ordinal, 1);
  assert.equal(writes[3].create.length, 4294967295n);
  assert.equal(result.table.governanceStatus, "COMPLETED");
  assert.equal(result.table.hasPackage, true);
  assert.deepEqual(result.columns.map(column => column.id), ["retained", "added"]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.columns)).map(column => column.length), [null, 4294967295]);
  assert.equal(findMany.mock.callCount(), 1);
});

test("a missing source table leaves local metadata intact and the refresh can be retried", async (t) => {
  const metaProject = { id: "project", dataSourceId: "source", name: "sales", catalog: "sales", schema: "" };
  const originals = { metaTable: prisma.metaTable, $transaction: prisma.$transaction };
  t.after(() => Object.assign(prisma, originals));
  prisma.metaTable = { findUnique: async () => ({ id: "orders", name: "orders", metaProject }) };
  const persist = t.mock.fn(async () => assert.fail("must not write metadata"));
  prisma.$transaction = persist;
  const readTable = t.mock.fn(async () => { throw new NotFoundException("源表不存在"); });
  const service = new MetadataSyncService({ getWithCredentials: async () => ({ syncStatus: "IDLE" }) }, {
    create: () => ({ getTableMetadata: readTable }),
  });
  await assert.rejects(service.refreshTableSchema("orders"), { name: "NotFoundException" });
  await assert.rejects(service.refreshTableSchema("orders"), { name: "NotFoundException" });
  assert.equal(readTable.mock.callCount(), 2);
  assert.equal(persist.mock.callCount(), 0);
});

test("lists and imports only the selected unimported tables in the requested data space", async (t) => {
  const space = { id: "space", dataSourceId: "rds", catalog: "sales", schema: "", name: "sales", description: null };
  const activeNames = new Set(["existing"]);
  const writes = [];
  const originals = { dataSourceSyncSpace: prisma.dataSourceSyncSpace, metaProject: prisma.metaProject, metaTable: prisma.metaTable, $transaction: prisma.$transaction };
  t.after(() => Object.assign(prisma, originals));
  prisma.dataSourceSyncSpace = { findUnique: async ({ where }) => where.id === space.id ? space : null };
  prisma.metaProject = {
    upsert: async ({ where }) => {
      assert.deepEqual(where.dataSourceId_name, { dataSourceId: "rds", name: "sales" });
      return { id: "project" };
    },
  };
  prisma.metaTable = {
    findMany: async ({ where, select }) => {
      assert.deepEqual(where, { status: "ACTIVE", metaProject: { dataSourceId: "rds", name: "sales", status: "ACTIVE" } });
      assert.deepEqual(select, { name: true });
      return [...activeNames].map(name => ({ name }));
    },
  };
  prisma.$transaction = async (operation) => operation({
    metaTable: {
      upsert: async ({ where }) => {
        const { metaProjectId, name } = where.metaProjectId_name;
        assert.equal(metaProjectId, "project");
        activeNames.add(name);
        writes.push(name);
        return { id: name };
      },
    },
    metaColumn: {
      findMany: async () => [],
      updateMany: async ({ where }) => {
        assert.ok(activeNames.has(where.metaTableId));
        return { count: 0 };
      },
      upsert: async ({ create }) => { assert.equal(create.name, "id"); },
    },
  });
  const remoteTables = ["existing", "import_me", "leave_unselected", "permission_denied"];
  const getTableMetadata = t.mock.fn(async (_space, name) => {
    if (name === "permission_denied") throw new NotFoundException("源表无访问权限");
    return { name, type: "TABLE", columns: [{ name: "id", dataType: "BIGINT", normalizedType: "INTEGER", isPartition: false }] };
  });
  const service = new MetadataSyncService({
    getWithCredentials: async (id) => { assert.equal(id, "rds"); return { syncStatus: "IDLE", region: "" }; },
  }, {
    create: () => ({
      listTables: async ({ catalog, schema }) => {
        assert.equal(catalog, "sales");
        assert.equal(schema, "");
        return remoteTables.map(name => ({ name }));
      },
      listTableStorage: async () => new Map([["import_me", 1024n]]),
      getTableMetadata,
    }),
  });

  const names = async () => (await service.listUnimportedTables("space")).map(table => table.name);
  assert.deepEqual(await names(), ["import_me", "leave_unselected", "permission_denied"]);
  assert.equal(getTableMetadata.mock.callCount(), 0);
  const result = await service.importTables("space", ["existing", "import_me", "permission_denied", "disappeared"]);
  assert.deepEqual(result.imported, ["import_me"]);
  assert.deepEqual(result.skipped, ["existing"]);
  assert.deepEqual(result.failed.map(failure => failure.name).sort(), ["disappeared", "permission_denied"]);
  assert.deepEqual(writes, ["import_me"]);
  assert.deepEqual(getTableMetadata.mock.calls.map(call => call.arguments[1]), ["import_me", "permission_denied"]);
  assert.deepEqual(await names(), ["leave_unselected", "permission_denied"]);
  assert.deepEqual(await service.importTables("space", ["import_me"]), { imported: [], skipped: ["import_me"], failed: [] });
  await assert.rejects(service.listUnimportedTables("wrong-space"), { name: "NotFoundException" });
});

test("submits MaxCompute SQL as a signed instance request", async () => {
  const originalFetch = global.fetch;
  const bodies = [];
  try {
    global.fetch = async (url, options) => {
      assert.equal(String(url), "https://example.test/api/projects/dw/instances?curr_project=dw");
      assert.equal(options.method, "POST");
      assert.equal(options.headers["Content-Type"], "application/xml");
      assert.match(options.body, /<Query><!\[CDATA\[SELECT 1;\]\]><\/Query>/);
      assert.match(options.body, /^<Instance><Job>/);
      assert.match(options.body, /<Config>.*<\/Config><Query>/);
      bodies.push(options.body);
      const date = options.headers.Date;
      const expected = createHmac("sha1", "sk").update(`POST\n\napplication/xml\n${date}\n/projects/dw/instances?curr_project=dw`).digest("base64");
      assert.equal(options.headers.Authorization, `ODPS ak:${expected}`);
      return { ok: true, status: 201, headers: { get: (name) => name === "location" ? "/projects/dw/instances/instance-1" : null }, text: async () => "" };
    };
    const client = new MaxComputeClient({ endpoint: "https://example.test/api", defaultProject: "dw", accessKey: "ak", secretKey: "sk", region: "cn-hangzhou" });
    assert.equal(await client.submitSql("SELECT 1;", "dw", "request-1"), "instance-1");
    assert.equal(await client.submitSql("SELECT 1;", "dw", "joined-1", true), "instance-1");
    assert.doesNotMatch(bodies[0], /odps\.task\.sql\.outerjoin\.ppd/);
    assert.match(bodies[1], /&quot;odps\.task\.sql\.outerjoin\.ppd&quot;:&quot;true&quot;/);
  } finally {
    global.fetch = originalFetch;
  }
});

test("paginates active tables and applies keyword, data space, and type filters", async (t) => {
  const filters = { spaces: ["paiwo_smart", "other_project"], sources: [{ id: "source-1", name: "MaxCompute" }], types: ["TABLE", "VIEW"] };
  const { service, queries } = mockAssetList(t, { ...filters, total: 125, items: [{ id: "table-125", name: "shop_sales", governanceStatus: "UNGOVERNED", columnCount: 8 }] });
  const result = await service.listTables({ q: "sales", space: "paiwo_smart", type: "TABLE", page: "99", pageSize: "999" });
  assert.equal(result.pageSize, 100); assert.equal(result.page, 2); assert.equal(result.totalPages, 2);
  assert.deepEqual(result.filters, filters);
  const filtersValues = ["paiwo_smart", "TABLE", "%sales%", "%sales%", "%sales%", "%sales%"];
  assert.deepEqual(queries[0].values, filtersValues);
  assert.deepEqual(queries[1].values, [...filtersValues, 100, 100]);
  assert.equal(result.items[0].governanceStatus, "UNGOVERNED");
});

test("searches published business names, descriptions, physical names and comments with the same count and item filters", async (t) => {
  const { service, queries } = mockAssetList(t, { items: [{ id: "table" }] });
  await service.listTables({ q: "  Sales_订单  ", space: "dw", sourceId: "source", type: "TABLE", governanceStatus: "COMPLETED" });
  const [count, items] = queries;
  for (const field of ["t.name", "t.comment", 's."businessName"', "s.description"]) {
    assert.ok(count.sql.includes(`${field} ILIKE ?`));
    assert.ok(items.sql.includes(`${field} ILIKE ?`));
  }
  assert.match(count.sql, /t\.status = 'ACTIVE' AND p\.status = 'ACTIVE'/);
  assert.match(count.sql, /WHERE "governanceStatus" = \?/);
  assert.deepEqual(count.values, ["dw", "source", "TABLE", ...Array(4).fill("%Sales\\_订单%"), "COMPLETED"]);
  assert.deepEqual(items.values, [...count.values, 20, 0]);
  await service.listTables({ q: "   " });
  assert.doesNotMatch(queries[2].sql, /ILIKE/);
});

test("returns an empty first page for a query with no matching tables", async (t) => {
  const { service } = mockAssetList(t);
  const result = await service.listTables({ page: "-2", pageSize: "0" });
  assert.equal(result.page, 1); assert.equal(result.pageSize, 20); assert.equal(result.totalPages, 1); assert.deepEqual(result.items, []);
});

test("sorts every displayed asset field before pagination and ignores unknown sort keys", async (t) => {
  const { service, queries } = mockAssetList(t, { total: 4, items: [{ id: "table" }] });
  const sorts = {
    name: "name", businessDescription: `NULLIF("businessDescription", '')`, space: "space", type: "type",
    columnCount: '"columnCount"', storageBytes: '"storageBytes"', updatedAt: '"updatedAt"',
    lastUpdatedBy: `NULLIF("lastUpdatedBy", '')`, governanceStatus: `CASE "governanceStatus" WHEN 'UNGOVERNED' THEN 0 WHEN 'DRAFT' THEN 1 ELSE 2 END`,
  };
  for (const [sortBy, sql] of Object.entries(sorts)) {
    for (const sortDirection of ["asc", "desc"]) {
      await service.listTables({ sortBy, sortDirection, page: 2, pageSize: 2 });
      const query = queries.at(-1);
      assert.ok(query.sql.includes(`ORDER BY ${sql} ${sortDirection.toUpperCase()} NULLS LAST, space ASC, name ASC, id ASC`));
      assert.deepEqual(query.values, [2, 2]);
    }
  }
  await service.listTables({ sortBy: "constructor", sortDirection: "desc" });
  assert.match(queries.at(-1).sql, /ORDER BY\s+space ASC, name ASC, id ASC/);
});

test("reads MaxCompute task results with a signed result parameter", async () => {
  const originalFetch = global.fetch;
  try {
    global.fetch = async (url, options) => {
      assert.equal(String(url), "https://example.test/api/projects/dw/instances/instance-1?curr_project=dw&result");
      const date = options.headers.Date;
      const expected = createHmac("sha1", "sk").update(`GET\n\n\n${date}\n/projects/dw/instances/instance-1?curr_project=dw&result`).digest("base64");
      assert.equal(options.headers.Authorization, `ODPS ak:${expected}`);
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '<TaskResults><TaskResult><Result format="text">value</Result></TaskResult></TaskResults>' };
    };
    const client = new MaxComputeClient({ endpoint: "https://example.test/api", defaultProject: "dw", accessKey: "ak", secretKey: "sk", region: "cn-hangzhou" });
    assert.equal(await client.getInstanceResult("instance-1", "dw"), "value");
  } finally {
    global.fetch = originalFetch;
  }
});
