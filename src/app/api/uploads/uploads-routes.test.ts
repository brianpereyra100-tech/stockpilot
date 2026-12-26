import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as previewPOST } from "@/app/api/uploads/preview/route";
import { POST as processPOST } from "@/app/api/uploads/process/route";

const generateContentMock = vi.hoisted(() => vi.fn());
const getUserMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({
  getAuthenticatedUser: getUserMock,
}));

vi.mock("@google/genai", () => {
  class MockGoogleGenAI {
    public readonly models = {
      generateContent: generateContentMock,
    };
  }
  return {
    GoogleGenAI: MockGoogleGenAI,
  };
});

function loadDemoCsvFile(): File {
  const demoPath = path.resolve(process.cwd(), "public/demo-stock.csv");
  const buffer = fs.readFileSync(demoPath);
  return new File([buffer], "demo-stock.csv", { type: "text/csv" });
}

function makeFormRequest(url: string, formData: FormData): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    body: formData,
  });
}

const DEMO_CONFIRMED_MAPPING = {
  sku: "SKU",
  name: "Producto",
  supplier: "Proveedor",
  stock_qty: "Stock Actual",
  sold_qty: "Vendidos (7d)",
  unit_cost: "Costo Unitario",
  sale_price: "Precio Venta",
};

describe("POST /api/uploads/preview", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ id: "user-1", email: "dueño@comercio.com.ar" });
    process.env.GEMINI_API_KEY = "test-api-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("devuelve 200 con columnas, primeras 5 filas y mapeo sugerido por IA para demo-stock.csv", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        ...DEMO_CONFIRMED_MAPPING,
        confidence: 0.98,
        notes: "Mapeo directo de planilla semanal.",
      }),
    });

    const formData = new FormData();
    formData.append("file", loadDemoCsvFile());

    const response = await previewPOST(
      makeFormRequest("http://localhost:3000/api/uploads/preview", formData),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.aiDegraded).toBe(false);
    expect(body.aiError).toBeNull();
    expect(body.file).toMatchObject({
      filename: "demo-stock.csv",
      format: "csv",
      headerRowNumber: 3,
      totalDataRows: 25,
    });
    expect(body.columns).toHaveLength(7);
    expect(body.sampleRows).toHaveLength(5);
    expect(body.suggestedMapping).toEqual(DEMO_CONFIRMED_MAPPING);
    expect(body.mappingSource).toBe("ai");
  });

  it("detecta encabezados desconocidos por estructura y deja que la IA los mapee", async () => {
    const crypticCsv = [
      "REPORTE PROPIETARIO",
      "C1,Etiqueta,Origen,HayHoy,Mov7d,NetoUnit,ListaPub",
      'X-1,Aceite de Oliva 500ml,Andina,5,14,"$ 11.400,00","$ 17.900,00"',
      'X-2,Miel Pura 500g,Pampa,10,6,"$ 4.300,00","$ 6.900,00"',
    ].join("\n");

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        sku: "C1",
        name: "Etiqueta",
        supplier: "Origen",
        stock_qty: "HayHoy",
        sold_qty: "Mov7d",
        unit_cost: "NetoUnit",
        sale_price: "ListaPub",
        confidence: 0.91,
        notes: "",
      }),
    });

    const formData = new FormData();
    formData.append("file", new File([crypticCsv], "sistema-propio.csv", { type: "text/csv" }));

    const response = await previewPOST(
      makeFormRequest("http://localhost:3000/api/uploads/preview", formData),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.file.headerDetection).toBe("structure");
    expect(body.suggestedMapping.stock_qty).toBe("HayHoy");
    expect(body.suggestedMapping.sold_qty).toBe("Mov7d");
  });

  it("devuelve 400 ante archivo faltante, vacío o formato no soportado", async () => {
    const emptyForm = new FormData();
    const resMissing = await previewPOST(
      makeFormRequest("http://localhost:3000/api/uploads/preview", emptyForm),
    );
    expect(resMissing.status).toBe(400);
    expect((await resMissing.json()).error.code).toBe("MISSING_FILE");

    const pdfForm = new FormData();
    pdfForm.append("file", new File(["%PDF-1.4"], "catalogo.pdf", { type: "application/pdf" }));
    const resPdf = await previewPOST(
      makeFormRequest("http://localhost:3000/api/uploads/preview", pdfForm),
    );
    expect(resPdf.status).toBe(400);
    expect((await resPdf.json()).error.code).toBe("UNSUPPORTED_FILE_TYPE");
  });

  it("devuelve 429/503 si Gemini falla pero entrega igual columnas, filas y mapeo heurístico", async () => {
    generateContentMock.mockRejectedValueOnce(
      Object.assign(new Error("RESOURCE_EXHAUSTED retryDelay: 25s"), { status: 429 }),
    );

    const formData = new FormData();
    formData.append("file", loadDemoCsvFile());

    const response = await previewPOST(
      makeFormRequest("http://localhost:3000/api/uploads/preview", formData),
    );
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("25");
    expect(body.ok).toBe(true);
    expect(body.aiDegraded).toBe(true);
    expect(body.aiError.code).toBe("AI_RATE_LIMITED");
    expect(body.mappingSource).toBe("heuristic");
    expect(body.suggestedMapping).toEqual(DEMO_CONFIRMED_MAPPING);
    expect(body.sampleRows).toHaveLength(5);
  });
});

