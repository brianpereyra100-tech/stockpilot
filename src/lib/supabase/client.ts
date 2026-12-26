import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicEnv } from "./env";

/**
 * Crea un cliente de Supabase para componentes del navegador.
 * Todas las consultas quedan sujetas a las políticas RLS multi-tenant.
 */
export function createSupabaseBrowserClient() {
  const env = getSupabasePublicEnv();

  if (!env) {
    throw new Error(
      "Faltan configurar NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY en las variables de entorno.",
    );
  }

  return createBrowserClient(env.url, env.anonKey);
}
