import type {
  AbcClass,
  ColumnMapping,
  PlanStatus,
  ProductStatus,
  SupplierOrderItem,
  SupplierOrderStatus,
} from "@/schemas";

export interface BusinessContext {
  id: string;
  name: string;
  rubro: string | null;
  lead_time_days: number;
  target_coverage_days: number;
  dead_stock_days: number;
  column_mapping: ColumnMapping | null;
  plan_status: PlanStatus;
  active_until: string | null;
}

export interface UploadView {
  id: string;
  filename: string;
  period_days: number;
  total_skus: number;
  critical_count: number;
  dead_stock_value: number;
  ai_executive_summary: string | null;
  created_at: string;
}

export interface SnapshotView {
  id: string;
  sku: string;
  name: string;
  supplier: string | null;
  stock_qty: number;
  sold_qty: number;
  unit_cost: number;
  sale_price: number;
  daily_velocity: number;
  days_left: number | null;
  suggested_order_qty: number;
  dead_stock_value: number;
  status: ProductStatus;
  abc_class: AbcClass;
}

export interface SupplierOrderView {
  id: string;
  supplier_name: string;
  items: SupplierOrderItem[];
  whatsapp_message: string | null;
  status: SupplierOrderStatus;
  created_at: string;
}

export interface UploadDetail {
  upload: UploadView;
  snapshots: SnapshotView[];
  orders: SupplierOrderView[];
}
