import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseSpreadsheet } from "@/lib/excel/parser";
import {
  calculateDailyVelocity,
  calculateDaysLeft,
  calculateDeadStockValue,
  calculateStockReport,
  calculateSuggestedOrderQty,
  classifyAbc,
  determineProductStatus,
  groupReplenishmentBySupplier,
} from "@/lib/stock/calculator";
import type { NormalizedProductRow } from "@/schemas/stock";

describe("Fórmulas puras de src/lib/stock/calculator.ts", () => {
  it("calcula daily_velocity = sold_qty / period_days", () => {
    expect(calculateDailyVelocity(28, 7)).toBe(4);
    expect(calculateDailyVelocity(0, 7)).toBe(0);
    expect(calculateDailyVelocity(15, 30)).toBe(0.5);
    expect(() => calculateDailyVelocity(10, 0)).toThrow();
    expect(() => calculateDailyVelocity(10, -7)).toThrow();
  });

  it("calcula days_left = daily_velocity > 0 ? stock_qty / daily_velocity : null", () => {
    expect(calculateDaysLeft(10, 2)).toBe(5);
    expect(calculateDaysLeft(0, 2)).toBe(0);
    expect(calculateDaysLeft(15, 0)).toBeNull();
    expect(calculateDaysLeft(0, 0)).toBeNull();
  });

  it("calcula suggested_order_qty = Math.max(0, Math.ceil((daily_velocity * target_coverage_days) - stock_qty))", () => {
    expect(calculateSuggestedOrderQty(6, 4, 15)).toBe(54);
    expect(calculateSuggestedOrderQty(5, 10 / 7, 15)).toBe(17); // 21.4285 - 5 = 16.4285 -> 17
    expect(calculateSuggestedOrderQty(40, 2, 15)).toBe(0); // sobrestockeado
    expect(calculateSuggestedOrderQty(10, 0, 15)).toBe(0); // sin venta
    // Protección contra ruido binario IEEE-754: (2.1 / 7) * 10 - 3 === 4.44e-16 -> debe ser 0
    expect(calculateSuggestedOrderQty(3, 2.1 / 7, 10)).toBe(0);
  });

  it("calcula dead_stock_value únicamente si sold_qty === 0 y stock_qty > 0", () => {
    expect(calculateDeadStockValue(14, 0, 9600)).toBe(134400);
    expect(calculateDeadStockValue(18, 0, 8200.5)).toBe(147609);
    expect(calculateDeadStockValue(14, 1, 9600)).toBe(0);
    expect(calculateDeadStockValue(0, 0, 9600)).toBe(0);
  });

  it("determina status respetando prioridades y límites exactos", () => {
    // dead_stock
    expect(
      determineProductStatus({
        stockQty: 10,
        soldQty: 0,
        daysLeft: null,
        leadTimeDays: 5,
      }),
    ).toBe("dead_stock");

    // critical (<= lead_time_days, incluso 0 y el borde exacto 5)
    expect(
      determineProductStatus({
        stockQty: 0,
        soldQty: 14,
        daysLeft: 0,
        leadTimeDays: 5,
      }),
    ).toBe("critical");
    expect(
      determineProductStatus({
        stockQty: 5,
        soldQty: 7,
        daysLeft: 5,
        leadTimeDays: 5,
      }),
    ).toBe("critical");

    // warning (<= lead_time_days * 2, incluyendo el borde exacto 10)
    expect(
      determineProductStatus({
        stockQty: 6,
        soldQty: 7,
        daysLeft: 6,
        leadTimeDays: 5,
      }),
    ).toBe("warning");
    expect(
      determineProductStatus({
        stockQty: 10,
        soldQty: 7,
        daysLeft: 10,
        leadTimeDays: 5,
      }),
    ).toBe("warning");

    // healthy (> lead_time_days * 2 y caso stock 0 / venta 0)
    expect(
      determineProductStatus({
        stockQty: 11,
        soldQty: 7,
        daysLeft: 11,
        leadTimeDays: 5,
      }),
    ).toBe("healthy");
    expect(
      determineProductStatus({
        stockQty: 0,
        soldQty: 0,
        daysLeft: null,
        leadTimeDays: 5,
      }),
    ).toBe("healthy");
  });
});

describe("classifyAbc (Pareto 80% / 15% / 5%)", () => {
  it("clasifica exactamente A (top 80%), B (siguiente 15%) y C (último 5%)", () => {
    const items = [
      { sku: "P1", sold_qty: 50, unit_cost: 50, sale_price: 100 }, // 5000 (50%) -> A
      { sku: "P2", sold_qty: 30, unit_cost: 50, sale_price: 100 }, // 3000 (acum 80%) -> A
      { sku: "P3", sold_qty: 15, unit_cost: 50, sale_price: 100 }, // 1500 (acum 95%) -> B
      { sku: "P4", sold_qty: 5, unit_cost: 50, sale_price: 100 }, // 500 (acum 100%) -> C
      { sku: "P5", sold_qty: 0, unit_cost: 50, sale_price: 100 }, // 0 -> C
    ];

    const result = classifyAbc(items, "revenue");
    expect(result.basis).toBe("revenue");
    expect(result.classes).toEqual(["A", "A", "B", "C", "C"]);
  });

  it("clasifica como A al producto estrella aunque por sí solo supere el 80%", () => {
    const items = [
      { sku: "STAR", sold_qty: 85, unit_cost: 10, sale_price: 100 }, // 85%
      { sku: "MID", sold_qty: 10, unit_cost: 10, sale_price: 100 }, // 85% -> 95%
      { sku: "TAIL", sold_qty: 5, unit_cost: 10, sale_price: 100 }, // 95% -> 100%
    ];

    const result = classifyAbc(items, "auto");
    expect(result.classes).toEqual(["A", "B", "C"]);
  });

  it("usa costo movido automáticamente cuando la planilla no trae precio de venta", () => {
    const items = [
      { sku: "C1", sold_qty: 80, unit_cost: 100, sale_price: 0 },
      { sku: "C2", sold_qty: 15, unit_cost: 100, sale_price: 0 },
      { sku: "C3", sold_qty: 5, unit_cost: 100, sale_price: 0 },
    ];

    const result = classifyAbc(items, "auto");
    expect(result.basis).toBe("cost");
    expect(result.classes).toEqual(["A", "B", "C"]);
  });

  it("asigna C a todos los productos cuando no hubo ventas en el período", () => {
    const items = [
      { sku: "Z1", sold_qty: 0, unit_cost: 500, sale_price: 1000 },
      { sku: "Z2", sold_qty: 0, unit_cost: 300, sale_price: 600 },
    ];

    const result = classifyAbc(items);
    expect(result.classes).toEqual(["C", "C"]);
  });
});

