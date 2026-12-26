import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { generateActionPlan } from "@/lib/ai/action-plan";
import { suggestColumnMapping } from "@/lib/ai/column-mapping";
import { AiServiceError } from "@/lib/ai/errors";
import { generateStructuredJson, getGeminiModelName } from "@/lib/ai/gemini";
import type {
  ActionPlanCriticalItem,
  ActionPlanDeadStockItem,
  ActionPlanSummaryStats,
  ActionPlanSupplierGroup,
} from "@/schemas/ai";

const generateContentMock = vi.hoisted(() => vi.fn());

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

const SAMPLE_SUMMARY_STATS: ActionPlanSummaryStats = {
  businessName: "Almacén del Sur",
  rubro: "Vinoteca y dietética",
  periodDays: 7,
  leadTimeDays: 5,
  targetCoverageDays: 15,
  totalSkus: 25,
  criticalCount: 7,
  warningCount: 6,
  deadStockCount: 4,
  healthyCount: 8,
  totalDeadStockValue: 581609,
  totalDeadStockValueFormatted: "$ 581.609,00",
  totalSuggestedOrderUnits: 230,
  totalSuggestedOrderUnitsFormatted: "230",
  totalSuggestedOrderCost: 1950000,
  totalSuggestedOrderCostFormatted: "$ 1.950.000,00",
  suppliersToOrderCount: 2,
};

const SAMPLE_TOP_CRITICAL: ActionPlanCriticalItem[] = [
  {
    sku: "VIN-001",
    name: "Malbec Reserva Catena 750ml",
    supplier: "Distribuidora Catena & Cía",
    status: "critical",
    abcClass: "A",
    stockQty: 6,
    daysLeft: 1.5,
    daysLeftLabel: "1,5 días",
    suggestedOrderQty: 54,
  },
  {
    sku: "VIN-003",
    name: "Malbec Orgánico Valle 750ml",
    supplier: "Bodegas del Valle S.A.",
    status: "critical",
    abcClass: "A",
    stockQty: 0,
    daysLeft: 0,
    daysLeftLabel: "sin stock",
    suggestedOrderQty: 30,
  },
];

const SAMPLE_TOP_DEAD_STOCK: ActionPlanDeadStockItem[] = [
  {
    sku: "GOU-004",
    name: "Salsa de Trufa Negra Importada 180g",
    supplier: "Importadora Gourmet Sur",
    stockQty: 9,
    deadStockValue: 166500,
    deadStockValueFormatted: "$ 166.500,00",
  },
];

const SAMPLE_SUPPLIER_GROUPS: ActionPlanSupplierGroup[] = [
  {
    supplierName: "Distribuidora Catena & Cía",
    items: [
      {
        sku: "VIN-001",
        name: "Malbec Reserva Catena 750ml",
        suggestedOrderQty: 54,
        suggestedOrderQtyFormatted: "54",
        urgent: true,
      },
    ],
    totalUnits: 54,
    omittedItemsCount: 0,
  },
  {
    supplierName: "Bodegas del Valle S.A.",
    items: [
      {
        sku: "VIN-003",
        name: "Malbec Orgánico Valle 750ml",
        suggestedOrderQty: 30,
        suggestedOrderQtyFormatted: "30",
        urgent: true,
      },
    ],
    totalUnits: 30,
    omittedItemsCount: 0,
  },
];

