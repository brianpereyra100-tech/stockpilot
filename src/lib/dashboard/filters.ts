import { normalizeColumnName } from "@/lib/uploads/mapping";
import type { SnapshotView, SupplierOrderView } from "@/lib/data/types";

export type DashboardTab = "critical" | "warning" | "dead_stock" | "orders";

/** Búsqueda insensible a mayúsculas y tildes. */
export function matchesQuery(query: string, ...fields: Array<string | null | undefined>): boolean {
  const needle = normalizeColumnName(query);
  if (!needle) {
    return true;
  }
  return fields.some((field) => field && normalizeColumnName(field).includes(needle));
}

function compareDaysLeft(a: SnapshotView, b: SnapshotView): number {
  const da = a.days_left ?? Number.POSITIVE_INFINITY;
  const db = b.days_left ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da - db;
  return a.name.localeCompare(b.name, "es-AR");
}

/**
 * Filtra y ordena los productos de una pestaña del tablero:
 * quiebre y reposición por urgencia (menos días primero), stock clavado por capital.
 */
export function filterSnapshots(
  snapshots: readonly SnapshotView[],
  tab: Exclude<DashboardTab, "orders">,
  query: string,
): SnapshotView[] {
  const rows = snapshots.filter(
    (s) => s.status === tab && matchesQuery(query, s.name, s.sku, s.supplier),
  );

  if (tab === "dead_stock") {
    return rows.sort(
      (a, b) => b.dead_stock_value - a.dead_stock_value || a.name.localeCompare(b.name, "es-AR"),
    );
  }
  return rows.sort(compareDaysLeft);
}

export function filterOrders(orders: readonly SupplierOrderView[], query: string): SupplierOrderView[] {
  return orders.filter(
    (order) =>
      matchesQuery(query, order.supplier_name) ||
      order.items.some((item) => matchesQuery(query, item.name, item.sku)),
  );
}

export function countByStatus(snapshots: readonly SnapshotView[]) {
  const counts = { critical: 0, warning: 0, dead_stock: 0, healthy: 0 };
  for (const snapshot of snapshots) {
    counts[snapshot.status] += 1;
  }
  return counts;
}
