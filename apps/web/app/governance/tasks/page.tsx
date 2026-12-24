"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, RotateCcw, Search } from "lucide-react";
import { StatusBadge } from "@/components/common/status-badge";
import { FloatingAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { api } from "@/lib/api";

type TaskStatus = "PENDING" | "PROCESSING" | "REVIEWING" | "COMPLETED";

type Task = {
  id: string;
  table: { id: string; name: string; project: string };
  columnCount: number;
  semanticCount: number;
  status: TaskStatus;
  createdByName: string | null;
  createdAt: string;
};

type FilterField = "status" | "creator";

const UNASSIGNED_CREATOR = "__UNASSIGNED__";

const statusOptions: Array<{ value: "" | TaskStatus; label: string }> = [
  { value: "", label: "全部状态" },
  { value: "PENDING", label: "待处理" },
  { value: "PROCESSING", label: "处理中" },
  { value: "REVIEWING", label: "待审核" },
  { value: "COMPLETED", label: "已完成" },
];

export default function TaskListPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filterField, setFilterField] = useState<FilterField>("status");
  const [statusFilter, setStatusFilter] = useState("");
  const [creatorFilter, setCreatorFilter] = useState("");

  useEffect(() => {
    let cancelled = false;
    void api<Task[]>("/governance/tasks")
      .then((result) => {
        if (!cancelled) {
          setTasks(result);
          setLoaded(true);
        }
      })
      .catch((cause: Error) => {
        if (!cancelled) {
          setError(cause.message);
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const creatorOptions = useMemo(() => {
    const names = Array.from(
      new Set(
        tasks
          .map((task) => task.createdByName?.trim() ?? "")
          .filter(Boolean),
      ),
    ).sort((left, right) => left.localeCompare(right, "zh-CN"));
    const hasEmpty = tasks.some((task) => !task.createdByName?.trim());
    return [
      { value: "", label: "全部创建人" },
      ...names.map((name) => ({ value: name, label: name })),
      ...(hasEmpty ? [{ value: UNASSIGNED_CREATOR, label: "未记录（—）" }] : []),
    ];
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (keyword && !task.table.name.toLowerCase().includes(keyword)) return false;
      if (statusFilter && task.status !== statusFilter) return false;
      if (creatorFilter) {
        const creator = task.createdByName?.trim() ?? "";
        if (creatorFilter === UNASSIGNED_CREATOR) {
          if (creator) return false;
        } else if (creator !== creatorFilter) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, search, statusFilter, creatorFilter]);

  const filterOptions = filterField === "status" ? statusOptions : creatorOptions;
  const filterValue = filterField === "status" ? statusFilter : creatorFilter;
  const canReset = Boolean(search.trim() || statusFilter || creatorFilter);

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("");
    setCreatorFilter("");
  };

  return (
    <main className="flex h-[calc(100dvh-32px)] min-h-0 flex-col overflow-hidden">
      {error && <FloatingAlert type="error">{error}</FloatingAlert>}
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--ea-border-subtle)] bg-white px-4 py-2.5">
          <InputGroup className="h-8 w-[310px]">
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-full pl-9 pr-16 text-sm"
              placeholder="搜索表名"
            />
            <InputGroupAddon><Search /></InputGroupAddon>
            <InputGroupAddon align="inline-end">
              <InputGroupText>{loaded ? `${filteredTasks.length} 条` : "…"}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          <div className="grid h-8 w-[272px] grid-cols-[3fr_5fr] rounded-[6px] border border-[var(--ea-border-default)] bg-white transition-[border-color,box-shadow] hover:border-[var(--ea-border-strong)] focus-within:border-[var(--ea-primary)] focus-within:ring-[3px] focus-within:ring-[var(--ea-focus-ring)]">
            <Combobox
              className="h-[30px]"
              inputClassName="rounded-r-none border-0 border-r border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] py-1 text-sm leading-5 shadow-none hover:border-r hover:border-[var(--ea-border-default)] focus-visible:border-r focus-visible:border-[var(--ea-border-default)] focus-visible:ring-0"
              value={filterField}
              onValueChange={(value) => setFilterField(value as FilterField)}
              placeholder="筛选字段"
              options={[
                { value: "status", label: "状态" },
                { value: "creator", label: "创建人" },
              ]}
            />
            <Combobox
              className="h-[30px]"
              inputClassName="rounded-l-none border-0 py-1 text-sm leading-5 shadow-none hover:border-0 focus-visible:border-0 focus-visible:ring-0"
              value={filterValue}
              onValueChange={(value) => {
                if (filterField === "status") setStatusFilter(value);
                else setCreatorFilter(value);
              }}
              placeholder="选择筛选条件"
              options={filterOptions}
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-3 text-xs text-[var(--ea-ink-muted)]"
            disabled={!canReset}
            onClick={resetFilters}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重置筛选
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          <Table containerClassName="rounded-none border-0">
            <thead>
              <tr>
                <TableHead>任务</TableHead>
                <TableHead>表</TableHead>
                <TableHead>字段数量</TableHead>
                <TableHead>正式语义</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="min-w-24">创建人</TableHead>
                <TableHead>创建时间</TableHead>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <tr>
                  <TableCell colSpan={7} className="py-12 text-center text-[var(--ea-ink-muted)]">
                    正在加载治理任务…
                  </TableCell>
                </tr>
              ) : filteredTasks.length === 0 ? (
                <tr>
                  <TableCell colSpan={7} className="py-12 text-center text-[var(--ea-ink-muted)]">
                    <ClipboardList className="mx-auto mb-2 h-6 w-6" />
                    {tasks.length === 0 ? "暂无治理任务" : "没有符合当前筛选条件的治理任务"}
                  </TableCell>
                </tr>
              ) : filteredTasks.map((task) => (
                <tr key={task.id}>
                  <TableCell>
                    <Link
                      className="font-medium text-[var(--ea-ink-primary)] hover:text-[var(--ea-primary)] hover:underline"
                      href={`/governance/tables/${task.table.id}?task=${task.id}`}
                    >
                      任务 {task.id.slice(-6)}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link
                      className="font-medium text-[var(--ea-ink-primary)] hover:text-[var(--ea-primary)] hover:underline"
                      href={`/assets/tables/${task.table.id}`}
                    >
                      {task.table.name}
                    </Link>
                    <div className="mt-0.5 text-xs text-[var(--ea-ink-subtle)]">{task.table.project}</div>
                  </TableCell>
                  <TableCell className="tabular-nums">{task.columnCount}</TableCell>
                  <TableCell className="tabular-nums">{task.semanticCount} 个字段</TableCell>
                  <TableCell><StatusBadge status={task.status} /></TableCell>
                  <TableCell className="max-w-44 truncate text-[var(--ea-ink-muted)]" title={task.createdByName ?? undefined}>
                    {task.createdByName ?? "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums text-[var(--ea-ink-muted)]">
                    {new Date(task.createdAt).toLocaleString()}
                  </TableCell>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </div>
    </main>
  );
}