describe("Cliente Gemini (src/lib/ai/gemini.ts)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-api-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
    delete process.env.GEMINI_TIMEOUT_MS;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("usa GEMINI_MODEL configurado por entorno y envía Structured Output (JSON Schema)", async () => {
    process.env.GEMINI_MODEL = "gemini-2.5-flash-lite";
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({ greeting: "Hola" }),
    });

    const result = await generateStructuredJson({
      task: "test",
      systemInstruction: "Respondé en JSON.",
      prompt: "Saludá",
      responseJsonSchema: {
        type: "object",
        properties: { greeting: { type: "string" } },
        required: ["greeting"],
      },
      schema: z.object({ greeting: z.string() }),
    });

    expect(result).toEqual({
      data: { greeting: "Hola" },
      model: "gemini-2.5-flash-lite",
    });
    expect(getGeminiModelName()).toBe("gemini-2.5-flash-lite");

    const callArg = generateContentMock.mock.calls[0]?.[0];
    expect(callArg.model).toBe("gemini-2.5-flash-lite");
    expect(callArg.config.responseMimeType).toBe("application/json");
    expect(callArg.config.responseJsonSchema).toBeDefined();
  });

  it("lanza AiServiceError(503, AI_NOT_CONFIGURED) si falta GEMINI_API_KEY", async () => {
    delete process.env.GEMINI_API_KEY;

    await expect(
      generateStructuredJson({
        task: "test",
        systemInstruction: "sys",
        prompt: "p",
        responseJsonSchema: { type: "object" },
        schema: z.object({}),
      }),
    ).rejects.toMatchObject({
      name: "AiServiceError",
      code: "AI_NOT_CONFIGURED",
      httpStatus: 503,
    });
  });

  it("lanza AiServiceError(503, AI_INVALID_RESPONSE) ante JSON malformado o esquema inválido", async () => {
    generateContentMock.mockResolvedValueOnce({ text: "{ roto sin cerrar" });

    await expect(
      generateStructuredJson({
        task: "test",
        systemInstruction: "sys",
        prompt: "p",
        responseJsonSchema: { type: "object" },
        schema: z.object({ ok: z.boolean() }),
      }),
    ).rejects.toMatchObject({
      code: "AI_INVALID_RESPONSE",
      httpStatus: 503,
    });

    generateContentMock.mockResolvedValueOnce({ text: JSON.stringify({ ok: "no-es-boolean" }) });

    await expect(
      generateStructuredJson({
        task: "test",
        systemInstruction: "sys",
        prompt: "p",
        responseJsonSchema: { type: "object" },
        schema: z.object({ ok: z.boolean() }),
      }),
    ).rejects.toBeInstanceOf(AiServiceError);
  });

  it("clasifica errores 429 (cuota) y timeouts correctamente", async () => {
    const rateLimitError = Object.assign(
      new Error("RESOURCE_EXHAUSTED: retryDelay: 18s"),
      { status: 429 },
    );
    generateContentMock.mockRejectedValueOnce(rateLimitError);

    await expect(
      generateStructuredJson({
        task: "test",
        systemInstruction: "sys",
        prompt: "p",
        responseJsonSchema: { type: "object" },
        schema: z.object({}),
      }),
    ).rejects.toMatchObject({
      code: "AI_RATE_LIMITED",
      httpStatus: 429,
      retryAfterSeconds: 18,
    });

    generateContentMock.mockImplementationOnce(
      () => new Promise(() => {
        // Simula request colgado para probar timeout duro
      }),
    );

    await expect(
      generateStructuredJson({
        task: "test",
        systemInstruction: "sys",
        prompt: "p",
        responseJsonSchema: { type: "object" },
        schema: z.object({}),
        timeoutMs: 30,
      }),
    ).rejects.toMatchObject({
      code: "AI_TIMEOUT",
      httpStatus: 503,
    });
  });
});

