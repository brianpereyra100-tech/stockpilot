"use client";

import { useRef, useState } from "react";
import { Spinner } from "@/components/ui/primitives";
import { cn, primaryButtonClass, secondaryButtonClass } from "@/components/ui/styles";
import type { SupplierOrderView } from "@/lib/data/types";
import { formatDate } from "@/lib/format-date";
import { buildOrderCsv, buildOrderCsvFilename, buildWhatsAppUrl } from "@/lib/orders/export";
import { formatArs, formatDaysLeft, formatQuantity } from "@/lib/stock/format";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function SupplierOrderCard({ order }: { order: SupplierOrderView }) {
  const [status, setStatus] = useState(order.status);
  const [message, setMessage] = useState(order.whatsapp_message ?? "");
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  const totalUnits = order.items.reduce((sum, item) => sum + item.suggested_order_qty, 0);
  const totalCost = order.items.reduce((sum, item) => sum + item.estimated_line_cost, 0);
  const sent = status === "sent";

  async function handleCopy() {
    setError(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
      } else {
        messageRef.current?.select();
        document.execCommand("copy");
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("No pudimos copiar el mensaje. Seleccionalo y copialo manualmente.");
    }
  }

  function handleExport() {
    const csv = buildOrderCsv(order.supplier_name, order.items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = buildOrderCsvFilename(order.supplier_name, order.created_at);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleToggleSent() {
    setError(null);
    setSaving(true);
    const nextStatus = sent ? "draft" : "sent";

    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: updateError } = await supabase
        .from("supplier_orders")
        .update({ status: nextStatus, whatsapp_message: message })
        .eq("id", order.id)
        .select("id");

      if (updateError || !data || data.length === 0) {
        setError("No pudimos actualizar el estado del pedido. Volvé a intentar.");
        return;
      }
      setStatus(nextStatus);
    } catch {
      setError("No pudimos actualizar el estado del pedido. Revisá tu conexión.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{order.supplier_name}</h3>
          <p className="mt-0.5 text-sm text-slate-600">
            {formatQuantity(order.items.length)} {order.items.length === 1 ? "producto" : "productos"} ·{" "}
            {formatQuantity(totalUnits)} unidades · {formatArs(totalCost)} estimado
          </p>
        </div>
        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-xs font-semibold",
            sent ? "bg-emerald-100 text-emerald-800" : "bg-blue-100 text-blue-800",
          )}
        >
          {sent ? "Enviado" : "Para enviar"}
        </span>
      </header>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-100 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-2.5 sm:px-5">Producto</th>
              <th scope="col" className="px-3 py-2.5 text-right">Stock</th>
              <th scope="col" className="hidden px-3 py-2.5 text-right sm:table-cell">Te alcanza para</th>
              <th scope="col" className="px-3 py-2.5 text-right">Pedir</th>
              <th scope="col" className="hidden px-4 py-2.5 text-right sm:table-cell sm:px-5">Costo estimado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {order.items.map((item) => (
              <tr key={item.sku}>
                <td className="px-4 py-2.5 sm:px-5">
                  <span className="font-medium text-slate-900">{item.name}</span>
                  {item.status === "critical" ? (
                    <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-red-800">
                      Urgente
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{formatQuantity(item.stock_qty)}</td>
                <td className="hidden px-3 py-2.5 text-right text-slate-600 sm:table-cell">
                  {formatDaysLeft(item.days_left)}
                </td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                  {formatQuantity(item.suggested_order_qty)}
                </td>
                <td className="hidden px-4 py-2.5 text-right tabular-nums text-slate-700 sm:table-cell sm:px-5">
                  {formatArs(item.estimated_line_cost)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 border-t border-slate-100 px-4 py-4 sm:px-5">
        <label htmlFor={`msg-${order.id}`} className="block text-sm font-medium text-slate-700">
          Mensaje de WhatsApp <span className="font-normal text-slate-500">(podés editarlo antes de enviarlo)</span>
        </label>
        <textarea
          id={`msg-${order.id}`}
          ref={messageRef}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={Math.min(12, Math.max(5, message.split("\n").length + 1))}
          className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />

        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleCopy} disabled={!message} className={secondaryButtonClass}>
            {copied ? "¡Mensaje copiado!" : "Copiar mensaje"}
          </button>
          <a
            href={buildWhatsAppUrl(message)}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!message}
            className={cn(primaryButtonClass, "bg-emerald-700 hover:bg-emerald-800", !message && "pointer-events-none opacity-50")}
          >
            Abrir en WhatsApp
          </a>
          <button type="button" onClick={handleExport} className={secondaryButtonClass}>
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={handleToggleSent}
            disabled={saving}
            className={cn(secondaryButtonClass, "sm:ml-auto")}
          >
            {saving ? <Spinner /> : null}
            {sent ? "Volver a marcar como pendiente" : "Marcar como enviado"}
          </button>
        </div>
        <p className="text-xs text-slate-500">Pedido generado el {formatDate(order.created_at)}.</p>
      </div>
    </article>
  );
}
