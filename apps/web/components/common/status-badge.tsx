import { Badge } from "@/components/ui/badge";

type Status = "UNTESTED" | "ACTIVE" | "FAILED" | "UNGOVERNED" | "DRAFT" | "PENDING" | "PROCESSING" | "REVIEWING" | "COMPLETED";

export function StatusBadge({ status, label }: { status: Status; label?: string }) {
  const styles: Record<Status, string> = {
    UNTESTED: "border-[#dce1ea] bg-[#f1f3f7] text-[#5c6678]",
    ACTIVE: "border-[#c2e5d2] bg-[#edf8f2] text-[#146c43]",
    FAILED: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
    UNGOVERNED: "border-[#dce1ea] bg-[#f1f3f7] text-[#5c6678]",
    DRAFT: "border-[#f5dbb0] bg-[#fef7ea] text-[#9a5b13]",
    PENDING: "border-[#f5dbb0] bg-[#fef7ea] text-[#9a5b13]",
    PROCESSING: "border-[#c5daf7] bg-[#eef4fc] text-[#0f52ba]",
    REVIEWING: "border-[#c5daf7] bg-[#eef4fc] text-[#0f52ba]",
    COMPLETED: "border-[#c2e5d2] bg-[#edf8f2] text-[#146c43]",
  };
  const labels: Record<Status, string> = {
    UNTESTED: "未测试",
    ACTIVE: "可用",
    FAILED: "连接失败",
    UNGOVERNED: "未治理",
    DRAFT: "草稿",
    PENDING: "待处理",
    PROCESSING: "处理中",
    REVIEWING: "待审核",
    COMPLETED: "已完成",
  };
  return (
    <Badge className={styles[status]}>
      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      {label ?? labels[status]}
    </Badge>
  );
}
