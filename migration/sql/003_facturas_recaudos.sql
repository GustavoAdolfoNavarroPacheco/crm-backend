-- Módulo 3: facturas, recaudos
-- Correcciones respecto al borrador original tras verificar contra datos reales:
--   - numero_factura NO es único: 14 números de factura reales se repiten entre varias filas
--     (facturación recurrente/mensual con el mismo número — confirmado también en la lógica de
--     computeCartera() del frontend, que reparte cada recaudo entre todas las facturas que comparten
--     numeroFactura). Se elimina el UNIQUE que había propuesto originalmente.
--   - recaudos NO tiene un campo factura_id en ningún documento real (el tipo TS lo declaraba opcional
--     pero nunca se usa) — el vínculo real a facturas es por numero_factura como texto, sin FK dura.
--     Se elimina la columna factura_id/REFERENCES que había propuesto.
--   - proyecto_id en facturas queda SIN "REFERENCES proyectos(id)" todavía porque proyectos aún no
--     se ha migrado; se agrega la constraint con ALTER TABLE cuando llegue ese módulo.
--   - created_at: los documentos reales usan dos campos de timestamp distintos según cuándo se crearon
--     (createdAt en 45/59, creado en 15/59, con 1 solapamiento) — el ETL hace coalesce(createdAt, creado)
--     en una sola columna en vez de mantener ambas.

CREATE TABLE IF NOT EXISTS facturas (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  empresa_id TEXT NOT NULL REFERENCES empresas(id),
  cliente_id TEXT REFERENCES clientes(id),
  proyecto_id TEXT,             -- FK a proyectos se agrega cuando se migre ese módulo
  mes TEXT,
  anio TEXT,
  fecha DATE NOT NULL,
  comercial TEXT,
  linea TEXT,
  nit TEXT,
  empresa_nombre TEXT NOT NULL,
  descripcion TEXT,
  cantidad NUMERIC,
  precio_unitario NUMERIC,
  valor_total NUMERIC NOT NULL,
  numero_factura TEXT,          -- no único a propósito, ver nota arriba
  tipo TEXT,
  created_at TIMESTAMPTZ,
  actualizado TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS facturas_numero_factura_idx ON facturas (numero_factura);
CREATE INDEX IF NOT EXISTS facturas_empresa_id_idx ON facturas (empresa_id);

CREATE TABLE IF NOT EXISTS recaudos (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  numero_factura TEXT,          -- vínculo blando a facturas.numero_factura, sin FK (así se comporta hoy la app)
  numero_recaudo TEXT,
  fecha DATE NOT NULL,
  valor NUMERIC NOT NULL,
  empresa_nombre TEXT NOT NULL,
  nit TEXT,
  comercial TEXT,
  linea TEXT,
  metodo_pago TEXT,
  comentario TEXT,
  fuente TEXT,
  created_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS recaudos_numero_factura_idx ON recaudos (numero_factura);
