import type { SupplierOrderItem } from "@/schemas/stock";

const UTF8_BOM = "\uFEFF";
const DELIMITER = ";";
const NEWLINE = "\r\n";

const CSV_HEADERS = [
  "Proveedor",
  "SKU",
  "Producto",
  "Stock actual",
  "Días de stock",
  "Cantidad a pedir",
  "Costo unitario",
  "Costo estimado",
  "Prioridad",
] as const;

function neutralizeFormula(text: string): string {
  // Evita inyección de fórmulas al abrir el CSV en Excel.
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function escapeText(value: string): string {
  const safe = neutralizeFormula(value);
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Número con coma decimal, como lo espera Excel configurado en Argentina. */
function formatCsvNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "";
  }
  return String(value).replace(".", ",");
}

function priorityLabel(status: SupplierOrderItem["status"]): string {
  switch (status) {
    case "critical":
      return "Urgente";
    case "warning":
      return "Reponer pronto";
    case "healthy":
      return "Normal";
    case "dead_stock":
      return "Sin ventas";
  }
}

/**
 * Genera el CSV (UTF-8 con BOM, separador ";") de una orden de compra a proveedor.
 */
export function buildOrderCsv(supplierName: string, items: readonly SupplierOrderItem[]): string {
  const rows = items.map((item) =>
    [
      escapeText(supplierName),
      escapeText(item.sku),
      escapeText(item.name),
      formatCsvNumber(item.stock_qty),
      formatCsvNumber(item.days_left),
      formatCsvNumber(item.suggested_order_qty),
      formatCsvNumber(item.unit_cost),
      formatCsvNumber(item.estimated_line_cost),
      priorityLabel(item.status),
    ].join(DELIMITER),
  );

  return UTF8_BOM + [CSV_HEADERS.join(DELIMITER), ...rows].join(NEWLINE) + NEWLINE;
}

/**
 * Nombre de archivo seguro: pedido-<proveedor>-<AAAA-MM-DD>.csv
 */
export function buildOrderCsvFilename(supplierName: string, isoDate: string): string {
  const slug = supplierName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const day = isoDate.slice(0, 10);
  return `pedido-${slug || "proveedor"}-${day}.csv`;
}

/**
 * Enlace de WhatsApp con el mensaje precargado (el usuario elige el contacto).
 */
export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
