import { NextResponse } from "next/server";
import { z } from "zod";
import type { AiErrorInfo } from "@/lib/ai/errors";
import {
  ColumnMappingSchema,
  type ColumnMapping,
} from "@/schemas/stock";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_EXTENSIONS = new Set([
  ".xlsx",
  ".xls",
  ".xlsm",
  ".csv",
  ".tsv",
  ".txt",
]);

export type UploadValidationErrorCode =
  | "INVALID_FORM_DATA"
  | "MISSING_FILE"
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FILE_TYPE"
  | "INVALID_COLUMN_MAPPING"
  | "INVALID_PARAMETERS";

export class UploadValidationError extends Error {
  public readonly code: UploadValidationErrorCode;
  public readonly details?: string[];

  constructor(
    code: UploadValidationErrorCode,
    message: string,
    details?: string[],
  ) {
    super(message);
    this.name = "UploadValidationError";
    this.code = code;
    this.details = details;
  }
}

export interface ExtractedUploadedFile {
  buffer: Buffer;
  filename: string;
  size: number;
}

function getFileExtension(filename: string): string {
  const trimmed = filename.trim().toLowerCase();
  const dotIndex = trimmed.lastIndexOf(".");
  return dotIndex >= 0 ? trimmed.slice(dotIndex) : "";
}

function isBlobLike(value: unknown): value is Blob & { name?: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === "function" &&
    typeof (value as Blob).size === "number"
  );
}

/**
 * Extrae y valida el archivo subido por multipart/form-data.
 */
export async function extractUploadedFile(
  formData: FormData,
): Promise<ExtractedUploadedFile> {
  const entry = formData.get("file") ?? formData.get("archivo");

  if (!entry || !isBlobLike(entry)) {
    throw new UploadValidationError(
      "MISSING_FILE",
      'Tenés que adjuntar un archivo .xlsx o .csv en el campo "file".',
    );
  }

  const filename =
    typeof entry.name === "string" && entry.name.trim().length > 0
      ? entry.name.trim()
      : "planilla.csv";

  const ext = getFileExtension(filename);
  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    throw new UploadValidationError(
      "UNSUPPORTED_FILE_TYPE",
      `El formato "${ext}" no es compatible. Subí una planilla Excel (.xlsx, .xls) o CSV (.csv).`,
    );
  }

  if (entry.size <= 0) {
    throw new UploadValidationError(
      "EMPTY_FILE",
      "El archivo está vacío. Subí una planilla .xlsx o .csv con datos de stock y ventas.",
    );
  }

  if (entry.size > MAX_UPLOAD_BYTES) {
    throw new UploadValidationError(
      "FILE_TOO_LARGE",
      "El archivo supera el límite máximo permitido de 10 MB.",
    );
  }

  const arrayBuffer = await entry.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.byteLength === 0) {
    throw new UploadValidationError(
      "EMPTY_FILE",
      "El archivo está vacío. Subí una planilla .xlsx o .csv con datos de stock y ventas.",
    );
  }

  return {
    buffer,
    filename,
    size: buffer.byteLength,
  };
}

export function extractOptionalSheetName(formData: FormData): string | undefined {
  const raw = formData.get("sheetName") ?? formData.get("sheet_name");
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const ProcessParamsSchema = z.object({
  periodDays: z.coerce
    .number({ error: "Tenés que indicar la cantidad de días del período (periodDays)." })
    .int("El período en días debe ser un número entero.")
    .min(1, "El período debe ser de al menos 1 día.")
    .max(365, "El período no puede superar los 365 días."),
  leadTimeDays: z.coerce
    .number({ error: "leadTimeDays debe ser un número entero válido." })
    .int("El tiempo de reposición debe ser un número entero de días.")
    .min(0, "El tiempo de reposición no puede ser negativo.")
    .max(365, "El tiempo de reposición no puede superar los 365 días.")
    .default(5),
  targetCoverageDays: z.coerce
    .number({ error: "targetCoverageDays debe ser un número entero válido." })
    .int("Los días de cobertura objetivo deben ser un número entero.")
    .min(1, "Los días de cobertura objetivo deben ser al menos 1.")
    .max(365, "Los días de cobertura objetivo no pueden superar los 365 días.")
    .default(15),
  deadStockDays: z.coerce
    .number({ error: "deadStockDays debe ser un número entero válido." })
    .int("Los días de stock inmovilizado deben ser un número entero.")
    .min(1, "Los días de stock inmovilizado deben ser al menos 1.")
    .max(730, "Los días de stock inmovilizado no pueden superar los 730 días.")
    .default(45),
  abcMetric: z.enum(["auto", "revenue", "cost"]).default("auto"),
  businessName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .nullable()
    .default(null),
  rubro: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .nullable()
    .default(null),
  businessId: z
    .string()
    .uuid("businessId debe ser un UUID válido.")
    .nullable()
    .default(null),
});

export interface ParsedProcessFormParams {
  columnMapping: ColumnMapping;
  periodDays: number;
  leadTimeDays: number;
  targetCoverageDays: number;
  deadStockDays: number;
  abcMetric: "auto" | "revenue" | "cost";
  businessName: string | null;
  rubro: string | null;
  businessId: string | null;
  sheetName?: string;
}

function readOptionalJsonObject(
  formData: FormData,
  keys: readonly string[],
): Record<string, unknown> {
  for (const key of keys) {
    const raw = formData.get(key);
    if (typeof raw === "string" && raw.trim().length > 0) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new UploadValidationError(
          "INVALID_PARAMETERS",
          `El campo "${key}" debe contener un JSON válido.`,
        );
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new UploadValidationError(
          "INVALID_PARAMETERS",
          `El campo "${key}" debe ser un objeto JSON.`,
        );
      }
      return parsed as Record<string, unknown>;
    }
  }
  return {};
}

