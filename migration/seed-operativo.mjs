// Módulo 7: notificaciones, bot_revisiones, bot_historial_facturas/recaudos, seguimiento_empresas,
// chats/chat_mensajes — colecciones que hasta el respaldo V2.0 (2026-08-20) solo vivían en el JSON
// crudo, sin tabla Postgres. Ver sql/007_operativo_notificaciones_seguimiento_chats.sql.
import { Client } from 'pg';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const DUMP_NAME = process.env.DUMP_NAME || 'firestore_20260812_143058';
const BACKUP_DUMP_DIR = join(__dirname, '..', 'backups', DUMP_NAME, 'dump');
const SCHEMA_FILE = join(__dirname, 'sql', '007_operativo_notificaciones_seguimiento_chats.sql');

function loadCollection(name) {
  const file = join(BACKUP_DUMP_DIR, `${name}.json`);
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8'));
}

// Los dumps de subcolecciones se guardan como <coleccion>__<parentId>__<subcoleccion>.json
// (ver export-firestore-full.mjs). chats solo tiene la subcolección "mensajes".
function loadSubcollection(parentCollection, parentId, subName) {
  const file = join(BACKUP_DUMP_DIR, `${parentCollection}__${parentId}__${subName}.json`);
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8'));
}

function extractDate(v) {
  if (v && typeof v === 'object' && v.__type === 'timestamp') return v.value;
  if (typeof v === 'string' && v.trim() !== '') return v;
  return null;
}

// fecha en bot_historial_* y bot_revisiones.timestamp viene mezclada (Timestamp, ISO string, o
// string de display ya formateado) — se preserva cruda como TEXT, sin forzar un parseo que
// podría fallar o inventar una zona horaria.
function rawText(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'object' && v.__type === 'timestamp') return v.value;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function nn(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
}

function bool(v) {
  if (v === undefined || v === null) return null;
  return !!v;
}

async function seedNotificaciones(client) {
  const data = loadCollection('notificaciones');
  const rows = Object.entries(data);
  for (const [id, doc] of rows) {
    await client.query(
      `INSERT INTO notificaciones (
         id, tipo, mensaje, visibilidad, creado_por, accion, entidad, datos_restauracion,
         deshecho, leido_por, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO UPDATE SET
         tipo=EXCLUDED.tipo, mensaje=EXCLUDED.mensaje, visibilidad=EXCLUDED.visibilidad,
         creado_por=EXCLUDED.creado_por, accion=EXCLUDED.accion, entidad=EXCLUDED.entidad,
         datos_restauracion=EXCLUDED.datos_restauracion, deshecho=EXCLUDED.deshecho,
         leido_por=EXCLUDED.leido_por, created_at=EXCLUDED.created_at`,
      [
        id, nn(doc.tipo), nn(doc.mensaje), nn(doc.visibilidad), nn(doc.creadoPor),
        doc.accion ? JSON.stringify(doc.accion) : null,
        doc.entidad ? JSON.stringify(doc.entidad) : null,
        doc.datosRestauracion ? JSON.stringify(doc.datosRestauracion) : null,
        bool(doc.deshecho), doc.leidoPor ? JSON.stringify(doc.leidoPor) : null,
        extractDate(doc.createdAt),
      ]
    );
  }
  const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM notificaciones');
  return { sourceCount: rows.length, dbCount: c[0].n };
}

async function seedBotRevisiones(client) {
  const data = loadCollection('bot_revisiones');
  const rows = Object.entries(data);
  for (const [id, doc] of rows) {
    await client.query(
      `INSERT INTO bot_revisiones (id, timestamp_ejecucion, duration, facturas, recaudos, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET
         timestamp_ejecucion=EXCLUDED.timestamp_ejecucion, duration=EXCLUDED.duration,
         facturas=EXCLUDED.facturas, recaudos=EXCLUDED.recaudos, created_at=EXCLUDED.created_at`,
      [
        id, nn(doc.timestamp), nn(doc.duration),
        doc.facturas ? JSON.stringify(doc.facturas) : null,
        doc.recaudos ? JSON.stringify(doc.recaudos) : null,
        extractDate(doc.createdAt),
      ]
    );
  }
  const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM bot_revisiones');
  return { sourceCount: rows.length, dbCount: c[0].n };
}

