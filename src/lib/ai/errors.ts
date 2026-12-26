/**
 * Errores normalizados de la capa de IA. Cualquier falla de Gemini (cuota,
 * caída, timeout, JSON inválido o falta de configuración) se traduce a un
 * AiServiceError con código estable, estado HTTP sugerido (429 / 503) y un
 * mensaje claro en español rioplatense para mostrarle al comercio.
 */

export type AiErrorKind =
  | "not_configured"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "invalid_response";

export type AiErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_RATE_LIMITED"
  | "AI_TIMEOUT"
  | "AI_UNAVAILABLE"
  | "AI_INVALID_RESPONSE";

export interface AiErrorInfo {
  code: AiErrorCode;
  kind: AiErrorKind;
  httpStatus: 429 | 503;
  message: string;
  retryAfterSeconds: number | null;
}

const KIND_META: Record<
  AiErrorKind,
  { code: AiErrorCode; httpStatus: 429 | 503; userMessage: string }
> = {
  not_configured: {
    code: "AI_NOT_CONFIGURED",
    httpStatus: 503,
    userMessage:
      "La IA no está configurada en el servidor (falta GEMINI_API_KEY).",
  },
  rate_limited: {
    code: "AI_RATE_LIMITED",
    httpStatus: 429,
    userMessage:
      "Se alcanzó el límite de uso de la IA. Probá de nuevo en unos minutos.",
  },
  timeout: {
    code: "AI_TIMEOUT",
    httpStatus: 503,
    userMessage: "La IA tardó demasiado en responder.",
  },
  unavailable: {
    code: "AI_UNAVAILABLE",
    httpStatus: 503,
    userMessage: "El servicio de IA no está disponible en este momento.",
  },
  invalid_response: {
    code: "AI_INVALID_RESPONSE",
    httpStatus: 503,
    userMessage: "La IA devolvió una respuesta con un formato inválido.",
  },
};

export class AiServiceError extends Error {
  public readonly kind: AiErrorKind;
  public readonly code: AiErrorCode;
  public readonly httpStatus: 429 | 503;
  public readonly userMessage: string;
  public readonly retryAfterSeconds: number | null;
  public readonly upstreamStatus: number | null;

  constructor(
    kind: AiErrorKind,
    detail?: string,
    options: {
      cause?: unknown;
      retryAfterSeconds?: number | null;
      upstreamStatus?: number | null;
    } = {},
  ) {
    const meta = KIND_META[kind];
    super(detail ? `${meta.userMessage} (${detail})` : meta.userMessage, {
      cause: options.cause,
    });
    this.name = "AiServiceError";
    this.kind = kind;
    this.code = meta.code;
    this.httpStatus = meta.httpStatus;
    this.userMessage = meta.userMessage;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    this.upstreamStatus = options.upstreamStatus ?? null;
  }

  toInfo(): AiErrorInfo {
    return {
      code: this.code,
      kind: this.kind,
      httpStatus: this.httpStatus,
      message: this.userMessage,
      retryAfterSeconds: this.retryAfterSeconds,
    };
  }
}

function extractRetryAfterSeconds(message: string): number | null {
  // Gemini suele incluir detalles tipo: "retryDelay": "12s" o "retry in 12.5s"
  const match =
    /retry[_ ]?delay"?\s*[:=]\s*"?(\d+(?:\.\d+)?)s/i.exec(message) ??
    /retry (?:in|after) (\d+(?:\.\d+)?)\s*s/i.exec(message);
  if (!match?.[1]) {
    return null;
  }
  const seconds = Math.ceil(Number(match[1]));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : null;
}

/**
 * Traduce cualquier error del SDK @google/genai (ApiError con `status`,
 * abortos, fallas de red) a un AiServiceError tipado.
 */
export function classifyGeminiError(error: unknown): AiServiceError {
  if (error instanceof AiServiceError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : "";
  const rawStatus =
    typeof error === "object" && error !== null && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
  const status = typeof rawStatus === "number" ? rawStatus : null;

  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(message)) {
    return new AiServiceError("rate_limited", undefined, {
      cause: error,
      upstreamStatus: status,
      retryAfterSeconds: extractRetryAfterSeconds(message) ?? 30,
    });
  }

  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    status === 408 ||
    status === 504 ||
    /aborted|timed? ?out|ETIMEDOUT|DEADLINE_EXCEEDED/i.test(message)
  ) {
    return new AiServiceError("timeout", undefined, {
      cause: error,
      upstreamStatus: status,
    });
  }

  return new AiServiceError(
    "unavailable",
    status !== null ? `HTTP ${status}` : undefined,
    { cause: error, upstreamStatus: status },
  );
}
