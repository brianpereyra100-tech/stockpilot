"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { HistoryList } from "@/components/dashboard/HistoryList";
import { KpiCards } from "@/components/dashboard/KpiCards";
import { ProductTable } from "@/components/dashboard/ProductTable";
import { SupplierOrderCard } from "@/components/dashboard/SupplierOrderCard";
import { Alert } from "@/components/ui/primitives";
import { cn, inputClass, primaryButtonClass } from "@/components/ui/styles";
import {
  countByStatus,
  filterOrders,
  filterSnapshots,
  type DashboardTab,
} from "@/lib/dashboard/filters";
import type { UploadDetail } from "@/lib/data/types";
import { formatDateTime } from "@/lib/format-date";
import { computeDeadStockDelta, withDeadStockDeltas } from "@/lib/history/delta";
import type { UploadView } from "@/lib/data/types";

interface TabDefinition {
  id: DashboardTab;
  label: string;
  dot: string;
}

const TABS: TabDefinition[] = [
  { id: "critical", label: "Quiebre inminente", dot: "bg-red-600" },
  { id: "warning", label: "Reponer pronto", dot: "bg-amber-500" },
  { id: "dead_stock", label: "Stock clavado", dot: "bg-slate-400" },
  { id: "orders", label: "Pedidos a proveedores", dot: "bg-blue-700" },
];

const EMPTY_MESSAGES = {
  critical: "No tenés productos con riesgo de quiebre inminente. Buen trabajo.",
  warning: "No hay productos para reponer pronto en esta carga.",
  dead_stock: "No tenés productos sin ventas con stock parado. Todo se está moviendo.",
} as const;

export function DashboardView({
  detail,
  history,
  previousUpload,
  paused,
  justUploaded,
  aiDegraded,
}: {
  detail: UploadDetail;
  history: UploadView[];
  previousUpload: UploadView | null;
  paused: boolean;
  justUploaded: boolean;
  aiDegraded: boolean;
}) {
  const { upload, snapshots, orders } = detail;
  const [tab, setTab] = useState<DashboardTab>("critical");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => countByStatus(snapshots), [snapshots]);
  const historyWithDeltas = useMemo(() => withDeadStockDeltas(history), [history]);
  const delta = useMemo(
    () => computeDeadStockDelta(upload.dead_stock_value, previousUpload?.dead_stock_value),
    [upload.dead_stock_value, previousUpload],
  );

  const visibleRows = useMemo(
    () => (tab === "orders" ? [] : filterSnapshots(snapshots, tab, query)),
    [snapshots, tab, query],
  );
  const visibleOrders = useMemo(() => filterOrders(orders, query), [orders, query]);

  const draftOrders = orders.filter((o) => o.status === "draft");
  const draftUnits = draftOrders.reduce(
    (sum, order) => sum + order.items.reduce((acc, item) => acc + item.suggested_order_qty, 0),
    0,
  );

  const tabCounts: Record<DashboardTab, number> = {
    critical: counts.critical,
    warning: counts.warning,
    dead_stock: counts.dead_stock,
    orders: orders.length,
  };

  const summaryLines = (upload.ai_executive_summary ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Tablero de reposición</h1>
          <p className="mt-1 text-sm text-slate-600">
            Carga del {formatDateTime(upload.created_at)} · {upload.filename} · ventas de {upload.period_days}{" "}
            {upload.period_days === 1 ? "día" : "días"}
          </p>
        </div>
        {paused ? (
          <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
            Carga de planillas bloqueada por renovación pendiente
          </span>
        ) : (
          <Link href="/upload" className={primaryButtonClass}>
            Nueva carga
          </Link>
        )}
      </div>

      {justUploaded ? (
        <Alert tone="success" title="Listo, analizamos tu planilla">
          Guardamos los resultados y armamos los pedidos por proveedor.
        </Alert>
      ) : null}
      {justUploaded && aiDegraded ? (
        <Alert tone="warning" title="El asistente de IA no estuvo disponible">
          Todos los números son correctos. El resumen y los mensajes de WhatsApp los armamos con una plantilla
          básica; podés editarlos antes de enviarlos.
        </Alert>
      ) : null}

      <KpiCards
        deadStockValue={upload.dead_stock_value}
        deadStockCount={counts.dead_stock}
        delta={delta}
        criticalCount={upload.critical_count}
        warningCount={counts.warning}
        draftOrders={draftOrders.length}
        totalOrders={orders.length}
        draftUnits={draftUnits}
      />

      <section
        aria-labelledby="resumen-ejecutivo"
        className="rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-5 shadow-sm sm:p-6"
      >
        <h2 id="resumen-ejecutivo" className="text-sm font-semibold uppercase tracking-wide text-blue-800">
          Resumen ejecutivo
        </h2>
        {summaryLines.length > 0 ? (
          <ul className="mt-3 space-y-2 text-[15px] leading-relaxed text-slate-800">
            {summaryLines.map((line, index) => (
              <li key={index} className="flex gap-3">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-700" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-600">Esta carga no tiene un resumen guardado.</p>
        )}
      </section>

      <section aria-label="Detalle por producto y pedidos" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div role="tablist" aria-label="Secciones del tablero" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
            {TABS.map((definition) => {
              const active = tab === definition.id;
              return (
                <button
                  key={definition.id}
                  type="button"
                  role="tab"
                  id={`tab-${definition.id}`}
                  aria-selected={active}
                  aria-controls="tab-panel"
                  onClick={() => setTab(definition.id)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition",
                    active
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                  )}
                >
                  <span className={cn("h-2.5 w-2.5 rounded-full", definition.dot)} aria-hidden="true" />
                  {definition.label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs font-semibold",
                      active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600",
                    )}
                  >
                    {tabCounts[definition.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="w-full lg:w-72">
            <label htmlFor="buscador" className="sr-only">
              Buscar por producto, código o proveedor
            </label>
            <input
              id="buscador"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar producto, código o proveedor"
              className={inputClass}
            />
          </div>
        </div>

        <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === "orders" ? (
            visibleOrders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-600">
                {orders.length === 0
                  ? "Esta semana no hace falta pedirle nada a ningún proveedor."
                  : "No encontramos pedidos que coincidan con tu búsqueda."}
              </div>
            ) : (
              <div className="space-y-4">
                {visibleOrders.map((order) => (
                  <SupplierOrderCard key={order.id} order={order} />
                ))}
              </div>
            )
          ) : (
            <ProductTable
              key={`${tab}-${query}`}
              rows={visibleRows}
              mode={tab === "dead_stock" ? "dead" : "risk"}
              emptyMessage={
                query.trim() ? "No encontramos productos que coincidan con tu búsqueda." : EMPTY_MESSAGES[tab]
              }
            />
          )}
        </div>
      </section>

      <HistoryList uploads={historyWithDeltas} currentId={upload.id} />
    </div>
  );
}