async function seedBotHistorial(client, collectionName, tableName, extraCols) {
  const data = loadCollection(collectionName);
  const rows = Object.entries(data);
  for (const [id, doc] of rows) {
    const cols = ['id', 'fecha', 'valor', ...extraCols.map(c => c.col), 'created_at'];
    const vals = [id, rawText(doc.fecha), doc.valor ?? null, ...extraCols.map(c => c.get(doc)), extractDate(doc.createdAt)];
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
    const updateSet = cols.slice(1).map(c => `${c}=EXCLUDED.${c}`).join(', ');
    await client.query(
      `INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${placeholders})
       ON CONFLICT (id) DO UPDATE SET ${updateSet}`,
      vals
    );
  }
  const { rows: c } = await client.query(`SELECT COUNT(*)::int AS n FROM ${tableName}`);
  return { sourceCount: rows.length, dbCount: c[0].n };
}

async function seedSeguimientoEmpresas(client) {
  let total = 0, dbCount = 0;
  for (const [prefix, environment] of [['', 'local'], ['int_', 'international']]) {
    const data = loadCollection(`${prefix}seguimiento_empresas`);
    const rows = Object.entries(data);
    total += rows.length;
    for (const [id, doc] of rows) {
      await client.query(
        `INSERT INTO seguimiento_empresas (
           id, environment, nombre_comercial, razon_social, nit, sector, departamento, ciudad,
           facturacion_anual, porcentaje_tecnologia, fecha, contacto, cargo,
           contactos, documentos, conexion, notas_etapas, avance_guardado, pendientes_aceptadas,
           primer_mensaje, pitch, whatsapp, reunion, fecha_reunion, cotizado, monto_cotizado,
           observaciones, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)
         ON CONFLICT (id) DO UPDATE SET
           environment=EXCLUDED.environment, nombre_comercial=EXCLUDED.nombre_comercial,
           razon_social=EXCLUDED.razon_social, nit=EXCLUDED.nit, sector=EXCLUDED.sector,
           departamento=EXCLUDED.departamento, ciudad=EXCLUDED.ciudad,
           facturacion_anual=EXCLUDED.facturacion_anual, porcentaje_tecnologia=EXCLUDED.porcentaje_tecnologia,
           fecha=EXCLUDED.fecha,
           contacto=EXCLUDED.contacto, cargo=EXCLUDED.cargo, contactos=EXCLUDED.contactos,
           documentos=EXCLUDED.documentos, conexion=EXCLUDED.conexion, notas_etapas=EXCLUDED.notas_etapas,
           avance_guardado=EXCLUDED.avance_guardado, pendientes_aceptadas=EXCLUDED.pendientes_aceptadas,
           primer_mensaje=EXCLUDED.primer_mensaje, pitch=EXCLUDED.pitch, whatsapp=EXCLUDED.whatsapp,
           reunion=EXCLUDED.reunion, fecha_reunion=EXCLUDED.fecha_reunion, cotizado=EXCLUDED.cotizado,
           monto_cotizado=EXCLUDED.monto_cotizado, observaciones=EXCLUDED.observaciones,
           created_at=EXCLUDED.created_at`,
        [
          id, environment, nn(doc.nombreComercial), nn(doc.razonSocial), nn(doc.nit), nn(doc.sector),
          nn(doc.departamento), nn(doc.ciudad), doc.facturacionAnual ?? null, doc.porcentajeTecnologia ?? null,
          rawText(doc.fecha), nn(doc.contacto), nn(doc.cargo),
          doc.contactos ? JSON.stringify(doc.contactos) : null, doc.documentos ? JSON.stringify(doc.documentos) : null,
          bool(doc.conexion), doc.notasEtapas ? JSON.stringify(doc.notasEtapas) : null, bool(doc.avanceGuardado),
          doc.pendientesAceptadas ? JSON.stringify(doc.pendientesAceptadas) : null, bool(doc.primerMensaje),
          bool(doc.pitch), bool(doc.whatsapp), bool(doc.reunion), rawText(doc.fechaReunion), bool(doc.cotizado),
          doc.montoCotizado ?? null, nn(doc.observaciones), extractDate(doc.createdAt),
        ]
      );
    }
    const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM seguimiento_empresas');
    dbCount = c[0].n;
  }
  return { sourceCount: total, dbCount };
}

