-- Módulo 5 (cierre de Fase 2): metas, proyecciones_productos, datos_comerciales, allowed_users
-- Hallazgos:
--   - proyecciones_productos tiene el mismo patrón de sentinela que proyectos (PRODUCT_TOTALS_OVERRIDE,
--     fila "TOTAL GENERAL" editable) — se excluye de productos_proyeccion y va a totales_override
--     (tabla ya creada en 004_proyectos.sql, reutilizada aquí con entidad='productos_proyeccion').
--   - proyeccion de productos usa una clave plana "AAAA_Mes" (ej. "2026_Enero"), distinto de la forma
--     anidada año->mes de proyectos — se preserva tal cual como "periodo".
--   - allowed_users: 1 de 6 documentos no tiene campo "email" (solo Role/modifyLocal/modifyInternational);
--     el id del documento SÍ es el email real, se usa como fallback. Se agrega columna "role" (nullable)
--     para no perder ese dato encontrado solo en ese documento.

CREATE TABLE IF NOT EXISTS metas (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  mes TEXT NOT NULL,
  anio TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('facturacion','recaudo')),
  valor NUMERIC NOT NULL,
  created_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS productos_proyeccion (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  nombre TEXT,
  ticket_promedio NUMERIC,
  created_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS producto_proyeccion_mensual (
  producto_id TEXT NOT NULL REFERENCES productos_proyeccion(id) ON DELETE CASCADE,
  periodo TEXT NOT NULL,
  cantidad NUMERIC,
  real NUMERIC,
  meta NUMERIC,
  total NUMERIC,
  probabilidad NUMERIC,
  PRIMARY KEY (producto_id, periodo)
);

CREATE TABLE IF NOT EXISTS datos_comerciales (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  empresa TEXT,
  sector TEXT,
  fecha_contacto DATE,
  etapa TEXT CHECK (etapa IN ('Contactado','Reunión Agendada','Oportunidad Abierta','Negociación','Venta Cerrada','Perdido')),
  valor_negocio NUMERIC,
  fecha_reunion DATE,
  comercial TEXT,
  observaciones TEXT,
  created_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS allowed_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  modify_local BOOLEAN NOT NULL DEFAULT false,
  modify_international BOOLEAN NOT NULL DEFAULT false,
  is_cotizador BOOLEAN NOT NULL DEFAULT false,
  role TEXT,
  created_at TIMESTAMPTZ
);
