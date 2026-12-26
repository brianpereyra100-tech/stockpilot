"use client";

import { useState } from "react";
import { cn, secondaryButtonClass } from "@/components/ui/styles";
import type { SnapshotView } from "@/lib/data/types";
import { formatArs, formatDaysLeft, formatQuantity } from "@/lib/stock/format";

const PAGE_SIZE = 50;

const STATUS_BADGE = {
  critical: "bg-red-100 text-red-800",
  warning: "bg-amber-100 text-amber-800",
  dead_stock: "bg-slate-200 text-slate-700",
  healthy: "bg-emerald-100 text-emerald-800",
} as const;

function AbcBadge({ value }: { value: SnapshotView["abc_class"] }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold",
        value === "A" && "bg-blue-700 text-white",
        value === "B" && "bg-blue-100 text-blue-800",
        value === "C" && "bg-slate-100 text-slate-600",
      )}
      title={`Clase ${value} según lo que factura el producto`}
    >
      {value}
    </span>
  );
}

export function ProductTable({
  rows,
  mode,
  emptyMessage,
}: {
  rows: SnapshotView[];
  mode: "risk" | "dead";
  emptyMessage: string;
}) {
  const [visible, setVisible] = useState(PAGE_SIZE);

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-600">
        {emptyMessage}
      </div>
    );
  }

  const shown = rows.slice(0, visible);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3">Producto</th>
              <th scope="col" className="hidden px-4 py-3 md:table-cell">Proveedor</th>
              <th scope="col" className="px-4 py-3 text-right">Stock</th>
              {mode === "risk" ? (
                <>
                  <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Venta por día</th>
                  <th scope="col" className="px-4 py-3 text-right">Te alcanza para</th>
                  <th scope="col" className="px-4 py-3 text-right">Pedir</th>
                  <th scope="col" className="hidden px-4 py-3 text-center sm:table-cell">ABC</th>
                </>
              ) : (
                <>
                  <th scope="col" className="hidden px-4 py-3 text-right sm:table-cell">Costo unitario</th>
                  <th scope="col" className="px-4 py-3 text-right">Plata parada</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((row) => (
              <tr key={row.id} className="align-top hover:bg-slate-50">
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{row.name}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {row.sku}
                    <span className="md:hidden"> · {row.supplier ?? "Sin proveedor"}</span>
                  </p>
                </td>
                <td className="hidden px-4 py-3 text-slate-600 md:table-cell">{row.supplier ?? "Sin proveedor"}</td>
                <td className="px-4 py-3 text-right tabular-nums text-slate-900">{formatQuantity(row.stock_qty)}</td>
                {mode === "risk" ? (
                  <>
                    <td className="hidden px-4 py-3 text-right tabular-nums text-slate-600 sm:table-cell">
                      {formatQuantity(row.daily_velocity)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={cn(
                          "inline-block rounded-full px-2 py-0.5 text-xs font-semibold",
                          STATUS_BADGE[row.status],
                        )}
                      >
                        {formatDaysLeft(row.days_left)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {row.suggested_order_qty > 0 ? formatQuantity(row.suggested_order_qty) : "—"}
                    </td>
                    <td className="hidden px-4 py-3 text-center sm:table-cell">
                      <AbcBadge value={row.abc_class} />
                    </td>
                  </>
                ) : (
                  <>
                    <td className="hidden px-4 py-3 text-right tabular-nums text-slate-600 sm:table-cell">
                      {formatArs(row.unit_cost)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatArs(row.dead_stock_value)}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-500 sm:flex-row">
        <span>
          Mostrando {formatQuantity(shown.length)} de {formatQuantity(rows.length)}
        </span>
        {visible < rows.length ? (
          <button
            type="button"
            onClick={() => setVisible((prev) => prev + PAGE_SIZE)}
            className={cn(secondaryButtonClass, "px-3 py-1.5 text-xs")}
          >
            Mostrar más
          </button>
        ) : null}
      </div>
    </div>
  );
}
