import * as XLSX from "xlsx";
import {
  COLUMN_FIELDS,
  COLUMN_FIELD_LABELS,
  ColumnMappingSchema,
  NormalizedProductRowSchema,
  REQUIRED_COLUMN_FIELDS,
  type ColumnMapping,
  type NormalizedProductRow,
  type SuggestedColumnMapping,
} from "@/schemas/stock";

export type SpreadsheetParseErrorCode =
  | "EMPTY_FILE"
  | "HEADER_NOT_FOUND"
  | "MISSING_REQUIRED_COLUMNS"
  | "NO_VALID_ROWS"
  | "UNSUPPORTED_FORMAT";

export class SpreadsheetParseError extends Error {
  public readonly code: SpreadsheetParseErrorCode;

  constructor(code: SpreadsheetParseErrorCode, message: string) {
    super(message);
    this.name = "SpreadsheetParseError";
    this.code = code;
  }
}

export interface ParseWarning {
  rowNumber: number;
  field?: keyof NormalizedProductRow;
  message: string;
}

export interface SkippedRow {
  rowNumber: number;
  reason: string;
  rawPreview: string;
}

export interface ParseSpreadsheetOptions {
  filename?: string;
  sheetName?: string;
  /**
   * Mapeo de columnas. Si es un mapeo completo y válido (confirmado por el
   * comercio), se usa de forma estricta y autoritativa. Si es parcial, se usa
   * solo como pista para la detección automática.
   */
  columnMapping?: Partial<ColumnMapping>;
  maxHeaderScanRows?: number;
}

export interface PreviewSpreadsheetOptions {
  filename?: string;
  sheetName?: string;
  sampleSize?: number;
  maxHeaderScanRows?: number;
}

export interface SpreadsheetPreview {
  format: "xlsx" | "csv";
  sheetName: string | null;
  headerRowIndex: number;
  headerRowNumber: number;
  headerDetection: "aliases" | "structure";
  headers: string[];
  sampleRows: string[][];
  totalDataRows: number;
  heuristicMapping: SuggestedColumnMapping;
}

export interface ParsedSpreadsheetResult {
  format: "xlsx" | "csv";
  sheetName: string | null;
  headerRowIndex: number;
  headerRowNumber: number;
  headers: string[];
  detectedMapping: ColumnMapping;
  rows: NormalizedProductRow[];
  skippedRows: SkippedRow[];
  warnings: ParseWarning[];
  rawRowCount: number;
}

type CanonicalField = keyof ColumnMapping;

interface ColumnIndexMap {
  sku: number | null;
  name: number | null;
  supplier: number | null;
  stock_qty: number | null;
  sold_qty: number | null;
  unit_cost: number | null;
  sale_price: number | null;
}

/**
 * Alias habituales de columnas en sistemas de caja argentinos
 * (Tango, Colppy, Dragonfish, Dux, Contabilium, MaxiRest, Fudo, Excel manuales).
 */
const HEADER_ALIASES: Record<CanonicalField, readonly string[]> = {
  sku: [
    "sku",
    "codigo",
    "cod",
    "cod articulo",
    "codigo articulo",
    "codigo de articulo",
    "cod art",
    "codigo art",
    "cod producto",
    "codigo producto",
    "codigo de producto",
    "cod prod",
    "codigo prod",
    "codigo de barras",
    "cod barras",
    "ean",
    "barcode",
    "plu",
    "referencia",
    "ref",
    "id producto",
    "id articulo",
    "nro articulo",
    "clave",
    "item code",
  ],
  name: [
    "nombre",
    "producto",
    "descripcion",
    "desc",
    "articulo",
    "nombre producto",
    "descripcion producto",
    "descripcion articulo",
    "detalle",
    "mercaderia",
    "item",
    "titulo",
    "product",
    "product name",
    "name",
    "description",
  ],
  supplier: [
    "proveedor",
    "prov",
    "distribuidor",
    "distribuidora",
    "bodega",
    "laboratorio",
    "fabricante",
    "marca",
    "supplier",
    "vendor",
    "proveedor habitual",
    "proveedor principal",
  ],
  stock_qty: [
    "stock",
    "stock actual",
    "existencia",
    "existencias",
    "saldo",
    "saldo stock",
    "cantidad",
    "cant",
    "cant stock",
    "cantidad stock",
    "cantidad actual",
    "disponible",
    "stock disponible",
    "en stock",
    "inventario",
    "unidades en stock",
    "stock fisico",
    "stock qty",
    "qty",
    "on hand",
  ],
  sold_qty: [
    "vendido",
    "vendidos",
    "ventas",
    "venta",
    "cant vendida",
    "cantidad vendida",
    "unidades vendidas",
    "unid vendidas",
    "salidas",
    "egresos",
    "consumo",
    "demanda",
    "rotacion",
    "vendido periodo",
    "ventas periodo",
    "ventas semana",
    "vendido semana",
    "sold",
    "sold qty",
    "sales",
    "units sold",
  ],
  unit_cost: [
    "costo",
    "costo unitario",
    "costo unit",
    "costo u",
    "precio costo",
    "precio de costo",
    "p costo",
    "costo neto",
    "costo reposicion",
    "costo compra",
    "valor costo",
    "ultimo costo",
    "cost",
    "unit cost",
  ],
  sale_price: [
    "precio",
    "precio venta",
    "precio de venta",
    "p venta",
    "pvp",
    "precio publico",
    "precio al publico",
    "precio lista",
    "precio unitario",
    "precio unit",
    "valor venta",
    "sale price",
    "price",
    "retail price",
  ],
};

