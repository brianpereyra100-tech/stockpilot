import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as savePOST } from "@/app/api/uploads/save/route";

const generateContentMock = vi.hoisted(() => vi.fn());
const getAuthStateMock = vi.hoisted(() => vi.fn());
const rpcMock = vi.hoisted(() => vi.fn());

vi.mock("@google/genai", () => {
  class MockGoogleGenAI {
    public readonly models = { generateContent: generateContentMock };
  }
  return { GoogleGenAI: MockGoogleGenAI };
});

vi.mock("@/lib/auth/context", () => ({
  getAuthState: getAuthStateMock,
}));

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";

const DEMO_MAPPING = {
  sku: "SKU",
  name: "Producto",
  supplier: "Proveedor",
  stock_qty: "Stock Actual",
  sold_qty: "Vendidos (7d)",
  unit_cost: "Costo Unitario",
  sale_price: "Precio Venta",
};

function readyState(overrides: Record<string, unknown> = {}) {
  return {
    state: "ready",
    supabase: { rpc: rpcMock },
    user: { id: "user-1" },
    business: {
      id: BUSINESS_ID,
      name: "Almacén del Sur",
      rubro: "Vinoteca",
      lead_time_days: 5,
      target_coverage_days: 15,
      dead_stock_days: 45,
      column_mapping: null,
      plan_status: "trial",
      active_until: null,
      ...overrides,
    },
  };
}

function buildRequest(extra: Record<string, string> = {}, mapping: unknown = DEMO_MAPPING): NextRequest {
  const buffer = fs.readFileSync(path.resolve(process.cwd(), "public/demo-stock.csv"));
  const formData = new FormData();
  formData.append("file", new File([buffer], "demo-stock.csv", { type: "text/csv" }));
  formData.append("columnMapping", JSON.stringify(mapping));
  formData.append("periodDays", "7");
  for (const [key, value] of Object.entries(extra)) {
    formData.append(key, value);
  }
  return new NextRequest("http://localhost:3000/api/uploads/save", { method: "POST", body: formData });
}

describe("POST /api/uploads/save", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-api-key";
    generateContentMock.mockRejectedValue(Object.assign(new Error("Service Unavailable"), { status: 503 }));
    getAuthStateMock.mockResolvedValue(readyState());
    rpcMock.mockResolvedValue({ data: "22222222-2222-4222-8222-222222222222", error: null });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("guarda la carga completa con una sola llamada atómica y usa los parámetros del negocio de la base", async () => {
    // El cliente intenta forzar otros parámetros: deben ignorarse.
    const response = await savePOST(buildRequest({ leadTimeDays: "60", targetCoverageDays: "1" }));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(body.uploadId).toBe("22222222-2222-4222-8222-222222222222");
    // Gemini falló (503) pero igual se guardó todo con textos de respaldo.
    expect(body.aiDegraded).toBe(true);
    expect(body.summary).toMatchObject({ total_skus: 25, critical_count: 7, total_dead_stock_value: 581609 });

    expect(rpcMock).toHaveBeenCalledTimes(1);
    const [fnName, args] = rpcMock.mock.calls[0] as [string, Record<string, unknown>];
    expect(fnName).toBe("save_upload_results");
    expect(args).toMatchObject({
      p_business_id: BUSINESS_ID,
      p_filename: "demo-stock.csv",
      p_period_days: 7,
      p_total_skus: 25,
      p_critical_count: 7,
      p_dead_stock_value: 581609,
      p_column_mapping: DEMO_MAPPING,
    });
    expect(args.p_snapshots).toHaveLength(25);
    expect(args.p_orders).toHaveLength(5);
    expect(String(args.p_ai_executive_summary).split("\n")).toHaveLength(5);
    const orders = args.p_orders as Array<{ whatsapp_message: string; status: string }>;
    expect(orders.every((o) => o.status === "draft" && o.whatsapp_message.length > 20)).toBe(true);
  });

  it("bloquea nuevas cargas con plan pausado (403) sin analizar ni guardar nada", async () => {
    getAuthStateMock.mockResolvedValue(readyState({ plan_status: "paused" }));

    const response = await savePOST(buildRequest());
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("PLAN_PAUSED");
    expect(rpcMock).not.toHaveBeenCalled();
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("responde 401 sin sesión y 409 si el comercio no está configurado", async () => {
    getAuthStateMock.mockResolvedValueOnce({ state: "anonymous" });
    const anonymous = await savePOST(buildRequest());
    expect(anonymous.status).toBe(401);

    getAuthStateMock.mockResolvedValueOnce({ state: "no_business" });
    const noBusiness = await savePOST(buildRequest());
    expect(noBusiness.status).toBe(409);
    expect((await noBusiness.json()).error.code).toBe("BUSINESS_NOT_CONFIGURED");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("devuelve 400 con mapeo inválido y 400 si el mapeo no coincide con la planilla", async () => {
    const invalid = await savePOST(buildRequest({}, { name: "Producto" }));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.code).toBe("INVALID_COLUMN_MAPPING");

    const mismatch = await savePOST(
      buildRequest({}, { ...DEMO_MAPPING, stock_qty: "Columna Que No Existe" }),
    );
    expect(mismatch.status).toBe(400);
    expect((await mismatch.json()).error.code).toBe("MISSING_REQUIRED_COLUMNS");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("traduce errores de la base: RLS (42501) a 403 y cualquier otro a 500", async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "rls" } });
    const forbidden = await savePOST(buildRequest());
    expect(forbidden.status).toBe(403);

    rpcMock.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "boom" } });
    const failed = await savePOST(buildRequest());
    expect(failed.status).toBe(500);
    expect((await failed.json()).error.code).toBe("SAVE_FAILED");
  });
});
