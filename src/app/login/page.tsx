import { AuthForm } from "@/components/auth/AuthForm";
import { Alert, Logo } from "@/components/ui/primitives";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata = { title: "Ingresar — StockPilot" };

const ERROR_MESSAGES: Record<string, string> = {
  callback: "No pudimos confirmar tu email. El enlace puede haber vencido; probá ingresar o crear la cuenta de nuevo.",
  config: "La aplicación todavía no está conectada a Supabase.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const configured = isSupabaseConfigured();
  const initialError = error ? (ERROR_MESSAGES[error] ?? null) : null;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <Logo className="mb-6 text-xl text-slate-900" />
      {!configured ? (
        <div className="mb-4 w-full max-w-md">
          <Alert tone="warning" title="Falta configurar Supabase">
            Copiá <code className="font-mono text-xs">.env.example</code> a{" "}
            <code className="font-mono text-xs">.env.local</code>, completá la URL y la clave pública
            de tu proyecto y reiniciá el servidor.
          </Alert>
        </div>
      ) : null}
      <AuthForm initialError={initialError} />
      <p className="mt-6 max-w-md text-center text-xs text-slate-500">
        Copiloto de reposición y stock inmovilizado para comercios de Argentina.
      </p>
    </main>
  );
}
