"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { AskClarificationRequest, AskEvent, AskRun, AskSavedQueryResult, AskSession, AskCursorPage, AskThinkingLevel, AskProcessingStep, SemanticSelectableTable } from "@flarex/types";
import { Bot, BrainCircuit, Database, MessageSquarePlus, PanelLeftClose, PanelLeftOpen, Send, Square, X } from "lucide-react";
import { FlareXMark } from "@/components/brand/flarex-mark";
import { ProviderIcon } from "@/components/models/provider-icon";
import { FloatingAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SemanticTableSelector } from "@/components/semantic/semantic-table-selector";
import { RunAnswer } from "./run-answer";
import { ClarificationCard } from "./clarification-card";
import { SessionListItem } from "./session-list-item";
import { useConversationScroll } from "./use-conversation-scroll";
import { api, AUTH_ACCOUNT_CHANGED_EVENT, AUTH_UNAUTHORIZED_EVENT } from "@/lib/api";
import { refreshAuth, useAuth } from "@/lib/auth";

type Model = { id: string; modelId: string; displayName: string; providerName: string; providerBuiltinId?: string | null; testStatus: string; reasoning: boolean; thinkingLevels: AskThinkingLevel[] };
const terminal = (status: AskRun["status"]) => ["SUCCEEDED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(status);

function resolveProviderIconId(model: Pick<Model, "providerBuiltinId" | "providerName">): string | null {
  if (model.providerBuiltinId) return model.providerBuiltinId;
  const lower = (model.providerName || "").toLowerCase();
  for (const key of ["deepseek", "openai", "anthropic", "google", "qwen", "zhipu", "kimi", "moonshot", "minimax", "groq", "mistral", "openrouter", "github-copilot", "xai", "nvidia", "fireworks", "together", "cohere", "perplexity"]) {
    if (lower.includes(key.split("-")[0])) return key;
  }
  return null;
}

export function AskWorkbench({ initialSessionId }: { initialSessionId?: string }) {
  const memberNo = useAuth().user!.member_no;
  const lastSessionKey = `flarex.ask.last-session:${memberNo}`;
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(true);
  const [dataDrawerOpen, setDataDrawerOpen] = useState(false);
  const [actionSession, setActionSession] = useState<AskSession | null>(null);
  const [savingAction, setSavingAction] = useState(false);
  const [tables, setTables] = useState<SemanticSelectableTable[]>([]); const [models, setModels] = useState<Model[]>([]); const [sessions, setSessions] = useState<AskSession[]>([]); const [session, setSession] = useState<AskSession | null>(null); const [runs, setRuns] = useState<AskRun[]>([]); const [question, setQuestion] = useState(""); const [answerStream, setAnswerStream] = useState<Record<string, string>>({}); const [results, setResults] = useState<Record<string, AskSavedQueryResult>>({}); const [resultErrors, setResultErrors] = useState<Record<string, string>>({}); const resultRequests = useRef(new Set<string>()); const messageBuffers = useRef(new Map<string, string>()); const [error, setError] = useState(""); const [renameOpen, setRenameOpen] = useState(false); const [deleteOpen, setDeleteOpen] = useState(false); const [title, setTitle] = useState(""); const source = useRef<EventSource | null>(null); const requestVersion = useRef(0); const sessionRef = useRef<AskSession | null>(null); const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => { sessionRef.current = session; }, [session]);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const { scrollRef, contentRef, followLatest } = useConversationScroll(session?.id);
  const current = runs.find((item) => !terminal(item.status)) ?? null; const locked = Boolean(current); const selected = session?.table_ids ?? [];
  const selectedModel = models.find((model) => model.id === session?.model_id); const thinkingLevels = selectedModel?.thinkingLevels ?? ["off"]; const supportsThinking = thinkingLevels.some((level) => level !== "off");
  const modelOptions = models.map((model) => ({
    value: model.id,
    label: model.displayName,
  }));
  const modelGroups = [...models.reduce((groups, model) => {
    const provider = model.providerName || "未分类";
    const existing = groups.get(provider);
    if (existing) {
      existing.options.push({ value: model.id, label: model.displayName });
    } else {
      groups.set(provider, {
        icon: <ProviderIcon id={resolveProviderIconId(model)} name={provider} size={14} />,
        options: [{ value: model.id, label: model.displayName }],
      });
    }
    return groups;
  }, new Map<string, { icon: React.ReactNode; options: Array<{ value: string; label: string }> }>())].map(([label, group]) => ({ label, icon: group.icon, options: group.options }));

  const loadSession = async (id: string) => { const ticket = ++requestVersion.current; source.current?.close(); const [next, history] = await Promise.all([api<AskSession>(`/ask/sessions/${id}`), api<AskCursorPage<AskRun>>(`/ask/sessions/${id}/runs`)]); if (ticket !== requestVersion.current) return; sessionRef.current = next; setSession(next); setSessions((old) => old.some((item) => item.id === next.id) ? old.map((item) => item.id === next.id ? next : item) : [next, ...old]); setSessionUnavailable(false); setRuns(history.items); setAnswerStream({}); setResults({}); setResultErrors({}); messageBuffers.current.clear(); localStorage.setItem(lastSessionKey, id); window.history.replaceState(null, "", `/query/ask/${id}`); };
  const createSession = async () => { const ticket = requestVersion.current; const created = await api<AskSession>("/ask/sessions", { method: "POST", body: JSON.stringify({ model_id: models[0]?.id }) }); if (ticket !== requestVersion.current) return; setSessions((old) => [created, ...old]); await loadSession(created.id); };
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [tableResult, modelResult, sessionResult] = await Promise.all([
        api<{ items: SemanticSelectableTable[] }>("/semantic/queryable-tables"),
        api<Model[]>("/models/available"),
        api<AskCursorPage<AskSession>>("/ask/sessions"),
      ]);
      if (cancelled) return;
      setTables(tableResult.items); setModels(modelResult); setSessions(sessionResult.items);
      const saved = initialSessionId || localStorage.getItem(lastSessionKey);
      if (saved) {
        try { await loadSession(saved); return; }
        catch (cause) {
          if ((cause as { status?: number }).status !== 404) throw cause;
          if (initialSessionId) { setSessionUnavailable(true); return; }
          localStorage.removeItem(lastSessionKey);
        }
      }
      const id = sessionResult.items[0]?.id;
      if (id) await loadSession(id);
      else if (modelResult[0]) await createSession();
    })().catch((cause: Error) => !cancelled && setError(cause.message));
    // This ref is a request generation counter, not a DOM ref; cleanup invalidates pending responses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { cancelled = true; requestVersion.current++; source.current?.close(); };
  // Initial page data only; session loading itself guards late responses.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshSession = async (sessionId: string, ticket = requestVersion.current) => {
    const next = await api<AskSession>(`/ask/sessions/${sessionId}`);
    const selectedSession = sessionRef.current;
    if (ticket !== requestVersion.current || selectedSession?.id !== sessionId ||
      next.configuration_version < selectedSession.configuration_version) return;
    sessionRef.current = next;
    setSession(next);
    setSessions((old) => old.map((item) => item.id === next.id ? next : item));
  };

  const refreshRun = async (runId: string, ticket = requestVersion.current) => {
    const next = await api<AskRun>(`/ask/runs/${runId}`);
    if (ticket !== requestVersion.current) return;
    setRuns((old) => old.map((item) => item.id === runId && next.event_cursor >= item.event_cursor ? next : item));
    if (terminal(next.status) && next.session_id) await refreshSession(next.session_id, ticket);
  };

  useEffect(() => {
    if (!current?.id) return;
    const runId = current.id;
    const ticket = requestVersion.current;
    source.current?.close();
    const stream = new EventSource(`/api/ask/runs/${runId}/events?after=${current.event_cursor}`);
    source.current = stream;
    const expired = () => { requestVersion.current++; stream.close(); };
    const authExpired = () => { stream.close(); void refreshAuth(); };
    const authUnavailable = () => { stream.close(); void refreshAuth(); };
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, expired);
    window.addEventListener(AUTH_ACCOUNT_CHANGED_EVENT, expired);
    stream.addEventListener("auth-expired", authExpired);
    stream.addEventListener("auth-changed", authExpired);
    stream.addEventListener("resource-unavailable", () => { stream.close(); setSessionUnavailable(true); });
    stream.addEventListener("auth-unavailable", authUnavailable);
    let checkingAuth = false;
    stream.addEventListener("error", (event) => {
      if ("data" in event || checkingAuth) return;
      checkingAuth = true;
      void refreshAuth().then(() => refreshRun(runId, ticket)).catch((cause: { status?: number }) => {
        if (cause.status === 404 && ticket === requestVersion.current) { stream.close(); setSessionUnavailable(true); }
      }).finally(() => { checkingAuth = false; });
    });
    const seen = new Set<number>();
    const receive = (event: AskEvent) => {
      if (ticket !== requestVersion.current || seen.has(event.sequence)) return;
      seen.add(event.sequence);
      const messageId = String(event.payload.message_id ?? "");
      if (event.type === "answer" && messageId) {
        if (event.payload.phase === "start") { messageBuffers.current.set(messageId, ""); setAnswerStream((old) => ({ ...old, [runId]: "" })); }
        if (event.payload.phase === "delta" && typeof event.payload.delta === "string") {
          const content = (messageBuffers.current.get(messageId) ?? "") + event.payload.delta;
          messageBuffers.current.set(messageId, content);
          setAnswerStream((old) => ({ ...old, [runId]: content }));
        }
        if (event.payload.phase === "end") {
          const content = messageBuffers.current.get(messageId) ?? "";
          messageBuffers.current.delete(messageId);
          setAnswerStream((old) => ({ ...old, [runId]: event.payload.intermediate ? "" : content }));
        }
      }
      if (event.type === "processing") {
        setRuns((old) => old.map((item) => {
          if (item.id !== runId || event.sequence <= item.event_cursor) return item;
          const step = event.payload.step as AskProcessingStep | undefined;
          const steps = step ? [...item.processing.steps.filter((existing) => existing.id !== step.id), step].sort((a, b) => a.started_at.localeCompare(b.started_at)) : item.processing.steps;
          return { ...item, event_cursor: event.sequence, processing: {
            steps,
            message_count: Math.max(item.processing.message_count, Number(event.payload.message_count) || 0),
            tool_count: steps.filter((detail) => detail.kind === "tool").length,
          } };
        }));
      }
      if (event.type === "status") {
        setRuns((old) => old.map((item) => item.id === runId && event.sequence > item.event_cursor ? { ...item, event_cursor: event.sequence, status: String(event.payload.status) as AskRun["status"] } : item));
      }
      // Persisted final answer and archived queries are authoritative. Also reload
      // on tool completion so results appear even while the model is responding.
      if (["status", "clarification", "error"].includes(event.type) ||
        (event.type === "processing" && (event.payload.step as AskProcessingStep | undefined)?.status !== "RUNNING")) {
        void refreshRun(runId, ticket).catch((cause: Error) => ticket === requestVersion.current && setError(cause.message));
      }
    };
    stream.onopen = () => { void refreshRun(runId, ticket).catch((cause: Error) => ticket === requestVersion.current && setError(cause.message)); };
    const eventKinds = ["status", "progress", "answer", "clarification", "error", "processing"];
    const receiveMessage = (event: Event) => {
      if (ticket !== requestVersion.current) return;
      // EventSource also emits native connection errors without message data.
      // Leave those to its automatic reconnect; business errors contain JSON.
      if (!("data" in event) || typeof event.data !== "string" || !event.data.trim()) return;
      let message: AskEvent;
      try {
        message = JSON.parse(event.data) as AskEvent;
      } catch {
        setError("收到无法解析的问数实时事件，请刷新页面重连");
        return;
      }
      if (!message || typeof message !== "object" || !Number.isSafeInteger(message.sequence) || message.sequence < 1 ||
        !eventKinds.includes(message.type) || !message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
        setError("问数实时事件格式无效，请刷新页面重连");
        return;
      }
      receive(message);
    };
    stream.onmessage = receiveMessage;
    eventKinds.forEach((kind) => stream.addEventListener(kind, receiveMessage));
    return () => { window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, expired); window.removeEventListener(AUTH_ACCOUNT_CHANGED_EVENT, expired); stream.close(); };
  // The subscription is bound to a run; status updates keep the same connection.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  useEffect(() => {
    const ticket = requestVersion.current;
    runs.forEach((run) => {
      const ids = [...new Set([...run.queries.filter((query) => query.status === "SUCCEEDED").map((query) => query.id), ...run.result_summaries.map((result) => result.query_id)])];
      ids.filter((id) => !results[id] && !resultErrors[id]).forEach((queryId) => {
        const requestKey = `${ticket}:${queryId}`;
        if (resultRequests.current.has(requestKey)) return;
        resultRequests.current.add(requestKey);
        void api<AskSavedQueryResult>(`/ask/runs/${run.id}/queries/${queryId}/result`).then((result) => {
          if (ticket === requestVersion.current) setResults((old) => ({ ...old, [queryId]: result }));
        }).catch((cause: Error) => {
          if (ticket === requestVersion.current) setResultErrors((old) => ({ ...old, [queryId]: cause.message }));
        }).finally(() => resultRequests.current.delete(requestKey));
      });
    });
  }, [results, runs, resultErrors]);
  const updateSession = (changes: Partial<Pick<AskSession, "title" | "table_ids" | "model_id" | "thinking_level">>) => { const ticket = requestVersion.current; const sessionId = sessionRef.current?.id; const operation = saveQueue.current.then(async () => { const currentSession = sessionRef.current; if (!currentSession || currentSession.id !== sessionId || ticket !== requestVersion.current) return undefined; const next = await api<AskSession>(`/ask/sessions/${currentSession.id}`, { method: "PATCH", body: JSON.stringify({ ...changes, expected_configuration_version: currentSession.configuration_version }) }); if (ticket !== requestVersion.current) return next; sessionRef.current = next; setSession(next); setSessions((old) => old.map((item) => item.id === next.id ? next : item)); return next; }); saveQueue.current = operation.catch(() => undefined); return operation; };
  const selectTables = (ids: string[]) => { if (locked) return; void updateSession({ table_ids: ids }).catch((cause: Error) => setError(cause.message)); };
  const selectModel = (modelId: string) => { if (locked) return; void updateSession({ model_id: modelId }).catch((cause: Error) => setError(cause.message)); };
  const selectThinkingLevel = (thinkingLevel: AskSession["thinking_level"]) => { if (locked || !supportsThinking) return; void updateSession({ thinking_level: thinkingLevel }).catch((cause: Error) => setError(cause.message)); };
  const send = async () => {
    if (locked || submittingRef.current || !session?.model_id || !question.trim()) return;
    submittingRef.current = true;
    setSubmitting(true);
    const ticket = requestVersion.current;
    setError("");
    try {
      const run = await api<AskRun>(`/ask/sessions/${session.id}/runs`, { method: "POST", body: JSON.stringify({ question: question.trim(), idempotency_key: crypto.randomUUID(), expected_configuration_version: session.configuration_version }) });
      if (ticket !== requestVersion.current) return;
      followLatest();
      setRuns((old) => [...old, run]);
      setQuestion("");
      setAnswerStream((old) => ({ ...old, [run.id]: "" }));
      // The server names new conversations when it accepts their first question.
      // Synchronize both titles immediately, without waiting for model completion.
      await refreshSession(session.id, ticket);
    } catch (cause) {
      if (ticket === requestVersion.current) setError(cause instanceof Error ? cause.message : "提交问数失败");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };
  const continueRun = async (response: AskClarificationRequest) => {
    if (!current?.clarification || current.status !== "WAITING_CLARIFICATION" || current.clarification.id !== response.clarification_id) {
      throw new Error("澄清已失效，请查看当前问题");
    }
    const ticket = requestVersion.current;
    const next = await api<AskRun>("/ask/runs/" + current.id + "/clarifications", { method: "POST", body: JSON.stringify(response) });
    if (ticket !== requestVersion.current) return;
    followLatest();
    setRuns((old) => old.map((item) => item.id === next.id && next.event_cursor >= item.event_cursor ? next : item));
  };
  const stop = async () => { if (!current) return; const ticket = requestVersion.current; try { const next = await api<AskRun>(`/ask/runs/${current.id}/cancel`, { method: "POST" }); if (ticket !== requestVersion.current) return; setRuns((old) => old.map((item) => item.id === next.id ? next : item)); } catch (cause) { setError(cause instanceof Error ? cause.message : "停止失败"); } };
  const rename = async () => {
    if (!actionSession || !title.trim() || savingAction) return;
    setSavingAction(true);
    try {
      if (sessionRef.current?.id === actionSession.id) {
        await updateSession({ title: title.trim() });
      } else {
        const next = await api<AskSession>(`/ask/sessions/${actionSession.id}`, { method: "PATCH", body: JSON.stringify({ title: title.trim(), expected_configuration_version: actionSession.configuration_version }) });
        setSessions((old) => old.map((item) => item.id === next.id ? next : item));
      }
      setRenameOpen(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "重命名失败"); }
    finally { setSavingAction(false); }
  };
  const remove = async () => {
    if (!actionSession || savingAction) return;
    setSavingAction(true);
    try {
      await api(`/ask/sessions/${actionSession.id}`, { method: "DELETE" });
      const remaining = sessions.filter((item) => item.id !== actionSession.id);
      setSessions((old) => old.filter((item) => item.id !== actionSession.id));
      setDeleteOpen(false);
      if (sessionRef.current?.id === actionSession.id) {
        setSession(null); setRuns([]);
        if (remaining[0]) await loadSession(remaining[0].id); else await createSession();
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "删除会话失败"); }
    finally { setSavingAction(false); }
  };

  if (sessionUnavailable) return (
    <main className="flex min-h-64 flex-col items-center justify-center gap-4">
      <p role="alert" className="text-sm text-slate-500">会话不存在或无法访问</p>
      <Button asChild variant="outline"><Link href="/query/ask">返回我的问数列表</Link></Button>
    </main>
  );

  const scopedTables = selected.length > 0;
  const thinkingActive = supportsThinking && session?.thinking_level !== "off";
  const composer = session ? (
    <InputGroup className="flex-col rounded-[10px] border-[var(--ea-border-default)] bg-white p-2 shadow-[0_2px_10px_-2px_rgba(16,32,56,0.06)]">
      <InputGroupTextarea
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          if (event.ctrlKey) {
            const input = event.currentTarget;
            input.setRangeText("\n", input.selectionStart, input.selectionEnd, "end");
            setQuestion(input.value);
          } else if (!event.repeat) {
            void send();
          }
        }}
        disabled={locked || submitting}
        placeholder={locked ? "当前问题尚未结束" : runs.length ? "继续追问…" : "输入业务问题，例如：本月各店铺的销售额排行是多少？"}
        className="min-h-14 resize-none px-2 py-1.5 text-sm"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ea-border-subtle)] px-1 pt-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Combobox
            menuPlacement="top"
            menuClassName="w-max min-w-52 max-w-64 p-1.5"
            className="w-fit min-w-0 max-w-[34vw]"
            triggerIcon={selectedModel ? <ProviderIcon id={resolveProviderIconId(selectedModel)} name={selectedModel.providerName || selectedModel.displayName} size={14} /> : undefined}
            inputClassName="h-7 rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-2 text-xs font-medium text-[var(--ea-ink-primary)] shadow-none hover:border-[var(--ea-border-default)] hover:bg-[var(--ea-bg-hover)] focus-visible:ring-0"
            value={session.model_id}
            onValueChange={selectModel}
            disabled={locked}
            placeholder="选择模型"
            searchable={false}
            checkPosition="end"
            options={modelOptions}
            groups={modelGroups}
          />
          <Combobox
            menuPlacement="top"
            menuClassName="w-max min-w-28 p-1.5"
            className="w-fit shrink-0"
            triggerIcon={<BrainCircuit className={`size-3.5 shrink-0 ${thinkingActive ? "text-[var(--ea-primary)]" : supportsThinking ? "text-[var(--ea-ink-muted)]" : "text-[var(--ea-border-strong)]"}`} />}
            triggerLabelPrefix="推理："
            inputClassName={`h-7 rounded-[6px] border px-2 text-xs shadow-none focus-visible:ring-0 ${
              thinkingActive
                ? "border-[#c5daf7] bg-[var(--ea-nav-active-bg)] font-medium text-[var(--ea-primary)] hover:bg-[var(--ea-nav-active-bg)] hover:text-[var(--ea-primary)]"
                : "border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] font-normal text-[var(--ea-ink-muted)] hover:border-[var(--ea-border-default)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)]"
            }`}
            value={session.thinking_level}
            onValueChange={(value) => selectThinkingLevel(value as AskSession["thinking_level"])}
            disabled={locked || !supportsThinking}
            placeholder="推理"
            searchable={false}
            checkPosition="end"
            options={thinkingLevels.map((level) => ({ value: level, label: ({ off: "关闭", minimal: "最低", low: "低", medium: "中", high: "高", xhigh: "超高", max: "最高" } as Record<AskThinkingLevel, string>)[level] }))}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setDataDrawerOpen((open) => !open)}
            className={`h-7 gap-1.5 rounded-[6px] border px-2 text-xs ${
              scopedTables
                ? "border-[#c5daf7] bg-[var(--ea-nav-active-bg)] font-medium text-[var(--ea-primary)] hover:bg-[var(--ea-nav-active-bg)] hover:text-[var(--ea-primary)]"
                : "border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] font-normal text-[var(--ea-ink-muted)] hover:border-[var(--ea-border-default)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)]"
            }`}
          >
            <Database className="size-3.5 shrink-0" />
            {scopedTables ? `已选 ${selected.length} 张表` : "全部表"}
          </Button>
        </div>
        {locked ? (
          <Button size="sm" variant="outline" className="h-8 px-3 text-xs" onClick={() => void stop()}>
            <Square className="size-3.5" />
            {current?.status === "CANCELLING" ? "停止中" : "停止"}
          </Button>
        ) : (
          <Button size="sm" className="h-8 px-3 text-xs" disabled={submitting || !question.trim() || !session.model_id} onClick={() => void send()}>
            <Send className="size-3.5" />
            发送
          </Button>
        )}
      </div>
    </InputGroup>
  ) : null;

  return (
    <main className="flex h-[calc(100dvh-32px)] min-h-0 min-w-0 gap-3 overflow-hidden">
      {error && <FloatingAlert type="error">{error}</FloatingAlert>}

      {/* Left Collapsible Session List Card */}
      {sessionsOpen && (
        <Card className="hidden w-[224px] shrink-0 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] bg-white shadow-none md:flex">
          <div className="shrink-0 border-b border-[var(--ea-border-subtle)] p-2.5">
            <Button size="sm" className="h-8 w-full text-xs" onClick={() => void createSession()}>
              <MessageSquarePlus className="size-3.5" />
              新建对话
            </Button>
          </div>
          <ScrollArea className="min-h-0 min-w-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:!block">
            <TooltipProvider delayDuration={300}>
              <nav className="w-full min-w-0 space-y-1 p-2">
                {sessions.map((item) => (
                  <SessionListItem
                    key={item.id}
                    session={item}
                    selected={session?.id === item.id}
                    busy={session?.id === item.id ? locked || submitting : Boolean(item.active_run)}
                    onSelect={() => void loadSession(item.id)}
                    onRename={() => { setActionSession(item); setTitle(item.title); setRenameOpen(true); }}
                    onDelete={() => { setActionSession(item); setDeleteOpen(true); }}
                  />
                ))}
              </nav>
            </TooltipProvider>
          </ScrollArea>
        </Card>
      )}

      {/* Main Chat Card */}
      <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] bg-white shadow-none">
        {session ? (
          <>
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--ea-border-subtle)] px-3.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={sessionsOpen ? "收起历史对话" : "展开历史对话"}
                  className="hidden size-7 shrink-0 text-[var(--ea-ink-muted)] hover:text-[var(--ea-ink-primary)] md:inline-flex"
                  onClick={() => setSessionsOpen((open) => !open)}
                >
                  {sessionsOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
                </Button>
                <h1 className="truncate text-sm font-medium text-[var(--ea-ink-primary)]">{session.title}</h1>
              </div>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-expanded={dataDrawerOpen}
                onClick={() => setDataDrawerOpen((open) => !open)}
                className={`h-7 shrink-0 gap-1.5 rounded-[6px] border px-2.5 text-xs ${
                  scopedTables || dataDrawerOpen
                    ? "border-[#c5daf7] bg-[var(--ea-nav-active-bg)] font-medium text-[var(--ea-primary)] hover:bg-[var(--ea-nav-active-bg)] hover:text-[var(--ea-primary)]"
                    : "border-transparent text-[var(--ea-ink-muted)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)]"
                }`}
              >
                <Database className="size-3.5 shrink-0" />
                <span>{scopedTables ? `已选 ${selected.length} 张表` : "数据范围：全部表"}</span>
              </Button>
            </header>

            {runs.length === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 pb-14 pt-6">
                <div className="w-full max-w-2xl space-y-5">
                  <div className="flex items-center justify-center gap-2.5">
                    <FlareXMark className="h-7 w-7 shrink-0" />
                    <p className="text-lg font-medium tracking-tight text-[var(--ea-ink-primary)]">想分析什么数据？</p>
                  </div>
                  {composer}
                </div>
              </div>
            ) : (
              <>
                <ScrollArea ref={scrollRef} className="min-h-0 flex-1">
                  <div ref={contentRef} className="mx-auto max-w-4xl space-y-5 px-6 py-5">
                    {runs.map((run) => (
                      <RunAnswer
                        key={run.id}
                        run={run}
                        streamed={answerStream[run.id]}
                        results={results}
                        resultErrors={resultErrors}
                        onRefresh={() => { setResultErrors({}); void refreshRun(run.id).catch((cause: Error) => setError(cause.message)); }}
                        onDownload={(queryId) => window.open(`/api/ask/runs/${run.id}/queries/${queryId}/export`, "_blank", "noopener,noreferrer")}
                      />
                    ))}
                    {current?.status === "WAITING_CLARIFICATION" && (current.clarification ? (
                      <ClarificationCard key={current.session_id + ":" + current.id + ":" + current.clarification.id} clarification={current.clarification} onSubmit={continueRun} />
                    ) : (
                      <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">旧格式澄清已失效，请停止本轮后重新提问。</p>
                    ))}
                  </div>
                </ScrollArea>
                <footer className="shrink-0 bg-white px-5 pb-4 pt-1">
                  <div className="mx-auto w-full max-w-4xl">{composer}</div>
                </footer>
              </>
            )}
          </>
        ) : (
          <div className="m-auto text-center">
            <Bot className="mx-auto size-8 text-[var(--ea-border-strong)]" />
            <p className="mt-3 text-sm text-[var(--ea-ink-muted)]">正在准备问数会话…</p>
            <Button size="sm" className="mt-4" onClick={() => void createSession()}>新建对话</Button>
          </div>
        )}
      </Card>

      {/* On-Demand Right Data Scope Card */}
      {session && dataDrawerOpen && (
        <Card className="flex w-[320px] shrink-0 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] bg-white shadow-none">
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--ea-border-subtle)] px-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-sm font-medium text-[var(--ea-ink-primary)]">选择数据范围</span>
              <span className="text-xs tabular-nums text-[var(--ea-ink-subtle)]">
                {scopedTables ? `已选 ${selected.length} 张` : "未选时查全部"}
              </span>
            </div>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="收起数据范围"
              className="size-7 text-[var(--ea-ink-muted)] hover:text-[var(--ea-ink-primary)]"
              onClick={() => setDataDrawerOpen(false)}
            >
              <X className="size-4" />
            </Button>
          </div>
          <div className="min-h-0 flex-1">
            <SemanticTableSelector tables={tables} value={selected} onValueChange={selectTables} disabled={locked} fullHeight showSourceDetails={false} />
          </div>
        </Card>
      )}

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}><DialogContent><DialogHeader><DialogTitle>重命名会话</DialogTitle><DialogDescription>修改历史列表中的会话名称。</DialogDescription></DialogHeader><Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} disabled={savingAction} /><DialogFooter><Button variant="outline" disabled={savingAction} onClick={() => setRenameOpen(false)}>取消</Button><Button disabled={savingAction || !title.trim()} onClick={() => void rename()}>保存</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}><DialogContent><DialogHeader><DialogTitle>删除会话？</DialogTitle><DialogDescription>会话“{actionSession?.title}”中的问题、消息和保存结果将被删除，无法恢复。</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" disabled={savingAction} onClick={() => setDeleteOpen(false)}>取消</Button><Button variant="destructive" disabled={savingAction} onClick={() => void remove()}>删除</Button></DialogFooter></DialogContent></Dialog>
    </main>
  );
}