describe("suggestColumnMapping (src/lib/ai/column-mapping.ts)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-api-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("envía solo las primeras 5 filas a Gemini y devuelve el mapeo validado", async () => {
    const headers = [
      "CodInt",
      "DetalleComercial",
      "ProvHabitual",
      "DispHoy",
      "Salidas7d",
      "PCompra",
      "PVenta",
    ];
    const twentyRows = Array.from({ length: 20 }, (_, i) => [
      `SKU-${i + 1}`,
      `Producto ${i + 1}`,
      "Proveedor A",
      String(10 + i),
      String(5 + i),
      "$ 1.200,00",
      "$ 2.000,00",
    ]);

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        sku: "CodInt",
        name: "DetalleComercial",
        supplier: "ProvHabitual",
        stock_qty: "DispHoy",
        sold_qty: "Salidas7d",
        unit_cost: "PCompra",
        sale_price: "PVenta",
        confidence: 0.96,
        notes: "Columnas identificadas por contenido de ejemplo.",
      }),
    });

    const result = await suggestColumnMapping(headers, twentyRows);

    expect(result.source).toBe("ai");
    expect(result.aiError).toBeNull();
    expect(result.missingRequired).toEqual([]);
    expect(result.confidence).toBe(0.96);
    expect(result.mapping).toEqual({
      sku: "CodInt",
      name: "DetalleComercial",
      supplier: "ProvHabitual",
      stock_qty: "DispHoy",
      sold_qty: "Salidas7d",
      unit_cost: "PCompra",
      sale_price: "PVenta",
    });

    // Verifica que solo viajaron las primeras 5 filas al prompt (SKU-5 sí, SKU-6 no)
    const sentPrompt = String(generateContentMock.mock.calls[0]?.[0]?.contents ?? "");
    expect(sentPrompt).toContain("SKU-5");
    expect(sentPrompt).not.toContain("SKU-6");
  });

  it("descarta encabezados inventados/duplicados por la IA y completa obligatorios con heurística", async () => {
    const headers = ["Código", "Producto", "Stock Actual", "Vendidos", "Costo"];
    const rows = [["A-1", "Yerba 500g", "10", "5", "$ 3.500,00"]];

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        sku: "ColumnaInexistente",
        name: "Producto",
        supplier: null,
        stock_qty: "Stock Actual",
        sold_qty: "Stock Actual", // duplicado inválido
        unit_cost: "Costo",
        sale_price: null,
        confidence: 0.7,
        notes: "",
      }),
    });

    const result = await suggestColumnMapping(headers, rows);

    expect(result.source).toBe("ai");
    expect(result.mapping.sku).toBeNull();
    expect(result.mapping.name).toBe("Producto");
    expect(result.mapping.stock_qty).toBe("Stock Actual");
    // Al ser duplicado, se reemplazó el obligatorio faltante con la heurística ("Vendidos")
    expect(result.mapping.sold_qty).toBe("Vendidos");
    expect(result.missingRequired).toEqual([]);
  });

  it("cae al fallback heurístico en español ante error de API (503/429), timeout o JSON malformado", async () => {
    const headers = [
      "SKU",
      "Producto",
      "Proveedor",
      "Stock Actual",
      "Vendidos (7d)",
      "Costo Unitario",
      "Precio Venta",
    ];
    const rows = [["VIN-001", "Malbec", "Catena", "6", "28", "$ 12.500,50", "$ 19.900,00"]];

    // Caso 1: JSON malformado
    generateContentMock.mockResolvedValueOnce({ text: "no soy json" });
    const malformedRes = await suggestColumnMapping(headers, rows);

    expect(malformedRes.source).toBe("heuristic");
    expect(malformedRes.aiError?.code).toBe("AI_INVALID_RESPONSE");
    expect(malformedRes.aiError?.httpStatus).toBe(503);
    expect(malformedRes.mapping).toEqual({
      sku: "SKU",
      name: "Producto",
      supplier: "Proveedor",
      stock_qty: "Stock Actual",
      sold_qty: "Vendidos (7d)",
      unit_cost: "Costo Unitario",
      sale_price: "Precio Venta",
    });

    // Caso 2: Rate limit 429
    generateContentMock.mockRejectedValueOnce(
      Object.assign(new Error("Quota exceeded"), { status: 429 }),
    );
    const rateLimitedRes = await suggestColumnMapping(headers, rows);

    expect(rateLimitedRes.source).toBe("heuristic");
    expect(rateLimitedRes.aiError?.code).toBe("AI_RATE_LIMITED");
    expect(rateLimitedRes.aiError?.httpStatus).toBe(429);
    expect(rateLimitedRes.missingRequired).toEqual([]);
  });
});

