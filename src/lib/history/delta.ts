import { roundTo } from "@/lib/stock/calculator";
import type { UploadView } from "@/lib/data/types";

export interface DeadStockDelta {
  /** Diferencia absoluta en pesos (actual − anterior). */
  amount: number;
  /** Variación porcentual redondeada a 1 decimal; null si la carga anterior era $ 0. */
  percent: number | null;
  direction: "up" | "down" | "same";
}

/**
 * Compara el capital inmovilizado de una carga contra la anterior.
 * Devuelve null cuando no hay carga previa con qué comparar.
 * (Cálculo determinístico: nunca se delega a la IA.)
 */
export function computeDeadStockDelta(
  current: number,
  previous: number | null | undefined,
): DeadStockDelta | null {
  if (previous === null || previous === undefined) {
    return null;
  }

  const amount = roundTo(current - previous, 2);
  const direction = amount > 0 ? "up" : amount < 0 ? "down" : "same";
  const percent = previous > 0 ? roundTo((amount / previous) * 100, 1) : null;

  return { amount, percent, direction };
}

export interface UploadWithDelta extends UploadView {
  delta: DeadStockDelta | null;
}

/**
 * Recibe el historial ordenado de más reciente a más antiguo y calcula, para
 * cada carga, la variación del capital inmovilizado respecto a la anterior.
 */
export function withDeadStockDeltas(uploadsNewestFirst: readonly UploadView[]): UploadWithDelta[] {
  return uploadsNewestFirst.map((upload, index) => ({
    ...upload,
    delta: computeDeadStockDelta(upload.dead_stock_value, uploadsNewestFirst[index + 1]?.dead_stock_value),
  }));
}
