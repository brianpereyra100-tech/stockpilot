import { NextResponse, type NextRequest } from "next/server";
import { suggestColumnMapping } from "@/lib/ai/column-mapping";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { SpreadsheetParseError, previewSpreadsheet } from "@/lib/excel/parser";
import {
  UploadValidationError,
  buildAiResponseHeaders,
  extractOptionalSheetName,
  extractUploadedFile,
  jsonBadRequest,
  jsonUnauthorized,
} from "@/lib/uploads/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/uploads/preview
 *
 * Recibe la planilla (.xlsx/.csv) por FormData, detecta la fila de encabezados,
 * extrae solo las primeras 5 filas limpias y sugiere el mapeo de columnas con
 * Gemini (o fallback heurístico en español si la IA falla o da timeout).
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
      "La solicitud debe enviarse como multipart/form-data con la planilla adjunta.",
    );
  }

  let filename: string;
  let buffer: Buffer;
  let sheetName: string | undefined;

  try {
    const uploaded = await extractUploadedFile(formData);
    filename = uploaded.filename;
    buffer = uploaded.buffer;
    sheetName = extractOptionalSheetName(formData);
  } catch (error) {
    if (error instanceof UploadValidationError) {
      return jsonBadRequest(error.code, error.message, error.details);
    }
    throw error;
  }

  let preview: ReturnType<typeof previewSpreadsheet>;
  try {
    preview = previewSpreadsheet(buffer, {
      filename,
      sheetName,
      sampleSize: 5,
    });
  } catch (error) {
    if (error instanceof SpreadsheetParseError) {
      return jsonBadRequest(error.code, error.message);
    }
    return jsonBadRequest(
      "INVALID_FILE",
      "No pudimos procesar la planilla. Verificá que sea un archivo .xlsx o .csv válido.",
    );
  }

  const suggestion = await suggestColumnMapping(preview.headers, preview.sampleRows);
  const status = suggestion.aiError ? suggestion.aiError.httpStatus : 200;

  return NextResponse.json(
    {
      ok: true,
      aiDegraded: suggestion.aiError !== null,
      aiError: suggestion.aiError,
      file: {
        filename,
        format: preview.format,
        sheetName: preview.sheetName,
        headerRowNumber: preview.headerRowNumber,
        headerDetection: preview.headerDetection,
        totalDataRows: preview.totalDataRows,
      },
      columns: preview.headers,
      sampleRows: preview.sampleRows,
      suggestedMapping: suggestion.mapping,
      mappingSource: suggestion.source,
      confidence: suggestion.confidence,
      missingRequired: suggestion.missingRequired,
      notes: suggestion.notes,
      model: suggestion.model,
    },
    {
      status,
      headers: buildAiResponseHeaders(suggestion.aiError),
    },
  );
}
