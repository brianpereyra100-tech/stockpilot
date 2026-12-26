"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { translateAuthError } from "@/lib/auth/errors";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { AuthCredentialsSchema } from "@/schemas/business";
import { Alert, Spinner } from "@/components/ui/primitives";
import { cn, inputClass, primaryButtonClass } from "@/components/ui/styles";

type Mode = "login" | "register";

export function AuthForm({ initialError }: { initialError?: string | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [notice, setNotice] = useState<string | null>(null);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const parsed = AuthCredentialsSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Revisá los datos ingresados.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();

      if (mode === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword(parsed.data);
        if (signInError) {
          setError(translateAuthError(signInError.message));
          return;
        }
        router.replace("/dashboard");
        router.refresh();
        return;
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        ...parsed.data,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (signUpError) {
        setError(translateAuthError(signUpError.message));
        return;
      }
      if (data.session) {
        router.replace("/onboarding");
        router.refresh();
        return;
      }
      setNotice(
        "Te enviamos un email para confirmar tu cuenta. Hacé clic en el enlace y después ingresá con tu contraseña.",
      );
      setMode("login");
    } catch {
      setError(
        "La aplicación todavía no está conectada a Supabase. Completá las variables de entorno y reiniciá el servidor.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div
        role="tablist"
        aria-label="Acceso"
        className="mb-6 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-semibold"
      >
        {(
          [
            ["login", "Ingresar"],
            ["register", "Crear cuenta"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={() => switchMode(value)}
            className={cn(
              "rounded-md px-3 py-2 transition",
              mode === value
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <h1 className="text-xl font-semibold text-slate-900">
        {mode === "login" ? "Bienvenido de nuevo" : "Empezá a controlar tu stock"}
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {mode === "login"
          ? "Ingresá con tu email para ver el tablero de tu comercio."
          : "Creá tu cuenta en un minuto. Después configurás tu comercio y subís tu primera planilla."}
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
            placeholder="tu@comercio.com.ar"
            disabled={loading}
          />
        </div>
        <div>
          <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-slate-700">
            Contraseña
          </label>
          <input
            id="password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            placeholder="Mínimo 8 caracteres"
            disabled={loading}
          />
        </div>

        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}

        <button type="submit" disabled={loading} className={cn(primaryButtonClass, "w-full")}>
          {loading ? <Spinner /> : null}
          {loading
            ? mode === "login"
              ? "Ingresando…"
              : "Creando cuenta…"
            : mode === "login"
              ? "Ingresar"
              : "Crear cuenta"}
        </button>
      </form>
    </div>
  );
}
