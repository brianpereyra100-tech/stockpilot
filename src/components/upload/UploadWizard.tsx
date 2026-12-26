"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Spinner } from "@/components/ui/primitives";
import { cn, inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui/styles";
import {
  mappingMatchesColumns,
  validateMappingDraft,
  type MappingDraft,
} from "@/lib/uploads/mapping";
import {
  COLUMN_FIELDS,
  COLUMN_FIELD_LABELS,
  ColumnMappingSchema,
  REQUIRED_COLUMN_FIELDS,
  type ColumnField,
  type ColumnMapping,
} from "@/schemas/stock";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const DEMO_PERIOD_DAYS = 7;

interface PreviewResponse {
  ok: true;
  aiDegraded: boolean;
  columns: string[];
  sampleRows: string[][];
  suggestedMapping: MappingDraft;
  mappingSource: "ai" | "heuristic";
  confidence: number | null;
  notes: string | null;
  file: { totalDataRows: number; headerRowNumber: number };
}

interface ApiError {
  ok: false;
  error: { code: string; message: string; details?: string[] };
}

type Step = "file" | "mapping" | "saving";

const STEPS: { id: Step; label: string }[] = [
  { id: "file", label: "Subir planilla" },
  { id: "mapping", label: "Confirmar columnas" },
  { id: "saving", label: "Ver resultados" },
];

const SAVING_MESSAGES = [
  "Leyendo y limpiando tu planilla…",
  "Calculando días de stock y capital inmovilizado…",
  "Armando los pedidos por proveedor…",
  "Redactando el resumen y los mensajes de WhatsApp…",
  "Guardando los resultados…",
];

function emptyDraft(): MappingDraft {
  return Object.fromEntries(COLUMN_FIELDS.map((f) => [f, null])) as MappingDraft;
}

function toDraft(mapping: ColumnMapping): MappingDraft {
  return { ...emptyDraft(), ...mapping };
}

function Stepper({ current, mappingAuto }: { current: Step; mappingAuto: boolean }) {
  const currentIndex = STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="mb-6 flex items-center gap-2 text-sm" aria-label="Pasos de la carga">
      {STEPS.map((step, index) => {
        const done = index < currentIndex || (mappingAuto && step.id === "mapping" && currentIndex === 2);
        const active = index === currentIndex;
        return (
          <li key={step.id} className="flex flex-1 items-center gap-2">
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                active && "bg-blue-700 text-white",
                done && "bg-emerald-600 text-white",
                !active && !done && "bg-slate-200 text-slate-600",
              )}
              aria-current={active ? "step" : undefined}
            >
              {done ? "✓" : index + 1}
            </span>
            <span
              className={cn(
                "hidden truncate font-medium sm:inline",
                active ? "text-slate-900" : "text-slate-500",
              )}
            >
              {step.label}
              {mappingAuto && step.id === "mapping" && currentIndex === 2 ? " (automático)" : ""}
            </span>
            {index < STEPS.length - 1 ? <span className="h-px flex-1 bg-slate-200" aria-hidden="true" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

function SavingProgress() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIndex((prev) => Math.min(prev + 1, SAVING_MESSAGES.length - 1));
    }, 2500);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center" role="status" aria-live="polite">
      <Spinner className="h-8 w-8 text-blue-700" />
      <div>
        <p className="text-base font-semibold text-slate-900">Estamos analizando tu planilla</p>
        <p className="mt-1 text-sm text-slate-600">{SAVING_MESSAGES[index]}</p>
      </div>
      <p className="max-w-sm text-xs text-slate-500">
        Puede tardar unos segundos. No cierres esta pantalla.
      </p>
    </div>
  );
}

export function UploadWizard({
  savedMapping,
  lastPeriodDays,
}: {
  savedMapping: ColumnMapping | null;
  lastPeriodDays: number | null;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>("file");
  const [file, setFile] = useState<File | null>(null);
  const [periodDays, setPeriodDays] = useState<string>(String(lastPeriodDays ?? 7));
  const [reviewMapping, setReviewMapping] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [draft, setDraft] = useState<MappingDraft>(emptyDraft);
  const [mappingAuto, setMappingAuto] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = loadingPreview || step === "saving";

  function chooseFile(candidate: File | null | undefined) {
    setError(null);
    if (!candidate) return;
    if (candidate.size > MAX_FILE_BYTES) {
      setError("El archivo supera el máximo de 10 MB. Exportá una planilla más liviana.");
      return;
    }
    if (!/\.(xlsx|xls|xlsm|csv|tsv|txt)$/i.test(candidate.name)) {
      setError("Formato no compatible. Subí una planilla Excel (.xlsx) o CSV (.csv).");
      return;
    }
    setFile(candidate);
  }

  function parsePeriod(value: string): number | null {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
  }

  async function readApiError(response: Response): Promise<{ code: string; message: string }> {
    try {
      const body = (await response.json()) as ApiError;
      if (body?.error?.message) {
        return { code: body.error.code, message: body.error.message };
      }
    } catch {
      // cuerpo no JSON
    }
    return { code: "UNKNOWN", message: "Ocurrió un error inesperado. Volvé a intentar en unos minutos." };
  }

  async function save(targetFile: File, mapping: ColumnMapping, days: number) {
    setError(null);
    setStep("saving");

    const formData = new FormData();
    formData.append("file", targetFile);
    formData.append("columnMapping", JSON.stringify(mapping));
    formData.append("periodDays", String(days));

    try {
      const response = await fetch("/api/uploads/save", { method: "POST", body: formData });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      if (!response.ok) {
        const apiError = await readApiError(response);
        setError(apiError.message);
        // Si el mapeo guardado ya no coincide con la planilla, dejamos corregirlo.
        setStep(preview ? "mapping" : "file");
        return;
      }

      const body = (await response.json()) as { uploadId: string; aiDegraded: boolean };
      const query = new URLSearchParams({ upload: body.uploadId, nueva: "1" });
      if (body.aiDegraded) query.set("ia", "degradada");
      router.push(`/dashboard?${query.toString()}`);
      router.refresh();
    } catch {
      setError("No pudimos conectarnos con el servidor. Revisá tu conexión y volvé a intentar.");
      setStep(preview ? "mapping" : "file");
    }
  }

  async function runPreview(targetFile: File, days: number, forceReview: boolean) {
    setError(null);
    setLoadingPreview(true);

    try {
      const formData = new FormData();
      formData.append("file", targetFile);
      const response = await fetch("/api/uploads/preview", { method: "POST", body: formData });

      if (response.status === 401) {
        router.replace("/login");
        return;
      }

      // 429/503 de la IA igual traen columnas y un mapeo heurístico en el cuerpo.
      let body: PreviewResponse | ApiError | null = null;
      try {
        body = (await response.json()) as PreviewResponse | ApiError;
      } catch {
        body = null;
      }

      if (!body || !body.ok) {
        setError(
          body && !body.ok
            ? body.error.message
            : "No pudimos leer la planilla. Verificá que sea un archivo .xlsx o .csv válido.",
        );
        return;
      }

      setPreview(body);

      if (savedMapping && !forceReview && mappingMatchesColumns(savedMapping, body.columns)) {
        // Mapeo guardado compatible: el paso 2 se resuelve solo.
        setMappingAuto(true);
        setDraft(toDraft(savedMapping));
        await save(targetFile, savedMapping, days);
        return;
      }

      setMappingAuto(false);
      setDraft(
        savedMapping && mappingMatchesColumns(savedMapping, body.columns)
          ? toDraft(savedMapping)
          : body.suggestedMapping,
      );
      setStep("mapping");
    } catch {
      setError("No pudimos conectarnos con el servidor. Revisá tu conexión y volvé a intentar.");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleContinue() {
    if (!file) {
      setError("Elegí una planilla para continuar.");
      return;
    }
    const days = parsePeriod(periodDays);
    if (days === null) {
      setError("Indicá cuántos días abarca la planilla (un número entero entre 1 y 365).");
      return;
    }
    await runPreview(file, days, reviewMapping);
  }

  async function handleDemo() {
    setError(null);
    setLoadingPreview(true);
    try {
      const response = await fetch("/demo-stock.csv");
      if (!response.ok) {
        throw new Error("demo");
      }
      const blob = await response.blob();
      const demoFile = new File([blob], "demo-stock.csv", { type: "text/csv" });
      setFile(demoFile);
      setPeriodDays(String(DEMO_PERIOD_DAYS));
      setLoadingPreview(false);
      await runPreview(demoFile, DEMO_PERIOD_DAYS, false);
    } catch {
      setLoadingPreview(false);
      setError("No pudimos cargar la planilla de ejemplo. Volvé a intentar.");
    }
  }

  async function handleConfirmMapping() {
    if (!file) return;
    const days = parsePeriod(periodDays);
    if (days === null) {
      setError("Indicá cuántos días abarca la planilla (un número entero entre 1 y 365).");
      return;
    }

    const problems = validateMappingDraft(draft);
    if (problems.length > 0) {
      const labels = problems.map((f) => COLUMN_FIELD_LABELS[f as ColumnField]);
      setError(
        `Revisá el mapeo: ${labels.join(", ")} ${labels.length > 1 ? "necesitan" : "necesita"} una columna distinta y válida.`,
      );
      return;
    }

    const parsed = ColumnMappingSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "El mapeo de columnas no es válido.");
      return;
    }

    await save(file, parsed.data, days);
  }

  function updateDraft(field: ColumnField, value: string) {
    setDraft((prev) => ({ ...prev, [field]: value === "" ? null : value }));
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
      <Stepper current={step} mappingAuto={mappingAuto} />

      {step === "saving" ? <SavingProgress /> : null}

      {step === "file" ? (
        <div className="space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Subí la planilla de esta semana</h2>
            <p className="mt-1 text-sm text-slate-600">
              Usá el Excel o CSV que exporta tu sistema de caja. No hace falta limpiarlo: ignoramos títulos,
              filas vacías y totales.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDemo}
            disabled={busy}
            className={cn(primaryButtonClass, "w-full py-3 text-base sm:w-auto")}
          >
            {loadingPreview && file?.name === "demo-stock.csv" ? <Spinner /> : null}
            Probar con planilla de ejemplo
          </button>

          <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />o subí la tuya<span className="h-px flex-1 bg-slate-200" />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              chooseFile(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              "rounded-xl border-2 border-dashed px-4 py-8 text-center transition",
              dragging ? "border-blue-600 bg-blue-50" : "border-slate-300 bg-slate-50",
            )}
          >
            <input
              ref={fileInputRef}
              id="planilla"
              type="file"
              accept=".xlsx,.xls,.xlsm,.csv,.tsv,.txt"
              className="sr-only"
              onChange={(e) => chooseFile(e.target.files?.[0])}
              disabled={busy}
            />
            {file ? (
              <div className="space-y-1">
                <p className="break-all text-sm font-semibold text-slate-900">{file.name}</p>
                <p className="text-xs text-slate-500">{(file.size / 1024).toFixed(0)} KB</p>
              </div>
            ) : (
              <p className="text-sm text-slate-600">Arrastrá el archivo acá o elegilo desde tu dispositivo</p>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className={cn(secondaryButtonClass, "mt-4")}
            >
              {file ? "Elegir otro archivo" : "Elegir archivo (.xlsx o .csv)"}
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="periodDays" className="mb-1.5 block text-sm font-medium text-slate-700">
                ¿Cuántos días abarca la planilla?
              </label>
              <input
                id="periodDays"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                step={1}
                value={periodDays}
                onChange={(e) => setPeriodDays(e.target.value)}
                className={inputClass}
                disabled={busy}
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Período de las ventas del archivo (por ejemplo, 7 si es semanal).
              </p>
            </div>

            {savedMapping ? (
              <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                <input
                  type="checkbox"
                  checked={reviewMapping}
                  onChange={(e) => setReviewMapping(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                  disabled={busy}
                />
                <span>
                  <span className="block font-medium text-slate-800">Revisar el mapeo de columnas</span>
                  <span className="block text-xs text-slate-500">
                    Ya guardamos el mapeo de tu comercio y lo aplicamos solo. Marcalo si cambió tu planilla.
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          {error ? <Alert tone="error">{error}</Alert> : null}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleContinue}
              disabled={busy || !file}
              className={cn(primaryButtonClass, "w-full sm:w-auto")}
            >
              {loadingPreview ? <Spinner /> : null}
              {loadingPreview ? "Leyendo planilla…" : "Continuar"}
            </button>
          </div>
        </div>
      ) : null}

      {step === "mapping" && preview ? (
        <div className="space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Confirmá qué es cada columna</h2>
            <p className="mt-1 text-sm text-slate-600">
              Detectamos {preview.file.totalDataRows} productos. Revisá que cada dato apunte a la columna correcta;
              lo guardamos para que la próxima carga sea automática.
            </p>
          </div>

          {preview.aiDegraded ? (
            <Alert tone="warning" title="La IA no pudo analizar la planilla">
              Te propusimos un mapeo básico por nombre de columna. Revisalo con atención antes de continuar.
            </Alert>
          ) : preview.mappingSource === "ai" ? (
            <Alert tone="info" title="Sugerido por IA">
              {preview.notes ??
                "Analizamos los encabezados y las primeras filas para proponerte este mapeo."}
            </Alert>
          ) : null}

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {preview.columns.map((column) => (
                    <th key={column} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {preview.sampleRows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {preview.columns.map((column, colIndex) => (
                      <td key={`${column}-${colIndex}`} className="whitespace-nowrap px-3 py-2">
                        {row[colIndex] || <span className="text-slate-300">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {COLUMN_FIELDS.map((field) => {
              const required = (REQUIRED_COLUMN_FIELDS as readonly string[]).includes(field);
              const selected = draft[field];
              const sampleIndex = selected ? preview.columns.indexOf(selected) : -1;
              const sample = sampleIndex >= 0 ? preview.sampleRows[0]?.[sampleIndex] : null;
              const invalid = required && !selected;

              return (
                <div key={field}>
                  <label htmlFor={`map-${field}`} className="mb-1.5 flex items-center gap-2 text-sm font-medium text-slate-700">
                    {COLUMN_FIELD_LABELS[field]}
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                        required ? "bg-blue-50 text-blue-800" : "bg-slate-100 text-slate-500",
                      )}
                    >
                      {required ? "Obligatorio" : "Opcional"}
                    </span>
                  </label>
                  <select
                    id={`map-${field}`}
                    value={selected ?? ""}
                    onChange={(e) => updateDraft(field, e.target.value)}
                    className={cn(inputClass, invalid && "border-red-400")}
                  >
                    <option value="">{required ? "Elegí una columna…" : "No tengo esta columna"}</option>
                    {preview.columns.map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                  {sample ? <p className="mt-1 text-xs text-slate-500">Ejemplo: {sample}</p> : null}
                </div>
              );
            })}
          </div>

          {error ? <Alert tone="error">{error}</Alert> : null}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep("file");
              }}
              className={secondaryButtonClass}
            >
              Volver
            </button>
            <button type="button" onClick={handleConfirmMapping} className={primaryButtonClass}>
              Confirmar y analizar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
