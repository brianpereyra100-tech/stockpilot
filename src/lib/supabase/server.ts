import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicEnv } from "./env";

/**
 * Crea un cliente de Supabase para Server Components, Route Handlers y Server Actions.
 * Propaga la sesión del usuario autenticado para que RLS aísle los datos por business_id.
 */
export async function createSupabaseServerClient() {
  const env = getSupabasePublicEnv();

  if (!env) {
    throw new Error(
      "Faltan configurar NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY en las variables de entorno.",
    );
  }

  const cookieStore = await cookies();

  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // En Server Components de solo lectura Next.js impide escribir cookies;
          // el proxy (src/proxy.ts) se encarga de refrescar la sesión.
        }
      },
    },
  });
}