const EMPTY_VALUE_TOKENS = new Set([
  "",
  "-",
  "--",
  "---",
  "n/a",
  "na",
  "s/d",
  "sd",
  "sin dato",
  "sin datos",
  "null",
  "none",
  "#n/a",
  "#ref!",
  "#value!",
  "#div/0!",
]);

const SUMMARY_EXACT_REGEX =
  /^(gran\s+)?(sub[\s-]?)?total(es)?(\s+(general|rubro|stock|ventas|inventario|costo|proveedor|periodo|final))?$/;

const SUMMARY_PREFIX_REGEX =
  /^(gran\s+total|sub[\s-]?total(es)?|total(es)?(\s+general|\s+rubro|\s+stock|\s+ventas|\s+inventario|\s+costo|\s+proveedor|\s+final)?(\s*:|\s|$)|resumen(\s+general|\s+final)?(\s*:|\s|$)|suma(\s+total)?(\s*:|\s|$)|fin\s+del?\s+(reporte|listado|informe)|cantidad\s+de\s+(articulos|productos|items|registros)|promedio(\s+general)?(\s*:|\s|$))/;

/**
 * Normaliza texto para comparación insensible a mayúsculas, tildes y signos.
 */
export function normalizeHeaderText(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_./\\-]+/g, " ")
    .replace(/[():$%#°ºª]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normaliza montos y cantidades en formato argentino y estándar:
 * - "$ 14.500,50" -> 14500.5
 * - "ARS 1.200.350,75" -> 1200350.75
 * - "1.200" -> 1200
 * - "14500,50" -> 14500.5
 * - "($ 1.250,50)" / "-$ 1.250,50" -> -1250.5
 * - "14,500.50" / "0.500" / "12.5" -> 14500.5 / 0.5 / 12.5
 * - vacíos / "-" / "N/A" / texto no numérico -> null
 */
export function parseArgentineNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return null;
    }
    return Object.is(value, -0) ? 0 : value;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.replace(/\u00A0/g, " ").trim();
  if (EMPTY_VALUE_TOKENS.has(trimmed.toLowerCase())) {
    return null;
  }

  let working = trimmed;
  let isNegative = false;

  // Negativos contables entre paréntesis: "($ 1.250,50)" o "(120)"
  if (working.startsWith("(") && working.endsWith(")")) {
    isNegative = true;
    working = working.slice(1, -1).trim();
  }

  // Quitar prefijos/sufijos de moneda habituales en Argentina
  working = working
    .replace(/^(?:ar\$|ars|u\$s|us\$|usd|\$|€)\s*/i, "")
    .replace(/\s*(?:ar\$|ars|u\$s|us\$|usd|\$|€)$/i, "")
    .trim();

  // Signo negativo al inicio o al final ("-$ 1.200", "-1.200", "1.200-")
  if (working.startsWith("-")) {
    isNegative = !isNegative;
    working = working.slice(1).trim();
  } else if (working.startsWith("+")) {
    working = working.slice(1).trim();
  } else if (working.endsWith("-")) {
    isNegative = !isNegative;
    working = working.slice(0, -1).trim();
  }

  // Reintentar quitar símbolo de moneda si estaba después del signo ("-$ 1.250,50")
  working = working
    .replace(/^(?:ar\$|ars|u\$s|us\$|usd|\$|€)\s*/i, "")
    .replace(/\s+/g, "");

  if (!working || !/^[\d.,]+$/.test(working)) {
    return null;
  }

  const dotCount = (working.match(/\./g) ?? []).length;
  const commaCount = (working.match(/,/g) ?? []).length;

  let normalizedNumberStr: string;

  if (dotCount > 0 && commaCount > 0) {
    const lastDot = working.lastIndexOf(".");
    const lastComma = working.lastIndexOf(",");

    if (lastComma > lastDot) {
      // Formato argentino/europeo: "14.500,50" o "1.200.500,25"
      if (commaCount > 1) {
        return null;
      }
      const [intPart, decPart] = working.split(",");
      if (
        !intPart ||
        decPart === undefined ||
        intPart.startsWith(".") ||
        intPart.endsWith(".") ||
        /\.\./.test(intPart)
      ) {
        return null;
      }
      normalizedNumberStr = `${intPart.replace(/\./g, "")}.${decPart}`;
    } else {
      // Formato anglosajón: "14,500.50" o "1,200,500.25"
      if (dotCount > 1) {
        return null;
      }
      const [intPart, decPart] = working.split(".");
      if (
        !intPart ||
        decPart === undefined ||
        intPart.startsWith(",") ||
        intPart.endsWith(",") ||
        /,,/.test(intPart)
      ) {
        return null;
      }
      normalizedNumberStr = `${intPart.replace(/,/g, "")}.${decPart}`;
    }
  } else if (commaCount > 0) {
    if (commaCount > 1) {
      // Múltiples comas => separadores de miles ("1,200,500")
      if (!/^\d{1,3}(,\d{3})+$/.test(working)) {
        return null;
      }
      normalizedNumberStr = working.replace(/,/g, "");
    } else {
      // Una sola coma => separador decimal argentino ("14500,50", "0,750", "1,5")
      normalizedNumberStr = working.replace(",", ".");
    }
  } else if (dotCount > 0) {
    if (dotCount > 1) {
      // Múltiples puntos => separadores de miles argentinos ("1.200.500")
      if (!/^\d{1,3}(\.\d{3})+$/.test(working)) {
        return null;
      }
      normalizedNumberStr = working.replace(/\./g, "");
    } else {
      // Un solo punto: distinguir miles argentinos ("1.200", "12.500")
      // de decimales ("0.500", "14500.50", "12.5", "1.25")
      if (/^[1-9]\d{0,2}\.\d{3}$/.test(working)) {
        normalizedNumberStr = working.replace(".", "");
      } else {
        normalizedNumberStr = working;
      }
    }
  } else {
    normalizedNumberStr = working;
  }

  const parsed = Number(normalizedNumberStr);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  const signed = isNegative ? -parsed : parsed;
  return Object.is(signed, -0) ? 0 : signed;
}

