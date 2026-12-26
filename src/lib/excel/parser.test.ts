import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  SpreadsheetParseError,
  detectCsvDelimiter,
  parseArgentineNumber,
  parseCsvToMatrix,
  parseSpreadsheet,
  previewSpreadsheet,
} from "@/lib/excel/parser";

describe("parseArgentineNumber", () => {
  it("normaliza montos en formato argentino con símbolo de moneda, miles y coma decimal", () => {
    expect(parseArgentineNumber("$ 14.500,50")).toBe(14500.5);
    expect(parseArgentineNumber("$12.500,50")).toBe(12500.5);
    expect(parseArgentineNumber("ARS 1.250.300,75")).toBe(1250300.75);
    expect(parseArgentineNumber("AR$ 980,25")).toBe(980.25);
    expect(parseArgentineNumber("14500,50")).toBe(14500.5);
    expect(parseArgentineNumber("0,750")).toBe(0.75);
  });

  it("interpreta puntos como separadores de miles argentinos cuando corresponde", () => {
    expect(parseArgentineNumber("1.200")).toBe(1200);
    expect(parseArgentineNumber("$ 12.500")).toBe(12500);
    expect(parseArgentineNumber("1.200.500")).toBe(1200500);
    expect(parseArgentineNumber("250.000")).toBe(250000);
  });

  it("soporta decimales con punto y formato anglosajón sin romperse", () => {
    expect(parseArgentineNumber("0.500")).toBe(0.5);
    expect(parseArgentineNumber("14500.50")).toBe(14500.5);
    expect(parseArgentineNumber("12.5")).toBe(12.5);
    expect(parseArgentineNumber("14,500.50")).toBe(14500.5);
    expect(parseArgentineNumber("1,200,500")).toBe(1200500);
  });

  it("maneja números negativos en distintos formatos contables", () => {
    expect(parseArgentineNumber("-3")).toBe(-3);
    expect(parseArgentineNumber("-$ 1.250,50")).toBe(-1250.5);
    expect(parseArgentineNumber("$ -1.250,50")).toBe(-1250.5);
    expect(parseArgentineNumber("($ 1.250,50)")).toBe(-1250.5);
    expect(parseArgentineNumber("1.200-")).toBe(-1200);
  });

  it("devuelve null ante valores vacíos, guiones o texto no numérico", () => {
    expect(parseArgentineNumber("")).toBeNull();
    expect(parseArgentineNumber("   ")).toBeNull();
    expect(parseArgentineNumber("-")).toBeNull();
    expect(parseArgentineNumber("N/A")).toBeNull();
    expect(parseArgentineNumber("s/d")).toBeNull();
    expect(parseArgentineNumber(null)).toBeNull();
    expect(parseArgentineNumber(undefined)).toBeNull();
    expect(parseArgentineNumber("VIN-001")).toBeNull();
    expect(parseArgentineNumber(Number.NaN)).toBeNull();
    expect(parseArgentineNumber(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("preserva valores numéricos nativos y normaliza -0 a 0", () => {
    expect(parseArgentineNumber(14500.5)).toBe(14500.5);
    expect(parseArgentineNumber(0)).toBe(0);
    expect(Object.is(parseArgentineNumber(-0), 0)).toBe(true);
  });
});

describe("detectCsvDelimiter y parseCsvToMatrix", () => {
  it("detecta coma cuando los precios argentinos están entre comillas", () => {
    const csv = [
      'SKU,Producto,Stock,Vendidos,Costo',
      'A-1,Vino Malbec,10,5,"$ 12.500,50"',
      'A-2,Aceite Oliva,8,4,"$ 9.800,00"',
    ].join("\n");

    expect(detectCsvDelimiter(csv)).toBe(",");
    const matrix = parseCsvToMatrix(csv);
    expect(matrix).toHaveLength(3);
    expect(matrix[1]?.[4]).toBe("$ 12.500,50");
  });

  it("detecta punto y coma (exportación clásica de Excel en Argentina)", () => {
    const csv = [
      "REPORTE DE CAJA",
      "Código;Descripción;Proveedor;Existencia;Ventas;Costo Unitario;Precio",
      "A-1;Yerba Orgánica;Molinos;12;6;$ 3.650,25;$ 5.800,00",
      "A-2;Miel Pura;Molinos;20;4;$ 4.300,00;$ 6.900,00",
    ].join("\r\n");

    expect(detectCsvDelimiter(csv)).toBe(";");
    const result = parseSpreadsheet(csv, { filename: "export-excel.csv" });
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]?.unit_cost).toBe(3650.25);
    expect(result.rows[0]?.sale_price).toBe(5800);
  });
});

describe("parseSpreadsheet — modo sucio (.csv y .xlsx)", () => {
  it("lee un archivo .xlsx real con títulos previos, filas vacías, encabezados repetidos y filas TOTAL/SUBTOTAL", () => {
    const aoa: unknown[][] = [
      ["FERRETERÍA Y BAZAR DEL CENTRO S.A."],
      ["Listado semanal de mercadería - Sucursal Palermo"],
      [""],
      [
        "Código Art.",
        "Descripción",
        "Proveedor",
        "Existencias",
        "Cant. Vendida",
        "Costo Unit.",
        "Precio Venta",
      ],
      ["FER-01", "Taladro Percutor 650W", "Herramientas Sur", 3, 6, "$ 45.200,50", 72000],
      ["FER-02", "Cereal Total Integral 500g", "Distribuidora Norte", "1.200", 120, "1.500", "$ 2.450,00"],
      ["", "", "", "", "", "", ""],
      // Encabezado repetido típico de impresiones paginadas
      [
        "Código Art.",
        "Descripción",
        "Proveedor",
        "Existencias",
        "Cant. Vendida",
        "Costo Unit.",
        "Precio Venta",
      ],
      ["SUBTOTAL", "Rubro Herramientas", "", 1203, 126, "$ 46.700,50", "$ 74.450,00"],
      ["FER-03", "Juego de Llaves Tubo", "Herramientas Sur", 15, 0, "$ 18.900,00", "$ 29.500,00"],
      ["", "TOTAL GENERAL", "", 1218, 126, "$ 65.600,50", "$ 103.950,00"],
    ];

    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(workbook, sheet, "StockSemanal");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const parsed = parseSpreadsheet(buffer, { filename: "exportacion-caja.xlsx" });

    expect(parsed.format).toBe("xlsx");
    expect(parsed.sheetName).toBe("StockSemanal");
    expect(parsed.headerRowIndex).toBe(3);
    expect(parsed.headerRowNumber).toBe(4);
    expect(parsed.rows).toHaveLength(3);

    // Verifica que "Cereal Total Integral 500g" NO fue descartado por contener "Total"
    expect(parsed.rows[1]?.name).toBe("Cereal Total Integral 500g");
    expect(parsed.rows[1]?.stock_qty).toBe(1200);
    expect(parsed.rows[1]?.unit_cost).toBe(1500);
    expect(parsed.rows[1]?.sale_price).toBe(2450);

    // Verifica que encabezados repetidos, SUBTOTAL y TOTAL GENERAL fueron filtrados
    expect(parsed.skippedRows.length).toBeGreaterThanOrEqual(3);
  });

  it("maneja negativos, celdas vacías, SKU faltante y proveedor vacío sin romper", () => {
    const csv = [
      "Código de Producto,Producto,Proveedor,Stock Actual,Cantidad Vendida (7d),Costo,Precio",
      'SKU-1,Vino Tinto,, -4, 10, ,"$ 9.500,00"',
      ',Queso Reggianito 200g,Lácteos Pampeanos, 5, -2,"$ 4.200,00", -',
    ].join("\n");

    const parsed = parseSpreadsheet(csv, { filename: "sucio.csv" });
    expect(parsed.rows).toHaveLength(2);

    expect(parsed.rows[0]).toMatchObject({
      sku: "SKU-1",
      supplier: "Sin proveedor",
      stock_qty: 0,
      sold_qty: 10,
      unit_cost: 0,
      sale_price: 9500,
    });

    expect(parsed.rows[1]).toMatchObject({
      sku: "AUTO-3",
      name: "Queso Reggianito 200g",
      stock_qty: 5,
      sold_qty: 0,
      unit_cost: 4200,
      sale_price: 0,
    });

    expect(parsed.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it("respeta un columnMapping personalizado guardado en businesses.column_mapping", () => {
    const csv = [
      "Listado Interno",
      "CodInt,DetalleComercial,ProvHabitual,DispHoy,Salidas7d,PCompra,PVenta",
      "X-10,Aceite de Coco 500ml,Naturales SA,7,14,\"$ 8.500,00\",\"$ 13.900,00\"",
    ].join("\n");

    const parsed = parseSpreadsheet(csv, {
      filename: "custom.csv",
      columnMapping: {
        sku: "CodInt",
        name: "DetalleComercial",
        supplier: "ProvHabitual",
        stock_qty: "DispHoy",
        sold_qty: "Salidas7d",
        unit_cost: "PCompra",
        sale_price: "PVenta",
      },
    });

    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({
      sku: "X-10",
      name: "Aceite de Coco 500ml",
      supplier: "Naturales SA",
      stock_qty: 7,
      sold_qty: 14,
      unit_cost: 8500,
      sale_price: 13900,
    });
  });

  it("arroja errores claros en español rioplatense cuando el archivo está vacío o sin columnas válidas", () => {
    expect(() => parseSpreadsheet("")).toThrowError(SpreadsheetParseError);
    expect(() => parseSpreadsheet(Buffer.alloc(0))).toThrowError(/vacío/i);
    expect(() =>
      parseSpreadsheet("ColA,ColB,ColC\nfoo,bar,baz"),
    ).toThrowError(/encabezados/i);
    expect(() =>
      parseSpreadsheet("Producto,Stock Actual\nMalbec,10"),
    ).toThrowError(/Faltan columnas obligatorias/i);
  });

  it("parsea correctamente el archivo real public/demo-stock.csv", () => {
    const demoPath = path.resolve(process.cwd(), "public/demo-stock.csv");
    const buffer = fs.readFileSync(demoPath);

    const parsed = parseSpreadsheet(buffer, { filename: "demo-stock.csv" });

    expect(parsed.format).toBe("csv");
    expect(parsed.headerRowNumber).toBe(3);
    expect(parsed.rows).toHaveLength(25);
    expect(parsed.skippedRows).toHaveLength(1);
    expect(parsed.skippedRows[0]?.rawPreview).toContain("TOTAL GENERAL");

    const malbec = parsed.rows.find((row) => row.sku === "VIN-001");
    expect(malbec).toMatchObject({
      name: "Malbec Reserva Catena 750ml",
      supplier: "Distribuidora Catena & Cía",
      stock_qty: 6,
      sold_qty: 28,
      unit_cost: 12500.5,
      sale_price: 19900,
    });

    const chia = parsed.rows.find((row) => row.sku === "DIE-011");
    expect(chia).toMatchObject({
      unit_cost: 1200,
      sale_price: 2400,
    });
  });

  it("previewSpreadsheet soporta encabezados desconocidos por estructura y desambigua columnas duplicadas", () => {
    const csv = [
      "SISTEMA PROPIETARIO CAJA",
      "ClaveX,Etiqueta,Cantidad,Cantidad,ValorNeto",
      'K1,Café Molido 500g,12,8,"$ 7.500,00"',
      'K2,Azúcar Mascabo 1kg,20,10,"$ 3.200,00"',
      "TOTAL,,32,18,",
    ].join("\n");

    const preview = previewSpreadsheet(csv, { filename: "caja.csv", sampleSize: 5 });

    expect(preview.headerRowNumber).toBe(2);
    expect(preview.headers).toEqual([
      "ClaveX",
      "Etiqueta",
      "Cantidad",
      "Cantidad (2)",
      "ValorNeto",
    ]);
    expect(preview.sampleRows).toHaveLength(2);
    expect(preview.totalDataRows).toBe(2);
  });

  it("rechaza con error claro si el mapeo confirmado referencia columnas inexistentes en el archivo", () => {
    const csv = "SKU,Producto,Stock Actual,Vendidos\nA-1,Malbec,10,5";

    expect(() =>
      parseSpreadsheet(csv, {
        columnMapping: {
          sku: "SKU",
          name: "Producto",
          supplier: null,
          stock_qty: "ColumnaQueNoExiste",
          sold_qty: "Vendidos",
          unit_cost: null,
          sale_price: null,
        },
      }),
    ).toThrowError(/mapeo confirmado/i);
  });
});
