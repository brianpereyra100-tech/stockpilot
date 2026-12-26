/**
 * Capa de IA de StockPilot (@google/genai) — Exclusiva del servidor.
 *
 * Reglas de ingeniería:
 * 1. Nunca importar desde Client Components (`GEMINI_API_KEY` solo en servidor).
 * 2. Nunca usar el modelo para cálculos matemáticos ni sumas de dinero.
 * 3. Todas las respuestas usan Structured Outputs y validación posterior con Zod,
 *    con fallback determinístico ante fallas o timeouts.
 */
export * from "./errors";
export * from "./gemini";
export * from "./column-mapping";
export * from "./action-plan";
