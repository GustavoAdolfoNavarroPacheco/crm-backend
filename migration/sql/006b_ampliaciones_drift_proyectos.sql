-- Módulo 6b: cierra el drift encontrado en `proyectos`/`int_proyectos` (respaldo V2.0, 2026-08-20).
-- Separado de 006_ampliaciones_drift.sql porque la tabla `proyectos` recién existe después de
-- 004_proyectos.sql (se aplica junto con ese archivo, en seed-proyectos.mjs) — aplicarlo antes
-- fallaría en una base nueva donde `proyectos` todavía no se creó.
--
-- Hallazgo: campos `facturas`/`recaudos`, arrays heterogéneos (mezcla de objetos embebidos e IDs
-- sueltos) usados activamente por FaseFactura.tsx/FaseRecaudos.tsx del frontend. Se preservan tal
-- cual en JSONB — normalizarlos es decisión para el plan de migración real, no para este respaldo.

ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS facturas_embebidas JSONB;
ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS recaudos_embebidos JSONB;
