import Link from "next/link";
import { cn } from "@/components/ui/styles";
import { DeltaBadge } from "@/components/dashboard/KpiCards";
import type { UploadWithDelta } from "@/lib/history/delta";
import { formatDateTime } from "@/lib/format-date";
import { formatArs, formatQuantity } from "@/lib/stock/format";

export function HistoryList({ uploads, currentId }: { uploads: UploadWithDelta[]; currentId: string }) {
  return (
    <section aria-labelledby="historial" className="space-y-3">
      <div>
        <h2 id="historial" className="text-lg font-semibold text-slate-900">
          Historial de cargas
        </h2>
        <p className="text-sm text-slate-600">
          Comparamos el capital inmovilizado de cada carga contra la anterior.
        </p>
      </div>

      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {uploads.map((upload) => {
          const current = upload.id === currentId;
          return (
            <li key={upload.id}>
              <Link
                href={`/dashboard?upload=${upload.id}`}
                aria-current={current ? "true" : undefined}
                className={cn(
                  "grid gap-1 px-4 py-3 text-sm transition hover:bg-slate-50 sm:grid-cols-[1.4fr_1fr_1fr_1.2fr] sm:items-center sm:gap-4 sm:px-5",
                  current && "bg-blue-50/60",
                )}
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">
                    {formatDateTime(upload.created_at)}
                    {current ? (
                      <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-blue-800">
                        Viendo
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-slate-500">{upload.filename}</p>
                </div>
                <p className="text-slate-600">
                  {formatQuantity(upload.total_skus)} productos ·{" "}
                  <span className={upload.critical_count > 0 ? "font-semibold text-red-700" : undefined}>
                    {formatQuantity(upload.critical_count)} en riesgo
                  </span>
                </p>
                <p className="font-semibold tabular-nums text-slate-900">{formatArs(upload.dead_stock_value)}</p>
                <DeltaBadge delta={upload.delta} />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