describe("generateActionPlan (src/lib/ai/action-plan.ts)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-api-key";
    process.env.GEMINI_MODEL = "gemini-2.5-flash";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("devuelve resumen de 4 a 5 líneas y mensajes de WhatsApp validados con Zod", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        executiveSummaryLines: [
          "Esta semana revisamos 25 productos de Almacén del Sur con los datos de los últimos 7 días.",
          "Tenés 7 productos urgentes que se quedan sin stock antes de los 5 días de entrega, con foco en Malbec Reserva Catena y Malbec Orgánico Valle.",
          "Además detectamos 4 productos sin ventas con $ 581.609,00 de plata parada que conviene sacar con promo.",
          "Ya quedaron armados los pedidos para 2 proveedores por 230 unidades en total ($ 1.950.000,00 estimados).",
        ],
        supplierMessages: [
          {
            supplierName: "Distribuidora Catena & Cía",
            whatsappMessage:
              "Hola Distribuidora Catena & Cía, ¿cómo andan? Te paso el pedido de esta semana: Malbec Reserva Catena 750ml x 54 unidades (urgente). ¿Me confirmás disponibilidad?",
          },
          {
            supplierName: "Bodegas del Valle S.A.",
            whatsappMessage:
              "Hola Bodegas del Valle S.A., ¿cómo andan? Necesitamos reponer Malbec Orgánico Valle 750ml x 30 unidades (estamos sin stock). ¡Gracias!",
          },
        ],
      }),
    });

    const result = await generateActionPlan(
      SAMPLE_SUMMARY_STATS,
      SAMPLE_TOP_CRITICAL,
      SAMPLE_TOP_DEAD_STOCK,
      SAMPLE_SUPPLIER_GROUPS,
    );

    expect(result.source).toBe("ai");
    expect(result.aiError).toBeNull();
    expect(result.model).toBe("gemini-2.5-flash");
    const lines = result.executiveSummary.split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines.length).toBeLessThanOrEqual(5);
    expect(result.supplierMessages).toHaveLength(2);
    expect(result.supplierMessages[0]?.whatsappMessage).toContain("54");
    expect(result.supplierMessages[1]?.whatsappMessage).toContain("30");
  });

  it("completa con fallback determinístico si la IA omite algún proveedor", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        executiveSummaryLines: [
          "Revisamos 25 productos de Almacén del Sur esta semana.",
          "Tenés 7 productos críticos para pedir hoy mismo.",
          "Hay $ 581.609,00 de mercadería parada en 4 productos sin ventas.",
          "Te dejamos los mensajes listos para mandar por WhatsApp.",
        ],
        supplierMessages: [
          {
            supplierName: "Distribuidora Catena & Cía",
            whatsappMessage:
              "Hola Catena, ¿cómo andan? Te pido 54 unidades de Malbec Reserva Catena 750ml. ¡Gracias!",
          },
          // Omitió intencionalmente a "Bodegas del Valle S.A."
        ],
      }),
    });

    const result = await generateActionPlan(
      SAMPLE_SUMMARY_STATS,
      SAMPLE_TOP_CRITICAL,
      SAMPLE_TOP_DEAD_STOCK,
      SAMPLE_SUPPLIER_GROUPS,
    );

    expect(result.source).toBe("partial");
    expect(result.aiError).toBeNull();
    expect(result.supplierMessages).toHaveLength(2);
    expect(result.supplierMessages[0]?.source).toBe("ai");
    expect(result.supplierMessages[1]?.source).toBe("fallback");
    expect(result.supplierMessages[1]?.supplierName).toBe("Bodegas del Valle S.A.");
    expect(result.supplierMessages[1]?.whatsappMessage).toContain("30");
  });

  it("devuelve fallback determinístico completo cuando Gemini responde malformado o falla con 429/503", async () => {
    // Caso 1: JSON válido pero incumple Zod (solo 2 líneas en vez de 4-5)
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        executiveSummaryLines: ["Muy corto.", "Solo dos líneas."],
        supplierMessages: [],
      }),
    });

    const invalidSchemaRes = await generateActionPlan(
      SAMPLE_SUMMARY_STATS,
      SAMPLE_TOP_CRITICAL,
      SAMPLE_TOP_DEAD_STOCK,
      SAMPLE_SUPPLIER_GROUPS,
    );

    expect(invalidSchemaRes.source).toBe("fallback");
    expect(invalidSchemaRes.aiError?.code).toBe("AI_INVALID_RESPONSE");
    expect(invalidSchemaRes.aiError?.httpStatus).toBe(503);
    expect(invalidSchemaRes.executiveSummary.split("\n")).toHaveLength(5);
    expect(invalidSchemaRes.executiveSummary).toContain("$ 581.609,00");
    expect(invalidSchemaRes.supplierMessages).toHaveLength(2);
    expect(invalidSchemaRes.supplierMessages[0]?.whatsappMessage).toContain("54");
    expect(invalidSchemaRes.supplierMessages[1]?.whatsappMessage).toContain("30");

    // Caso 2: Error 429 de la API de Gemini
    generateContentMock.mockRejectedValueOnce(
      Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 }),
    );

    const rateLimitRes = await generateActionPlan(
      SAMPLE_SUMMARY_STATS,
      SAMPLE_TOP_CRITICAL,
      SAMPLE_TOP_DEAD_STOCK,
      SAMPLE_SUPPLIER_GROUPS,
    );

    expect(rateLimitRes.source).toBe("fallback");
    expect(rateLimitRes.aiError?.httpStatus).toBe(429);
    expect(rateLimitRes.aiError?.code).toBe("AI_RATE_LIMITED");
    expect(rateLimitRes.supplierMessages).toHaveLength(2);
  });
});
