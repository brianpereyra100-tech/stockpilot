import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/onboarding/OnboardingForm";
import { Logo } from "@/components/ui/primitives";
import { getAuthState } from "@/lib/auth/context";

export const metadata = { title: "Configurá tu comercio — StockPilot" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const auth = await getAuthState();

  if (auth.state === "unconfigured") redirect("/login?error=config");
  if (auth.state === "anonymous") redirect("/login");
  if (auth.state === "ready") redirect("/dashboard");

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-4 py-10">
      <Logo className="mb-6 text-xl text-slate-900" />
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Configuración inicial</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Contanos sobre tu comercio</h1>
        <p className="mt-2 text-sm text-slate-600">
          Con estos datos calculamos qué productos están por quedarse sin stock. Podés ajustarlos más adelante.
        </p>
        <div className="mt-6">
          <OnboardingForm />
        </div>
      </div>
    </main>
  );
}
