import { describe, expect, it } from "vitest";
import { matchesQuery, filterOrders, filterSnapshots, countByStatus } from "@/lib/dashboard/filters";
import type { SnapshotView, SupplierOrderView, UploadView } from "@/lib/data/types";
import { computeDeadStockDelta, withDeadStockDeltas } from "@/lib/history/delta";
import { buildOrderCsv, buildOrderCsvFilename, buildWhatsAppUrl } from "@/lib/orders/export";
import type { SupplierOrderItem } from "@/schemas/stock";

function snapshot(overrides: Partial<SnapshotView>): SnapshotView {
  return {
    id: crypto.randomUUID(),
    sku: "SKU",
    name: "Producto",
    supplier: "Proveedor",
    stock_qty: 10,
    sold_qty: 5,
    unit_cost: 100,
    sale_price: 150,
    daily_velocity: 1,
    days_left: 10,
    suggested_order_qty: 0,
    dead_stock_value: 0,
    status: "healthy",
    abc_class: "B",
    ...overrides,
  };
}

function upload(id: string, deadStock: number): UploadView {
  return {
    id,
    filename: `${id}.csv`,
    period_days: 7,
    total_skus: 25,
    critical_count: 3,
    dead_stock_value: deadStock,
    ai_executive_summary: null,
    created_at: "2026-12-18T21:00:00.000Z",
  };
}

describe("computeDeadStockDelta / withDeadStockDeltas", () => {
  it("detecta baja, suba, sin cambios y primera carga", () => {
    expect(computeDeadStockDelta(581609, 600000)).toEqual({ amount: -18391, percent: -3.1, direction: "down" });
    expect(computeDeadStockDelta(650000.5, 600000)).toEqual({ amount: 50000.5, percent: 8.3, direction: "up" });
    expect(computeDeadStockDelta(1000, 1000)).toEqual({ amount: 0, percent: 0, direction: "same" });
    expect(computeDeadStockDelta(1000, null)).toBeNull();
  });

  it("no calcula porcentaje cuando la carga anterior no tenía capital inmovilizado", () => {
    expect(computeDeadStockDelta(5000, 0)).toEqual({ amount: 5000, percent: null, direction: "up" });
  });

  it("compara cada carga con la anterior en un historial ordenado de nuevo a viejo", () => {
    const result = withDeadStockDeltas([upload("c", 500), upload("b", 800), upload("a", 800)]);
    expect(result.map((u) => u.delta?.direction ?? null)).toEqual(["down", "same", null]);
    expect(result[0]?.delta?.amount).toBe(-300);
  });
});

describe("exportación de pedidos", () => {
  const items: SupplierOrderItem[] = [
    {
      sku: "VIN-001",
      name: 'Malbec "Reserva"; 750ml',
      stock_qty: 6,
      days_left: 1.5,
      suggested_order_qty: 54,
      unit_cost: 12500.5,
      estimated_line_cost: 675027,
      status: "critical",
      abc_class: "A",
    },
    {
      sku: "VIN-002",
      name: "=HYPERLINK(\"http://malo\")",
      stock_qty: 0,
      days_left: null,
      suggested_order_qty: 3,
      unit_cost: 100,
      estimated_line_cost: 300,
      status: "warning",
      abc_class: "B",
    },
  ];

  it("genera un CSV con BOM, separador ';', coma decimal y escapado correcto", () => {
    const csv = buildOrderCsv("Catena & Cía", items);
    const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      "Proveedor;SKU;Producto;Stock actual;Días de stock;Cantidad a pedir;Costo unitario;Costo estimado;Prioridad",
    );
    expect(lines[1]).toBe('Catena & Cía;VIN-001;"Malbec ""Reserva""; 750ml";6;1,5;54;12500,5;675027;Urgente');
    // Días de stock vacío si no hay ventas; fórmula neutralizada con apóstrofo.
    expect(lines[2]).toContain("\"'=HYPERLINK(\"\"http://malo\"\")\"");
    expect(lines[2]).toContain(";0;;3;100;300;Reponer pronto");
  });

  it("arma un nombre de archivo seguro y el enlace de WhatsApp con el mensaje codificado", () => {
    expect(buildOrderCsvFilename("Distribuidora Catena & Cía", "2026-12-19T10:00:00Z")).toBe(
      "pedido-distribuidora-catena-cia-2026-12-19.csv",
    );
    expect(buildOrderCsvFilename("???", "2026-12-19")).toBe("pedido-proveedor-2026-12-19.csv");

    const message = "Hola, ¿cómo andan?\n• Malbec — 54 u.";
    const url = buildWhatsAppUrl(message);
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(url.replace("https://wa.me/?text=", ""))).toBe(message);
  });
});

