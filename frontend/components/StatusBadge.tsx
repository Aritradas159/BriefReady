import { CircleAlert, CircleCheck, CircleSlash } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ClaimStatus } from "@/lib/types";

const STYLES: Record<ClaimStatus, { className: string; Icon: typeof CircleCheck }> = {
  Confirmed: {
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    Icon: CircleCheck,
  },
  Unclear: {
    className: "border-amber-200 bg-amber-50 text-amber-800",
    Icon: CircleAlert,
  },
  Missing: {
    className: "border-rose-200 bg-rose-50 text-rose-700",
    Icon: CircleSlash,
  },
};

export default function StatusBadge({
  status,
  className,
}: {
  status: ClaimStatus;
  className?: string;
}) {
  const { className: tone, Icon } = STYLES[status];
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