/**
 * Detecta el delimitador de un archivo CSV (';', ',' o '\t') respetando comillas.
 * En Argentina Excel suele exportar ';' para no chocar con la coma decimal.
 */
export function detectCsvDelimiter(text: string): string {
  const candidates = [";", ",", "\t"] as const;
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 30);

  if (lines.length === 0) {
    return ",";
  }

  let bestDelimiter: string = ",";
  let bestScore = -1;

  for (const delimiter of candidates) {
    const counts = lines.map((line) => countDelimiterOutsideQuotes(line, delimiter));
    const multiColCounts = counts.filter((c) => c > 0);
    if (multiColCounts.length === 0) {
      continue;
    }

    // Frecuencia del ancho de columnas más repetido (las filas de datos comparten columnas)
    const frequency = new Map<number, number>();
    for (const c of multiColCounts) {
      frequency.set(c, (frequency.get(c) ?? 0) + 1);
    }

    let modeCount = 0;
    let modeColumns = 0;
    for (const [cols, freq] of frequency.entries()) {
      if (freq > modeCount || (freq === modeCount && cols > modeColumns)) {
        modeCount = freq;
        modeColumns = cols;
      }
    }

    // Score favorece consistencia entre filas y cantidad de columnas detectadas
    const score = modeCount * 10 + modeColumns * 2 + multiColCounts.length;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delimiter;
    }
  }

  return bestDelimiter;
}

function countDelimiterOutsideQuotes(line: string, delimiter: string): number {
  let inQuotes = false;
  let count = 0;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      count += 1;
    }
  }

  return count;
}

/**
 * Parser RFC-4180 para CSV que preserva valores crudos como texto para evitar
 * que librerías anglosajonas corrompan miles argentinos (ej. "1.200" -> 1.2).
 */
export function parseCsvToMatrix(text: string, delimiter?: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, "");
  if (cleaned.trim().length === 0) {
    return [];
  }

  const sep = delimiter ?? detectCsvDelimiter(cleaned);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r") {
      if (cleaned[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else if (ch === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

function isExcelBinaryBuffer(bytes: Uint8Array, filename?: string): boolean {
  const ext = filename?.toLowerCase().trim();
  if (ext?.endsWith(".xlsx") || ext?.endsWith(".xls") || ext?.endsWith(".xlsm")) {
    return true;
  }
  if (ext?.endsWith(".csv") || ext?.endsWith(".tsv") || ext?.endsWith(".txt")) {
    return false;
  }

  // Firma ZIP (XLSX/XLSM): PK\x03\x04
  const isZip =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;

  // Firma OLE2 (XLS legacy): D0 CF 11 E0
  const isOle2 =
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  return isZip || isOle2;
}

function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Fallback para exportaciones legacy de sistemas argentinos en Windows-1252 / Latin-1
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function extractRawMatrix(
  input: Buffer | Uint8Array | ArrayBuffer | string,
  filename?: string,
  sheetName?: string,
): { matrix: unknown[][]; format: "xlsx" | "csv"; sheetName: string | null } {
  if (typeof input === "string") {
    return {
      matrix: parseCsvToMatrix(input),
      format: "csv",
      sheetName: null,
    };
  }

  const bytes =
    input instanceof Uint8Array
      ? input
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(input);

  if (bytes.byteLength === 0) {
    throw new SpreadsheetParseError(
      "EMPTY_FILE",
      "El archivo está vacío. Subí una planilla .xlsx o .csv con datos de stock y ventas.",
    );
  }

  if (isExcelBinaryBuffer(bytes, filename)) {
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(Buffer.from(bytes), {
        type: "buffer",
        raw: true,
        cellDates: false,
      });
    } catch {
      throw new SpreadsheetParseError(
        "UNSUPPORTED_FORMAT",
        "No pudimos leer el archivo de Excel. Verificá que no esté dañado ni protegido con contraseña y volvé a exportarlo desde tu sistema.",
      );
    }

    const targetSheetName =
      sheetName && workbook.SheetNames.includes(sheetName)
        ? sheetName
        : workbook.SheetNames[0];

    if (!targetSheetName) {
      throw new SpreadsheetParseError(
        "EMPTY_FILE",
        "El archivo de Excel no contiene hojas válidas para analizar.",
      );
    }

    const sheet = workbook.Sheets[targetSheetName];
    if (!sheet) {
      throw new SpreadsheetParseError(
        "EMPTY_FILE",
        `No se pudo leer la hoja "${targetSheetName}" del archivo Excel.`,
      );
    }

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: "",
      blankrows: true,
    });

    return {
      matrix,
      format: "xlsx",
      sheetName: targetSheetName,
    };
  }

  const text = decodeCsvBytes(bytes);
  return {
    matrix: parseCsvToMatrix(text),
    format: "csv",
    sheetName: null,
  };
}

