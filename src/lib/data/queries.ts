import type { SupabaseClient } from "@supabase/supabase-js";
import type { SupplierOrderItem } from "@/schemas";
import type {
  SnapshotView,
  SupplierOrderView,
  UploadDetail,
  UploadView,
} from "./types";

const UPLOAD_COLUMNS =
  "id, filename, period_days, total_skus, critical_count, dead_stock_value, ai_executive_summary, created_at";

const SNAPSHOT_COLUMNS =
  "id, sku, name, supplier, stock_qty, sold_qty, unit_cost, sale_price, daily_velocity, days_left, suggested_order_qty, dead_stock_value, status, abc_class";

const PAGE_SIZE = 1000;
const MAX_HISTORY = 24;

function toNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toUploadView(row: Record<string, unknown>): UploadView {
  return {
    id: String(row.id),
    filename: String(row.filename),
    period_days: toNumber(row.period_days),
    total_skus: toNumber(row.total_skus),
    critical_count: toNumber(row.critical_count),
    dead_stock_value: toNumber(row.dead_stock_value),
    ai_executive_summary: (row.ai_executive_summary as string | null) ?? null,
    created_at: String(row.created_at),
  };
}

/**
 * Historial de cargas del comercio (más reciente primero).
 * RLS garantiza que solo se ven las cargas del propio comercio.
 */
export async function listUploads(
  supabase: SupabaseClient,
  businessId: string,
): Promise<UploadView[]> {
  const { data, error } = await supabase
    .from("uploads")
    .select(UPLOAD_COLUMNS)
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(MAX_HISTORY);

  if (error) {
    throw new Error("No pudimos cargar el historial de cargas.");
  }
  return (data ?? []).map((row) => toUploadView(row as Record<string, unknown>));
}

/**
 * Trae todos los productos de una carga paginando de a 1.000 filas
 * (PostgREST limita la cantidad de filas por respuesta).
 */
async function fetchAllSnapshots(
  supabase: SupabaseClient,
  businessId: string,
  uploadId: string,
): Promise<SnapshotView[]> {
  const all: SnapshotView[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("product_snapshots")
      .select(SNAPSHOT_COLUMNS)
      .eq("business_id", businessId)
      .eq("upload_id", uploadId)
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw new Error("No pudimos cargar los productos de esta carga.");
    }

    const rows = data ?? [];
    for (const row of rows as Record<string, unknown>[]) {
      all.push({
        id: String(row.id),
        sku: String(row.sku),
        name: String(row.name),
        supplier: (row.supplier as string | null) ?? null,
        stock_qty: toNumber(row.stock_qty),
        sold_qty: toNumber(row.sold_qty),
        unit_cost: toNumber(row.unit_cost),
        sale_price: toNumber(row.sale_price),
        daily_velocity: toNumber(row.daily_velocity),
        days_left: row.days_left === null || row.days_left === undefined ? null : toNumber(row.days_left),
        suggested_order_qty: toNumber(row.suggested_order_qty),
        dead_stock_value: toNumber(row.dead_stock_value),
        status: row.status as SnapshotView["status"],
        abc_class: row.abc_class as SnapshotView["abc_class"],
      });
    }

    if (rows.length < PAGE_SIZE) {
      break;
    }
  }

  return all;
}

async function fetchOrders(
  supabase: SupabaseClient,
  businessId: string,
  uploadId: string,
): Promise<SupplierOrderView[]> {
  const { data, error } = await supabase
    .from("supplier_orders")
    .select("id, supplier_name, items_json, whatsapp_message, status, created_at")
    .eq("business_id", businessId)
    .eq("upload_id", uploadId)
    .order("supplier_name", { ascending: true });

  if (error) {
    throw new Error("No pudimos cargar los pedidos a proveedores.");
  }

  return (data ?? []).map((row) => {
    const record = row as Record<string, unknown>;
    return {
      id: String(record.id),
      supplier_name: String(record.supplier_name),
      items: Array.isArray(record.items_json) ? (record.items_json as SupplierOrderItem[]) : [],
      whatsapp_message: (record.whatsapp_message as string | null) ?? null,
      status: record.status === "sent" ? "sent" : "draft",
      created_at: String(record.created_at),
    } satisfies SupplierOrderView;
  });
}

/**
 * Detalle completo de una carga: resumen, productos y pedidos por proveedor.
 */
export async function getUploadDetail(
  supabase: SupabaseClient,
  businessId: string,
  upload: UploadView,
): Promise<UploadDetail> {
  const [snapshots, orders] = await Promise.all([
    fetchAllSnapshots(supabase, businessId, upload.id),
    fetchOrders(supabase, businessId, upload.id),
  ]);
  return { upload, snapshots, orders };
}
