import {
  CalculatedProductSnapshotSchema,
  NormalizedProductRowSchema,
  StockCalculationConfigSchema,
  StockCalculationSummarySchema,
  SupplierOrderDraftSchema,
  type AbcClass,
  type CalculatedProductSnapshot,
  type NormalizedProductRow,
  type ProductStatus,
  type ResolvedStockCalculationConfig,
  type StockCalculationConfig,
  type StockCalculationSummary,
  type SupplierOrderDraft,
} from "@/schemas/stock";

const FLOAT_EPSILON = 1e-9;

export interface StockCalculationReport {
  config: ResolvedStockCalculationConfig;
  snapshots: CalculatedProductSnapshot[];
  summary: StockCalculationSummary;
  supplierOrders: SupplierOrderDraft[];
}

/**
 * Redondeo determinístico a N decimales evitando -0 y ruido binario.
 */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) {
    throw new Error("No se puede redondear un valor numérico inválido.");
  }
  const factor = 10 ** decimals;
  const adjusted =
    value >= 0
      ? value + Number.EPSILON * Math.max(1, Math.abs(value))
      : value - Number.EPSILON * Math.max(1, Math.abs(value));
  const rounded = Math.round(adjusted * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Velocidad diaria de venta: sold_qty / period_days.
 */
export function calculateDailyVelocity(soldQty: number, periodDays: number): number {
  if (!Number.isFinite(periodDays) || periodDays <= 0) {
    throw new Error("El período en días debe ser un número mayor a 0.");
  }
  if (!Number.isFinite(soldQty) || soldQty < 0) {
    throw new Error("La cantidad vendida debe ser un número mayor o igual a 0.");
  }
  return soldQty / periodDays;
}

/**
 * Días de stock restantes: daily_velocity > 0 ? stock_qty / daily_velocity : null.
 */
export function calculateDaysLeft(
  stockQty: number,
  dailyVelocity: number,
): number | null {
  if (!Number.isFinite(stockQty) || stockQty < 0) {
    throw new Error("El stock actual debe ser un número mayor o igual a 0.");
  }
  if (!Number.isFinite(dailyVelocity) || dailyVelocity < 0) {
    throw new Error("La velocidad diaria debe ser un número mayor o igual a 0.");
  }
  if (dailyVelocity <= 0) {
    return null;
  }
  return stockQty / dailyVelocity;
}

/**
 * Cantidad sugerida a pedir para alcanzar target_coverage_days:
 * Math.max(0, Math.ceil((daily_velocity * target_coverage_days) - stock_qty))
 */
export function calculateSuggestedOrderQty(
  stockQty: number,
  dailyVelocity: number,
  targetCoverageDays: number,
): number {
  if (!Number.isFinite(targetCoverageDays) || targetCoverageDays <= 0) {
    throw new Error("Los días de cobertura objetivo deben ser mayores a 0.");
  }
  if (!Number.isFinite(stockQty) || stockQty < 0) {
    throw new Error("El stock actual debe ser un número mayor o igual a 0.");
  }
  if (!Number.isFinite(dailyVelocity) || dailyVelocity < 0) {
    throw new Error("La velocidad diaria debe ser un número mayor o igual a 0.");
  }

  const rawNeeded = dailyVelocity * targetCoverageDays - stockQty;
  const nearestInt = Math.round(rawNeeded);
  const adjustedNeeded =
    Math.abs(rawNeeded - nearestInt) < FLOAT_EPSILON ? nearestInt : rawNeeded;

  return Math.max(0, Math.ceil(adjustedNeeded));
}

/**
 * Capital inmovilizado: si sold_qty === 0 y stock_qty > 0 => stock_qty * unit_cost; si no, 0.
 */
export function calculateDeadStockValue(
  stockQty: number,
  soldQty: number,
  unitCost: number,
): number {
  if (soldQty === 0 && stockQty > 0) {
    return roundTo(stockQty * unitCost, 2);
  }
  return 0;
}

/**
 * Estado determinístico del SKU:
 * - 'dead_stock' si sold_qty === 0 && stock_qty > 0
 * - 'critical' si days_left !== null && days_left <= lead_time_days
 * - 'warning' si days_left !== null && days_left <= lead_time_days * 2
 * - 'healthy' en el resto de los casos
 */
export function determineProductStatus(params: {
  stockQty: number;
  soldQty: number;
  daysLeft: number | null;
  leadTimeDays: number;
}): ProductStatus {
  const { stockQty, soldQty, daysLeft, leadTimeDays } = params;

  if (soldQty === 0 && stockQty > 0) {
    return "dead_stock";
  }
  if (daysLeft !== null && daysLeft <= leadTimeDays + FLOAT_EPSILON) {
    return "critical";
  }
  if (daysLeft !== null && daysLeft <= leadTimeDays * 2 + FLOAT_EPSILON) {
    return "warning";
  }
  return "healthy";
}

export interface AbcClassifiableItem {
  sku: string;
  sold_qty: number;
  unit_cost: number;
  sale_price: number;
}

export interface AbcClassificationResult {
  classes: AbcClass[];
  movedValues: number[];
  basis: "revenue" | "cost";
}

/**
 * Clasificación ABC de Pareto por facturación (sold_qty * sale_price) o costo
 * movido (sold_qty * unit_cost):
 * - A: top 80% acumulado
 * - B: siguiente 15% (80% a 95%)
 * - C: último 5% (95% a 100%) y SKUs sin movimiento
 */
export function classifyAbc(
  items: readonly AbcClassifiableItem[],
  metric: "auto" | "revenue" | "cost" = "auto",
): AbcClassificationResult {
  const hasAnySalePrice = items.some((item) => item.sale_price > 0);
  const basis: "revenue" | "cost" =
    metric === "auto" ? (hasAnySalePrice ? "revenue" : "cost") : metric;

  const movedValues = items.map((item) => {
    const unitValue = basis === "revenue" ? item.sale_price : item.unit_cost;
    return roundTo(item.sold_qty * unitValue, 2);
  });

  const classes: AbcClass[] = new Array<AbcClass>(items.length).fill("C");
  const totalMovedValue = movedValues.reduce((acc, value) => acc + value, 0);

  if (totalMovedValue <= 0) {
    return { classes, movedValues, basis };
  }

  const sortedIndices = items
    .map((_, index) => index)
    .sort((a, b) => {
      const valDiff = (movedValues[b] ?? 0) - (movedValues[a] ?? 0);
      if (Math.abs(valDiff) > FLOAT_EPSILON) {
        return valDiff;
      }
      const soldDiff = (items[b]?.sold_qty ?? 0) - (items[a]?.sold_qty ?? 0);
      if (Math.abs(soldDiff) > FLOAT_EPSILON) {
        return soldDiff;
      }
      return (items[a]?.sku ?? "").localeCompare(items[b]?.sku ?? "");
    });

  let cumulativeValue = 0;

  for (const index of sortedIndices) {
    const moved = movedValues[index] ?? 0;
    if (moved <= 0) {
      classes[index] = "C";
      continue;
    }

    const prevShare = cumulativeValue / totalMovedValue;
    if (prevShare < 0.8 - FLOAT_EPSILON) {
      classes[index] = "A";
    } else if (prevShare < 0.95 - FLOAT_EPSILON) {
      classes[index] = "B";
    } else {
      classes[index] = "C";
    }

    cumulativeValue += moved;
  }

  return { classes, movedValues, basis };
}

/**
 * Agrupa determinísticamente los SKUs que requieren reposición por proveedor,
 * dejando listos los totales exactos para que Fase 2 solo redacte el WhatsApp.
 */
export function groupReplenishmentBySupplier(
  snapshots: readonly CalculatedProductSnapshot[],
): SupplierOrderDraft[] {
  const bySupplier = new Map<string, CalculatedProductSnapshot[]>();

  for (const snapshot of snapshots) {
    if (snapshot.suggested_order_qty <= 0) {
      continue;
    }
    const supplierName = snapshot.supplier.trim() || "Sin proveedor";
    const list = bySupplier.get(supplierName);
    if (list) {
      list.push(snapshot);
    } else {
      bySupplier.set(supplierName, [snapshot]);
    }
  }

  const statusPriority: Record<ProductStatus, number> = {
    critical: 0,
    warning: 1,
    healthy: 2,
    dead_stock: 3,
  };

  const drafts: SupplierOrderDraft[] = [];

  for (const [supplierName, items] of bySupplier.entries()) {
    const sortedItems = [...items].sort((a, b) => {
      const statusDiff = statusPriority[a.status] - statusPriority[b.status];
      if (statusDiff !== 0) return statusDiff;
      const daysA = a.days_left ?? Number.POSITIVE_INFINITY;
      const daysB = b.days_left ?? Number.POSITIVE_INFINITY;
      if (daysA !== daysB) return daysA - daysB;
      return a.name.localeCompare(b.name, "es-AR");
    });

    const mappedItems = sortedItems.map((item) => ({
      sku: item.sku,
      name: item.name,
      stock_qty: item.stock_qty,
      days_left: item.days_left,
      suggested_order_qty: item.suggested_order_qty,
      unit_cost: item.unit_cost,
      estimated_line_cost: roundTo(item.suggested_order_qty * item.unit_cost, 2),
      status: item.status,
      abc_class: item.abc_class,
    }));

    const totalUnits = mappedItems.reduce(
      (sum, item) => sum + item.suggested_order_qty,
      0,
    );
    const estimatedTotalCost = roundTo(
      mappedItems.reduce((sum, item) => sum + item.estimated_line_cost, 0),
      2,
    );

    drafts.push(
      SupplierOrderDraftSchema.parse({
        supplier_name: supplierName,
        items: mappedItems,
        total_units: totalUnits,
        estimated_total_cost: estimatedTotalCost,
      }),
    );
  }

  return drafts.sort((a, b) => {
    const costDiff = b.estimated_total_cost - a.estimated_total_cost;
    if (Math.abs(costDiff) > FLOAT_EPSILON) {
      return costDiff;
    }
    return a.supplier_name.localeCompare(b.supplier_name, "es-AR");
  });
}

/**
 * Ejecuta el motor determinístico completo sobre las filas normalizadas
 * de una planilla y devuelve métricas por SKU, resumen agregado y borradores
 * de pedidos por proveedor.
 */
export function calculateStockReport(
  products: readonly NormalizedProductRow[],
  rawConfig: StockCalculationConfig,
): StockCalculationReport {
  const config = StockCalculationConfigSchema.parse(rawConfig);
  const validatedProducts = products.map((product) =>
    NormalizedProductRowSchema.parse(product),
  );

  const abcResult = classifyAbc(validatedProducts, config.abc_metric);

  let criticalCount = 0;
  let warningCount = 0;
  let deadStockCount = 0;
  let healthyCount = 0;
  let totalDeadStockValue = 0;
  let totalSuggestedOrderUnits = 0;
  let totalSuggestedOrderCost = 0;

  const snapshots: CalculatedProductSnapshot[] = validatedProducts.map(
    (product, index) => {
      const rawDailyVelocity = calculateDailyVelocity(
        product.sold_qty,
        config.period_days,
      );
      const rawDaysLeft = calculateDaysLeft(product.stock_qty, rawDailyVelocity);
      const suggestedOrderQty = calculateSuggestedOrderQty(
        product.stock_qty,
        rawDailyVelocity,
        config.target_coverage_days,
      );
      const deadStockValue = calculateDeadStockValue(
        product.stock_qty,
        product.sold_qty,
        product.unit_cost,
      );
      const status = determineProductStatus({
        stockQty: product.stock_qty,
        soldQty: product.sold_qty,
        daysLeft: rawDaysLeft,
        leadTimeDays: config.lead_time_days,
      });

      const estimatedOrderCost = roundTo(suggestedOrderQty * product.unit_cost, 2);

      switch (status) {
        case "critical":
          criticalCount += 1;
          break;
        case "warning":
          warningCount += 1;
          break;
        case "dead_stock":
          deadStockCount += 1;
          break;
        case "healthy":
          healthyCount += 1;
          break;
      }

      totalDeadStockValue += deadStockValue;
      totalSuggestedOrderUnits += suggestedOrderQty;
      totalSuggestedOrderCost += estimatedOrderCost;

      return CalculatedProductSnapshotSchema.parse({
        sku: product.sku,
        name: product.name,
        supplier: product.supplier,
        stock_qty: product.stock_qty,
        sold_qty: product.sold_qty,
        unit_cost: product.unit_cost,
        sale_price: product.sale_price,
        daily_velocity: roundTo(rawDailyVelocity, 4),
        days_left: rawDaysLeft !== null ? roundTo(rawDaysLeft, 2) : null,
        suggested_order_qty: suggestedOrderQty,
        dead_stock_value: deadStockValue,
        status,
        abc_class: abcResult.classes[index] ?? "C",
        moved_value: abcResult.movedValues[index] ?? 0,
        estimated_order_cost: estimatedOrderCost,
      });
    },
  );

  const summary = StockCalculationSummarySchema.parse({
    total_skus: snapshots.length,
    critical_count: criticalCount,
    warning_count: warningCount,
    dead_stock_count: deadStockCount,
    healthy_count: healthyCount,
    total_dead_stock_value: roundTo(totalDeadStockValue, 2),
    total_suggested_order_units: totalSuggestedOrderUnits,
    total_suggested_order_cost: roundTo(totalSuggestedOrderCost, 2),
    abc_basis: abcResult.basis,
  });

  const supplierOrders = groupReplenishmentBySupplier(snapshots);

  return {
    config,
    snapshots,
    summary,
    supplierOrders,
  };
}