describe("filtros del tablero", () => {
  const rows = [
    snapshot({ sku: "A", name: "Yerba Orgánica", status: "warning", days_left: 8 }),
    snapshot({ sku: "B", name: "Malbec Reserva", status: "critical", days_left: 3, supplier: "Catena & Cía" }),
    snapshot({ sku: "C", name: "Aceite de Oliva", status: "critical", days_left: 0 }),
    snapshot({ sku: "D", name: "Salsa de Trufa", status: "dead_stock", days_left: null, dead_stock_value: 166500 }),
    snapshot({ sku: "E", name: "Alga Espirulina", status: "dead_stock", days_left: null, dead_stock_value: 133100 }),
    snapshot({ sku: "F", name: "Granola", status: "healthy" }),
  ];

  it("ordena quiebres por urgencia y stock clavado por capital parado", () => {
    expect(filterSnapshots(rows, "critical", "").map((r) => r.sku)).toEqual(["C", "B"]);
    expect(filterSnapshots(rows, "dead_stock", "").map((r) => r.sku)).toEqual(["D", "E"]);
    expect(filterSnapshots(rows, "warning", "").map((r) => r.sku)).toEqual(["A"]);
  });

  it("busca por nombre, código y proveedor sin importar tildes ni mayúsculas", () => {
    expect(filterSnapshots(rows, "critical", "CIA").map((r) => r.sku)).toEqual(["B"]);
    expect(filterSnapshots(rows, "critical", "oliva").map((r) => r.sku)).toEqual(["C"]);
    expect(filterSnapshots(rows, "dead_stock", "e").map((r) => r.sku)).toEqual(["D", "E"]);
    expect(matchesQuery("organica", "Yerba Orgánica")).toBe(true);
    expect(matchesQuery("", "cualquier cosa")).toBe(true);
    expect(matchesQuery("zzz", "Yerba", null)).toBe(false);
  });

  it("cuenta productos por estado y filtra pedidos por proveedor o producto", () => {
    expect(countByStatus(rows)).toEqual({ critical: 2, warning: 1, dead_stock: 2, healthy: 1 });

    const orders: SupplierOrderView[] = [
      {
        id: "1",
        supplier_name: "Catena & Cía",
        items: [{ sku: "B", name: "Malbec Reserva" } as SupplierOrderItem],
        whatsapp_message: null,
        status: "draft",
        created_at: "2026-12-18T21:00:00.000Z",
      },
      {
        id: "2",
        supplier_name: "Molinos Pampa",
        items: [{ sku: "A", name: "Yerba Orgánica" } as SupplierOrderItem],
        whatsapp_message: null,
        status: "sent",
        created_at: "2026-12-18T21:00:00.000Z",
      },
    ];
    expect(filterOrders(orders, "molinos").map((o) => o.id)).toEqual(["2"]);
    expect(filterOrders(orders, "malbec").map((o) => o.id)).toEqual(["1"]);
    expect(filterOrders(orders, "").map((o) => o.id)).toEqual(["1", "2"]);
  });
});
