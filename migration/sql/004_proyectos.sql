-- Módulo 4: proyectos + tablas hijas
-- Hallazgos de la verificación contra datos reales:
--   - El documento "PROJECT_TOTALS_OVERRIDE" (sin nombre, sin empresaId) es el sentinela de la fila
--     "TOTAL GENERAL" editable de la tabla de proyección, no un proyecto real. Se excluye de "proyectos"
--     y se migra aparte a "totales_override".
--   - fase_actual tiene valores dinámicos fuera del enum fijo del tipo TS (ej. "factura4", fases que se
--     generan más allá de factura1-3/entrega1-3) — sin CHECK constraint, es TEXT libre.
--   - etapa_actual y estado_cotizacion sí se comportan como enums cerrados en los datos reales — CHECK ok.
--   - entrega1/entrega2/entrega3 (arrays legado) y entregasMap.entrega1/entrega2 (nuevo) coexisten en los
--     mismos documentos con el MISMO contenido duplicado — entregasMap es la fuente vigente; el ETL usa
--     entregasMap cuando existe la clave y solo cae a los arrays legado para claves que entregasMap no tiene.
--   - proyeccion/probabilidades: solo se migra la forma anidada proyeccion.<año>.<mes> (la vigente); las
--     entradas legado planas proyeccion.<mes> (sin año) se ignoran, según decisión ya tomada.
--   - Los ítems de alcances/trazabilidad/entregas ya traen su propio "id" generado en el cliente (no
--     garantizado único entre proyectos distintos) — se usa clave compuesta (proyecto_id, item_id).

CREATE TABLE IF NOT EXISTS proyectos (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  nombre TEXT,
  -- nullable: se encontró 1 proyecto real ("Medical Duarte") cuya empresa fue borrada de Firestore
  -- en algún momento sin limpiar la referencia; decisión: migrar el proyecto con empresa_id en NULL
  -- en vez de perderlo o inventar un vínculo.
  empresa_id TEXT REFERENCES empresas(id),
  cliente_id TEXT REFERENCES clientes(id),
  categoria_id TEXT REFERENCES categorias(id),
  estado TEXT,
  estado_cotizacion TEXT CHECK (estado_cotizacion IN ('sin_cotizar','solo_estructura','en_proceso','cotizado')),
  etapa_actual TEXT NOT NULL CHECK (etapa_actual IN ('START','DEVELOP')),
  fase_actual TEXT NOT NULL,
  etapa_guardada TEXT,
  fase_guardada TEXT,
  costo NUMERIC NOT NULL DEFAULT 0,
  valor_aproximado NUMERIC NOT NULL DEFAULT 0,
  valor_final NUMERIC NOT NULL DEFAULT 0,
  porcentaje_cierre NUMERIC,
  margen_cotizacion NUMERIC,
  trm_cotizacion NUMERIC,
  observaciones_cotizacion TEXT,
  descripcion TEXT,
  fecha_inicio DATE,
  comercial TEXT,
  linea TEXT,
  kickoff_pdf TEXT,
  identificacion TEXT,
  propuesta_tipo TEXT CHECK (propuesta_tipo IN ('tecnica','comercial')),
  propuesta_pdf_archivo TEXT,
  propuesta_pdf_archivos JSONB,
  propuesta_archivos_comercial JSONB,
  propuesta_costo_aproximado NUMERIC,
  cierre_precio_final NUMERIC,
  cierre_contrato_pdf TEXT,
  cierre_porcentaje_facturacion NUMERIC,
  cierre_porcentajes_distribucion JSONB,
  fases_orden JSONB,
  fechas_fases JSONB,
  metadata_fases JSONB,
  cotizacion JSONB,
  ultima_revision_bot TIMESTAMPTZ,
  created_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS proyectos_empresa_id_idx ON proyectos (empresa_id);

CREATE TABLE IF NOT EXISTS proyecto_alcances (
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  descripcion TEXT,
  pdf_archivo TEXT,
  fecha_inicio DATE,
  costo NUMERIC,
  PRIMARY KEY (proyecto_id, item_id)
);

CREATE TABLE IF NOT EXISTS proyecto_visitas (
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  fecha TIMESTAMPTZ,
  ubicacion TEXT,
  descripcion TEXT,
  medio TEXT,
  PRIMARY KEY (proyecto_id, item_id)
);

CREATE TABLE IF NOT EXISTS proyecto_entregas (
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  fase_key TEXT NOT NULL,
  descripcion TEXT,
  completado BOOLEAN NOT NULL DEFAULT false,
  fecha DATE,
  PRIMARY KEY (proyecto_id, item_id)
);

CREATE TABLE IF NOT EXISTS proyecto_proyeccion_mensual (
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  anio TEXT NOT NULL,
  mes TEXT NOT NULL,
  valor_proyectado NUMERIC,
  probabilidad NUMERIC,
  PRIMARY KEY (proyecto_id, anio, mes)
);

CREATE TABLE IF NOT EXISTS totales_override (
  entidad TEXT NOT NULL CHECK (entidad IN ('proyectos','productos_proyeccion')),
  environment TEXT NOT NULL DEFAULT 'local',
  anio TEXT NOT NULL,
  mes TEXT NOT NULL,
  valor NUMERIC NOT NULL,
  PRIMARY KEY (entidad, environment, anio, mes)
);

DO $$ BEGIN
  ALTER TABLE facturas ADD CONSTRAINT facturas_proyecto_id_fkey FOREIGN KEY (proyecto_id) REFERENCES proyectos(id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- idempotente: si la tabla ya existía de un intento previo con NOT NULL, se relaja ahora
ALTER TABLE proyectos ALTER COLUMN empresa_id DROP NOT NULL;
