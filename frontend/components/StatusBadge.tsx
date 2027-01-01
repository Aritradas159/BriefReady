import { CircleAlert, CircleCheck, CircleSlash } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ClaimStatus } from "@/lib/types";

const STYLES: Record<ClaimStatus, { className: string; Icon: typeof CircleCheck }> = {
  Confirmed: {
    className: "border-status-success-border bg-status-success-bg text-status-success",
    Icon: CircleCheck,
  },
  Unclear: {
    className: "border-status-warning-border bg-status-warning-bg text-status-warning",
    Icon: CircleAlert,
  },
  Missing: {
    className: "border-status-error-border bg-status-error-bg text-status-error",
    Icon: CircleSlash,
  },
};

export default function StatusBadge({
  status,
  isConflict = false,
  className,
}: {
  status: ClaimStatus;
  isConflict?: boolean;
  className?: string;
}) {
  const { className: baseTone, Icon } = STYLES[status];
  const tone = isConflict
    ? "border-status-error-border bg-status-error-bg text-status-error"
    : baseTone;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium",
        tone,
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />
      {status}
    </span>
  );
}
