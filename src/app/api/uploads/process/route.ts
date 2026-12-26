import { NextResponse, type NextRequest } from "next/server";
import { SpreadsheetParseError } from "@/lib/excel/parser";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { buildSupabaseRecords, runAnalysis } from "@/lib/uploads/pipeline";
import {
  UploadValidationError,
  buildAiResponseHeaders,
  extractUploadedFile,
  jsonBadRequest,
  jsonUnauthorized,
  parseProcessFormParams,
} from "@/lib/uploads/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/uploads/process
 *
 * Diagnóstico sin persistencia (útil para integraciones y pruebas): recibe la
 * planilla + mapeo confirmado + periodDays + parámetros del comercio, corre el
 * motor determinístico, genera el plan de acción con IA y devuelve todo listo
 * para persistir. La carga que guarda en Supabase es POST /api/uploads/save.
 *
 * Si Gemini devuelve 429/503 o falla, responde con ese código HTTP SIN perder
 * ningún cálculo determinístico e incluye resumen y mensajes de fallback.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonUnauthorized();
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonBadRequest(
      "INVALID_FORM_DATA",
      "La solicitud debe enviarse como multipart/form-data con la planilla y los parámetros.",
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
      leadTimeDays: params.leadTimeDays,
      targetCoverageDays: params.targetCoverageDays,
      deadStockDays: params.deadStockDays,
      abcMetric: params.abcMetric,
      businessName: params.businessName,
      rubro: params.rubro,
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

  const supabaseRecords = buildSupabaseRecords({
    businessId: params.businessId,
    filename,
    periodDays: params.periodDays,
    parsed,
    report,
    actionPlan,
  });

  const status = actionPlan.aiError ? actionPlan.aiError.httpStatus : 200;

  return NextResponse.json(
    {
      ok: true,
      aiDegraded: actionPlan.aiError !== null,
      aiError: actionPlan.aiError,
      parseMeta: {
        filename,
        format: parsed.format,
        sheetName: parsed.sheetName,
        headerRowNumber: parsed.headerRowNumber,
        rawRowCount: parsed.rawRowCount,
        validRowCount: parsed.rows.length,
        skippedRows: parsed.skippedRows,
        warnings: parsed.warnings,
        appliedMapping: parsed.detectedMapping,
      },
      config: report.config,
      summary: report.summary,
      snapshots: report.snapshots,
      supplierOrders: report.supplierOrders,
      actionPlan: {
        executiveSummary: actionPlan.executiveSummary,
        supplierMessages: actionPlan.supplierMessages,
        source: actionPlan.source,
        model: actionPlan.model,
      },
      supabaseRecords,
    },
    {
      status,
      headers: buildAiResponseHeaders(actionPlan.aiError),
    },
  );
}
