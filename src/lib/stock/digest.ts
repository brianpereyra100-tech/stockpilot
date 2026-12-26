import {
  ACTION_PLAN_LIMITS,
  ActionPlanInputSchema,
  type ActionPlanInput,
} from "@/schemas/ai";
import type { StockCalculationReport } from "./calculator";
import { formatArs, formatDaysLeft, formatQuantity } from "./format";

export interface BuildActionPlanInputOptions {
  businessName?: string | null;
  rubro?: string | null;
  topCriticalLimit?: number;
  topDeadStockLimit?: number;
}

/**
 * Compacta el reporte determinístico en un resumen acotado para la IA:
 * totales, top productos críticos, top stock inmovilizado y pedidos por
 * proveedor. Nunca incluye el Excel completo ni productos sin novedades.
 */
export function buildActionPlanInput(
  report: StockCalculationReport,
  options: BuildActionPlanInputOptions = {},
): ActionPlanInput {
  const { summary, snapshots, supplierOrders, config } = report;
  const topCriticalLimit = Math.min(
    options.topCriticalLimit ?? 10,
    ACTION_PLAN_LIMITS.maxCriticalItems,
  );
  const topDeadStockLimit = Math.min(
    options.topDeadStockLimit ?? 10,
    ACTION_PLAN_LIMITS.maxDeadStockItems,
  );

  const topCritical = snapshots
    .filter((s) => s.status === "critical" || s.status === "warning")
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "critical" ? -1 : 1;
      const daysDiff = (a.days_left ?? Infinity) - (b.days_left ?? Infinity);
      if (daysDiff !== 0) return daysDiff;
      return b.moved_value - a.moved_value;
    })
    .slice(0, topCriticalLimit)
    .map((s) => ({
      sku: s.sku,
      name: s.name,
      supplier: s.supplier,
      status: s.status as "critical" | "warning",
      abcClass: s.abc_class,
      stockQty: s.stock_qty,
      daysLeft: s.days_left,
      daysLeftLabel: formatDaysLeft(s.days_left),
      suggestedOrderQty: s.suggested_order_qty,
    }));

  const topDeadStock = snapshots
    .filter((s) => s.status === "dead_stock" && s.dead_stock_value > 0)
    .sort((a, b) => b.dead_stock_value - a.dead_stock_value || a.name.localeCompare(b.name, "es-AR"))
    .slice(0, topDeadStockLimit)
    .map((s) => ({
      sku: s.sku,
      name: s.name,
      supplier: s.supplier,
      stockQty: s.stock_qty,
      deadStockValue: s.dead_stock_value,
      deadStockValueFormatted: formatArs(s.dead_stock_value),
    }));

  const supplierGroups = supplierOrders
    .slice(0, ACTION_PLAN_LIMITS.maxSupplierGroups)
    .map((order) => {
      const items = order.items.slice(0, ACTION_PLAN_LIMITS.maxItemsPerSupplier);
      return {
        supplierName: order.supplier_name,
        items: items.map((item) => ({
          sku: item.sku,
          name: item.name,
          suggestedOrderQty: item.suggested_order_qty,
          suggestedOrderQtyFormatted: formatQuantity(item.suggested_order_qty),
          urgent: item.status === "critical",
        })),
        totalUnits: items.reduce((sum, item) => sum + item.suggested_order_qty, 0),
        omittedItemsCount: order.items.length - items.length,
      };
    });

  return ActionPlanInputSchema.parse({
    summaryStats: {
      businessName: options.businessName?.trim() || null,
      rubro: options.rubro?.trim() || null,
      periodDays: config.period_days,
      leadTimeDays: config.lead_time_days,
      targetCoverageDays: config.target_coverage_days,
      totalSkus: summary.total_skus,
      criticalCount: summary.critical_count,
      warningCount: summary.warning_count,
      deadStockCount: summary.dead_stock_count,
      healthyCount: summary.healthy_count,
      totalDeadStockValue: summary.total_dead_stock_value,
      totalDeadStockValueFormatted: formatArs(summary.total_dead_stock_value),
      totalSuggestedOrderUnits: summary.total_suggested_order_units,
      totalSuggestedOrderUnitsFormatted: formatQuantity(summary.total_suggested_order_units),
      totalSuggestedOrderCost: summary.total_suggested_order_cost,
      totalSuggestedOrderCostFormatted: formatArs(summary.total_suggested_order_cost),
      suppliersToOrderCount: supplierOrders.length,
    },
    topCritical,
    topDeadStock,
    supplierGroups,
  });
}
