import { generateActionPlan, type ActionPlanResult } from "@/lib/ai/action-plan";
import {
  parseSpreadsheet,
  type ParsedSpreadsheetResult,
} from "@/lib/excel/parser";
import { calculateStockReport, type StockCalculationReport } from "@/lib/stock/calculator";
import { buildActionPlanInput } from "@/lib/stock/digest";
import type { ColumnMapping } from "@/schemas/stock";

export interface AnalysisInput {
  buffer: Buffer;
  filename: string;
  sheetName?: string;
  columnMapping: ColumnMapping;
  periodDays: number;
  leadTimeDays: number;
  targetCoverageDays: number;
  deadStockDays: number;
  abcMetric: "auto" | "revenue" | "cost";
  businessName: string | null;
  rubro: string | null;
}

export interface AnalysisResult {
  parsed: ParsedSpreadsheetResult;
  report: StockCalculationReport;
  actionPlan: ActionPlanResult;
}

/**
 * Pipeline completo de análisis: parser argentino → motor determinístico →
 * resumen compacto → plan de acción con IA (con fallback). Nunca falla por la IA.
 * Lanza SpreadsheetParseError si la planilla no se puede interpretar.
 */
export async function runAnalysis(input: AnalysisInput): Promise<AnalysisResult> {
  const parsed = parseSpreadsheet(input.buffer, {
    filename: input.filename,
    sheetName: input.sheetName,
    columnMapping: input.columnMapping,
  });

  const report = calculateStockReport(parsed.rows, {
    period_days: input.periodDays,
    lead_time_days: input.leadTimeDays,
    target_coverage_days: input.targetCoverageDays,
    dead_stock_days: input.deadStockDays,
    abc_metric: input.abcMetric,
  });

  const digest = buildActionPlanInput(report, {
    businessName: input.businessName,
    rubro: input.rubro,
  });

  const actionPlan = await generateActionPlan(
    digest.summaryStats,
    digest.topCritical,
    digest.topDeadStock,
    digest.supplierGroups,
  );

  return { parsed, report, actionPlan };
}

/**
 * Registros normalizados con los nombres de columnas de supabase/schema.sql.
 */
export function buildSupabaseRecords(args: {
  businessId: string | null;
  filename: string;
  periodDays: number;
  parsed: ParsedSpreadsheetResult;
  report: StockCalculationReport;
  actionPlan: ActionPlanResult;
}) {
  const { businessId, filename, periodDays, parsed, report, actionPlan } = args;

  const messageBySupplier = new Map(
    actionPlan.supplierMessages.map((msg) => [
      msg.supplierName.trim().toLowerCase(),
      msg.whatsappMessage,
    ]),
  );

  return {
    businessId,
    businessColumnMapping: parsed.detectedMapping,
    upload: {
      business_id: businessId,
      filename,
      period_days: periodDays,
      total_skus: report.summary.total_skus,
      critical_count: report.summary.critical_count,
      dead_stock_value: report.summary.total_dead_stock_value,
      ai_executive_summary: actionPlan.executiveSummary,
    },
    productSnapshots: report.snapshots.map((snapshot) => ({
      business_id: businessId,
      sku: snapshot.sku,
      name: snapshot.name,
      supplier: snapshot.supplier,
      stock_qty: snapshot.stock_qty,
      sold_qty: snapshot.sold_qty,
      unit_cost: snapshot.unit_cost,
      sale_price: snapshot.sale_price,
      daily_velocity: snapshot.daily_velocity,
      days_left: snapshot.days_left,
      suggested_order_qty: snapshot.suggested_order_qty,
      dead_stock_value: snapshot.dead_stock_value,
      status: snapshot.status,
      abc_class: snapshot.abc_class,
    })),
    supplierOrders: report.supplierOrders.map((order) => ({
      business_id: businessId,
      supplier_name: order.supplier_name,
      items_json: order.items,
      whatsapp_message:
        messageBySupplier.get(order.supplier_name.trim().toLowerCase()) ?? null,
      status: "draft" as const,
    })),
  };
}