async function seedChats(client) {
  const data = loadCollection('chats');
  const rows = Object.entries(data);
  let mensajesTotal = 0, mensajesDb = 0;
  for (const [id, doc] of rows) {
    await client.query(
      `INSERT INTO chats (
         id, session_id, client_name, ai_enabled, last_message, last_sender,
         selected_service, active_thread_id, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         session_id=EXCLUDED.session_id, client_name=EXCLUDED.client_name, ai_enabled=EXCLUDED.ai_enabled,
         last_message=EXCLUDED.last_message, last_sender=EXCLUDED.last_sender,
         selected_service=EXCLUDED.selected_service, active_thread_id=EXCLUDED.active_thread_id,
         created_at=EXCLUDED.created_at, updated_at=EXCLUDED.updated_at`,
      [
        id, nn(doc.sessionId), nn(doc.clientName), bool(doc.ai_enabled), nn(doc.lastMessage),
        nn(doc.lastSender), nn(doc.selected_service), nn(doc.active_thread_id),
        extractDate(doc.createdAt), extractDate(doc.updatedAt),
      ]
    );

    const mensajes = loadSubcollection('chats', id, 'mensajes');
    const mensajeRows = Object.entries(mensajes);
    mensajesTotal += mensajeRows.length;
    for (const [msgId, msg] of mensajeRows) {
      await client.query(
        `INSERT INTO chat_mensajes (id, chat_id, sender, text, "timestamp")
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO UPDATE SET
           chat_id=EXCLUDED.chat_id, sender=EXCLUDED.sender, text=EXCLUDED.text, "timestamp"=EXCLUDED."timestamp"`,
        [msgId, id, nn(msg.sender), nn(msg.text), extractDate(msg.timestamp)]
      );
    }
  }
  const { rows: cChats } = await client.query('SELECT COUNT(*)::int AS n FROM chats');
  const { rows: cMsgs } = await client.query('SELECT COUNT(*)::int AS n FROM chat_mensajes');
  mensajesDb = cMsgs[0].n;
  return {
    chats: { sourceCount: rows.length, dbCount: cChats[0].n },
    mensajes: { sourceCount: mensajesTotal, dbCount: mensajesDb },
  };
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log('Conectado a PostgreSQL (Neon staging).\n');

  console.log('Aplicando schema (007_operativo_notificaciones_seguimiento_chats.sql)...');
  await client.query(readFileSync(SCHEMA_FILE, 'utf8'));
  console.log('Schema aplicado.\n');

  const n = await seedNotificaciones(client);
  console.log(`notificaciones: ${n.dbCount} filas (origen: ${n.sourceCount}) ${n.dbCount === n.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  const br = await seedBotRevisiones(client);
  console.log(`bot_revisiones: ${br.dbCount} filas (origen: ${br.sourceCount}) ${br.dbCount === br.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  const bhf = await seedBotHistorial(client, 'bot_historial_facturas', 'bot_historial_facturas', [
    { col: 'cliente', get: d => nn(d.cliente) },
    { col: 'tipo', get: d => nn(d.tipo) },
  ]);
  console.log(`bot_historial_facturas: ${bhf.dbCount} filas (origen: ${bhf.sourceCount}) ${bhf.dbCount === bhf.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  const bhr = await seedBotHistorial(client, 'bot_historial_recaudos', 'bot_historial_recaudos', [
    { col: 'factura_no', get: d => (d.facturaNo === undefined || d.facturaNo === null) ? null : String(d.facturaNo) },
  ]);
  console.log(`bot_historial_recaudos: ${bhr.dbCount} filas (origen: ${bhr.sourceCount}) ${bhr.dbCount === bhr.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  const se = await seedSeguimientoEmpresas(client);
  console.log(`seguimiento_empresas: ${se.dbCount} filas (origen: ${se.sourceCount}) ${se.dbCount === se.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  const ch = await seedChats(client);
  console.log(`chats: ${ch.chats.dbCount} filas (origen: ${ch.chats.sourceCount}) ${ch.chats.dbCount === ch.chats.sourceCount ? 'OK' : 'MISMATCH!!'}`);
  console.log(`chat_mensajes: ${ch.mensajes.dbCount} filas (origen: ${ch.mensajes.sourceCount}) ${ch.mensajes.dbCount === ch.mensajes.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
