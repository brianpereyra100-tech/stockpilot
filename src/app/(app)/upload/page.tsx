import Link from "next/link";
import { UploadWizard } from "@/components/upload/UploadWizard";
import { Alert } from "@/components/ui/primitives";
import { primaryButtonClass } from "@/components/ui/styles";
import { requireBusinessContext } from "@/lib/auth/context";
import { listUploads } from "@/lib/data/queries";

export const metadata = { title: "Nueva carga — StockPilot" };
export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const { supabase, business } = await requireBusinessContext();

  if (business.plan_status === "paused") {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-semibold text-slate-900">Nueva carga</h1>
        <Alert tone="warning" title="Carga de planillas bloqueada">
          Tu plan tiene una renovación pendiente, por eso no podés subir planillas nuevas por ahora. Tu
          historial y tus pedidos anteriores siguen disponibles para consultar.
        </Alert>
        <Link href="/dashboard" className={primaryButtonClass}>
          Volver al tablero
        </Link>
      </div>
    );
  }

  const uploads = await listUploads(supabase, business.id);
  const lastPeriodDays = uploads[0]?.period_days ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Nueva carga</h1>
        <p className="mt-1 text-sm text-slate-600">
          En tres pasos: subís la planilla, confirmás las columnas y ves los resultados.
        </p>
      </div>
      <UploadWizard savedMapping={business.column_mapping} lastPeriodDays={lastPeriodDays} />
    </div>
  );
}
