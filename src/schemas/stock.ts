import { z } from "zod";

/**
 * Estados determinísticos posibles para un SKU en una foto semanal.
 */
export const ProductStatusSchema = z.enum([
  "critical",
  "warning",
  "dead_stock",
  "healthy",
]);
export type ProductStatus = z.infer<typeof ProductStatusSchema>;

/**
 * Clasificación ABC de Pareto por facturación o costo movido.
 */
export const AbcClassSchema = z.enum(["A", "B", "C"]);
export type AbcClass = z.infer<typeof AbcClassSchema>;

/**
 * Estado de suscripción de un comercio.
 */
export const PlanStatusSchema = z.enum(["trial", "active", "paused"]);
export type PlanStatus = z.infer<typeof PlanStatusSchema>;

/**
 * Estado de un pedido agrupado por proveedor.
 */
export const SupplierOrderStatusSchema = z.enum(["draft", "sent"]);
export type SupplierOrderStatus = z.infer<typeof SupplierOrderStatusSchema>;

/**
 * Campos internos de StockPilot a los que se mapean las columnas de la planilla.
 */
export const COLUMN_FIELDS = [
  "sku",
  "name",
  "supplier",
  "stock_qty",
  "sold_qty",
  "unit_cost",
  "sale_price",
] as const;
export type ColumnField = (typeof COLUMN_FIELDS)[number];

export const REQUIRED_COLUMN_FIELDS = ["name", "stock_qty", "sold_qty"] as const;

export const COLUMN_FIELD_LABELS: Record<ColumnField, string> = {
  sku: "Código / SKU",
  name: "Nombre del producto",
  supplier: "Proveedor",
  stock_qty: "Stock actual",
  sold_qty: "Cantidad vendida",
  unit_cost: "Costo unitario",
  sale_price: "Precio de venta",
};

const optionalHeader = z
  .string()
  .trim()
  .min(1, "El nombre de columna no puede estar vacío.")
  .max(200, "El nombre de columna es demasiado largo.")
  .nullable()
  .default(null);

/**
 * Mapeo confirmado entre los campos internos de StockPilot y los encabezados
 * reales de la planilla exportada por el sistema de caja del comercio.
 * Se guarda en businesses.column_mapping para no volver a llamar a la IA.
 */
export const ColumnMappingSchema = z
  .object({
    sku: optionalHeader,
    name: z
      .string({ error: "Falta asignar la columna de nombre del producto." })
      .trim()
      .min(1, "Falta asignar la columna de nombre del producto.")
      .max(200),
    supplier: optionalHeader,
    stock_qty: z
      .string({ error: "Falta asignar la columna de stock actual." })
      .trim()
      .min(1, "Falta asignar la columna de stock actual.")
      .max(200),
    sold_qty: z
      .string({ error: "Falta asignar la columna de cantidad vendida." })
      .trim()
      .min(1, "Falta asignar la columna de cantidad vendida.")
      .max(200),
    unit_cost: optionalHeader,
    sale_price: optionalHeader,
  })
  .superRefine((mapping, ctx) => {
    const seen = new Map<string, ColumnField>();
    for (const field of COLUMN_FIELDS) {
      const header = mapping[field];
      if (!header) continue;
      const key = header.trim().toLowerCase();
      const previous = seen.get(key);
      if (previous) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: `La columna "${header}" ya está asignada a "${COLUMN_FIELD_LABELS[previous]}". Cada columna se puede usar una sola vez.`,
        });
      } else {
        seen.set(key, field);
      }
    }
  });
export type ColumnMapping = z.infer<typeof ColumnMappingSchema>;

/**
 * Mapeo sugerido (por IA o heurística) antes de la confirmación del usuario:
 * cualquier campo puede quedar sin asignar.
 */
export const SuggestedColumnMappingSchema = z.object({
  sku: z.string().nullable(),
  name: z.string().nullable(),
  supplier: z.string().nullable(),
  stock_qty: z.string().nullable(),
  sold_qty: z.string().nullable(),
  unit_cost: z.string().nullable(),
  sale_price: z.string().nullable(),
});
export type SuggestedColumnMapping = z.infer<typeof SuggestedColumnMappingSchema>;

/**
 * Fila normalizada salida del parser de Excel/CSV ("modo sucio"),
 * lista para entrar al motor determinístico de cálculo.
 */
