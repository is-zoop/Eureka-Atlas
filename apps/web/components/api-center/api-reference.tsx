"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { jsonLanguage } from "@codemirror/lang-json";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import type { ExternalApiOperation } from "@flarex/types";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { curlExample } from "@/lib/external-api";

const jsonHighlighter = tagHighlighter([
  { tag: tags.propertyName, class: "text-[#0f52ba]" },
  { tag: tags.string, class: "text-[#0f766e]" },
  { tag: tags.number, class: "text-[#c2410c]" },
  { tag: tags.bool, class: "text-[#7c3aed]" },
  { tag: tags.null, class: "text-[#dc2626]" },
  { tag: tags.punctuation, class: "text-[#64748b]" },
]);

function highlightJson(source: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  highlightTree(jsonLanguage.parser.parse(source), jsonHighlighter, (from, to, className) => {
    if (from > cursor) nodes.push(source.slice(cursor, from));
    nodes.push(<span key={key++} className={className}>{source.slice(from, to)}</span>);
    cursor = to;
  });
  if (cursor < source.length) nodes.push(source.slice(cursor));
  return nodes;
}

function highlightCurlQuoted(token: string): ReactNode {
  const placeholder = "<HAZE_PERSONAL_CREDENTIAL>";
  if (!token.includes(placeholder)) return <span className="text-[#0f766e]">{token}</span>;
  const parts = token.split(placeholder);
  return (
    <span className="text-[#0f766e]">
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 && (
            <span className="rounded bg-[#fef3c7] px-1 font-medium text-[#b45309]">{placeholder}</span>
          )}
        </Fragment>
      ))}
    </span>
  );
}

function highlightCurl(snippet: string): ReactNode[] {
  const pattern = /'[^']*'|<HAZE_PERSONAL_CREDENTIAL>|\bcurl\b|--?[A-Za-z][A-Za-z0-9-]*|\b(?:GET|POST|PUT|PATCH|DELETE)\b|\\/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(snippet)) !== null) {
    const start = match.index;
    const token = match[0];
    if (start > cursor) nodes.push(snippet.slice(cursor, start));
    if (token.startsWith("'")) {
      nodes.push(<Fragment key={key++}>{highlightCurlQuoted(token)}</Fragment>);
    } else if (token === "<HAZE_PERSONAL_CREDENTIAL>") {
      nodes.push(<span key={key++} className="rounded bg-[#fef3c7] px-1 font-medium text-[#b45309]">{token}</span>);
    } else if (token === "curl") {
      nodes.push(<span key={key++} className="font-medium text-[#0f52ba]">{token}</span>);
    } else if (token.startsWith("-")) {
      nodes.push(<span key={key++} className="text-[#7c3aed]">{token}</span>);
    } else if (token === "\\") {
      nodes.push(<span key={key++} className="text-[#94a3b8]">{token}</span>);
    } else {
      nodes.push(<span key={key++} className="font-medium text-[#c2410c]">{token}</span>);
    }
    cursor = start + token.length;
  }
  if (cursor < snippet.length) nodes.push(snippet.slice(cursor));
  return nodes;
}

const codeBlockClass =
  "shadcn-scrollbar overflow-auto whitespace-pre-wrap break-all rounded-[6px] border border-[var(--ea-border-default)] bg-[#f8fafc] p-3.5 font-mono text-xs leading-[1.65] text-[#1e293b]";

export function ApiJson({ value }: { value: unknown }) {
  const json = useMemo(() => JSON.stringify(value, null, 2) ?? "null", [value]);
  const max = 128 * 1024;
  const preview = json.slice(0, max);
  const highlighted = useMemo(() => highlightJson(preview), [preview]);
  return (
    <>
      <pre className={`${codeBlockClass} max-h-96`}><code>{highlighted}</code></pre>
      {json.length > max && <p className="mt-1 text-xs text-amber-700">仅截断当前页面预览，接口返回的数据未因此截断。</p>}
    </>
  );
}

function Fields({ schema }: { schema: Record<string, unknown> }) {
  const required = new Set(schema.required as string[] ?? []);
  const fields = Object.entries(schema.properties as Record<string, Record<string, unknown>> ?? {});
  if (!fields.length) return <p className="text-xs text-slate-500">无参数。</p>;
  return <Table containerClassName="h-auto"><thead><tr><TableHead>参数</TableHead><TableHead>必填</TableHead><TableHead>类型</TableHead><TableHead>说明</TableHead></tr></thead><tbody>{fields.map(([name, property]) => <tr key={name}><TableCell><code>{name}</code></TableCell><TableCell>{required.has(name) ? "是" : "否"}</TableCell><TableCell>{String(property.type ?? "枚举／联合类型")}</TableCell><TableCell className="max-w-xl whitespace-normal">{String(property.description ?? "详见下方完整 Schema")}</TableCell></tr>)}</tbody></Table>;
}

export function ApiReference({ operation }: { operation: ExternalApiOperation }) {
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const origin = typeof window === "undefined" ? "https://YOUR_FLAREX_HOST" : window.location.origin;
  const snippet = curlExample(operation, origin);
  const highlightedCurl = useMemo(() => highlightCurl(snippet), [snippet]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setMessage("示例已复制，凭证使用占位符，请自行替换。");
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setMessage("无法复制，请确认 HTTPS 和剪贴板权限。");
    }
  };
  return <div className="space-y-5">
    <div><h3 className="mb-2 text-sm font-semibold">使用说明</h3><ul className="list-disc space-y-1 pl-5 text-xs leading-6 text-slate-600">{operation.notes.map(note => <li key={note}>{note}</li>)}</ul></div>
    <div><h3 className="mb-2 text-sm font-semibold">路径参数</h3><Fields schema={operation.params_schema} /></div>
    {operation.method === "POST" && <div><h3 className="mb-2 text-sm font-semibold">JSON 请求体</h3><Fields schema={operation.request_schema} /><div className="mt-3"><ApiJson value={operation.request_example} /></div></div>}
    <details className="rounded-[6px] border border-[var(--ea-border-default)] p-3"><summary className="cursor-pointer text-xs font-semibold">完整输入与输出 Schema</summary><div className="mt-3 space-y-3"><p className="text-xs text-slate-500">请求体</p><ApiJson value={operation.request_schema} /><p className="text-xs text-slate-500">成功响应中的 data</p><ApiJson value={operation.response_schema} /></div></details>
    <div><h3 className="mb-2 text-sm font-semibold">成功响应示例 · HTTP {operation.success_status}</h3><p className="mb-2 text-xs text-slate-500">以下 ID、日期和业务数据均为虚构示例。</p><ApiJson value={{ data: operation.response_example, request_id: "example-request-id" }} /></div>
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">调用示例</h3>
        <Button size="sm" variant="outline" onClick={() => void copy()}>
          {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
          {copied ? "已复制" : "复制示例"}
        </Button>
      </div>
      <pre className={codeBlockClass}><code>{highlightedCurl}</code></pre>
      {message && <p role="status" className="mt-2 text-xs text-slate-500">{message}</p>}
    </div>
  </div>;
}