describe("calculateStockReport e integración completa con public/demo-stock.csv", () => {
  it("agrupa pedidos sugeridos por proveedor con subtotales exactos y orden de urgencia", () => {
    const products: NormalizedProductRow[] = [
      {
        sku: "A-1",
        name: "Producto Crítico",
        supplier: "Proveedor Norte",
        stock_qty: 2,
        sold_qty: 14,
        unit_cost: 1000,
        sale_price: 1500,
      },
      {
        sku: "A-2",
        name: "Producto Alerta",
        supplier: "Proveedor Norte",
        stock_qty: 12,
        sold_qty: 14,
        unit_cost: 500,
        sale_price: 800,
      },
      {
        sku: "A-3",
        name: "Producto Sobrestockeado",
        supplier: "Proveedor Norte",
        stock_qty: 100,
        sold_qty: 7,
        unit_cost: 500,
        sale_price: 800,
      },
      {
        sku: "B-1",
        name: "Producto Sin Venta",
        supplier: "Proveedor Sur",
        stock_qty: 20,
        sold_qty: 0,
        unit_cost: 2000,
        sale_price: 3000,
      },
    ];

    const report = calculateStockReport(products, {
      period_days: 7,
      lead_time_days: 5,
      target_coverage_days: 15,
      dead_stock_days: 45,
    });

    const orders = groupReplenishmentBySupplier(report.snapshots);
    expect(orders).toHaveLength(1);
    expect(orders[0]?.supplier_name).toBe("Proveedor Norte");
    expect(orders[0]?.items.map((item) => item.sku)).toEqual(["A-1", "A-2"]);
    // A-1: vel=2, target=30, stock=2 => order=28 * 1000 = 28000
    // A-2: vel=2, target=30, stock=12 => order=18 * 500 = 9000
    expect(orders[0]?.total_units).toBe(46);
    expect(orders[0]?.estimated_total_cost).toBe(37000);
  });

  it("calcula el reporte completo y determinístico para public/demo-stock.csv", () => {
    const demoPath = path.resolve(process.cwd(), "public/demo-stock.csv");
    const buffer = fs.readFileSync(demoPath);

    const parsed = parseSpreadsheet(buffer, { filename: "demo-stock.csv" });
    const report = calculateStockReport(parsed.rows, {
      period_days: 7,
      lead_time_days: 5,
      target_coverage_days: 15,
      dead_stock_days: 45,
    });

    expect(report.summary.total_skus).toBe(25);
    expect(report.summary.critical_count).toBe(7);
    expect(report.summary.warning_count).toBe(6);
    expect(report.summary.healthy_count).toBe(8);
    expect(report.summary.dead_stock_count).toBe(4);
    expect(report.summary.abc_basis).toBe("revenue");

    // Capital inmovilizado exacto:
    // VIN-008: 14 * 9600 = 134400
    // VIN-009: 18 * 8200.50 = 147609
    // GOU-004: 9 * 18500 = 166500
    // DIE-012: 11 * 12100 = 133100
    // Total = 581609
    expect(report.summary.total_dead_stock_value).toBe(581609);

    // Verificar un producto crítico emblemático (VIN-001)
    const malbec = report.snapshots.find((s) => s.sku === "VIN-001");
    expect(malbec).toMatchObject({
      daily_velocity: 4,
      days_left: 1.5,
      suggested_order_qty: 54,
      dead_stock_value: 0,
      status: "critical",
      abc_class: "A",
    });

    // Verificar producto con quiebre total de stock (VIN-003)
    const quiebre = report.snapshots.find((s) => s.sku === "VIN-003");
    expect(quiebre).toMatchObject({
      stock_qty: 0,
      daily_velocity: 2,
      days_left: 0,
      suggested_order_qty: 30,
      status: "critical",
    });

    // Todos los productos sin venta tienen dead_stock y clase C
    const deadItems = report.snapshots.filter((s) => s.status === "dead_stock");
    expect(deadItems).toHaveLength(4);
    for (const item of deadItems) {
      expect(item.abc_class).toBe("C");
      expect(item.suggested_order_qty).toBe(0);
      expect(item.days_left).toBeNull();
      expect(item.dead_stock_value).toBeGreaterThan(0);
    }

    // Existen las 3 categorías ABC y pedidos agrupados para los 5 proveedores
    const classesPresent = new Set(report.snapshots.map((s) => s.abc_class));
    expect(classesPresent).toEqual(new Set(["A", "B", "C"]));
    expect(report.supplierOrders).toHaveLength(5);
  });
});
