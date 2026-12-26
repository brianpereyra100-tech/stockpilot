import Link from "next/link";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { Alert } from "@/components/ui/primitives";
import { primaryButtonClass, secondaryButtonClass } from "@/components/ui/styles";
import { requireBusinessContext } from "@/lib/auth/context";
import { getUploadDetail, listUploads } from "@/lib/data/queries";

export const metadata = { title: "Tablero — StockPilot" };
export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ upload?: string; nueva?: string; ia?: string }>;
}) {
  const { supabase, business } = await requireBusinessContext();
  const params = await searchParams;
  const paused = business.plan_status === "paused";

  const uploads = await listUploads(supabase, business.id);

  if (uploads.length === 0) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">Todavía no subiste ninguna planilla</h1>
        <p className="mt-2 text-sm text-slate-600">
          Subí el Excel o CSV de tu sistema de caja y en un minuto vas a ver qué productos reponer y cuánta
          plata tenés parada.
        </p>
        {paused ? (
          <div className="mt-5 text-left">
            <Alert tone="warning" title="Carga de planillas bloqueada">
              Tu plan tiene una renovación pendiente. Cuando se regularice, vas a poder subir tu primera planilla.
            </Alert>
          </div>
        ) : (
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/upload" className={primaryButtonClass}>
              Subir mi primera planilla
            </Link>
            <Link href="/upload" className={secondaryButtonClass}>
              Probar con planilla de ejemplo
            </Link>
          </div>
        )}
      </div>
    );
  }

  const selectedIndex = Math.max(
    0,
    uploads.findIndex((u) => u.id === params.upload),
  );
  const selected = uploads[selectedIndex] ?? uploads[0]!;
  const previousUpload = uploads[selectedIndex + 1] ?? null;
  const detail = await getUploadDetail(supabase, business.id, selected);

  return (
    <DashboardView
      key={selected.id}
      detail={detail}
      history={uploads}
      previousUpload={previousUpload}
      paused={paused}
      justUploaded={params.nueva === "1" && params.upload === selected.id}
      aiDegraded={params.ia === "degradada"}
    />
  );
}
