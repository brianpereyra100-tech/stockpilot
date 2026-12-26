import { cn } from "@/components/ui/styles";
import type { DeadStockDelta } from "@/lib/history/delta";
import { formatArs, formatQuantity } from "@/lib/stock/format";

export function DeltaBadge({ delta, className }: { delta: DeadStockDelta | null; className?: string }) {
  if (!delta) {
    return <span className={cn("text-xs text-slate-500", className)}>Primera carga</span>;
  }
  if (delta.direction === "same") {
    return <span className={cn("text-xs font-medium text-slate-600", className)}>Sin cambios</span>;
  }

  const down = delta.direction === "down";
  const arrow = down ? "↓" : "↑";
  const percent = delta.percent !== null ? ` (${down ? "−" : "+"}${Math.abs(delta.percent).toLocaleString("es-AR")}%)` : "";

  return (
    <span
      className={cn("text-xs font-semibold", down ? "text-emerald-700" : "text-red-700", className)}
      title={down ? "Bajó el capital inmovilizado" : "Subió el capital inmovilizado"}
    >
      {arrow} {formatArs(Math.abs(delta.amount))}
      {percent}
    </span>
  );
}

function KpiCard({
  label,
  value,
  accent,
  children,
}: {
  label: string;
  value: string;
  accent: "slate" | "red" | "blue";
  children: React.ReactNode;
}) {
  const accents = {
    slate: "border-l-slate-500",
    red: "border-l-red-600",
    blue: "border-l-blue-700",
  } as const;

  return (
    <div className={cn("rounded-xl border border-slate-200 border-l-4 bg-white p-5 shadow-sm", accents[accent])}>
      <p className="text-sm font-medium text-slate-600">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
      <div className="mt-2 min-h-5 text-sm text-slate-600">{children}</div>
    </div>
  );
}

export function KpiCards({
  deadStockValue,
  deadStockCount,
  delta,
  criticalCount,
  warningCount,
  draftOrders,
  totalOrders,
  draftUnits,
}: {
  deadStockValue: number;
  deadStockCount: number;
  delta: DeadStockDelta | null;
  criticalCount: number;
  warningCount: number;
  draftOrders: number;
  totalOrders: number;
  draftUnits: number;
}) {
  return (
    <section aria-label="Indicadores principales" className="grid gap-4 md:grid-cols-3">
      <KpiCard label="Capital inmovilizado ($)" value={formatArs(deadStockValue)} accent="slate">
        <p>
          {deadStockCount === 0
            ? "No hay productos sin ventas."
            : `${formatQuantity(deadStockCount)} ${deadStockCount === 1 ? "producto" : "productos"} sin ventas en el período.`}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-1">
          <DeltaBadge delta={delta} />
          {delta ? <span className="text-xs text-slate-500">vs. carga anterior</span> : null}
        </p>
      </KpiCard>

      <KpiCard label="Productos en riesgo de quiebre" value={formatQuantity(criticalCount)} accent="red">
        <p>
          {criticalCount === 0
            ? "Ningún producto se queda sin stock antes de la reposición."
            : "Se quedan sin stock antes de que llegue la mercadería."}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {warningCount === 0
            ? "Sin productos para reponer pronto."
            : `Y ${formatQuantity(warningCount)} más para reponer pronto.`}
        </p>
      </KpiCard>

      <KpiCard label="Pedidos listos para enviar" value={formatQuantity(draftOrders)} accent="blue">
        <p>
          {totalOrders === 0
            ? "No hace falta pedir nada esta semana."
            : draftOrders === 0
              ? "Ya marcaste todos los pedidos como enviados."
              : `${formatQuantity(draftUnits)} unidades en ${draftOrders === 1 ? "1 proveedor" : `${draftOrders} proveedores`}.`}
        </p>
        {totalOrders > 0 ? (
          <p className="mt-1 text-xs text-slate-500">
            {formatQuantity(totalOrders - draftOrders)} de {formatQuantity(totalOrders)} ya enviados.
          </p>
        ) : null}
      </KpiCard>
    </section>
  );
}
