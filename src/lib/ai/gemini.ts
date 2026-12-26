import { GoogleGenAI, type GenerateContentConfig } from "@google/genai";
import type { z } from "zod";
import { AiServiceError, classifyGeminiError } from "./errors";

/**
 * Cliente de Google Gemini (@google/genai) — EXCLUSIVO DEL SERVIDOR.
 *
 * Reglas de ingeniería:
 * 1. Nunca importar desde Client Components: la API key vive solo en el servidor.
 * 2. Nunca usar el modelo para cálculos (stock, dinero, días): solo para
 *    interpretar encabezados y redactar texto a partir de cifras ya calculadas.
 * 3. Toda respuesta usa Structured Outputs (JSON Schema) y se revalida con Zod.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
export const DEFAULT_GEMINI_TIMEOUT_MS = 20_000;

export interface GeminiRuntimeConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  thinkingBudget: number | null;
}

function assertServerSide(): void {
  if (typeof window !== "undefined") {
    throw new Error(
      "El cliente de Gemini solo puede ejecutarse en el servidor. Nunca expongas GEMINI_API_KEY en el navegador.",
    );
  }
}

/**
 * Nombre del modelo configurado (sin requerir la API key), útil para metadatos.
 */
export function getGeminiModelName(env: NodeJS.ProcessEnv = process.env): string {
  return env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getGeminiConfig(env: NodeJS.ProcessEnv = process.env): GeminiRuntimeConfig {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiServiceError("not_configured");
  }

  const timeoutRaw = Number(env.GEMINI_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(timeoutRaw) && timeoutRaw >= 1_000 && timeoutRaw <= 120_000
      ? Math.floor(timeoutRaw)
      : DEFAULT_GEMINI_TIMEOUT_MS;

  const thinkingRaw = env.GEMINI_THINKING_BUDGET?.trim();
  const thinkingParsed = thinkingRaw ? Number(thinkingRaw) : Number.NaN;
  const thinkingBudget =
    Number.isInteger(thinkingParsed) && thinkingParsed >= -1 ? thinkingParsed : null;

  return {
    apiKey,
    model: getGeminiModelName(env),
    timeoutMs,
    thinkingBudget,
  };
}

let cachedClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (!cachedClient || cachedClient.apiKey !== apiKey) {
    cachedClient = { apiKey, client: new GoogleGenAI({ apiKey }) };
  }
  return cachedClient.client;
}

export interface StructuredGenerationRequest<T> {
  /** Identificador corto de la tarea para logs (sin datos del comercio). */
  task: string;
  systemInstruction: string;
  prompt: string;
  /** JSON Schema enviado a Gemini (Structured Outputs). */
  responseJsonSchema: Record<string, unknown>;
  /** Esquema Zod que revalida estrictamente la respuesta. */
  schema: z.ZodType<T>;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface StructuredGenerationResult<T> {
  data: T;
  model: string;
}

/**
 * Llama a Gemini con salida JSON estructurada, timeout duro y validación Zod.
 * Lanza siempre AiServiceError ante cualquier falla, para que el llamador
 * pueda caer a su fallback determinístico.
 */
export async function generateStructuredJson<T>(
  request: StructuredGenerationRequest<T>,
): Promise<StructuredGenerationResult<T>> {
  assertServerSide();

  const config = getGeminiConfig();
  const timeoutMs = request.timeoutMs ?? config.timeoutMs;
  const client = getGeminiClient(config.apiKey);
  const controller = new AbortController();

  const generationConfig: GenerateContentConfig = {
    systemInstruction: request.systemInstruction,
    responseMimeType: "application/json",
    responseJsonSchema: request.responseJsonSchema,
    temperature: request.temperature ?? 0.2,
    maxOutputTokens: request.maxOutputTokens ?? 4_096,
    abortSignal: controller.signal,
    httpOptions: {
      timeout: timeoutMs,
      retryOptions: { attempts: 2 },
    },
  };

  if (config.thinkingBudget !== null) {
    generationConfig.thinkingConfig = { thinkingBudget: config.thinkingBudget };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AiServiceError("timeout", `${timeoutMs} ms`));
    }, timeoutMs);
  });

  let responseText: string | undefined;
  try {
    const response = await Promise.race([
      client.models.generateContent({
        model: config.model,
        contents: request.prompt,
        config: generationConfig,
      }),
      timeoutPromise,
    ]);
    responseText = response.text;
  } catch (error) {
    const aiError = classifyGeminiError(error);
    console.warn(
      `[ai:${request.task}] Falla de Gemini (${aiError.code}${aiError.upstreamStatus ? `, HTTP ${aiError.upstreamStatus}` : ""}).`,
    );
    throw aiError;
  } finally {
    clearTimeout(timer);
  }

  if (!responseText || responseText.trim().length === 0) {
    console.warn(`[ai:${request.task}] Gemini devolvió una respuesta vacía.`);
    throw new AiServiceError("invalid_response", "respuesta vacía");
  }

  let json: unknown;
  try {
    json = JSON.parse(responseText);
  } catch (error) {
    console.warn(`[ai:${request.task}] Gemini devolvió JSON malformado.`);
    throw new AiServiceError("invalid_response", "JSON malformado", { cause: error });
  }

  const parsed = request.schema.safeParse(json);
  if (!parsed.success) {
    console.warn(
      `[ai:${request.task}] La respuesta de Gemini no cumple el esquema Zod (${parsed.error.issues.length} problemas).`,
    );
    throw new AiServiceError("invalid_response", "no cumple el esquema esperado", {
      cause: parsed.error,
    });
  }

  return { data: parsed.data, model: config.model };
}
