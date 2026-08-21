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
const SCHEMA_FILE = join(__dirname, 'sql', '004_proyectos.sql');
const DRIFT_SCHEMA_FILE = join(__dirname, 'sql', '006b_ampliaciones_drift_proyectos.sql');
const SENTINEL_ID = 'PROJECT_TOTALS_OVERRIDE';

function loadCollection(name) {
  const file = join(BACKUP_DUMP_DIR, `${name}.json`);
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8'));
}

function extractDate(v) {
  if (v && typeof v === 'object' && v.__type === 'timestamp') return v.value;
  return null;
}

function nn(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && (v.trim() === '' || v.trim().toLowerCase() === 'undefined')) return null;
  return v;
}

const YEAR_RE = /^\d{4}$/;

async function insertTotalesOverride(client, doc, entidad, environment) {
  if (!doc?.proyeccion) return 0;
  let n = 0;
  for (const [key, val] of Object.entries(doc.proyeccion)) {
    if (YEAR_RE.test(key) && val && typeof val === 'object') {
      for (const [mes, valor] of Object.entries(val)) {
        if (typeof valor !== 'number') continue;
        await client.query(
          `INSERT INTO totales_override (entidad, environment, anio, mes, valor)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (entidad, environment, anio, mes) DO UPDATE SET valor = EXCLUDED.valor`,
          [entidad, environment, key, mes, valor]
        );
        n++;
      }
    }
    // claves planas (proyeccion.<mes> sin año) en el sentinela también se ignoran, mismo criterio que en proyectos reales
  }
  return n;
}

async function insertProyeccionMensual(client, proyectoId, doc) {
  const proyeccion = doc.proyeccion || {};
  const probabilidades = doc.probabilidades || {};
  let n = 0;
  for (const [anio, meses] of Object.entries(proyeccion)) {
    if (!YEAR_RE.test(anio) || typeof meses !== 'object') continue; // ignora forma legado plana, ya decidido
    for (const [mes, valor] of Object.entries(meses)) {
      if (typeof valor !== 'number') continue;
      const prob = probabilidades?.[anio]?.[mes];
      await client.query(
        `INSERT INTO proyecto_proyeccion_mensual (proyecto_id, anio, mes, valor_proyectado, probabilidad)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (proyecto_id, anio, mes) DO UPDATE SET
           valor_proyectado = EXCLUDED.valor_proyectado, probabilidad = EXCLUDED.probabilidad`,
        [proyectoId, anio, mes, valor, typeof prob === 'number' ? prob : null]
      );
      n++;
    }
  }
  return n;
}

async function insertAlcances(client, proyectoId, doc) {
  let n = 0;
  for (const item of doc.alcances || []) {
    if (!item?.id) continue;
    await client.query(
      `INSERT INTO proyecto_alcances (proyecto_id, item_id, descripcion, pdf_archivo, fecha_inicio, costo)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (proyecto_id, item_id) DO UPDATE SET
         descripcion=EXCLUDED.descripcion, pdf_archivo=EXCLUDED.pdf_archivo,
         fecha_inicio=EXCLUDED.fecha_inicio, costo=EXCLUDED.costo`,
      [proyectoId, item.id, nn(item.descripcion), nn(item.pdfArchivo), extractDate(item.fechaInicio), item.costo ?? null]
    );
    n++;
  }
  return n;
}

async function insertVisitas(client, proyectoId, doc) {
  let n = 0;
  for (const item of doc.trazabilidad || []) {
    if (!item?.id) continue;
    await client.query(
      `INSERT INTO proyecto_visitas (proyecto_id, item_id, fecha, ubicacion, descripcion, medio)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (proyecto_id, item_id) DO UPDATE SET
         fecha=EXCLUDED.fecha, ubicacion=EXCLUDED.ubicacion, descripcion=EXCLUDED.descripcion, medio=EXCLUDED.medio`,
      [proyectoId, item.id, extractDate(item.fecha), nn(item.ubicacion), nn(item.descripcion), nn(item.medio)]
    );
    n++;
  }
  return n;
}

