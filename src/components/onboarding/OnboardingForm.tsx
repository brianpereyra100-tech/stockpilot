"use client";

import { useActionState } from "react";
import { RUBRO_SUGERIDOS } from "@/schemas/business";
import { Alert, Spinner } from "@/components/ui/primitives";
import { cn, inputClass, primaryButtonClass } from "@/components/ui/styles";
import { createBusinessAction, type OnboardingState } from "@/app/onboarding/actions";

const INITIAL_STATE: OnboardingState = { error: null, fieldErrors: {} };

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-sm text-red-700">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function OnboardingForm() {
  const [state, formAction, pending] = useActionState(createBusinessAction, INITIAL_STATE);

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <Field id="name" label="Nombre del comercio" error={state.fieldErrors.name}>
        <input
          id="name"
          name="name"
          type="text"
          required
          maxLength={120}
          autoComplete="organization"
          className={cn(inputClass, state.fieldErrors.name && "border-red-400")}
          placeholder="Ej.: Almacén del Sur"
          disabled={pending}
        />
      </Field>

      <Field id="rubro" label="Rubro" error={state.fieldErrors.rubro}>
        <input
          id="rubro"
          name="rubro"
          type="text"
          required
          maxLength={80}
          list="rubros-sugeridos"
          className={cn(inputClass, state.fieldErrors.rubro && "border-red-400")}
          placeholder="Elegí uno o escribí el tuyo"
          disabled={pending}
        />
        <datalist id="rubros-sugeridos">
          {RUBRO_SUGERIDOS.map((rubro) => (
            <option key={rubro} value={rubro} />
          ))}
        </datalist>
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id="lead_time_days"
          label="Demora de tus proveedores (días)"
          hint="Días que pasan desde que hacés el pedido hasta que llega la mercadería."
          error={state.fieldErrors.lead_time_days}
        >
          <input
            id="lead_time_days"
            name="lead_time_days"
            type="number"
            inputMode="numeric"
            min={0}
            max={60}
            step={1}
            required
            defaultValue={5}
            className={cn(inputClass, state.fieldErrors.lead_time_days && "border-red-400")}
            disabled={pending}
          />
        </Field>
        <Field
          id="target_coverage_days"
          label="Cobertura objetivo (días)"
          hint="Para cuántos días de venta querés tener stock después de reponer."
          error={state.fieldErrors.target_coverage_days}
        >
          <input
            id="target_coverage_days"
            name="target_coverage_days"
            type="number"
            inputMode="numeric"
            min={1}
            max={120}
            step={1}
            required
            defaultValue={15}
            className={cn(inputClass, state.fieldErrors.target_coverage_days && "border-red-400")}
            disabled={pending}
          />
        </Field>
      </div>

      {state.error ? <Alert tone="error">{state.error}</Alert> : null}

      <button type="submit" disabled={pending} className={cn(primaryButtonClass, "w-full sm:w-auto")}>
        {pending ? <Spinner /> : null}
        {pending ? "Guardando…" : "Guardar y continuar"}
      </button>
    </form>
  );
}
