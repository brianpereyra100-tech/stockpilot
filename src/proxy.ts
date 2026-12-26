import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Todo excepto assets estáticos de Next y archivos públicos (demo, íconos, imágenes).
    "/((?!_next/static|_next/image|favicon.ico|demo-stock.csv|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