export const NormalizedProductRowSchema = z.object({
  sku: z.string().trim().min(1, "El SKU no puede estar vacío."),
  name: z.string().trim().min(1, "El nombre del producto no puede estar vacío."),
  supplier: z.string().trim().min(1).default("Sin proveedor"),
  stock_qty: z
    .number()
    .finite("El stock debe ser un número válido.")
    .min(0, "El stock normalizado no puede ser negativo."),
  sold_qty: z
    .number()
    .finite("La cantidad vendida debe ser un número válido.")
    .min(0, "La cantidad vendida normalizada no puede ser negativa."),
  unit_cost: z
    .number()
    .finite("El costo unitario debe ser un número válido.")
    .min(0, "El costo unitario no puede ser negativo.")
    .default(0),
  sale_price: z
    .number()
    .finite("El precio de venta debe ser un número válido.")
    .min(0, "El precio de venta no puede ser negativo.")
    .default(0),
  source_row: z.number().int().positive().optional(),
});
export type NormalizedProductRow = z.infer<typeof NormalizedProductRowSchema>;

/**
 * Parámetros de reposición del comercio para ejecutar el motor determinístico.
 */
export const StockCalculationConfigSchema = z.object({
  period_days: z
    .number()
    .finite("El período debe ser un número válido.")
    .positive("El período en días debe ser mayor a 0.")
    .max(365, "El período no puede superar los 365 días."),
  lead_time_days: z
    .number()
    .finite("El tiempo de reposición debe ser un número válido.")
    .min(0, "El tiempo de reposición no puede ser negativo.")
    .max(365)
    .default(5),
  target_coverage_days: z
    .number()
    .finite("Los días de cobertura objetivo deben ser un número válido.")
    .positive("Los días de cobertura objetivo deben ser mayores a 0.")
    .max(365)
    .default(15),
  dead_stock_days: z
    .number()
    .finite()
    .positive()
    .max(730)
    .default(45),
  abc_metric: z.enum(["auto", "revenue", "cost"]).default("auto"),
});
export type StockCalculationConfig = z.input<typeof StockCalculationConfigSchema>;
export type ResolvedStockCalculationConfig = z.output<typeof StockCalculationConfigSchema>;

/**
 * Resultado determinístico completo para un producto individual.
 */
export const CalculatedProductSnapshotSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  supplier: z.string().min(1),
  stock_qty: z.number().min(0),
  sold_qty: z.number().min(0),
  unit_cost: z.number().min(0),
  sale_price: z.number().min(0),
  daily_velocity: z.number().min(0),
  days_left: z.number().min(0).nullable(),
  suggested_order_qty: z.number().int().min(0),
  dead_stock_value: z.number().min(0),
  status: ProductStatusSchema,
  abc_class: AbcClassSchema,
  moved_value: z.number().min(0),
  estimated_order_cost: z.number().min(0),
});
export type CalculatedProductSnapshot = z.infer<
  typeof CalculatedProductSnapshotSchema
>;

/**
 * Resumen agregado calculado determinísticamente a partir de todos los SKUs.
 */
export const StockCalculationSummarySchema = z.object({
  total_skus: z.number().int().min(0),
  critical_count: z.number().int().min(0),
  warning_count: z.number().int().min(0),
  dead_stock_count: z.number().int().min(0),
  healthy_count: z.number().int().min(0),
  total_dead_stock_value: z.number().min(0),
  total_suggested_order_units: z.number().int().min(0),
  total_suggested_order_cost: z.number().min(0),
  abc_basis: z.enum(["revenue", "cost"]),
});
export type StockCalculationSummary = z.infer<typeof StockCalculationSummarySchema>;

/**
 * Ítem de pedido agrupado por proveedor (determinístico, entrada para redacción WhatsApp).
 */
export const SupplierOrderItemSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  stock_qty: z.number().min(0),
  days_left: z.number().min(0).nullable(),
  suggested_order_qty: z.number().int().positive(),
  unit_cost: z.number().min(0),
  estimated_line_cost: z.number().min(0),
  status: ProductStatusSchema,
  abc_class: AbcClassSchema,
});
export type SupplierOrderItem = z.infer<typeof SupplierOrderItemSchema>;

export const SupplierOrderDraftSchema = z.object({
  supplier_name: z.string().min(1),
  items: z.array(SupplierOrderItemSchema).min(1),
  total_units: z.number().int().positive(),
  estimated_total_cost: z.number().min(0),
});
export type SupplierOrderDraft = z.infer<typeof SupplierOrderDraftSchema>;
