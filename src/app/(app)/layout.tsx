import Link from "next/link";
import { Alert, Logo } from "@/components/ui/primitives";
import { requireBusinessContext } from "@/lib/auth/context";

// Las pantallas autenticadas dependen de la sesión de cada usuario: nunca se prerenderizan.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { business, user } = await requireBusinessContext();
  const paused = business.plan_status === "paused";

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-6">
            <Link href="/dashboard" className="text-slate-900">
              <Logo />
            </Link>
            <nav aria-label="Principal" className="hidden items-center gap-1 text-sm font-medium sm:flex">
              <Link href="/dashboard" className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                Tablero
              </Link>
              <Link href="/upload" className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                Nueva carga
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <p className="max-w-[14rem] truncate text-sm font-semibold text-slate-900">{business.name}</p>
              <p className="max-w-[14rem] truncate text-xs text-slate-500">{user.email}</p>
            </div>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Salir
              </button>
            </form>
          </div>
        </div>
        <nav aria-label="Principal móvil" className="flex border-t border-slate-100 text-sm font-medium sm:hidden">
          <Link href="/dashboard" className="flex-1 px-4 py-2.5 text-center text-slate-700">
            Tablero
          </Link>
          <Link href="/upload" className="flex-1 px-4 py-2.5 text-center text-slate-700">
            Nueva carga
          </Link>
        </nav>
      </header>

      {paused ? (
        <div className="mx-auto max-w-6xl px-4 pt-4">
          <Alert tone="warning" title="Tu plan tiene una renovación pendiente">
            Mientras tanto no podés subir planillas nuevas, pero seguís pudiendo consultar tu tablero y todo
            tu historial. Cuando regularices el pago, la carga se habilita de nuevo automáticamente.
          </Alert>
        </div>
      ) : null}

      <div className="mx-auto max-w-6xl px-4 py-6">{children}</div>
    </div>
  );
}