async function insertEntregas(client, proyectoId, doc) {
  const entregasMap = doc.entregasMap || {};
  const legacyKeys = ['entrega1', 'entrega2', 'entrega3'];
  let n = 0;

  async function insertList(faseKey, items) {
    for (const item of items || []) {
      if (!item?.id) continue;
      await client.query(
        `INSERT INTO proyecto_entregas (proyecto_id, item_id, fase_key, descripcion, completado, fecha)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (proyecto_id, item_id) DO UPDATE SET
           fase_key=EXCLUDED.fase_key, descripcion=EXCLUDED.descripcion,
           completado=EXCLUDED.completado, fecha=EXCLUDED.fecha`,
        [proyectoId, item.id, faseKey, nn(item.descripcion), !!item.completado, extractDate(item.fecha)]
      );
      n++;
    }
  }

  // entregasMap es la fuente vigente; los arrays legado solo se usan para claves que entregasMap no tiene
  for (const [faseKey, items] of Object.entries(entregasMap)) {
    await insertList(faseKey, items);
  }
  for (const legacyKey of legacyKeys) {
    if (Object.prototype.hasOwnProperty.call(entregasMap, legacyKey)) continue; // ya cubierto arriba, evita duplicar
    await insertList(legacyKey, doc[legacyKey]);
  }
  return n;
}

function normalizeForCompare(obj) {
  if (Array.isArray(obj)) return obj.map(normalizeForCompare);
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, normalizeForCompare(v)]));
  }
  return obj;
}