describe("POST /api/uploads/process", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ id: "user-1", email: "dueño@comercio.com.ar" });
    process.env.GEMINI_API_KEY = "test-api-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("ejecuta el motor determinístico, llama a Gemini con resumen compacto y devuelve diagnóstico listo para Supabase", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        executiveSummaryLines: [
          "Analizamos los 25 productos de Almacén del Sur con los movimientos de los últimos 7 días.",
          "Tenés 7 productos críticos que se pueden quedar sin stock antes de los 5 días de reposición y 6 en alerta.",
          "También detectamos 4 productos sin movimiento con $ 581.609,00 de plata parada que conviene liquidar con promo.",
          "Dejamos armados los pedidos para tus 5 proveedores listos para copiar y enviar por WhatsApp.",
        ],
        supplierMessages: [
          {
            supplierName: "Distribuidora Catena & Cía",
            whatsappMessage:
              "Hola Distribuidora Catena & Cía, ¿cómo andan? Les paso el pedido de esta semana para Almacén del Sur.",
          },
          {
            supplierName: "Mayorista Natural Andina",
            whatsappMessage:
              "Hola Mayorista Natural Andina, ¿cómo andan? Les paso el pedido semanal de frutos secos y aceites.",
          },
          {
            supplierName: "Bodegas del Valle S.A.",
            whatsappMessage:
              "Hola Bodegas del Valle S.A., ¿cómo andan? Necesitamos reponer urgente Malbec Orgánico Valle y Espumante.",
          },
          {
            supplierName: "Molinos Orgánicos Pampa",
            whatsappMessage:
              "Hola Molinos Orgánicos Pampa, ¿cómo andan? Te paso el pedido de yerba orgánica y granola.",
          },
          {
            supplierName: "Importadora Gourmet Sur",
            whatsappMessage:
              "Hola Importadora Gourmet Sur, ¿cómo andan? Te paso pedido de reposición de Chocolate 70% Cacao.",
          },
        ],
      }),
    });

    const formData = new FormData();
    formData.append("file", loadDemoCsvFile());
    formData.append("columnMapping", JSON.stringify(DEMO_CONFIRMED_MAPPING));
    formData.append("periodDays", "7");
    formData.append("leadTimeDays", "5");
    formData.append("targetCoverageDays", "15");
    formData.append("deadStockDays", "45");
    formData.append("businessName", "Almacén del Sur");
    formData.append("rubro", "Vinoteca y dietética");

    const response = await processPOST(
      makeFormRequest("http://localhost:3000/api/uploads/process", formData),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.aiDegraded).toBe(false);
    expect(body.summary).toMatchObject({
      total_skus: 25,
      critical_count: 7,
      warning_count: 6,
      healthy_count: 8,
      dead_stock_count: 4,
      total_dead_stock_value: 581609,
    });
    expect(body.snapshots).toHaveLength(25);
    expect(body.supplierOrders).toHaveLength(5);
    expect(body.actionPlan.source).toBe("ai");
    expect(body.actionPlan.supplierMessages).toHaveLength(5);

    // Verifica preparación exacta para Supabase (schema.sql)
    expect(body.supabaseRecords.upload).toMatchObject({
      filename: "demo-stock.csv",
      period_days: 7,
      total_skus: 25,
      critical_count: 7,
      dead_stock_value: 581609,
    });
    expect(body.supabaseRecords.productSnapshots).toHaveLength(25);
    expect(body.supabaseRecords.supplierOrders).toHaveLength(5);
    expect(body.supabaseRecords.supplierOrders[0]?.status).toBe("draft");
    expect(body.supabaseRecords.supplierOrders[0]?.whatsapp_message).toBeTruthy();

    // Verifica que NO se envió el Excel completo a Gemini (un producto saludable sin pedido no viaja)
    const sentPrompt = String(generateContentMock.mock.calls[0]?.[0]?.contents ?? "");
    expect(sentPrompt).not.toContain("Semillas de Chía 500g");
    expect(sentPrompt).not.toContain("TOTAL GENERAL");
  });

  it("devuelve 400 cuando faltan parámetros o el mapeo confirmado es inválido", async () => {
    const formData = new FormData();
    formData.append("file", loadDemoCsvFile());
    formData.append("columnMapping", JSON.stringify({ name: "Producto" })); // faltan obligatorios
    formData.append("periodDays", "7");

    const response = await processPOST(
      makeFormRequest("http://localhost:3000/api/uploads/process", formData),
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("INVALID_COLUMN_MAPPING");
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it("devuelve 503 si falla Gemini pero entrega igual TODOS los cálculos determinísticos y el fallback", async () => {
    generateContentMock.mockRejectedValueOnce(
      Object.assign(new Error("Service Unavailable"), { status: 503 }),
    );

    const formData = new FormData();
    formData.append("file", loadDemoCsvFile());
    formData.append("columnMapping", JSON.stringify(DEMO_CONFIRMED_MAPPING));
    formData.append("periodDays", "7");

    const response = await processPOST(
      makeFormRequest("http://localhost:3000/api/uploads/process", formData),
    );
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("X-StockPilot-AI-Status")).toBe("fallback");
    expect(body.ok).toBe(true);
    expect(body.aiDegraded).toBe(true);
    expect(body.aiError.code).toBe("AI_UNAVAILABLE");

    // Todos los cálculos determinísticos siguen intactos y exactos
    expect(body.summary).toMatchObject({
      total_skus: 25,
      critical_count: 7,
      dead_stock_count: 4,
      total_dead_stock_value: 581609,
    });
    expect(body.snapshots).toHaveLength(25);
    expect(body.supplierOrders).toHaveLength(5);

    // Fallback determinístico completo para resumen ejecutivo y WhatsApp
    expect(body.actionPlan.source).toBe("fallback");
    expect(body.actionPlan.executiveSummary.split("\n")).toHaveLength(5);
    expect(body.actionPlan.executiveSummary).toContain("$ 581.609,00");
    expect(body.actionPlan.supplierMessages).toHaveLength(5);
    expect(body.supabaseRecords.supplierOrders).toHaveLength(5);
    expect(
      body.supabaseRecords.supplierOrders.every(
        (order: { whatsapp_message: string | null }) =>
          typeof order.whatsapp_message === "string" && order.whatsapp_message.length > 20,
      ),
    ).toBe(true);
  });

  it("devuelve 429 con Retry-After ante límite de cuota de Gemini sin romper los números", async () => {
    generateContentMock.mockRejectedValueOnce(
      Object.assign(new Error("429 RESOURCE_EXHAUSTED retryDelay: 40s"), { status: 429 }),
    );

    const formData = new FormData();
    formData.append("file", loadDemoCsvFile());
    formData.append("columnMapping", JSON.stringify(DEMO_CONFIRMED_MAPPING));
    formData.append("periodDays", "7");

    const response = await processPOST(
      makeFormRequest("http://localhost:3000/api/uploads/process", formData),
    );
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("40");
    expect(body.ok).toBe(true);
    expect(body.aiDegraded).toBe(true);
    expect(body.summary.total_dead_stock_value).toBe(581609);
    expect(body.actionPlan.source).toBe("fallback");
  });
});

describe("Autenticación de los endpoints de carga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue(null);
  });

  it("preview y process responden 401 sin sesión y no llaman a Gemini", async () => {
    const formData = new FormData();
    formData.append("file", loadDemoCsvFile());

    const previewRes = await previewPOST(
      makeFormRequest("http://localhost:3000/api/uploads/preview", formData),
    );
    expect(previewRes.status).toBe(401);
    expect((await previewRes.json()).error.code).toBe("UNAUTHENTICATED");

    const processForm = new FormData();
    processForm.append("file", loadDemoCsvFile());
    const processRes = await processPOST(
      makeFormRequest("http://localhost:3000/api/uploads/process", processForm),
    );
    expect(processRes.status).toBe(401);
    expect(generateContentMock).not.toHaveBeenCalled();
  });
});
