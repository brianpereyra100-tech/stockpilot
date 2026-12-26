import { cache } from "react";
import { redirect } from "next/navigation";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { ColumnMappingSchema, PlanStatusSchema } from "@/schemas";
import type { BusinessContext } from "@/lib/data/types";

const BUSINESS_COLUMNS =
  "id, name, rubro, lead_time_days, target_coverage_days, dead_stock_days, column_mapping, plan_status, active_until";

export type AuthState =
  | { state: "unconfigured" }
  | { state: "anonymous" }
  | { state: "no_business"; supabase: SupabaseClient; user: User }
  | { state: "ready"; supabase: SupabaseClient; user: User; business: BusinessContext };

/**
 * Resuelve (una sola vez por request) el usuario autenticado y su comercio.
 * Todas las consultas posteriores usan el mismo cliente, sujeto a RLS.
 */
export const getAuthState = cache(async (): Promise<AuthState> => {
  if (!isSupabaseConfigured()) {
    return { state: "unconfigured" };
  }

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return { state: "anonymous" };
  }
  const user = userData.user;

  const { data: row, error } = await supabase
    .from("businesses")
    .select(BUSINESS_COLUMNS)
    .eq("owner_user_id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error("No pudimos cargar los datos de tu comercio. Volvé a intentar en unos minutos.");
  }
  if (!row) {
    return { state: "no_business", supabase, user };
  }

  const planStatus = PlanStatusSchema.safeParse(row.plan_status);
  const mapping = ColumnMappingSchema.safeParse(row.column_mapping);

  const business: BusinessContext = {
    id: row.id as string,
    name: row.name as string,
    rubro: (row.rubro as string | null) ?? null,
    lead_time_days: Number(row.lead_time_days),
    target_coverage_days: Number(row.target_coverage_days),
    dead_stock_days: Number(row.dead_stock_days),
    column_mapping: mapping.success ? mapping.data : null,
    // Ante un valor desconocido preferimos bloquear cargas antes que habilitarlas.
    plan_status: planStatus.success ? planStatus.data : "paused",
    active_until: (row.active_until as string | null) ?? null,
  };

  return { state: "ready", supabase, user, business };
});

/**
 * Exige sesión y comercio configurado; si no, redirige al paso que corresponda.
 */
export async function requireBusinessContext(): Promise<
  Extract<AuthState, { state: "ready" }>
> {
  const auth = await getAuthState();

  if (auth.state === "unconfigured") {
    redirect("/login?error=config");
  }
  if (auth.state === "anonymous") {
    redirect("/login");
  }
  if (auth.state === "no_business") {
    redirect("/onboarding");
  }
  return auth;
}
