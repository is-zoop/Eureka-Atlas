"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Cable, ChevronDown, LoaderCircle, Plus, RefreshCw, RotateCcw, Save, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { AskPromptSettings } from "@/components/models/ask-prompt-settings";
import { PiCatalogSync } from "@/components/models/pi-catalog-sync";
import { ProviderIcon } from "@/components/models/provider-icon";
import { SubscriptionSettings, type SubscriptionModel } from "@/components/models/subscription-settings";
import { FloatingAlert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type Model = {
  id: string;
  modelId: string;
  displayName: string | null;
  protocol: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  enabled: boolean;
  lastTestStatus: "UNTESTED" | "SUCCEEDED" | "FAILED";
  lastTestLatencyMs: number | null;
};
type Provider = {
  id: string;
  name: string;
  kind: "BUILTIN" | "CUSTOM";
  builtinId: string | null;
  protocol: string;
  baseUrl: string | null;
  hasApiKey: boolean;
  authMode: "API_KEY" | "OAUTH";
  hasSubscription: boolean;
  models: Model[];
};
type CatalogModel = { id: string; name: string; api: string; contextWindow: number; maxTokens: number; reasoning: boolean };
type CatalogProvider = { id: string; name: string; oauthName: string | null; hasApiKey: boolean; models: CatalogModel[] };
type ProviderDraft = { authMode: "API_KEY" | "OAUTH"; name: string; kind: "BUILTIN" | "CUSTOM"; builtinId: string; protocol: string; baseUrl: string; apiKey: string };
type ModelDraft = { modelId: string; displayName: string; protocol: string; contextWindow: string; maxTokens: string; reasoning: boolean };
type PromptSetting = { prompt: string; defaultPrompt: string; customized: boolean };
type AvailableModel = { id: string; modelId: string; displayName: string; providerName: string; testStatus: string };
type ActiveModel = { activeModelId: string | null; activeModel: AvailableModel | null };

type ModelRow = {
  key: string;
  modelId: string;
  displayName: string;
  protocol: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  enabled: boolean;
  inCatalog: boolean;
  lastTestStatus: "UNTESTED" | "SUCCEEDED" | "FAILED";
  lastTestLatencyMs: number | null;
  saved: Model | null;
};

const protocols = ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"];
const protocolOptions = protocols.map((value) => ({ value, label: value }));
const mask = "••••••••";
const blankProvider = (): ProviderDraft => ({ authMode: "API_KEY", name: "", kind: "CUSTOM", builtinId: "", protocol: protocols[0], baseUrl: "", apiKey: "" });
const blankModel = (protocol = protocols[0]): ModelDraft => ({ modelId: "", displayName: "", protocol, contextWindow: "128000", maxTokens: "16384", reasoning: false });
const formatTokens = (count: number) => (count >= 1000 ? `${Math.round(count / 1000)}K` : String(count));
const loadModelConfiguration = () => Promise.all([api<Provider[]>("/models"), api<CatalogProvider[]>("/models/builtin-catalog")]);

function draftFromProvider(item: Provider): ProviderDraft {
  return {
    authMode: item.authMode,
    name: item.name,
    kind: item.kind,
    builtinId: item.builtinId ?? "",
    protocol: item.protocol,
    baseUrl: item.baseUrl ?? "",
    apiKey: item.hasApiKey ? mask : "",
  };
}

export default function ModelsPage() {
  const [tab, setTab] = useState("models");
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [catalog, setCatalog] = useState<CatalogProvider[]>([]);
  const [providerId, setProviderId] = useState<string | undefined>();
  const [subscriptionCatalog, setSubscriptionCatalog] = useState<SubscriptionModel[]>([]);
  const [expandedModelId, setExpandedModelId] = useState<string | undefined>();
  const [providerDraft, setProviderDraft] = useState<ProviderDraft>(blankProvider());
  const [modelDraft, setModelDraft] = useState<ModelDraft>(blankModel());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modelDialogOpen, setModelDialogOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [providerQuery, setProviderQuery] = useState("");
  const [modelQuery, setModelQuery] = useState("");
  const [modelFilter, setModelFilter] = useState<"all" | "enabled">("all");
  const [working, setWorking] = useState(false);
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const provider = providers.find((item) => item.id === providerId);
  const expandedModel = provider?.models.find((item) => item.id === expandedModelId);
  const builtin = catalog.find((item) => item.id === providerDraft.builtinId);

  const pickerMatches = useMemo(
    () => catalog.filter((item) => `${item.id} ${item.name} ${item.oauthName ?? ""}`.toLowerCase().includes(pickerQuery.trim().toLowerCase())),
    [catalog, pickerQuery],
  );
  const filteredProviders = useMemo(
    () => providers.filter((item) => item.name.toLowerCase().includes(providerQuery.trim().toLowerCase())),
    [providers, providerQuery],
  );

  const load = useCallback(async () => {
    try {
      const [nextProviders, nextCatalog] = await loadModelConfiguration();
      setProviders(nextProviders);
      setCatalog(nextCatalog);
      return nextProviders;
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "无法加载模型配置" });
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    void loadModelConfiguration()
      .then(([nextProviders, nextCatalog]) => {
        if (disposed) return;
        setProviders(nextProviders);
        setCatalog(nextCatalog);
        if (nextProviders.length > 0) {
          setProviderId(nextProviders[0].id);
          setProviderDraft(draftFromProvider(nextProviders[0]));
        }
      })
      .catch((error: Error) => {
        if (!disposed) setMessage({ error: true, text: error.message });
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => { disposed = true; };
  }, []);

  const modelRows = useMemo<ModelRow[]>(() => {
    if (!provider) return [];
    const savedByModelId = new Map(provider.models.map((item) => [item.modelId, item]));
    const rows: ModelRow[] = [];
    const seen = new Set<string>();

    if (provider.kind === "BUILTIN") {
      const sourceModels = provider.authMode === "OAUTH"
        ? subscriptionCatalog
        : catalog.find((item) => item.id === provider.builtinId)?.models ?? [];
      for (const item of sourceModels) {
        seen.add(item.id);
        const saved = savedByModelId.get(item.id) ?? null;
        rows.push({
          key: item.id,
          modelId: item.id,
          displayName: saved?.displayName || item.name || item.id,
          protocol: saved?.protocol || item.api || provider.protocol,
          contextWindow: saved?.contextWindow ?? item.contextWindow,
          maxTokens: saved?.maxTokens ?? item.maxTokens,
          reasoning: saved?.reasoning ?? item.reasoning,
          enabled: saved ? saved.enabled : false,
          inCatalog: true,
          lastTestStatus: saved?.lastTestStatus ?? "UNTESTED",
          lastTestLatencyMs: saved?.lastTestLatencyMs ?? null,
          saved,
        });
      }
    }

    for (const saved of provider.models) {
      if (seen.has(saved.modelId)) continue;
      rows.push({
        key: saved.modelId,
        modelId: saved.modelId,
        displayName: saved.displayName || saved.modelId,
        protocol: saved.protocol,
        contextWindow: saved.contextWindow,
        maxTokens: saved.maxTokens,
        reasoning: saved.reasoning,
        enabled: saved.enabled,
        inCatalog: false,
        lastTestStatus: saved.lastTestStatus,
        lastTestLatencyMs: saved.lastTestLatencyMs,
        saved,
      });
    }

    return rows.sort((left, right) => {
      if (left.enabled !== right.enabled) return Number(right.enabled) - Number(left.enabled);
      return left.displayName.localeCompare(right.displayName, undefined, { numeric: true });
    });
  }, [provider, catalog, subscriptionCatalog]);

  const enabledRowsCount = useMemo(() => modelRows.filter((row) => row.enabled).length, [modelRows]);
  const visibleModelRows = useMemo(() => {
    const keyword = modelQuery.trim().toLowerCase();
    return modelRows.filter((row) => {
      if (modelFilter === "enabled" && !row.enabled) return false;
      if (!keyword) return true;
      return `${row.displayName} ${row.modelId}`.toLowerCase().includes(keyword);
    });
  }, [modelRows, modelFilter, modelQuery]);

  const selectProvider = (item: Provider) => {
    setSubscriptionCatalog([]);
    setProviderDraft(draftFromProvider(item));
    setProviderId(item.id);
    setExpandedModelId(undefined);
    setModelQuery("");
    setModelFilter("all");
  };

  const toggleExpandModel = (item: Model) => {
    if (expandedModelId === item.id) {
      setExpandedModelId(undefined);
      return;
    }
    setModelDraft({
      modelId: item.modelId,
      displayName: item.displayName ?? "",
      protocol: item.protocol,
      contextWindow: String(item.contextWindow),
      maxTokens: String(item.maxTokens),
      reasoning: item.reasoning,
    });
    setExpandedModelId(item.id);
  };

  const saveProvider = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    try {
      const body = {
        ...providerDraft,
        apiKey: providerDraft.apiKey === mask ? undefined : providerDraft.apiKey,
        protocol: providerDraft.kind === "BUILTIN" ? builtin?.models[0]?.api ?? providerDraft.protocol : providerDraft.protocol,
        headers: {},
        compat: {},
      };
      const saved = await api<Provider>(provider ? "/models/providers/" + provider.id : "/models/providers", {
        method: provider ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      await load();
      setProviderId(saved.id);
      setExpandedModelId(undefined);
      setProviderDraft(draftFromProvider(saved));
      setMessage({ error: false, text: "模型供应商已保存。" });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "保存失败" });
    } finally {
      setWorking(false);
    }
  };

  const toggleModelEnabled = async (row: ModelRow, nextEnabled: boolean) => {
    if (!provider) return;
    setTogglingKey(row.key);
    try {
      if (row.saved) {
        await api<Model>("/models/model-configs/" + row.saved.id, {
          method: "PATCH",
          body: JSON.stringify({ enabled: nextEnabled }),
        });
        if (!nextEnabled && expandedModelId === row.saved.id) setExpandedModelId(undefined);
      } else if (nextEnabled) {
        await api<Model>("/models/providers/" + provider.id + "/models", {
          method: "POST",
          body: JSON.stringify({
            modelId: row.modelId,
            displayName: row.displayName,
            protocol: row.protocol,
            contextWindow: row.contextWindow,
            maxTokens: row.maxTokens,
            reasoning: row.reasoning,
            enabled: true,
            headers: {},
            compat: {},
            cost: {},
          }),
        });
      }
      await load();
      setMessage({ error: false, text: `${nextEnabled ? "已启用" : "已停用"}「${row.displayName}」。` });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "更新模型状态失败" });
    } finally {
      setTogglingKey(null);
    }
  };

  const saveModel = async (event: FormEvent, editingModel?: Model) => {
    event.preventDefault();
    if (!provider) return;
    const target = editingModel ?? expandedModel;
    const editing = Boolean(target);
    setWorking(true);
    try {
      const body = JSON.stringify({
        ...modelDraft,
        contextWindow: Number(modelDraft.contextWindow),
        maxTokens: Number(modelDraft.maxTokens),
        enabled: true,
        headers: {},
        compat: {},
        cost: {},
      });
      const saved = await api<Model>(editing ? "/models/model-configs/" + target!.id : "/models/providers/" + provider.id + "/models", {
        method: editing ? "PATCH" : "POST",
        body,
      });
      await load();
      if (editing) setExpandedModelId(saved.id);
      setModelDialogOpen(false);
      setMessage({ error: false, text: "模型参数已保存。" });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "保存失败" });
    } finally {
      setWorking(false);
    }
  };

  const deleteProvider = async () => {
    if (!provider || !confirm(`删除“${provider.name}”及其所有模型？`)) return;
    try {
      await api("/models/providers/" + provider.id, { method: "DELETE" });
      const next = await load();
      setExpandedModelId(undefined);
      if (next && next.length > 0) {
        setProviderId(next[0].id);
        setProviderDraft(draftFromProvider(next[0]));
      } else {
        setProviderId(undefined);
      }
      setMessage({ error: false, text: "模型供应商已删除。" });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "删除失败" });
    }
  };

  const deleteModel = async (target: Model) => {
    if (!confirm(`删除模型“${target.displayName || target.modelId}”？`)) return;
    try {
      await api("/models/model-configs/" + target.id, { method: "DELETE" });
      await load();
      if (expandedModelId === target.id) setExpandedModelId(undefined);
      setMessage({ error: false, text: "模型已删除。" });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "删除失败" });
    }
  };

  const testModel = async (target: Model) => {
    setTestingModelId(target.id);
    try {
      const result = await api<{ ok: boolean; latencyMs: number; error?: string }>("/models/model-configs/" + target.id + "/test", { method: "POST" });
      await load();
      setMessage({
        error: !result.ok,
        text: result.ok ? `「${target.displayName || target.modelId}」连接成功，耗时 ${result.latencyMs} ms。` : result.error ?? "连接测试失败",
      });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "连接测试失败" });
    } finally {
      setTestingModelId(null);
    }
  };

  const discover = async () => {
    if (!provider) return;
    setWorking(true);
    try {
      const result = await api<{ models: Array<{ id: string; name?: string }> }>("/models/providers/" + provider.id + "/discover", { method: "POST" });
      const additions = result.models.filter((item) => !provider.models.some((saved) => saved.modelId === item.id));
      if (!additions.length) {
        setMessage({ error: false, text: "端点模型已是最新，暂无新增模型。" });
        return;
      }
      if (!confirm(`发现 ${additions.length} 个新模型，确认同步到列表？（默认未启用，可按需开启）`)) return;
      await Promise.all(
        additions.map((item) =>
          api("/models/providers/" + provider.id + "/models", {
            method: "POST",
            body: JSON.stringify({
              modelId: item.id,
              displayName: item.name ?? item.id,
              protocol: provider.protocol,
              contextWindow: 128000,
              maxTokens: 16384,
              reasoning: false,
              enabled: false,
              headers: {},
              compat: {},
              cost: {},
            }),
          }),
        ),
      );
      await load();
      setMessage({ error: false, text: `已同步 ${additions.length} 个模型（默认未启用，可按需开启）。` });
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "模型发现失败" });
    } finally {
      setWorking(false);
    }
  };

  const chooseBuiltin = (item: CatalogProvider) => {
    setProviderDraft({ ...blankProvider(), name: item.name, kind: "BUILTIN", builtinId: item.id, protocol: item.models[0]?.api ?? protocols[0] });
    setProviderId("");
    setExpandedModelId(undefined);
    setPickerOpen(false);
  };
  const chooseSubscription = (item: CatalogProvider) => {
    setProviderDraft({ ...blankProvider(), name: `${item.oauthName} · 订阅`, kind: "BUILTIN", authMode: "OAUTH", builtinId: item.id, protocol: item.models[0]?.api ?? protocols[0] });
    setSubscriptionCatalog([]);
    setProviderId("");
    setExpandedModelId(undefined);
    setPickerOpen(false);
  };
  const chooseCustom = () => {
    setProviderDraft(blankProvider());
    setProviderId("");
    setExpandedModelId(undefined);
    setPickerOpen(false);
  };

  return (
    <main className="flex min-h-0 flex-col lg:h-[calc(100dvh-32px)]">
      {message && <FloatingAlert key={message.text} type={message.error ? "error" : "success"}>{message.text}</FloatingAlert>}

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-3">
        {/* Unified Topbar Card (matches IntegrationsTabs) */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--ea-border-default)] bg-white px-4 py-2.5">
          <TabsList>
            <TabsTrigger value="models">模型配置</TabsTrigger>
            <TabsTrigger value="prompt">AI 提示词</TabsTrigger>
          </TabsList>
          {tab === "models" && (
            <PiCatalogSync
              onUpdated={async () => {
                await load();
                setCatalogRevision((value) => value + 1);
              }}
            />
          )}
        </header>

        {/* TAB 1: MODEL CONFIGURATION */}
        <TabsContent value="models" className="mt-0 min-h-0 flex-1">
          <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[272px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
            {/* Left Provider Directory Card */}
            <Card className="flex max-h-80 min-h-0 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] shadow-none lg:max-h-none">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ea-border-subtle)] px-3.5 py-2.5">
                <span className="text-sm font-medium text-[var(--ea-ink-primary)]">模型供应商</span>
                <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => { setPickerQuery(""); setPickerOpen(true); }}>
                  <Plus className="size-3.5" />
                  添加
                </Button>
              </div>
              <div className="shrink-0 px-2.5 pt-2.5 pb-1">
                <InputGroup className="h-8">
                  <InputGroupInput
                    value={providerQuery}
                    onChange={(event) => setProviderQuery(event.target.value)}
                    placeholder="筛选供应商…"
                    className="h-full pl-8 text-xs"
                  />
                  <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                </InputGroup>
              </div>
              <ScrollArea className="min-h-0 flex-1 p-2">
                {loading ? (
                  <div className="flex justify-center py-8"><LoaderCircle className="size-4 animate-spin text-[var(--ea-ink-subtle)]" /></div>
                ) : filteredProviders.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--ea-ink-subtle)]">
                    {providers.length === 0 ? "暂无已配置供应商" : "没有匹配的供应商"}
                  </p>
                ) : (
                  <div className="space-y-1">
                    {filteredProviders.map((item) => {
                      const active = providerId === item.id;
                      const enabledCount = item.models.filter((m) => m.enabled).length;
                      const connected = item.authMode === "OAUTH" ? item.hasSubscription : item.hasApiKey;
                      const modeLabel = item.authMode === "OAUTH" ? "订阅" : item.kind === "CUSTOM" ? "自定义" : "内置";
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectProvider(item)}
                          className={cn(
                            "relative flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-[6px] border px-2.5 py-2 text-left transition-colors",
                            active
                              ? "border-[#c5daf7] bg-[var(--ea-nav-active-bg)] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-[1px] before:bg-[var(--ea-primary)]"
                              : "border-transparent hover:border-[var(--ea-border-subtle)] hover:bg-[var(--ea-bg-hover)]",
                          )}
                        >
                          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--ea-border-default)] bg-white">
                            <ProviderIcon id={item.builtinId} name={item.name} size={18} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("block truncate text-sm", active ? "font-medium text-[var(--ea-nav-active-fg)]" : "font-normal text-[var(--ea-ink-primary)]")}>
                              {item.name}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--ea-ink-subtle)]">
                              <span className={cn("inline-flex items-center gap-1", connected ? "text-[#146c43]" : "text-[#9a5b13]")}>
                                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                                {modeLabel}
                              </span>
                              <span>·</span>
                              <span className="tabular-nums">已启用 {enabledCount}</span>
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>
            </Card>

            {/* Right Detail Workspace */}
            <section className="shadcn-scrollbar flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto pr-0.5">
              {providerId === undefined ? (
                <Card className="flex flex-1 flex-col items-center justify-center rounded-[8px] border-[var(--ea-border-default)] p-10 text-center shadow-none">
                  <Bot className="mb-3 size-8 text-[var(--ea-border-strong)]" />
                  <p className="text-sm font-medium text-[var(--ea-ink-primary)]">请选择或添加模型供应商</p>
                  <Button size="sm" className="mt-4" onClick={() => { setPickerQuery(""); setPickerOpen(true); }}>
                    <Plus className="size-3.5" />
                    添加供应商
                  </Button>
                </Card>
              ) : (
                <>
                  {/* Card 1: Provider Connection & Credentials */}
                  <Card className="rounded-[8px] border-[var(--ea-border-default)] shadow-none">
                    <form onSubmit={saveProvider}>
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ea-border-subtle)] px-5 py-3.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] border border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)]">
                            <ProviderIcon id={providerDraft.builtinId} name={providerDraft.name || "AI"} size={20} />
                          </span>
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <h1 className="truncate text-base font-medium text-[var(--ea-ink-primary)]">
                              {provider?.name || providerDraft.name || "新建模型供应商"}
                            </h1>
                            <Badge
                              className={
                                providerDraft.authMode === "OAUTH"
                                  ? "border-[#c5daf7] bg-[#eef4fc] text-[#0f52ba]"
                                  : providerDraft.kind === "CUSTOM"
                                    ? "border-[#ddd6fe] bg-[#f5f3ff] text-[#6d28d9]"
                                    : "border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] text-[var(--ea-ink-muted)]"
                              }
                            >
                              {providerDraft.authMode === "OAUTH" ? "OAuth 订阅" : providerDraft.kind === "CUSTOM" ? "自定义端点" : "内置 API Key"}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {provider && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 text-xs text-[#b91c1c] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                              onClick={deleteProvider}
                            >
                              <Trash2 className="size-3.5" />
                              删除供应商
                            </Button>
                          )}
                          <Button size="sm" className="h-8 text-xs" disabled={working}>
                            <Save className="size-3.5" />
                            保存供应商
                          </Button>
                        </div>
                      </div>

                      <CardContent className="space-y-4 p-5">
                        <FieldGroup className="sm:grid-cols-2">
                          <Field>
                            <FieldLabel>供应商名称</FieldLabel>
                            <Input
                              required
                              value={providerDraft.name}
                              onChange={(event) => setProviderDraft({ ...providerDraft, name: event.target.value })}
                            />
                          </Field>
                          {providerDraft.kind === "CUSTOM" ? (
                            <Field>
                              <FieldLabel>API 协议</FieldLabel>
                              <Combobox
                                value={providerDraft.protocol}
                                options={protocolOptions}
                                placeholder="选择 API 协议"
                                onValueChange={(value) => setProviderDraft({ ...providerDraft, protocol: value || protocols[0] })}
                              />
                            </Field>
                          ) : (
                            <Field>
                              <FieldLabel>内置供应商</FieldLabel>
                              <div className="flex h-9 items-center justify-between gap-2 rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-3 text-sm text-[var(--ea-ink-secondary)]">
                                <span className="flex min-w-0 items-center gap-2 truncate">
                                  <ProviderIcon id={providerDraft.builtinId} name={providerDraft.name} size={18} />
                                  <span className="truncate">{builtin?.name || providerDraft.builtinId || providerDraft.name}</span>
                                </span>
                                <Badge className="border-[var(--ea-border-default)] bg-white text-[var(--ea-ink-muted)]">官方预设</Badge>
                              </div>
                            </Field>
                          )}
                        </FieldGroup>

                        {providerDraft.kind === "CUSTOM" && (
                          <Field>
                            <FieldLabel>Base URL</FieldLabel>
                            <Input
                              type="url"
                              required
                              className="font-mono text-xs"
                              placeholder="https://api.example.com/v1"
                              value={providerDraft.baseUrl}
                              onChange={(event) => setProviderDraft({ ...providerDraft, baseUrl: event.target.value })}
                            />
                          </Field>
                        )}

                        {providerDraft.authMode === "OAUTH" ? (
                          provider ? (
                            <SubscriptionSettings
                              key={provider.id}
                              providerId={provider.id}
                              catalogRevision={catalogRevision}
                              connected={provider.hasSubscription}
                              onChanged={async () => { await load(); }}
                              onCatalog={setSubscriptionCatalog}
                            />
                          ) : (
                            <p className="rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-3.5 py-2 text-xs text-[var(--ea-ink-muted)]">
                              保存供应商后即可进行 OAuth 授权。
                            </p>
                          )
                        ) : (
                          <Field>
                            <FieldLabel>API Key</FieldLabel>
                            <div className="flex items-center gap-2">
                              <Input
                                type="password"
                                className="flex-1 font-mono text-xs"
                                required={!provider?.hasApiKey}
                                placeholder={provider?.hasApiKey ? mask : "输入 API Key"}
                                value={providerDraft.apiKey}
                                onChange={(event) => setProviderDraft({ ...providerDraft, apiKey: event.target.value })}
                              />
                              {provider?.hasApiKey && (
                                <Badge className="h-9 border-[#c2e5d2] bg-[#edf8f2] px-2.5 text-[#146c43]">
                                  <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                                  已保存凭据
                                </Badge>
                              )}
                            </div>
                          </Field>
                        )}
                      </CardContent>
                    </form>
                  </Card>

                  {/* Card 2: Models (Pi Catalog auto-sync + Switch toggle) */}
                  {provider && (
                    <Card className="overflow-hidden rounded-[8px] border-[var(--ea-border-default)] shadow-none">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ea-border-subtle)] px-5 py-2.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <h2 className="text-sm font-medium text-[var(--ea-ink-primary)]">模型列表</h2>
                          <InputGroup className="h-8 w-56 max-w-full">
                            <InputGroupInput
                              value={modelQuery}
                              onChange={(event) => setModelQuery(event.target.value)}
                              placeholder="搜索模型名称或 ID…"
                              className="h-full pl-8 text-xs"
                            />
                            <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                          </InputGroup>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex h-8 items-center gap-0.5 rounded-[6px] border border-[var(--ea-border-default)] bg-[var(--ea-bg-muted)] p-[2px]">
                            <button
                              type="button"
                              onClick={() => setModelFilter("all")}
                              className={cn(
                                "h-[26px] cursor-pointer rounded-[4px] px-2.5 text-xs tabular-nums transition-colors",
                                modelFilter === "all"
                                  ? "bg-white font-medium text-[var(--ea-ink-primary)] shadow-[0_1px_2px_rgba(16,32,56,0.06)]"
                                  : "text-[var(--ea-ink-muted)] hover:text-[var(--ea-ink-primary)]",
                              )}
                            >
                              全部 ({modelRows.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setModelFilter("enabled")}
                              className={cn(
                                "h-[26px] cursor-pointer rounded-[4px] px-2.5 text-xs tabular-nums transition-colors",
                                modelFilter === "enabled"
                                  ? "bg-white font-medium text-[var(--ea-ink-primary)] shadow-[0_1px_2px_rgba(16,32,56,0.06)]"
                                  : "text-[var(--ea-ink-muted)] hover:text-[var(--ea-ink-primary)]",
                              )}
                            >
                              已启用 ({enabledRowsCount})
                            </button>
                          </div>
                          {provider.kind === "CUSTOM" && (
                            <>
                              <Button type="button" size="sm" variant="outline" className="h-8 px-2.5 text-xs" disabled={working} onClick={discover}>
                                <Search className="size-3.5" />
                                发现模型
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-8 px-2.5 text-xs"
                                onClick={() => {
                                  setModelDraft(blankModel(provider.protocol));
                                  setExpandedModelId(undefined);
                                  setModelDialogOpen(true);
                                }}
                              >
                                <Plus className="size-3.5" />
                                手动添加
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Model Rows */}
                      {provider.authMode === "OAUTH" && !provider.hasSubscription && modelRows.length === 0 ? (
                        <p className="px-5 py-8 text-center text-xs text-[var(--ea-ink-subtle)]">
                          请先完成订阅账号授权。
                        </p>
                      ) : visibleModelRows.length === 0 ? (
                        <p className="px-5 py-8 text-center text-xs text-[var(--ea-ink-subtle)]">
                          {modelRows.length === 0
                            ? provider.kind === "CUSTOM" ? "暂无模型" : "目录下暂无模型"
                            : "无匹配模型"}
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--ea-border-subtle)]">
                          {visibleModelRows.map((row) => {
                            const isExpanded = Boolean(row.saved && expandedModelId === row.saved.id && row.enabled);
                            const isBusyToggle = togglingKey === row.key;
                            const isTesting = Boolean(row.saved && testingModelId === row.saved.id);
                            return (
                              <div key={row.key} className={row.enabled ? "bg-white" : "bg-[#fcfdff]"}>
                                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-[var(--ea-bg-hover)]">
                                  <div className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-2", !row.enabled && "opacity-65")}>
                                    <span className={cn("text-sm text-[var(--ea-ink-primary)]", row.enabled ? "font-medium" : "font-normal")}>
                                      {row.displayName}
                                    </span>
                                    <code className="rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-1.5 py-0.5 font-mono text-[11.5px] text-[var(--ea-ink-muted)]">
                                      {row.modelId}
                                    </code>
                                    <Badge
                                      title={`上下文 ${formatTokens(row.contextWindow)} · 最大输出 ${formatTokens(row.maxTokens)}`}
                                      className="border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] font-normal tabular-nums text-[var(--ea-ink-muted)]"
                                    >
                                      {formatTokens(row.contextWindow)} / {formatTokens(row.maxTokens)}
                                    </Badge>
                                    {row.reasoning && (
                                      <Badge className="border-[#c5daf7] bg-[#eef4fc] text-[#0f52ba]">推理</Badge>
                                    )}
                                  </div>

                                  <div className="flex shrink-0 items-center gap-2">
                                    {row.enabled && (
                                      row.lastTestStatus === "SUCCEEDED" ? (
                                        <Badge className="border-[#c2e5d2] bg-[#edf8f2] tabular-nums text-[#146c43]">
                                          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                                          {row.lastTestLatencyMs ?? 0} ms
                                        </Badge>
                                      ) : row.lastTestStatus === "FAILED" ? (
                                        <Badge className="border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]">
                                          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                                          失败
                                        </Badge>
                                      ) : (
                                        <Badge className="border-[#dce1ea] bg-[#f1f3f7] text-[var(--ea-ink-muted)]">
                                          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                                          未测试
                                        </Badge>
                                      )
                                    )}
                                    {row.enabled && row.saved && (
                                      <>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          className="h-7 px-2 text-xs"
                                          disabled={isTesting || working}
                                          onClick={() => void testModel(row.saved!)}
                                        >
                                          <RefreshCw className={cn("size-3", isTesting && "animate-spin")} />
                                          测试
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant={isExpanded ? "default" : "outline"}
                                          className="h-7 px-2 text-xs"
                                          onClick={() => toggleExpandModel(row.saved!)}
                                        >
                                          <SlidersHorizontal className="size-3" />
                                          参数
                                          <ChevronDown className={cn("size-3 transition-transform", isExpanded && "rotate-180")} />
                                        </Button>
                                      </>
                                    )}
                                    <Switch
                                      aria-label={`${row.enabled ? "停用" : "启用"} ${row.displayName}`}
                                      checked={row.enabled}
                                      disabled={isBusyToggle || working}
                                      onCheckedChange={(checked) => void toggleModelEnabled(row, checked)}
                                    />
                                  </div>
                                </div>

                                {isExpanded && row.saved && (
                                  <div className="border-t border-[var(--ea-border-subtle)] bg-[#f8fafc] px-5 py-4">
                                    <ModelFields
                                      draft={modelDraft}
                                      setDraft={setModelDraft}
                                      lockModelId={provider.kind === "BUILTIN"}
                                    />
                                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--ea-border-subtle)] pt-3">
                                      <div>
                                        {(provider.kind === "CUSTOM" || !row.inCatalog) && (
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 px-2.5 text-xs text-[#b91c1c] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                                            onClick={() => void deleteModel(row.saved!)}
                                          >
                                            <Trash2 className="size-3.5" />
                                            删除模型
                                          </Button>
                                        )}
                                      </div>
                                      <div className="flex gap-2">
                                        <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => setExpandedModelId(undefined)}>
                                          收起
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          className="h-7 px-3 text-xs"
                                          disabled={working}
                                          onClick={() => void saveModel({ preventDefault: () => undefined } as FormEvent, row.saved!)}
                                        >
                                          <Save className="size-3.5" />
                                          保存参数
                                        </Button>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </Card>
                  )}
                </>
              )}
            </section>
          </div>
        </TabsContent>

        {/* TAB 2: AI PROMPTS */}
        <TabsContent value="prompt" className="mt-0 min-h-0 flex-1 overflow-y-auto">
          <PromptSettings />
        </TabsContent>
      </Tabs>

      {/* Add Provider Dialog */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="flex h-[min(680px,82vh)] max-w-4xl flex-col overflow-hidden border-[var(--ea-border-default)] bg-white p-0">
          <DialogHeader className="shrink-0 border-b border-[var(--ea-border-subtle)] px-5 py-4">
            <DialogTitle>添加模型供应商</DialogTitle>
          </DialogHeader>
          <div className="shrink-0 border-b border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-5 py-3">
            <InputGroup className="h-9 bg-white">
              <InputGroupInput
                autoFocus
                placeholder="搜索供应商（如 OpenAI、DeepSeek、Anthropic、Qwen…）"
                className="h-full pl-9 text-sm"
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
              />
              <InputGroupAddon><Search className="size-4" /></InputGroupAddon>
            </InputGroup>
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-5 p-5">
              <div>
                <p className="mb-2 text-xs font-medium text-[var(--ea-ink-muted)]">自定义端点</p>
                <button
                  type="button"
                  onClick={chooseCustom}
                  className="flex h-[64px] w-full cursor-pointer items-center justify-between rounded-[8px] border border-[var(--ea-border-default)] bg-white px-3.5 text-left transition-colors hover:border-[#93b4e8] hover:bg-[var(--ea-bg-hover)]"
                >
                  <span className="flex items-center gap-3">
                    <span className="inline-flex size-9 items-center justify-center rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)]">
                      <Cable className="size-4 text-[var(--ea-ink-muted)]" />
                    </span>
                    <span>
                      <span className="block text-sm font-medium text-[var(--ea-ink-primary)]">OpenAI / Anthropic / Gemini 兼容端点</span>
                      <span className="block text-xs text-[var(--ea-ink-muted)]">自定义端点</span>
                    </span>
                  </span>
                  <Plus className="size-4 text-[var(--ea-ink-subtle)]" />
                </button>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-[var(--ea-ink-muted)]">订阅账号（OAuth）</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {pickerMatches.filter((item) => item.oauthName).map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => chooseSubscription(item)}
                      className="flex h-[64px] cursor-pointer items-center justify-between rounded-[8px] border border-[var(--ea-border-default)] bg-white px-3.5 text-left transition-colors hover:border-[#93b4e8] hover:bg-[var(--ea-bg-hover)]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-[var(--ea-ink-primary)]">{item.oauthName}</span>
                        <span className="block text-xs text-[var(--ea-ink-muted)]">OAuth 订阅</span>
                      </span>
                      <ProviderIcon id={item.id} name={item.name} size={26} />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-[var(--ea-ink-muted)]">内置供应商（API Key）</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {pickerMatches.filter((item) => item.hasApiKey && item.models.length).map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => chooseBuiltin(item)}
                      className="flex h-[64px] cursor-pointer items-center justify-between rounded-[8px] border border-[var(--ea-border-default)] bg-white px-3.5 text-left transition-colors hover:border-[#93b4e8] hover:bg-[var(--ea-bg-hover)]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-[var(--ea-ink-primary)]">{item.name}</span>
                        <span className="block text-xs tabular-nums text-[var(--ea-ink-muted)]">{item.models.length} 个目录模型</span>
                      </span>
                      <ProviderIcon id={item.id} name={item.name} size={26} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Custom Provider Manual Add Model Dialog */}
      <Dialog open={modelDialogOpen} onOpenChange={setModelDialogOpen}>
        <DialogContent className="max-w-xl border-[var(--ea-border-default)] bg-white">
          <DialogHeader><DialogTitle>手动添加自定义模型</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={(event) => void saveModel(event)}>
            <ModelFields draft={modelDraft} setDraft={setModelDraft} lockModelId={false} />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModelDialogOpen(false)}>取消</Button>
              <Button disabled={working}><Save className="size-4" />保存并启用</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function ModelFields({ draft, setDraft, lockModelId }: { draft: ModelDraft; setDraft: (value: ModelDraft) => void; lockModelId: boolean }) {
  return (
    <div className="space-y-3">
      <FieldGroup className="sm:grid-cols-2">
        <Field>
          <FieldLabel>模型 ID</FieldLabel>
          <Input
            required
            disabled={lockModelId}
            className="font-mono text-xs"
            value={draft.modelId}
            onChange={(event) => setDraft({ ...draft, modelId: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel>显示名称</FieldLabel>
          <Input value={draft.displayName} onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} />
        </Field>
        <Field>
          <FieldLabel>上下文窗口（tokens）</FieldLabel>
          <Input type="number" min="1" className="tabular-nums" value={draft.contextWindow} onChange={(event) => setDraft({ ...draft, contextWindow: event.target.value })} />
        </Field>
        <Field>
          <FieldLabel>最大输出（tokens）</FieldLabel>
          <Input type="number" min="1" className="tabular-nums" value={draft.maxTokens} onChange={(event) => setDraft({ ...draft, maxTokens: event.target.value })} />
        </Field>
      </FieldGroup>
      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--ea-ink-secondary)]">
        <Checkbox checked={draft.reasoning} onCheckedChange={(checked) => setDraft({ ...draft, reasoning: checked === true })} />
        <span>支持深度推理（Reasoning）</span>
      </label>
    </div>
  );
}

function PromptSettings() {
  return (
    <Tabs defaultValue="governance" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList aria-label="提示词类型">
          <TabsTrigger value="governance">智能治理提示词</TabsTrigger>
          <TabsTrigger value="ask">智能问数提示词</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="governance" forceMount className="mt-0 data-[state=inactive]:hidden">
        <GovernancePromptSettings />
      </TabsContent>
      <TabsContent value="ask" forceMount className="mt-0 data-[state=inactive]:hidden">
        <AskPromptSettings />
      </TabsContent>
    </Tabs>
  );
}

function GovernancePromptSettings() {
  const [setting, setSetting] = useState<PromptSetting | null>(null);
  const [prompt, setPrompt] = useState("");
  const [models, setModels] = useState<AvailableModel[]>([]);
  const [activeModelId, setActiveModelId] = useState("");
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  useEffect(() => {
    void Promise.all([api<PromptSetting>("/settings/ai-prompt"), api<AvailableModel[]>("/models/available"), api<ActiveModel>("/settings/active-ai-model")])
      .then(([nextSetting, nextModels, active]) => {
        setSetting(nextSetting);
        setPrompt(nextSetting.prompt);
        setModels(nextModels);
        setActiveModelId(active.activeModelId ?? "");
      })
      .catch((error: Error) => setMessage({ error: true, text: error.message }));
  }, []);

  const savePrompt = async () => {
    setWorking(true);
    try {
      const saved = await api<PromptSetting>("/settings/ai-prompt", { method: "PUT", body: JSON.stringify({ prompt }) });
      setSetting(saved); setPrompt(saved.prompt); setMessage({ error: false, text: "AI 系统提示词已保存。" });
    } catch (error) { setMessage({ error: true, text: error instanceof Error ? error.message : "保存失败" }); }
    finally { setWorking(false); }
  };
  const resetPrompt = async () => {
    setWorking(true);
    try {
      const saved = await api<PromptSetting>("/settings/ai-prompt", { method: "DELETE" });
      setSetting(saved); setPrompt(saved.prompt); setMessage({ error: false, text: "已恢复默认 AI 系统提示词。" });
    } catch (error) { setMessage({ error: true, text: error instanceof Error ? error.message : "恢复失败" }); }
    finally { setWorking(false); }
  };
  const selectActiveModel = async (value: string) => {
    setWorking(true);
    try {
      const saved = await api<ActiveModel>("/settings/active-ai-model", { method: "PUT", body: JSON.stringify({ modelId: value || null }) });
      setActiveModelId(saved.activeModelId ?? "");
      setMessage({ error: false, text: saved.activeModelId ? "当前 AI 建议模型已更新。" : "已清除当前 AI 建议模型。" });
    } catch (error) { setMessage({ error: true, text: error instanceof Error ? error.message : "保存失败" }); }
    finally { setWorking(false); }
  };

  const activeModel = models.find((item) => item.id === activeModelId);
  const modelGroups = models.reduce<Array<{ label: string; options: Array<{ value: string; label: string }> }>>((groups, item) => {
    const group = groups.find((entry) => entry.label === item.providerName);
    const option = { value: item.id, label: item.displayName };
    if (group) group.options.push(option);
    else groups.push({ label: item.providerName, options: [option] });
    return groups;
  }, []);

  return (
    <div className="space-y-3">
      {message && <FloatingAlert key={message.text} type={message.error ? "error" : "success"}>{message.text}</FloatingAlert>}

      <Card className="rounded-[8px] border-[var(--ea-border-default)] shadow-none">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-[var(--ea-ink-primary)]">当前 AI 建议模型</h2>
            <div className="w-72 max-w-full">
              <Combobox
                value={activeModelId}
                placeholder={models.length ? "请选择当前模型" : "暂无可用模型"}
                options={models.map((item) => ({ value: item.id, label: item.displayName }))}
                groups={modelGroups}
                onValueChange={(value) => void selectActiveModel(value)}
                disabled={working || !models.length}
              />
            </div>
          </div>
          {activeModel && (
            <Badge
              className={
                activeModel.testStatus === "SUCCEEDED"
                  ? "border-[#c2e5d2] bg-[#edf8f2] text-[#146c43]"
                  : activeModel.testStatus === "FAILED"
                    ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                    : "border-[#dce1ea] bg-[#f1f3f7] text-[var(--ea-ink-muted)]"
              }
            >
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
              {activeModel.testStatus === "SUCCEEDED" ? "连接正常" : activeModel.testStatus === "FAILED" ? "测试失败" : "未测试"}
            </Badge>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-[8px] border-[var(--ea-border-default)] shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ea-border-subtle)] px-5 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[var(--ea-ink-primary)]">智能治理系统提示词</h2>
            {setting && (
              <Badge className={setting.customized ? "border-[#f5dbb0] bg-[#fef7ea] text-[#9a5b13]" : "border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] text-[var(--ea-ink-muted)]"}>
                {setting.customized ? "已自定义" : "使用默认"}
              </Badge>
            )}
          </div>
          <div className="flex gap-2">
            <Button size="sm" type="button" variant="outline" className="h-8 text-xs" disabled={working || !setting?.customized} onClick={() => void resetPrompt()}>
              <RotateCcw className="size-3.5" />
              恢复默认
            </Button>
            <Button size="sm" type="button" className="h-8 text-xs" disabled={working || !prompt.trim()} onClick={() => void savePrompt()}>
              <Save className="size-3.5" />
              保存提示词
            </Button>
          </div>
        </div>
        <CardContent className="space-y-2 p-4">
          <Textarea
            className="min-h-[25rem] rounded-[6px] bg-[#fafbfd] font-mono text-xs leading-[1.7] focus-visible:bg-white"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="正在加载系统提示词…"
            disabled={!setting || working}
          />
          <div className="flex justify-end text-xs tabular-nums text-[var(--ea-ink-subtle)]">
            <span>{prompt.length} 字符</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
