-- Módulo 7: tablas para colecciones de Firestore que hasta ahora solo vivían en el respaldo JSON
-- crudo, sin esquema Postgres. Diseñadas a partir de la forma real de los documentos (2026-08-20).

-- notificaciones (12 docs): centro de notificaciones del frontend (DataContext/notificationService.ts)
CREATE TABLE IF NOT EXISTS notificaciones (
  id TEXT PRIMARY KEY,
  tipo TEXT,
  mensaje TEXT,
  visibilidad TEXT,               -- 'todos' o el email de un único destinatario
  creado_por TEXT,
  accion JSONB,                   -- { label, tipo, ruta }
  entidad JSONB,                  -- { coleccion, id }
  datos_restauracion JSONB,       -- snapshot completo del doc eliminado, usado por "Deshacer"
  deshecho BOOLEAN,
  leido_por JSONB,                -- array de emails que ya la marcaron leída
  created_at TIMESTAMPTZ
);

-- bot_revisiones (133 docs): reporte de cada corrida del bot de facturación/recaudo (backend/index.js)
CREATE TABLE IF NOT EXISTS bot_revisiones (
  id TEXT PRIMARY KEY,
  timestamp_ejecucion TEXT,       -- string de display ya formateado, no un timestamp parseable
  duration TEXT,
  facturas JSONB,                 -- { total, success, skipped, errors, details[] }
  recaudos JSONB,
  created_at TIMESTAMPTZ
);

-- bot_historial_facturas / bot_historial_recaudos (44 / 32 docs): caché de envíos ya procesados por
-- el bot, usada para no reprocesar. `fecha` se guarda como TEXT porque en Firestore aparece mezclada
-- entre Timestamp y string ISO según cuándo se creó el registro — se preserva cruda, sin forzar un
-- parseo que podría fallar o inventar una zona horaria.
CREATE TABLE IF NOT EXISTS bot_historial_facturas (
  id TEXT PRIMARY KEY,
  fecha TEXT,
  valor NUMERIC,
  cliente TEXT,
  tipo TEXT,
  created_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS bot_historial_recaudos (
  id TEXT PRIMARY KEY,
  fecha TEXT,
  valor NUMERIC,
  factura_no TEXT,
  created_at TIMESTAMPTZ
);

-- seguimiento_empresas / int_seguimiento_empresas (1 / 0 docs): colección legado, ya fusionada dentro
-- de `empresas` el 14 de agosto (scripts/migrar-seguimiento-a-empresas.js) y conservada solo como
-- respaldo por ese mismo script. No la usa la app hoy; se migra tal cual para no perder el histórico.
CREATE TABLE IF NOT EXISTS seguimiento_empresas (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  nombre_comercial TEXT,
  razon_social TEXT,
  nit TEXT,
  sector TEXT,
  departamento TEXT,
  ciudad TEXT,
  facturacion_anual NUMERIC,
  porcentaje_tecnologia NUMERIC,
  fecha TEXT,
  contacto TEXT,
  cargo TEXT,
  contactos JSONB,
  documentos JSONB,
  conexion BOOLEAN,
  notas_etapas JSONB,
  avance_guardado BOOLEAN,
  pendientes_aceptadas JSONB,
  primer_mensaje BOOLEAN,
  pitch BOOLEAN,
  whatsapp BOOLEAN,
  reunion BOOLEAN,
  fecha_reunion TEXT,
  cotizado BOOLEAN,
  monto_cotizado NUMERIC,
  observaciones TEXT,
  created_at TIMESTAMPTZ
);

-- chats / chat_mensajes (5 chats, subcolección "mensajes"): propiedad de un servicio externo de
-- WhatsApp/chatbot (no vive en este repo) que escribe directo a este mismo proyecto de Firebase.
-- Se incluye para que el respaldo sea completo, aunque no forma parte del CRM que se está migrando.
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,             -- sessionId (número de WhatsApp del cliente)
  session_id TEXT,
  client_name TEXT,
  ai_enabled BOOLEAN,
  last_message TEXT,
  last_sender TEXT,
  selected_service TEXT,
  active_thread_id TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS chat_mensajes (
  id TEXT PRIMARY KEY,             -- id del documento en la subcolección "mensajes"
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  sender TEXT,
  text TEXT,
  "timestamp" TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS chat_mensajes_chat_id_idx ON chat_mensajes (chat_id);
