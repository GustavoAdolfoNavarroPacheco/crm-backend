-- Módulo 2: empresas, clientes
-- Ajustes respecto al primer borrador (basado solo en TypeScript), tras verificar contra datos reales:
--   - nombre/razon_social/nit en empresas: NULLABLE. 71/113 empresas tienen nombre en blanco (usan solo
--     razón social) y 57/113 tienen nit en blanco. No es corrupción, es dato real incompleto.
--   - nit: único solo entre los NO vacíos (índice parcial), porque 57 empresas comparten nit = ''.
--   - cedula en clientes: único solo entre los NO vacíos por la misma razón (26/28 clientes sin cedula,
--     y 5 empresas tienen más de un cliente con cedula vacía).
--   - celular/cargo en clientes: NULLABLE (11/28 sin cargo).
--   - contacto/rutArchivo/camaraComercioArchivo/inscripcionClienteArchivo aparecen también en documentos
--     reales de "empresas" (37 de 113), aunque no están en la interfaz TypeScript Empresa — son campos
--     legado de antes de que "clientes" existiera como colección separada. Se preservan, nullable.

CREATE TABLE IF NOT EXISTS empresas (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  nombre TEXT,
  razon_social TEXT,
  nit TEXT,
  sector_id TEXT REFERENCES sectores(id),
  ciudad_id TEXT REFERENCES ciudades(id),
  facturacion_anual NUMERIC,
  porcentaje_tecnologia NUMERIC,
  cantidad_empleados INTEGER,
  requerimiento_archivo TEXT,
  estado TEXT,                          -- flujo externo de registro ("Pendiente de revisión"), se mantiene
  contacto TEXT,                        -- legado, ver nota arriba
  rut_archivo TEXT,
  camara_comercio_archivo TEXT,
  inscripcion_cliente_archivo TEXT,
  created_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS empresas_nit_env_uniq
  ON empresas (nit, environment) WHERE nit IS NOT NULL AND nit <> '';

CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  empresa_id TEXT NOT NULL REFERENCES empresas(id),
  nombre TEXT,
  nombre_facturacion TEXT,
  contacto TEXT,
  celular TEXT,
  cargo TEXT,
  cedula TEXT,
  correo TEXT,
  rol TEXT,
  observaciones TEXT,
  rut_archivo TEXT,
  camara_comercio_archivo TEXT,
  inscripcion_cliente_archivo TEXT,
  created_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS clientes_cedula_empresa_uniq
  ON clientes (cedula, empresa_id) WHERE cedula IS NOT NULL AND cedula <> '';
