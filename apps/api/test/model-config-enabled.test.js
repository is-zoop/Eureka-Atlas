const assert = require("node:assert/strict");
const test = require("node:test");
const { prisma } = require("@flarex/database");
const { ModelConfigService } = require("../dist/model-config/model-config.service");

function makeService() {
  return new ModelConfigService(
    { encrypt: (v) => `enc:${v}`, decrypt: (v) => v.replace(/^enc:/, "") },
    { catalog: async () => [] },
    { apply: async (runtime) => runtime },
  );
}

test("available() queries only enabled models", async () => {
  const originalFindMany = prisma.modelConfig.findMany;
  const queries = [];
  prisma.modelConfig.findMany = async (args) => {
    queries.push(args);
    return [];
  };
  try {
    const result = await makeService().available();
    assert.deepEqual(result, []);
    assert.deepEqual(queries[0].where, { enabled: true });
  } finally {
    prisma.modelConfig.findMany = originalFindMany;
  }
});

test("updateModel() prevents disabling the active governance model and persists enabled toggles otherwise", async () => {
  const originalFindUnique = prisma.modelConfig.findUnique;
  const originalUpdate = prisma.modelConfig.update;
  const originalSetting = prisma.systemSetting.findUnique;
  const updates = [];
  prisma.modelConfig.findUnique = async ({ where }) => ({
    id: where.id,
    modelId: "deepseek-chat",
    protocol: "openai-completions",
    contextWindow: 128000,
    maxTokens: 16384,
    reasoning: false,
    enabled: true,
    headers: {},
    compat: {},
    cost: {},
  });
  prisma.modelConfig.update = async ({ where, data }) => {
    updates.push({ where, data });
    return { id: where.id, ...data };
  };
  prisma.systemSetting.findUnique = async () => ({ key: "active_ai_model_id", value: "active-1" });
  try {
    const service = makeService();
    await assert.rejects(
      service.updateModel("active-1", { enabled: false }),
      /切换当前 AI 建议模型/,
    );
    assert.equal(updates.length, 0);

    await service.updateModel("other-2", { enabled: false });
    assert.equal(updates.length, 1);
    assert.equal(updates[0].data.enabled, false);
  } finally {
    prisma.modelConfig.findUnique = originalFindUnique;
    prisma.modelConfig.update = originalUpdate;
    prisma.systemSetting.findUnique = originalSetting;
  }
});

test("setActive() and agentRuntime() reject disabled models", async () => {
  const service = makeService();
  service.model = async () => ({
    id: "disabled-1",
    modelId: "deepseek-chat",
    enabled: false,
    reasoning: false,
    maxTokens: 16384,
    provider: { name: "DeepSeek", authMode: "API_KEY", apiKeyEncrypted: "enc:k", headers: {} },
  });
  await assert.rejects(service.setActive("disabled-1"), /请先启用该模型/);
  await assert.rejects(service.agentRuntime("disabled-1"), /已停用/);
});
