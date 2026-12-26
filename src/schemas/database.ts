import { z } from "zod";
import {
  AbcClassSchema,
  ColumnMappingSchema,
  PlanStatusSchema,
  ProductStatusSchema,
  SupplierOrderItemSchema,
  SupplierOrderStatusSchema,
} from "./stock";

export const BusinessRowSchema = z.object({
  id: z.string().uuid(),
  owner_user_id: z.string().uuid(),
  name: z.string().min(1),
  rubro: z.string().nullable(),
  lead_time_days: z.number().int().min(0),
  target_coverage_days: z.number().int().positive(),
  dead_stock_days: z.number().int().positive(),
  column_mapping: ColumnMappingSchema.nullable(),
  plan_status: PlanStatusSchema,
  active_until: z.string().datetime({ offset: true }).nullable(),
  created_at: z.string().datetime({ offset: true }),
});
export type BusinessRow = z.infer<typeof BusinessRowSchema>;

export const UploadRowSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  filename: z.string().min(1),
  period_days: z.number().int().positive(),
  total_skus: z.number().int().min(0),
  critical_count: z.number().int().min(0),
  dead_stock_value: z.number().min(0),
  ai_executive_summary: z.string().nullable(),
  created_at: z.string().datetime({ offset: true }),
});
export type UploadRow = z.infer<typeof UploadRowSchema>;

export const ProductSnapshotRowSchema = z.object({
  id: z.string().uuid(),
  upload_id: z.string().uuid(),
  business_id: z.string().uuid(),
  sku: z.string().min(1),
  name: z.string().min(1),
  supplier: z.string().nullable(),
  stock_qty: z.number().min(0),
  sold_qty: z.number().min(0),
  unit_cost: z.number().min(0),
  sale_price: z.number().min(0),
  daily_velocity: z.number().min(0),
  days_left: z.number().min(0).nullable(),
  suggested_order_qty: z.number().int().min(0),
  dead_stock_value: z.number().min(0),
  status: ProductStatusSchema,
  abc_class: AbcClassSchema,
});
export type ProductSnapshotRow = z.infer<typeof ProductSnapshotRowSchema>;

export const SupplierOrderRowSchema = z.object({
  id: z.string().uuid(),
  upload_id: z.string().uuid(),
  business_id: z.string().uuid(),
  supplier_name: z.string().min(1),
  items_json: z.array(SupplierOrderItemSchema),
  whatsapp_message: z.string().nullable(),
  status: SupplierOrderStatusSchema,
  created_at: z.string().datetime({ offset: true }),
});
export type SupplierOrderRow = z.infer<typeof SupplierOrderRowSchema>;
