import { z } from "zod";
import { AbcClassSchema, SuggestedColumnMappingSchema } from "./stock";

/* -------------------------------------------------------------------------- */
/* Mapeo de columnas asistido por IA                                          */
/* -------------------------------------------------------------------------- */

/**
 * Respuesta cruda esperada de Gemini para el mapeo de columnas.
 */
export const AiColumnMappingResponseSchema = SuggestedColumnMappingSchema.extend({
  confidence: z.number().min(0).max(1),
  notes: z.string().trim().max(600).default(""),
});
export type AiColumnMappingResponse = z.infer<typeof AiColumnMappingResponseSchema>;

/* -------------------------------------------------------------------------- */
/* Plan de acción: entrada compacta (nunca el Excel completo)                 */
/* -------------------------------------------------------------------------- */

export const ACTION_PLAN_LIMITS = {
  maxCriticalItems: 15,
  maxDeadStockItems: 15,
  maxSupplierGroups: 40,
  maxItemsPerSupplier: 40,
} as const;

export const ActionPlanSummaryStatsSchema = z.object({
  businessName: z.string().trim().min(1).max(120).nullable(),
  rubro: z.string().trim().min(1).max(80).nullable(),
  periodDays: z.number().positive(),
  leadTimeDays: z.number().min(0),
  targetCoverageDays: z.number().positive(),
  totalSkus: z.number().int().min(0),
  criticalCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  deadStockCount: z.number().int().min(0),
  healthyCount: z.number().int().min(0),
  totalDeadStockValue: z.number().min(0),
  totalDeadStockValueFormatted: z.string().min(1),
  totalSuggestedOrderUnits: z.number().int().min(0),
  totalSuggestedOrderUnitsFormatted: z.string().min(1),
  totalSuggestedOrderCost: z.number().min(0),
  totalSuggestedOrderCostFormatted: z.string().min(1),
  suppliersToOrderCount: z.number().int().min(0),
});
export type ActionPlanSummaryStats = z.infer<typeof ActionPlanSummaryStatsSchema>;

export const ActionPlanCriticalItemSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  supplier: z.string().min(1),
  status: z.enum(["critical", "warning"]),
  abcClass: AbcClassSchema,
  stockQty: z.number().min(0),
  daysLeft: z.number().min(0).nullable(),
  daysLeftLabel: z.string().min(1),
  suggestedOrderQty: z.number().int().min(0),
});
export type ActionPlanCriticalItem = z.infer<typeof ActionPlanCriticalItemSchema>;

export const ActionPlanDeadStockItemSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  supplier: z.string().min(1),
  stockQty: z.number().min(0),
  deadStockValue: z.number().min(0),
  deadStockValueFormatted: z.string().min(1),
});
export type ActionPlanDeadStockItem = z.infer<typeof ActionPlanDeadStockItemSchema>;

export const ActionPlanSupplierItemSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  suggestedOrderQty: z.number().int().positive(),
  suggestedOrderQtyFormatted: z.string().min(1),
  urgent: z.boolean(),
});
export type ActionPlanSupplierItem = z.infer<typeof ActionPlanSupplierItemSchema>;

export const ActionPlanSupplierGroupSchema = z.object({
  supplierName: z.string().trim().min(1),
  items: z.array(ActionPlanSupplierItemSchema).min(1).max(ACTION_PLAN_LIMITS.maxItemsPerSupplier),
  totalUnits: z.number().int().positive(),
  omittedItemsCount: z.number().int().min(0),
});
export type ActionPlanSupplierGroup = z.infer<typeof ActionPlanSupplierGroupSchema>;

export const ActionPlanInputSchema = z.object({
  summaryStats: ActionPlanSummaryStatsSchema,
  topCritical: z.array(ActionPlanCriticalItemSchema).max(ACTION_PLAN_LIMITS.maxCriticalItems),
  topDeadStock: z.array(ActionPlanDeadStockItemSchema).max(ACTION_PLAN_LIMITS.maxDeadStockItems),
  supplierGroups: z
    .array(ActionPlanSupplierGroupSchema)
    .max(ACTION_PLAN_LIMITS.maxSupplierGroups)
    .refine(
      (groups) => new Set(groups.map((g) => g.supplierName)).size === groups.length,
      "Cada proveedor debe aparecer una sola vez.",
    ),
});
export type ActionPlanInput = z.infer<typeof ActionPlanInputSchema>;

/* -------------------------------------------------------------------------- */
/* Plan de acción: salida                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Respuesta cruda esperada de Gemini (Structured Output).
 * El resumen viene como 4 a 5 líneas separadas para garantizar el formato.
 */
export const AiActionPlanResponseSchema = z.object({
  executiveSummaryLines: z.array(z.string().trim().min(10).max(400)).min(4).max(5),
  supplierMessages: z
    .array(
      z.object({
        supplierName: z.string().trim().min(1).max(200),
        whatsappMessage: z.string().trim().min(20).max(3_000),
      }),
    )
    .max(ACTION_PLAN_LIMITS.maxSupplierGroups),
});
export type AiActionPlanResponse = z.infer<typeof AiActionPlanResponseSchema>;

export const SupplierMessageSchema = z.object({
  supplierName: z.string().min(1),
  whatsappMessage: z.string().min(1),
  source: z.enum(["ai", "fallback"]),
});
export type SupplierMessage = z.infer<typeof SupplierMessageSchema>;
