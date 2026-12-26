"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { BusinessSettingsInputSchema } from "@/schemas/business";

export interface OnboardingState {
  error: string | null;
  fieldErrors: Partial<Record<"name" | "rubro" | "lead_time_days" | "target_coverage_days", string>>;
}

export async function createBusinessAction(
  _previous: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  if (!isSupabaseConfigured()) {
    return { error: "La aplicación todavía no está conectada a Supabase.", fieldErrors: {} };
  }

  const parsed = BusinessSettingsInputSchema.safeParse({
    name: formData.get("name"),
    rubro: formData.get("rubro"),
    lead_time_days: formData.get("lead_time_days"),
    target_coverage_days: formData.get("target_coverage_days"),
  });

  if (!parsed.success) {
    const fieldErrors: OnboardingState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (
        (key === "name" || key === "rubro" || key === "lead_time_days" || key === "target_coverage_days") &&
        !fieldErrors[key]
      ) {
        fieldErrors[key] = issue.message;
      }
    }
    return { error: "Revisá los datos marcados e intentá de nuevo.", fieldErrors };
  }

  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    redirect("/login");
  }

  const { error } = await supabase.from("businesses").insert({
    owner_user_id: userData.user.id,
    ...parsed.data,
  });

  // 23505: el usuario ya tiene un comercio (índice único por dueño).
  if (error && error.code !== "23505") {
    return {
      error: "No pudimos guardar la configuración de tu comercio. Volvé a intentar en unos minutos.",
      fieldErrors: {},
    };
  }

  redirect("/dashboard");
}