function matchHeaderToField(
  normalizedHeader: string,
  customMapping?: Partial<ColumnMapping>,
): { field: CanonicalField; score: number } | null {
  if (!normalizedHeader) {
    return null;
  }

  // Prioridad máxima: mapeo explícito guardado por el comercio (businesses.column_mapping)
  if (customMapping) {
    for (const field of Object.keys(HEADER_ALIASES) as CanonicalField[]) {
      const mappedName = customMapping[field];
      if (mappedName && normalizeHeaderText(mappedName) === normalizedHeader) {
        return { field, score: 100 };
      }
    }
  }

  // Coincidencia exacta contra alias conocidos
  for (const field of Object.keys(HEADER_ALIASES) as CanonicalField[]) {
    for (const alias of HEADER_ALIASES[field]) {
      if (normalizedHeader === alias) {
        return { field, score: 10 };
      }
    }
  }

  // Coincidencia parcial segura eligiendo el alias más específico (más largo)
  // para evitar que "cantidad vendida (7d)" choque con "cantidad" de stock_qty.
  let bestPartial: { field: CanonicalField; score: number } | null = null;
  for (const field of Object.keys(HEADER_ALIASES) as CanonicalField[]) {
    for (const alias of HEADER_ALIASES[field]) {
      if (alias.length >= 4 && normalizedHeader.includes(alias)) {
        const candidateScore = 5 + alias.length / 100;
        if (!bestPartial || candidateScore > bestPartial.score) {
          bestPartial = { field, score: candidateScore };
        }
      }
    }
  }

  return bestPartial;
}

/**
 * Etiquetas visibles de encabezado para una fila: recorta columnas vacías al
 * final, reemplaza celdas vacías intermedias por "columna_N" y desambigua
 * nombres repetidos ("Cantidad", "Cantidad (2)") para que el mapeo por nombre
 * de columna sea siempre inequívoco entre la vista previa y el procesamiento.
 */
