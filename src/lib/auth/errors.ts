/**
 * Traduce los mensajes de error de Supabase Auth (en inglés) a español
 * rioplatense claro para el usuario final.
 */
export function translateAuthError(message: string | null | undefined): string {
  const text = (message ?? "").toLowerCase();

  if (text.includes("invalid login credentials")) {
    return "El email o la contraseña no son correctos.";
  }
  if (text.includes("email not confirmed")) {
    return "Todavía no confirmaste tu email. Revisá tu bandeja de entrada y hacé clic en el enlace que te enviamos.";
  }
  if (text.includes("user already registered") || text.includes("already been registered")) {
    return "Ya existe una cuenta con ese email. Probá ingresando con tu contraseña.";
  }
  if (text.includes("password should be at least") || text.includes("weak password")) {
    return "La contraseña es muy débil. Usá al menos 8 caracteres.";
  }
  if (text.includes("rate limit") || text.includes("too many requests") || text.includes("security purposes")) {
    return "Hiciste demasiados intentos seguidos. Esperá un minuto y volvé a probar.";
  }
  if (text.includes("unable to validate email") || text.includes("invalid email")) {
    return "El email ingresado no es válido.";
  }
  if (text.includes("signups not allowed") || text.includes("signup is disabled")) {
    return "El registro de cuentas nuevas está deshabilitado por el momento.";
  }
  if (text.includes("failed to fetch") || text.includes("network")) {
    return "No pudimos conectarnos. Revisá tu conexión a internet y volvé a intentar.";
  }
  return "No pudimos completar la operación. Volvé a intentar en unos minutos.";
}
