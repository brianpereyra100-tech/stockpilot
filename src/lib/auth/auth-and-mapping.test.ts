import { describe, expect, it } from "vitest";
import { translateAuthError } from "@/lib/auth/errors";
import { mappingMatchesColumns, validateMappingDraft, type MappingDraft } from "@/lib/uploads/mapping";
import { AuthCredentialsSchema, BusinessSettingsInputSchema } from "@/schemas/business";
import type { ColumnMapping } from "@/schemas/stock";

describe("translateAuthError", () => {
  it("traduce los errores habituales de Supabase Auth a español rioplatense", () => {
    expect(translateAuthError("Invalid login credentials")).toBe("El email o la contraseña no son correctos.");
    expect(translateAuthError("Email not confirmed")).toMatch(/confirmaste tu email/);
    expect(translateAuthError("User already registered")).toMatch(/Ya existe una cuenta/);
    expect(translateAuthError("Password should be at least 6 characters")).toMatch(/muy débil/);
    expect(translateAuthError("email rate limit exceeded")).toMatch(/demasiados intentos/);
    expect(translateAuthError("TypeError: Failed to fetch")).toMatch(/conexión/);
  });

  it("devuelve un mensaje genérico en español ante errores desconocidos o vacíos", () => {
    expect(translateAuthError("something exploded")).toMatch(/No pudimos completar/);
    expect(translateAuthError(null)).toMatch(/No pudimos completar/);
  });
});

describe("BusinessSettingsInputSchema (onboarding)", () => {
  it("acepta valores válidos y convierte los números que llegan como texto del formulario", () => {
    const parsed = BusinessSettingsInputSchema.parse({
      name: "  Almacén del Sur ",
      rubro: "Vinoteca",
      lead_time_days: "5",
      target_coverage_days: "15",
    });
    expect(parsed).toEqual({
      name: "Almacén del Sur",
      rubro: "Vinoteca",
      lead_time_days: 5,
      target_coverage_days: 15,
    });
  });

  it("rechaza datos fuera de rango con mensajes en español", () => {
    const result = BusinessSettingsInputSchema.safeParse({
      name: "A",
      rubro: "",
      lead_time_days: "61",
      target_coverage_days: "0",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((i) => i.message).join(" | ");
      expect(messages).toMatch(/al menos 2 caracteres/);
      expect(messages).toMatch(/Indicá el rubro/);
      expect(messages).toMatch(/no puede superar los 60 días/);
      expect(messages).toMatch(/al menos 1 día/);
    }
  });

  it("rechaza demoras con decimales o negativas", () => {
    expect(
      BusinessSettingsInputSchema.safeParse({
        name: "Kiosco",
        rubro: "Kiosco",
        lead_time_days: "2.5",
        target_coverage_days: "10",
      }).success,
    ).toBe(false);
    expect(
      BusinessSettingsInputSchema.safeParse({
        name: "Kiosco",
        rubro: "Kiosco",
        lead_time_days: "-1",
        target_coverage_days: "10",
      }).success,
    ).toBe(false);
  });
});

describe("AuthCredentialsSchema", () => {
  it("normaliza el email y exige una contraseña de al menos 8 caracteres", () => {
    expect(AuthCredentialsSchema.parse({ email: "  Dueno@Comercio.com.ar ", password: "12345678" }).email).toBe(
      "dueno@comercio.com.ar",
    );
    const short = AuthCredentialsSchema.safeParse({ email: "a@b.com", password: "1234" });
    expect(short.success).toBe(false);
    const badEmail = AuthCredentialsSchema.safeParse({ email: "no-es-email", password: "12345678" });
    expect(badEmail.success).toBe(false);
  });
});

const SAVED_MAPPING: ColumnMapping = {
  sku: "SKU",
  name: "Producto",
  supplier: "Proveedor",
  stock_qty: "Stock Actual",
  sold_qty: "Vendidos (7d)",
  unit_cost: null,
  sale_price: "Precio Venta",
};

describe("mappingMatchesColumns", () => {
  it("es true cuando todas las columnas guardadas existen (sin importar mayúsculas ni tildes)", () => {
    expect(
      mappingMatchesColumns(SAVED_MAPPING, [
        "sku",
        "PRODUCTO",
        "Proveedor",
        "Stock actual",
        "Vendidos (7d)",
        "Precio venta",
        "Otra columna",
      ]),
    ).toBe(true);
    expect(mappingMatchesColumns({ ...SAVED_MAPPING, name: "Descripción" }, ["Descripcion", "SKU"])).toBe(false);
  });

  it("es false si falta una columna guardada o no hay mapeo guardado", () => {
    expect(mappingMatchesColumns(SAVED_MAPPING, ["SKU", "Producto", "Stock Actual"])).toBe(false);
    expect(mappingMatchesColumns(null, ["SKU"])).toBe(false);
  });
});

describe("validateMappingDraft", () => {
  const complete: MappingDraft = {
    sku: "SKU",
    name: "Producto",
    supplier: null,
    stock_qty: "Stock",
    sold_qty: "Vendidos",
    unit_cost: null,
    sale_price: null,
  };

  it("no reporta problemas con un mapeo completo", () => {
    expect(validateMappingDraft(complete)).toEqual([]);
  });

  it("detecta obligatorios faltantes y columnas repetidas", () => {
    expect(validateMappingDraft({ ...complete, name: null })).toEqual(["name"]);
    expect(validateMappingDraft({ ...complete, sold_qty: "Stock" })).toEqual(["sold_qty"]);
  });
});
