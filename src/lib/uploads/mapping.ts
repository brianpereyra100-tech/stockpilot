import { COLUMN_FIELDS, REQUIRED_COLUMN_FIELDS, type ColumnField, type ColumnMapping } from "@/schemas/stock";

/** Normaliza texto de encabezados (sin tildes, minúsculas, espacios colapsados). */
export function normalizeColumnName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_./\\-]+/g, " ")
    .replace(/[():$%#°ºª]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Indica si TODAS las columnas del mapeo guardado existen en la planilla nueva.
 * Si es así, el paso de confirmación de mapeo puede resolverse automáticamente.
 */
export function mappingMatchesColumns(
  mapping: ColumnMapping | null | undefined,
  columns: readonly string[],
): boolean {
  if (!mapping) {
    return false;
  }
  const available = new Set(columns.map(normalizeColumnName));

  return COLUMN_FIELDS.every((field) => {
    const header = mapping[field];
    return header === null || available.has(normalizeColumnName(header));
  });
}

export type MappingDraft = Record<ColumnField, string | null>;

/**
 * Devuelve los campos obligatorios que todavía no tienen columna asignada
 * o que usan una columna repetida.
 */
export function validateMappingDraft(draft: MappingDraft): string[] {
  const problems: string[] = [];

  for (const field of REQUIRED_COLUMN_FIELDS) {
    if (!draft[field]) {
      problems.push(field);
    }
  }

  const seen = new Set<string>();
  for (const field of COLUMN_FIELDS) {
    const header = draft[field];
    if (!header) continue;
    const key = normalizeColumnName(header);
    if (seen.has(key)) {
      problems.push(field);
    }
    seen.add(key);
  }

  return problems;
}
