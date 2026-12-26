# Plan de Desarrollo — StockPilot

**StockPilot** es un SaaS B2B multi-tenant para comercios de Argentina orientado a la reposición inteligente de mercadería y detección de capital inmovilizado.

## Principios de arquitectura
- **Matemática 100% determinística:** ningún cálculo de stock, dinero, rotación ni clasificación ABC pasa por IA; toda la lógica numérica vive en funciones puras de TypeScript cubiertas por tests unitarios.
- **IA acotada al lenguaje y mapeo inicial:** Gemini (`@google/genai`, exclusivamente server-side) se usa solo para sugerir el mapeo de columnas la primera vez y redactar resúmenes ejecutivos y pedidos por WhatsApp a partir de resultados ya calculados.
- **Multi-tenant desde el día uno:** aislamiento estricto por `business_id` y `owner_user_id` mediante Row Level Security (RLS) en Supabase.
- **Tolerancia a planillas reales ("modo sucio"):** soporte nativo para exportaciones de sistemas de caja argentinos (títulos previos, filas vacías, filas de `TOTAL`/`SUBTOTAL`, montos como `$ 14.500,50` o `1.200`).
- **Español rioplatense profesional:** toda la UI, validaciones y mensajes orientados a dueños y encargados de comercios argentinos.

---

## Fase 1 — Fundación, Parser Argentino, Motor Determinístico y Base Multi-tenant *(Alcance actual)*
1. **Scaffold y configuración:** Next.js (App Router), TypeScript en modo `strict`, Tailwind CSS, Vitest, Zod, `xlsx` (SheetJS), `@supabase/supabase-js` / `@supabase/ssr` y `@google/genai` (instalado y listo para Fase 2), junto con `.env.example` documentado.
2. **Esquema Supabase con RLS (`supabase/schema.sql`):** tablas `businesses`, `uploads`, `product_snapshots` y `supplier_orders`, constraints, índices de consulta y políticas RLS estrictas.
3. **Contratos de datos (`src/schemas/`):** esquemas Zod para configuración de comercio, mapeo de columnas, filas normalizadas, métricas calculadas y futuras respuestas JSON de IA.
4. **Parser de planillas sucias (`src/lib/excel/parser.ts`):** lectura de `.xlsx` y `.csv`, detección automática de encabezados, filtrado de filas de títulos/basura/totales y normalización de números en formato argentino.
5. **Motor de cálculo y ABC (`src/lib/stock/calculator.ts`):** funciones puras para velocidad diaria, días de stock restantes, cantidad sugerida de pedido, capital inmovilizado, estado del producto y clasificación ABC (80% / 15% / 5%).
6. **Dataset de demostración y tests (`public/demo-stock.csv` + Vitest):** archivo realista de comercio argentino y suite completa de tests unitarios validando casos borde, con `npm test` y `npm run build` en verde.

---

## Fase 2 — Capa de IA (Gemini), Ingesta Segura y Orquestación Server-Side
1. **Cliente y prompts de Gemini (`src/lib/ai/`):** integración exclusivamente del lado del servidor con `@google/genai` y validación estricta de respuestas JSON con Zod.
2. **Mapeo asistido de columnas:** detección inicial de columnas desconocidas guardando el mapeo aprobado en `businesses.column_mapping` para reutilizarlo en futuras cargas sin volver a llamar a la IA.
3. **Resumen ejecutivo y mensajes de WhatsApp:** generación de un informe accionable para el dueño del comercio y borradores de pedidos agrupados por proveedor (`supplier_orders`), usando únicamente cifras ya computadas por `calculator.ts`.
4. **Pipeline de carga semanal (Route Handlers / Server Actions):** verificación de sesión Supabase Auth, validación de estado del plan (`trial`, `active`, `paused`), parseo, cálculo determinístico y persistencia atómica de `uploads`, `product_snapshots` y `supplier_orders`.
5. **Tests de integración y contratos de IA:** mocks de Gemini para validar que los esquemas Zod rechazan respuestas malformadas y que ningún cálculo depende del modelo.

---

## Fase 3 — Autenticación, Dashboard SaaS y Experiencia de Usuario
1. **Auth y onboarding del comercio:** registro/inicio de sesión con Supabase Auth, protección de rutas con middleware SSR y configuración inicial de parámetros del negocio (`rubro`, `lead_time_days`, `target_coverage_days`, `dead_stock_days`).
2. **Flujo de carga semanal:** zona drag & drop para `.xlsx`/`.csv`, prueba inmediata con `public/demo-stock.csv`, vista previa de filas limpias y confirmación/edición del mapeo de columnas.
3. **Dashboard de reposición y stock inmovilizado:** tarjetas KPI, listado interactivo de SKUs con filtros por estado (`critical`, `warning`, `dead_stock`, `healthy`), clase ABC y proveedor, más historial de reportes semanales.
4. **Centro de pedidos por proveedor:** edición rápida de cantidades, copia al portapapeles, botón de envío por WhatsApp y seguimiento de estado (`draft` / `sent`).
5. **Hardening y puesta en producción:** manejo de errores en español rioplatense, límites de tamaño de archivo, observabilidad básica y checklist de despliegue (Vercel + Supabase).
