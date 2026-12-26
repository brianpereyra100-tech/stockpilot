import { z } from "zod";

export const RUBRO_SUGERIDOS = [
  "Vinoteca",
  "Dietética",
  "Almacén",
  "Kiosco",
  "Supermercado",
  "Ferretería",
  "Farmacia",
  "Librería",
  "Bazar",
  "Otro",
] as const;

const intFromForm = (label: string, min: number, max: number) =>
  z.coerce
    .number({ error: `${label} debe ser un número.` })
    .int(`${label} debe ser un número entero de días.`)
    .min(min, `${label} debe ser de al menos ${min} ${min === 1 ? "día" : "días"}.`)
    .max(max, `${label} no puede superar los ${max} días.`);

/**
 * Datos de configuración inicial del comercio (onboarding).
 * Los límites coinciden con los CHECK de supabase/schema.sql.
 */
export const BusinessSettingsInputSchema = z.object({
  name: z
    .string({ error: "Ingresá el nombre de tu comercio." })
    .trim()
    .min(2, "El nombre del comercio debe tener al menos 2 caracteres.")
    .max(120, "El nombre del comercio es demasiado largo (máximo 120 caracteres)."),
  rubro: z
    .string({ error: "Indicá el rubro de tu comercio." })
    .trim()
    .min(2, "Indicá el rubro de tu comercio.")
    .max(80, "El rubro es demasiado largo (máximo 80 caracteres)."),
  lead_time_days: intFromForm("La demora de tus proveedores", 0, 60),
  target_coverage_days: intFromForm("Los días de cobertura objetivo", 1, 120),
});
export type BusinessSettingsInput = z.infer<typeof BusinessSettingsInputSchema>;

export const AuthCredentialsSchema = z.object({
  email: z
    .string({ error: "Ingresá tu email." })
    .trim()
    .toLowerCase()
    .pipe(z.email("Ingresá un email válido.")),
  password: z
    .string({ error: "Ingresá tu contraseña." })
    .min(8, "La contraseña debe tener al menos 8 caracteres.")
    .max(72, "La contraseña no puede superar los 72 caracteres."),
});
export type AuthCredentials = z.infer<typeof AuthCredentialsSchema>;
