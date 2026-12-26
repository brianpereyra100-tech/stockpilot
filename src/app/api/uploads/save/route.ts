import { NextResponse, type NextRequest } from "next/server";
import { SpreadsheetParseError } from "@/lib/excel/parser";
import { getAuthState } from "@/lib/auth/context";
import { buildSupabaseRecords, runAnalysis } from "@/lib/uploads/pipeline";
import {
  UploadValidationError,
  extractUploadedFile,
  jsonBadRequest,
  jsonUnauthorized,
  parseProcessFormParams,
} from "@/lib/uploads/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Gemini + parseo de planillas grandes pueden tardar unos segundos.
export const maxDuration = 60;

function jsonError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

/**
 * POST /api/uploads/save
 *
 * Flujo completo y persistente de una carga semanal:
 *  1. Verifica sesión, comercio y que el plan no esté pausado.
 *  2. Parsea la planilla con el mapeo confirmado y corre el motor determinístico
 *     usando los parámetros del comercio guardados en la base (no los del cliente).
 *  3. Genera resumen y mensajes con IA (con fallback si Gemini falla).
 *  4. Guarda uploads + product_snapshots + supplier_orders + column_mapping en una
 *     única transacción (función SQL save_upload_results, sujeta a RLS).
 *
 * Si la IA falla igual se guarda todo: los números son determinísticos y el
 * resumen/mensajes quedan con la versión de respaldo (aiDegraded: true).
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = await getAuthState();
  if (auth.state !== "ready") {
    if (auth.state === "no_business") {
      return jsonError(
        409,
        "BUSINESS_NOT_CONFIGURED",
        "Primero configurá tu comercio para poder subir planillas.",
      );
    }
    return jsonUnauthorized();
  }

  const { supabase, business } = auth;

  if (business.plan_status === "paused") {
    return jsonError(
      403,
      "PLAN_PAUSED",
      "Tu plan tiene una renovación pendiente, por eso no podés subir planillas nuevas. Podés seguir consultando tu historial.",
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonBadRequest(
      "INVALID_FORM_DATA",
      "La solicitud debe enviarse como multipart/form-data con la planilla y el mapeo de columnas.",
    );
  }

  let filename: string;
  let buffer: Buffer;
  let params: ReturnType<typeof parseProcessFormParams>;
  try {
    const uploaded = await extractUploadedFile(formData);
    filename = uploaded.filename;
    buffer = uploaded.buffer;
    params = parseProcessFormParams(formData);
  } catch (error) {
    if (error instanceof UploadValidationError) {
      return jsonBadRequest(error.code, error.message, error.details);
    }
    throw error;
  }

  let analysis: Awaited<ReturnType<typeof runAnalysis>>;
  try {
    analysis = await runAnalysis({
      buffer,
      filename,
      sheetName: params.sheetName,
      columnMapping: params.columnMapping,
      periodDays: params.periodDays,
      // Los parámetros del negocio salen SIEMPRE de la base de datos.
      leadTimeDays: business.lead_time_days,
      targetCoverageDays: business.target_coverage_days,
      deadStockDays: business.dead_stock_days,
      abcMetric: "auto",
      businessName: business.name,
      rubro: business.rubro,
    });
  } catch (error) {
    if (error instanceof SpreadsheetParseError) {
      return jsonBadRequest(error.code, error.message);
    }
    return jsonBadRequest(
      "INVALID_FILE",
      "No pudimos procesar la planilla. Verificá el formato del archivo y el mapeo de columnas.",
    );
  }

  const { parsed, report, actionPlan } = analysis;
  const records = buildSupabaseRecords({
    businessId: business.id,
    filename,
    periodDays: params.periodDays,
    parsed,
    report,
    actionPlan,
  });

  const { data: uploadId, error: rpcError } = await supabase.rpc("save_upload_results", {
    p_business_id: business.id,
    p_filename: filename,
    p_period_days: params.periodDays,
    p_total_skus: records.upload.total_skus,
    p_critical_count: records.upload.critical_count,
    p_dead_stock_value: records.upload.dead_stock_value,
    p_ai_executive_summary: records.upload.ai_executive_summary,
    p_snapshots: records.productSnapshots,
    p_orders: records.supplierOrders,
    p_column_mapping: params.columnMapping,
  });

  if (rpcError || typeof uploadId !== "string") {
    console.error("[uploads:save] Error al persistir la carga", rpcError?.code);
    if (rpcError?.code === "42501") {
      return jsonError(
        403,
        "PLAN_PAUSED",
        "No pudimos guardar la carga porque tu plan no está habilitado para subir planillas nuevas.",
      );
    }
    return jsonError(
      500,
      "SAVE_FAILED",
      "Analizamos tu planilla pero no pudimos guardar los resultados. Volvé a intentar en unos minutos.",
    );
  }

  return NextResponse.json(
    {
      ok: true,
      uploadId,
      aiDegraded: actionPlan.aiError !== null,
      aiError: actionPlan.aiError,
      summary: {
        total_skus: report.summary.total_skus,
        critical_count: report.summary.critical_count,
        warning_count: report.summary.warning_count,
        dead_stock_count: report.summary.dead_stock_count,
        total_dead_stock_value: report.summary.total_dead_stock_value,
        suppliers_to_order: report.supplierOrders.length,
      },
      warnings: parsed.warnings.length,
    },
    { status: 201 },
  );
}
