/**
 * Formateo determinístico de cifras para Argentina (es-AR).
 * La IA recibe estos textos ya formateados y solo los copia: nunca calcula.
 */

const arsFormatter = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const quantityFormatter = new Intl.NumberFormat("es-AR", {
  maximumFractionDigits: 3,
});

const daysFormatter = new Intl.NumberFormat("es-AR", {
  maximumFractionDigits: 1,
});

function normalizeSpaces(text: string): string {
  return text.replace(/[\u00A0\u202F]/g, " ");
}

/** 581609 -> "$ 581.609,00" */
export function formatArs(value: number): string {
  return normalizeSpaces(arsFormatter.format(Object.is(value, -0) ? 0 : value));
}

/** 1200 -> "1.200"; 2.5 -> "2,5" */
export function formatQuantity(value: number): string {
  return normalizeSpaces(quantityFormatter.format(Object.is(value, -0) ? 0 : value));
}

/** null -> "sin ventas en el período"; 0 -> "sin stock"; 1.5 -> "1,5 días" */
export function formatDaysLeft(daysLeft: number | null): string {
  if (daysLeft === null) {
    return "sin ventas en el período";
  }
  if (daysLeft <= 0) {
    return "sin stock";
  }
  const formatted = normalizeSpaces(daysFormatter.format(daysLeft));
  return formatted === "1" ? "1 día" : `${formatted} días`;
}