async function seedProyectos(client) {
  const localData = loadCollection('proyectos');
  const local = Object.entries(localData).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_proyectos')).map(([id, doc]) => {
    // Colisión de id entre proyectos/int_proyectos: normalmente son el mismo registro compartido
    // (mismo contenido, ver módulo de catálogos/empresas), PERO en proyectos se encontraron 3 casos
    // donde son proyectos REALES DISTINTOS que por azar comparten id de documento de Firestore. Si el
    // contenido difiere, se desambigua con sufijo "__intl" para que ninguno sobrescriba al otro.
    if (id !== SENTINEL_ID && id in localData && JSON.stringify(normalizeForCompare(doc)) !== JSON.stringify(normalizeForCompare(localData[id]))) {
      return { id: `${id}__intl`, doc, environment: 'international' };
    }
    return { id, doc, environment: 'international' };
  });
  const all = [...local, ...intl];

  const { rows: empresaRows } = await client.query('SELECT id FROM empresas');
  const empresaIds = new Set(empresaRows.map(r => r.id));
  let nulledEmpresaId = 0;

  let sentinelRows = 0, skippedOrphan = 0, alcances = 0, visitas = 0, entregas = 0, proyecciones = 0;
  const realProjects = [];

  for (const { id, doc, environment } of all) {
    if (id === SENTINEL_ID) {
      sentinelRows += await insertTotalesOverride(client, doc, 'proyectos', environment);
      continue;
    }
    realProjects.push({ id, doc, environment });
  }

  for (const { id, doc, environment } of realProjects) {
    const createdAt = extractDate(doc.createdAt);
    let empresaId = nn(doc.empresaId);
    if (empresaId && !empresaIds.has(empresaId)) {
      console.warn(`   proyecto ${id} (${environment}) "${doc.nombre}": empresa_id ${empresaId} no existe, se migra con empresa_id = NULL`);
      empresaId = null;
      nulledEmpresaId++;
    }
    try {
      await client.query(
        `INSERT INTO proyectos (
           id, environment, nombre, empresa_id, cliente_id, categoria_id, estado, estado_cotizacion,
           etapa_actual, fase_actual, etapa_guardada, fase_guardada, costo, valor_aproximado, valor_final,
           porcentaje_cierre, margen_cotizacion, trm_cotizacion, observaciones_cotizacion, descripcion,
           fecha_inicio, comercial, linea, kickoff_pdf, identificacion,
           propuesta_tipo, propuesta_pdf_archivo, propuesta_pdf_archivos, propuesta_archivos_comercial,
           propuesta_costo_aproximado, cierre_precio_final, cierre_contrato_pdf, cierre_porcentaje_facturacion,
           cierre_porcentajes_distribucion, fases_orden, fechas_fases, metadata_fases, cotizacion,
           ultima_revision_bot, created_at, facturas_embebidas, recaudos_embebidos
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,
           $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,
           $41,$42
         )
         ON CONFLICT (id) DO UPDATE SET
           environment=EXCLUDED.environment, nombre=EXCLUDED.nombre, empresa_id=EXCLUDED.empresa_id,
           cliente_id=EXCLUDED.cliente_id, categoria_id=EXCLUDED.categoria_id, estado=EXCLUDED.estado,
           estado_cotizacion=EXCLUDED.estado_cotizacion, etapa_actual=EXCLUDED.etapa_actual,
           fase_actual=EXCLUDED.fase_actual, etapa_guardada=EXCLUDED.etapa_guardada,
           fase_guardada=EXCLUDED.fase_guardada, costo=EXCLUDED.costo, valor_aproximado=EXCLUDED.valor_aproximado,
           valor_final=EXCLUDED.valor_final, porcentaje_cierre=EXCLUDED.porcentaje_cierre,
           margen_cotizacion=EXCLUDED.margen_cotizacion, trm_cotizacion=EXCLUDED.trm_cotizacion,
           observaciones_cotizacion=EXCLUDED.observaciones_cotizacion, descripcion=EXCLUDED.descripcion,
           fecha_inicio=EXCLUDED.fecha_inicio, comercial=EXCLUDED.comercial, linea=EXCLUDED.linea,
           kickoff_pdf=EXCLUDED.kickoff_pdf, identificacion=EXCLUDED.identificacion,
           propuesta_tipo=EXCLUDED.propuesta_tipo, propuesta_pdf_archivo=EXCLUDED.propuesta_pdf_archivo,
           propuesta_pdf_archivos=EXCLUDED.propuesta_pdf_archivos,
           propuesta_archivos_comercial=EXCLUDED.propuesta_archivos_comercial,
           propuesta_costo_aproximado=EXCLUDED.propuesta_costo_aproximado,
           cierre_precio_final=EXCLUDED.cierre_precio_final, cierre_contrato_pdf=EXCLUDED.cierre_contrato_pdf,
           cierre_porcentaje_facturacion=EXCLUDED.cierre_porcentaje_facturacion,
           cierre_porcentajes_distribucion=EXCLUDED.cierre_porcentajes_distribucion,
           fases_orden=EXCLUDED.fases_orden, fechas_fases=EXCLUDED.fechas_fases,
           metadata_fases=EXCLUDED.metadata_fases, cotizacion=EXCLUDED.cotizacion,
           ultima_revision_bot=EXCLUDED.ultima_revision_bot, created_at=EXCLUDED.created_at,
           facturas_embebidas=EXCLUDED.facturas_embebidas, recaudos_embebidos=EXCLUDED.recaudos_embebidos`,
        [
          id, environment, nn(doc.nombre), empresaId, nn(doc.clienteId), nn(doc.categoriaId),
          nn(doc.estado), nn(doc.estadoCotizacion), doc.etapaActual, doc.faseActual,
          nn(doc.etapaGuardada), nn(doc.faseGuardada), doc.costo ?? 0, doc.valorAproximado ?? 0,
          doc.valorFinal ?? 0, doc.porcentajeCierre ?? null, doc.margenCotizacion ?? null,
          doc.trmCotizacion ?? null, nn(doc.observacionesCotizacion), nn(doc.descripcion),
          extractDate(doc.fechaInicio) ?? (typeof doc.fechaInicio === 'string' ? doc.fechaInicio : null),
          nn(doc.comercial), nn(doc.linea), nn(doc.kickoffPdf), nn(doc.identificacion),
          nn(doc.propuesta?.tipo), nn(doc.propuesta?.pdfArchivo),
          doc.propuesta?.pdfArchivos ? JSON.stringify(doc.propuesta.pdfArchivos) : null,
          doc.propuesta?.archivosComercial ? JSON.stringify(doc.propuesta.archivosComercial) : null,
          doc.propuesta?.costoAproximado ?? null,
          doc.cierre?.precioFinal ?? null, nn(doc.cierre?.contratoPdf),
          doc.cierre?.porcentajeFacturacion ?? null,
          doc.cierre?.porcentajesDistribucion ? JSON.stringify(doc.cierre.porcentajesDistribucion) : null,
          doc.fasesOrden ? JSON.stringify(doc.fasesOrden) : null,
          doc.fechasFases ? JSON.stringify(doc.fechasFases) : null,
          doc.metadataFases ? JSON.stringify(doc.metadataFases) : null,
          doc.cotizacion ? JSON.stringify(doc.cotizacion) : null,
          extractDate(doc.ultimaRevisionBot), createdAt,
          Array.isArray(doc.facturas) && doc.facturas.length > 0 ? JSON.stringify(doc.facturas) : null,
          Array.isArray(doc.recaudos) && doc.recaudos.length > 0 ? JSON.stringify(doc.recaudos) : null,
        ]
      );
    } catch (e) {
      if (e.code === '23503') {
        skippedOrphan++;
        console.warn(`   proyecto ${id} (${environment}) tiene una referencia inválida (empresa/cliente/categoria) — omitido: ${e.detail}`);
        continue;
      }
      throw e;
    }

    alcances += await insertAlcances(client, id, doc);
    visitas += await insertVisitas(client, id, doc);
    entregas += await insertEntregas(client, id, doc);
    proyecciones += await insertProyeccionMensual(client, id, doc);
  }

  const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS n FROM proyectos`);
  // dedup por id de Postgres: proyectos verdaderamente compartidos entre local/int_ (mismo contenido,
  // no colisión) usan el mismo id y colapsan a una sola fila — no es pérdida, ver normalizeForCompare arriba.
  return {
    sourceCount: new Set(realProjects.map(p => p.id)).size,
    dbCount: countRows[0].n,
    skippedOrphan,
    nulledEmpresaId,
    sentinelRows,
    alcances, visitas, entregas, proyecciones,
  };
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log('Conectado a PostgreSQL (Neon staging).\n');

  console.log('Aplicando schema (004_proyectos.sql)...');
  await client.query(readFileSync(SCHEMA_FILE, 'utf8'));
  console.log('Aplicando ampliaciones de drift (006_ampliaciones_drift.sql)...');
  await client.query(readFileSync(DRIFT_SCHEMA_FILE, 'utf8'));
  console.log('Schema aplicado (incluye ALTER TABLE facturas para la FK diferida a proyectos).\n');

  console.log('Sembrando proyectos y tablas hijas...');
  const r = await seedProyectos(client);
  const expected = r.sourceCount - r.skippedOrphan;
  console.log(`  proyectos: ${r.dbCount} filas en Postgres (origen: ${r.sourceCount} reales + 1 sentinela excluido, omitidos por FK: ${r.skippedOrphan}, con empresa_id puesto en NULL: ${r.nulledEmpresaId}) ${r.dbCount === expected ? 'OK' : 'MISMATCH!!'}`);
  console.log(`  totales_override (del sentinela): ${r.sentinelRows} filas`);
  console.log(`  proyecto_alcances: ${r.alcances} filas`);
  console.log(`  proyecto_visitas: ${r.visitas} filas`);
  console.log(`  proyecto_entregas: ${r.entregas} filas`);
  console.log(`  proyecto_proyeccion_mensual: ${r.proyecciones} filas`);

  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