function pickField(
  formData: FormData,
  nested: Record<string, unknown>,
  keys: readonly string[],
): unknown {
  for (const key of keys) {
    const direct = formData.get(key);
    if (typeof direct === "string" && direct.trim().length > 0) {
      return direct.trim();
    }
  }
  for (const key of keys) {
    const val = nested[key];
    if (val !== undefined && val !== null && String(val).trim().length > 0) {
      return val;
    }
  }
  return undefined;
}

/**
 * Extrae y valida el mapeo confirmado, periodDays y los parámetros del negocio
 * desde FormData (acepta camelCase o snake_case y opcionalmente JSON `businessParams`).
 */
export function parseProcessFormParams(formData: FormData): ParsedProcessFormParams {
  const rawMapping =
    formData.get("columnMapping") ?? formData.get("column_mapping");

  if (typeof rawMapping !== "string" || rawMapping.trim().length === 0) {
    throw new UploadValidationError(
      "INVALID_COLUMN_MAPPING",
      'Tenés que enviar el mapeo de columnas confirmado en el campo "columnMapping" (JSON).',
    );
  }

  let mappingJson: unknown;
  try {
    mappingJson = JSON.parse(rawMapping);
  } catch {
    throw new UploadValidationError(
      "INVALID_COLUMN_MAPPING",
      'El campo "columnMapping" no es un JSON válido.',
    );
  }

  const parsedMapping = ColumnMappingSchema.safeParse(mappingJson);
  if (!parsedMapping.success) {
    throw new UploadValidationError(
      "INVALID_COLUMN_MAPPING",
      "El mapeo de columnas confirmado es inválido o le faltan campos obligatorios.",
      parsedMapping.error.issues.map((issue) => issue.message),
    );
  }

  const nestedBusiness = readOptionalJsonObject(formData, [
    "businessParams",
    "businessConfig",
    "business",
  ]);

  const rawParams = {
    periodDays: pickField(formData, nestedBusiness, ["periodDays", "period_days"]),
    leadTimeDays: pickField(formData, nestedBusiness, [
      "leadTimeDays",
      "lead_time_days",
    ]),
    targetCoverageDays: pickField(formData, nestedBusiness, [
      "targetCoverageDays",
      "target_coverage_days",
    ]),
    deadStockDays: pickField(formData, nestedBusiness, [
      "deadStockDays",
      "dead_stock_days",
    ]),
    abcMetric: pickField(formData, nestedBusiness, ["abcMetric", "abc_metric"]),
    businessName:
      pickField(formData, nestedBusiness, [
        "businessName",
        "business_name",
        "name",
      ]) ?? null,
    rubro: pickField(formData, nestedBusiness, ["rubro"]) ?? null,
    businessId:
      pickField(formData, nestedBusiness, ["businessId", "business_id"]) ?? null,
  };

  const parsedParams = ProcessParamsSchema.safeParse(rawParams);
  if (!parsedParams.success) {
    throw new UploadValidationError(
      "INVALID_PARAMETERS",
      "Alguno de los parámetros del análisis no es válido.",
      parsedParams.error.issues.map((issue) => issue.message),
    );
  }

  return {
    columnMapping: parsedMapping.data,
    ...parsedParams.data,
    sheetName: extractOptionalSheetName(formData),
  };
}

/**
 * Construye los headers HTTP de respuesta reflejando estado de IA y Retry-After.
 */
export function buildAiResponseHeaders(aiError: AiErrorInfo | null): HeadersInit {
  const headers: Record<string, string> = {
    "X-StockPilot-AI-Status": aiError ? "fallback" : "ok",
  };
  if (aiError?.httpStatus === 429 && aiError.retryAfterSeconds) {
    headers["Retry-After"] = String(aiError.retryAfterSeconds);
  }
  return headers;
}

/**
 * Respuesta 401 estandarizada (sin sesión válida).
 */
export function jsonUnauthorized(): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "UNAUTHENTICATED",
        message: "Tu sesión expiró. Volvé a iniciar sesión para continuar.",
      },
    },
    { status: 401 },
  );
}

/**
 * Respuesta JSON estandarizada para errores de cliente (400).
 */
export function jsonBadRequest(
  code: string,
  message: string,
  details?: string[],
): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code,
        message,
        ...(details && details.length > 0 ? { details } : {}),
      },
    },
    { status: 400 },
  );
}