export function buildHeaderLabels(rawCells: readonly unknown[]): string[] {
  const texts = rawCells.map((cell) =>
    cell === null || cell === undefined
      ? ""
      : String(cell).replace(/\u00A0/g, " ").trim(),
  );

  let lastNonEmpty = -1;
  texts.forEach((text, idx) => {
    if (text.length > 0) {
      lastNonEmpty = idx;
    }
  });

  const seen = new Map<string, number>();
  return texts.slice(0, lastNonEmpty + 1).map((text, idx) => {
    const base = text.length > 0 ? text : `columna_${idx + 1}`;
    const key = normalizeHeaderText(base) || base.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function emptyColumnIndexMap(): ColumnIndexMap {
  return {
    sku: null,
    name: null,
    supplier: null,
    stock_qty: null,
    sold_qty: null,
    unit_cost: null,
    sale_price: null,
  };
}

function rowToTrimmedCells(row: readonly unknown[] | undefined): string[] {
  if (!row) {
    return [];
  }
  return row.map((cell) =>
    cell === null || cell === undefined
      ? ""
      : String(cell).replace(/\u00A0/g, " ").trim(),
  );
}

function isHeaderLikeRow(cells: readonly string[], minNonEmpty = 2): boolean {
  const nonEmpty = cells.filter((cell) => cell.length > 0);
  if (nonEmpty.length < minNonEmpty) {
    return false;
  }
  const numeric = nonEmpty.filter((cell) => parseArgentineNumber(cell) !== null).length;
  // Si la mayoría de las celdas son números, es una fila de datos, no encabezados
  return numeric <= nonEmpty.length / 2;
}

/**
 * Asigna cada celda de encabezado al campo canónico más probable
 * (un campo por columna y una columna por campo).
 */
function mapCellsToFields(
  cells: readonly string[],
  customMapping?: Partial<ColumnMapping>,
): { indexes: ColumnIndexMap; score: number; matchedFieldsCount: number } {
  const indexes = emptyColumnIndexMap();
  const fieldBestScore: Partial<Record<CanonicalField, number>> = {};
  let score = 0;
  let matchedFieldsCount = 0;

  cells.forEach((cell, colIndex) => {
    const match = matchHeaderToField(normalizeHeaderText(cell), customMapping);
    if (!match) {
      return;
    }

    const prevScore = fieldBestScore[match.field] ?? -1;
    if (match.score > prevScore) {
      if (indexes[match.field] === null) {
        matchedFieldsCount += 1;
        score += match.score;
      } else {
        score += match.score - prevScore;
      }
      fieldBestScore[match.field] = match.score;
      indexes[match.field] = colIndex;
    }
  });

  // Bonus si incluye las columnas troncales del negocio
  if (indexes.name !== null) score += 3;
  if (indexes.stock_qty !== null) score += 3;
  if (indexes.sold_qty !== null) score += 3;
  if (indexes.sku !== null) score += 2;

  return { indexes, score, matchedFieldsCount };
}

function indexesToSuggestedMapping(
  indexes: ColumnIndexMap,
  labels: readonly string[],
): SuggestedColumnMapping {
  const pick = (index: number | null): string | null =>
    index === null ? null : (labels[index] ?? null);

  return {
    sku: pick(indexes.sku),
    name: pick(indexes.name),
    supplier: pick(indexes.supplier),
    stock_qty: pick(indexes.stock_qty),
    sold_qty: pick(indexes.sold_qty),
    unit_cost: pick(indexes.unit_cost),
    sale_price: pick(indexes.sale_price),
  };
}

interface HeaderRowCandidate {
  rowIndex: number;
  labels: string[];
  indexes: ColumnIndexMap;
  score: number;
}

/**
 * Busca la fila de encabezados con mejor coincidencia contra alias conocidos
 * de sistemas de caja argentinos (requiere al menos 2 campos reconocidos).
 */
function findBestAliasHeaderRow(
  matrix: readonly unknown[][],
  customMapping: Partial<ColumnMapping> | undefined,
  maxScanRows: number,
): HeaderRowCandidate | null {
  const limit = Math.min(matrix.length, maxScanRows);
  let best: HeaderRowCandidate | null = null;

  for (let rowIndex = 0; rowIndex < limit; rowIndex += 1) {
    const cells = rowToTrimmedCells(matrix[rowIndex]);
    if (!isHeaderLikeRow(cells)) {
      continue;
    }

    const { indexes, score, matchedFieldsCount } = mapCellsToFields(cells, customMapping);
    if (matchedFieldsCount >= 2 && (!best || score > best.score)) {
      best = {
        rowIndex,
        labels: buildHeaderLabels(matrix[rowIndex] ?? []),
        indexes,
        score,
      };
    }
  }

  return best;
}

/**
 * Detección estructural para encabezados desconocidos (ej. "DispHoy", "Salidas7d"):
 * primera fila ancha y mayormente textual seguida de una fila con números.
 */
function findStructuralHeaderRow(
  matrix: readonly unknown[][],
  maxScanRows: number,
): number | null {
  const limit = Math.min(matrix.length, maxScanRows);
  const widthScanLimit = Math.min(matrix.length, maxScanRows + 15);

  let maxWidth = 0;
  for (let i = 0; i < widthScanLimit; i += 1) {
    const width = rowToTrimmedCells(matrix[i]).filter((cell) => cell.length > 0).length;
    maxWidth = Math.max(maxWidth, width);
  }

  const minWidth = Math.max(3, Math.ceil(maxWidth * 0.6));

  for (let i = 0; i < limit; i += 1) {
    const cells = rowToTrimmedCells(matrix[i]);
    if (!isHeaderLikeRow(cells, minWidth)) {
      continue;
    }

    for (let j = i + 1; j < Math.min(matrix.length, i + 6); j += 1) {
      const nextCells = rowToTrimmedCells(matrix[j]).filter((cell) => cell.length > 0);
      if (nextCells.length === 0) {
        continue;
      }
      if (nextCells.some((cell) => parseArgentineNumber(cell) !== null)) {
        return i;
      }
      break;
    }
  }

  return null;
}

/**
 * Mapeo heurístico básico por coincidencia de nombres de columnas en español.
 * Se usa como sugerencia inicial y como fallback cuando la IA no responde.
 */
export function suggestHeuristicMapping(headers: readonly string[]): SuggestedColumnMapping {
  const labels = buildHeaderLabels(headers);
  const { indexes } = mapCellsToFields(labels);
  return indexesToSuggestedMapping(indexes, labels);
}

/**
 * Devuelve las etiquetas en español de los campos obligatorios sin asignar.
 */
export function getMissingRequiredFields(mapping: SuggestedColumnMapping): string[] {
  return REQUIRED_COLUMN_FIELDS.filter((field) => !mapping[field]).map(
    (field) => COLUMN_FIELD_LABELS[field],
  );
}

/**
 * Detecta automáticamente la fila real de encabezados saltando títulos,
 * encabezados de empresa, fechas y filas vacías al inicio del archivo.
 */
export function detectHeaderRow(
  matrix: unknown[][],
  customMapping?: Partial<ColumnMapping>,
  maxScanRows = 25,
): {
  headerRowIndex: number;
  headers: string[];
  mapping: ColumnMapping;
  columnIndexes: ColumnIndexMap;
} {
  const best = findBestAliasHeaderRow(matrix, customMapping, maxScanRows);

  if (!best) {
    throw new SpreadsheetParseError(
      "HEADER_NOT_FOUND",
      "No pudimos detectar la fila de encabezados en la planilla. Verificá que el archivo tenga columnas de producto, stock y ventas.",
    );
  }

  const suggested = indexesToSuggestedMapping(best.indexes, best.labels);
  const missingColumns = getMissingRequiredFields(suggested);

  if (missingColumns.length > 0) {
    throw new SpreadsheetParseError(
      "MISSING_REQUIRED_COLUMNS",
      `Faltan columnas obligatorias en la planilla: ${missingColumns.join(", ")}.`,
    );
  }

  return {
    headerRowIndex: best.rowIndex,
    headers: best.labels,
    mapping: ColumnMappingSchema.parse(suggested),
    columnIndexes: best.indexes,
  };
}

/**
 * Ubica la fila de encabezados usando un mapeo confirmado por el comercio
 * (o sugerido por IA y aprobado). El mapeo es autoritativo: solo se leen
 * las columnas indicadas, sin heurísticas adicionales.
 */
export function locateHeaderRowByMapping(
  matrix: readonly unknown[][],
  mapping: ColumnMapping,
  maxScanRows = 25,
): {
  headerRowIndex: number;
  headers: string[];
  mapping: ColumnMapping;
  columnIndexes: ColumnIndexMap;
} {
  const limit = Math.min(matrix.length, maxScanRows);
  const wanted = COLUMN_FIELDS.flatMap((field) => {
    const header = mapping[field];
    return header ? [{ field, header, key: normalizeHeaderText(header) }] : [];
  });
  const foundKeys = new Set<string>();

  for (let rowIndex = 0; rowIndex < limit; rowIndex += 1) {
    const labels = buildHeaderLabels(matrix[rowIndex] ?? []);
    if (labels.length === 0) {
      continue;
    }

    const lookup = new Map<string, number>();
    labels.forEach((label, idx) => {
      const key = normalizeHeaderText(label);
      if (!lookup.has(key)) {
        lookup.set(key, idx);
      }
    });

    const indexes = emptyColumnIndexMap();
    let allFound = true;
    for (const { field, key } of wanted) {
      const idx = lookup.get(key);
      if (idx === undefined) {
        allFound = false;
        continue;
      }
      foundKeys.add(key);
      indexes[field] = idx;
    }

    if (allFound) {
      return { headerRowIndex: rowIndex, headers: labels, mapping, columnIndexes: indexes };
    }
  }

  const notFound = wanted
    .filter(({ key }) => !foundKeys.has(key))
    .map(({ header }) => `"${header}"`);
  const detail =
    notFound.length > 0
      ? notFound.join(", ")
      : "las columnas confirmadas no aparecen juntas en una misma fila";

  throw new SpreadsheetParseError(
    "MISSING_REQUIRED_COLUMNS",
    `No encontramos en la planilla las columnas del mapeo confirmado: ${detail}. Revisá el mapeo o volvé a generar la vista previa.`,
  );
}

function getCellText(row: unknown[], index: number | null): string {
  if (index === null || index < 0 || index >= row.length) {
    return "";
  }
  const value = row[index];
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).replace(/\u00A0/g, " ").trim();
}

function getCellRaw(row: unknown[], index: number | null): unknown {
  if (index === null || index < 0 || index >= row.length) {
    return "";
  }
  return row[index];
}

function isDecorativeSeparatorRow(nonEmptyCells: string[]): boolean {
  return nonEmptyCells.every((cell) => /^[-=_*·•.:\s]+$/.test(cell));
}

function buildRowSignature(row: unknown[]): string {
  return row
    .map((cell) => normalizeHeaderText(cell))
    .filter((token) => token.length > 0)
    .join("|");
}

/**
 * Determina si una fila es basura, separador, encabezado repetido o fila de
 * TOTAL / SUBTOTAL que debe descartarse antes de calcular stock.
 */
export function isGarbageOrSummaryRow(
  row: unknown[],
  columnIndexes: ColumnIndexMap,
  headerSignature: string,
): { skip: boolean; reason?: string } {
  const nonEmptyCells = row
    .map((cell) => (cell === null || cell === undefined ? "" : String(cell).trim()))
    .filter((cell) => cell.length > 0);

  if (nonEmptyCells.length === 0) {
    return { skip: true, reason: "Fila vacía" };
  }

  if (isDecorativeSeparatorRow(nonEmptyCells)) {
    return { skip: true, reason: "Fila separadora decorativa" };
  }

  if (headerSignature.length > 0 && buildRowSignature(row) === headerSignature) {
    return { skip: true, reason: "Encabezado repetido en el cuerpo del archivo" };
  }

  const skuText = normalizeHeaderText(getCellText(row, columnIndexes.sku));
  const nameText = normalizeHeaderText(getCellText(row, columnIndexes.name));
  const supplierText = normalizeHeaderText(getCellText(row, columnIndexes.supplier));
  const firstNonEmpty = normalizeHeaderText(nonEmptyCells[0]);

  // 1. SKU explícitamente de resumen (ej. "TOTAL", "SUBTOTAL", "TOTAL GENERAL")
  if (skuText && (SUMMARY_EXACT_REGEX.test(skuText) || SUMMARY_PREFIX_REGEX.test(skuText))) {
    return { skip: true, reason: "Fila de totales o resumen" };
  }

  // 2. Nombre exactamente igual a palabra de resumen ("TOTAL", "SUBTOTAL", "TOTAL GENERAL")
  if (nameText && SUMMARY_EXACT_REGEX.test(nameText)) {
    return { skip: true, reason: "Fila de totales o resumen" };
  }

  // 3. Sin SKU y el nombre o la primera celda comienza con TOTAL / SUBTOTAL / RESUMEN / FIN DE REPORTE
  if (!skuText && (SUMMARY_PREFIX_REGEX.test(nameText) || SUMMARY_PREFIX_REGEX.test(firstNonEmpty))) {
    return { skip: true, reason: "Fila de totales o resumen" };
  }

  // 4. Proveedor contiene marca de cierre y no hay producto real
  if (!nameText && supplierText && SUMMARY_PREFIX_REGEX.test(supplierText)) {
    return { skip: true, reason: "Fila de totales o resumen" };
  }

  // 5. Fila de nota al pie con una sola celda de texto y sin cantidades numéricas
  if (nonEmptyCells.length === 1 && !skuText) {
    return { skip: true, reason: "Nota o texto suelto sin datos de producto" };
  }

  return { skip: false };
}

function coerceNonNegativeMetric(
  rawValue: unknown,
  field: "stock_qty" | "sold_qty" | "unit_cost" | "sale_price",
  fieldLabel: string,
  rowNumber: number,
  warnings: ParseWarning[],
): number {
  const parsed = parseArgentineNumber(rawValue);

  if (parsed === null) {
    const rawStr = rawValue === null || rawValue === undefined ? "" : String(rawValue).trim();
    if (rawStr.length > 0 && !EMPTY_VALUE_TOKENS.has(rawStr.toLowerCase())) {
      warnings.push({
        rowNumber,
        field,
        message: `Fila ${rowNumber}: el valor "${rawStr}" en ${fieldLabel} no es un número válido; se tomó como 0.`,
      });
    }
    return 0;
  }

  if (parsed < 0) {
    warnings.push({
      rowNumber,
      field,
      message: `Fila ${rowNumber}: ${fieldLabel} vino negativo (${parsed}); se normalizó a 0 para no romper el cálculo.`,
    });
    return 0;
  }

  return parsed;
}

/**
 * Parsea un archivo .xlsx o .csv en "modo sucio" de Argentina:
 * detecta encabezados, filtra basura/TOTAL, normaliza montos locales
 * y valida cada fila contra NormalizedProductRowSchema.
 */
export function parseSpreadsheet(
  input: Buffer | Uint8Array | ArrayBuffer | string,
  options: ParseSpreadsheetOptions = {},
): ParsedSpreadsheetResult {
  const { matrix, format, sheetName } = extractRawMatrix(
    input,
    options.filename,
    options.sheetName,
  );

  if (matrix.length === 0) {
    throw new SpreadsheetParseError(
      "EMPTY_FILE",
      "La planilla no contiene filas para procesar.",
    );
  }

  const maxScanRows = options.maxHeaderScanRows ?? 25;
  const confirmedMapping = options.columnMapping
    ? ColumnMappingSchema.safeParse(options.columnMapping)
    : null;

  const { headerRowIndex, headers, mapping, columnIndexes } = confirmedMapping?.success
    ? locateHeaderRowByMapping(matrix, confirmedMapping.data, maxScanRows)
    : detectHeaderRow(matrix, options.columnMapping, maxScanRows);

  const headerSignature = buildRowSignature(matrix[headerRowIndex] ?? []);
  const rows: NormalizedProductRow[] = [];
  const skippedRows: SkippedRow[] = [];
  const warnings: ParseWarning[] = [];

  for (let i = headerRowIndex + 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i] ?? [];
    const rowNumber = i + 1; // 1-based como en Excel

    const garbageCheck = isGarbageOrSummaryRow(rawRow, columnIndexes, headerSignature);
    if (garbageCheck.skip) {
      const preview = rawRow
        .map((c) => (c === null || c === undefined ? "" : String(c).trim()))
        .filter((c) => c.length > 0)
        .slice(0, 4)
        .join(" | ");

      if (garbageCheck.reason !== "Fila vacía") {
        skippedRows.push({
          rowNumber,
          reason: garbageCheck.reason ?? "Fila descartada",
          rawPreview: preview,
        });
      }
      continue;
    }

    const rawName = getCellText(rawRow, columnIndexes.name);
    let rawSku = getCellText(rawRow, columnIndexes.sku);
    const rawSupplier = getCellText(rawRow, columnIndexes.supplier);

    if (!rawName) {
      skippedRows.push({
        rowNumber,
        reason: "Fila sin nombre de producto",
        rawPreview: rawSku || rawSupplier || "(sin texto)",
      });
      warnings.push({
        rowNumber,
        field: "name",
        message: `Fila ${rowNumber}: se omitió porque no tiene nombre de producto.`,
      });
      continue;
    }

    if (!rawSku) {
      rawSku = `AUTO-${rowNumber}`;
      warnings.push({
        rowNumber,
        field: "sku",
        message: `Fila ${rowNumber}: "${rawName}" no tenía código SKU; se asignó "${rawSku}".`,
      });
    }

    const stock_qty = coerceNonNegativeMetric(
      getCellRaw(rawRow, columnIndexes.stock_qty),
      "stock_qty",
      "Stock actual",
      rowNumber,
      warnings,
    );

    const sold_qty = coerceNonNegativeMetric(
      getCellRaw(rawRow, columnIndexes.sold_qty),
      "sold_qty",
      "Cantidad vendida",
      rowNumber,
      warnings,
    );

    const unit_cost =
      columnIndexes.unit_cost !== null
        ? coerceNonNegativeMetric(
            getCellRaw(rawRow, columnIndexes.unit_cost),
            "unit_cost",
            "Costo unitario",
            rowNumber,
            warnings,
          )
        : 0;

    const sale_price =
      columnIndexes.sale_price !== null
        ? coerceNonNegativeMetric(
            getCellRaw(rawRow, columnIndexes.sale_price),
            "sale_price",
            "Precio de venta",
            rowNumber,
            warnings,
          )
        : 0;

    const normalizedRow = NormalizedProductRowSchema.parse({
      sku: rawSku,
      name: rawName,
      supplier: rawSupplier || "Sin proveedor",
      stock_qty,
      sold_qty,
      unit_cost,
      sale_price,
      source_row: rowNumber,
    });

    rows.push(normalizedRow);
  }

  if (rows.length === 0) {
    throw new SpreadsheetParseError(
      "NO_VALID_ROWS",
      "Se detectaron los encabezados pero no quedaron filas válidas de productos luego de limpiar el archivo.",
    );
  }

  return {
    format,
    sheetName,
    headerRowIndex,
    headerRowNumber: headerRowIndex + 1,
    headers,
    detectedMapping: mapping,
    rows,
    skippedRows,
    warnings,
    rawRowCount: matrix.length,
  };
}

function cellToDisplayString(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  return String(value).replace(/\u00A0/g, " ").trim();
}

/**
 * Vista previa liviana de la planilla para el paso de mapeo de columnas:
 * detecta la fila de encabezados (por alias conocidos o, si son nombres
 * desconocidos, por estructura), devuelve las columnas y las primeras filas
 * de datos limpias (sin títulos, vacías ni TOTAL) y un mapeo heurístico.
 * No exige columnas obligatorias: ese es justamente el trabajo del mapeo.
 */
export function previewSpreadsheet(
  input: Buffer | Uint8Array | ArrayBuffer | string,
  options: PreviewSpreadsheetOptions = {},
): SpreadsheetPreview {
  const { matrix, format, sheetName } = extractRawMatrix(
    input,
    options.filename,
    options.sheetName,
  );

  const hasContent = matrix.some((row) =>
    rowToTrimmedCells(row).some((cell) => cell.length > 0),
  );
  if (!hasContent) {
    throw new SpreadsheetParseError(
      "EMPTY_FILE",
      "La planilla no contiene filas para procesar.",
    );
  }

  const maxScanRows = options.maxHeaderScanRows ?? 25;
  const sampleSize = Math.max(1, Math.min(options.sampleSize ?? 5, 20));

  let headerRowIndex: number;
  let headerDetection: SpreadsheetPreview["headerDetection"];

  const aliasCandidate = findBestAliasHeaderRow(matrix, undefined, maxScanRows);
  if (aliasCandidate) {
    headerRowIndex = aliasCandidate.rowIndex;
    headerDetection = "aliases";
  } else {
    const structural = findStructuralHeaderRow(matrix, maxScanRows);
    if (structural === null) {
      throw new SpreadsheetParseError(
        "HEADER_NOT_FOUND",
        "No pudimos detectar la fila de encabezados en la planilla. Verificá que el archivo tenga una fila con los nombres de las columnas (producto, stock, ventas, etc.).",
      );
    }
    headerRowIndex = structural;
    headerDetection = "structure";
  }

  const headers = buildHeaderLabels(matrix[headerRowIndex] ?? []);
  const { indexes } = mapCellsToFields(headers);
  const heuristicMapping = indexesToSuggestedMapping(indexes, headers);
  const headerSignature = buildRowSignature(matrix[headerRowIndex] ?? []);

  const sampleRows: string[][] = [];
  let totalDataRows = 0;

  for (let i = headerRowIndex + 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i] ?? [];
    if (isGarbageOrSummaryRow(rawRow, indexes, headerSignature).skip) {
      continue;
    }
    totalDataRows += 1;
    if (sampleRows.length < sampleSize) {
      sampleRows.push(headers.map((_, colIndex) => cellToDisplayString(rawRow[colIndex])));
    }
  }

  return {
    format,
    sheetName,
    headerRowIndex,
    headerRowNumber: headerRowIndex + 1,
    headerDetection,
    headers,
    sampleRows,
    totalDataRows,
    heuristicMapping,
  };
}
