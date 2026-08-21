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
const SCHEMA_FILE = join(__dirname, 'sql', '005_metas_productos_comerciales_usuarios.sql');
const SENTINEL_ID = 'PRODUCT_TOTALS_OVERRIDE';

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
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
}

async function seedMetas(client) {
  const local = Object.entries(loadCollection('metas')).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_metas')).map(([id, doc]) => ({ id, doc, environment: 'international' }));
  const rows = [...local, ...intl];
  for (const { id, doc, environment } of rows) {
    await client.query(
      `INSERT INTO metas (id, environment, mes, anio, tipo, valor, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET environment=EXCLUDED.environment, mes=EXCLUDED.mes, anio=EXCLUDED.anio,
         tipo=EXCLUDED.tipo, valor=EXCLUDED.valor, created_at=EXCLUDED.created_at`,
      [id, environment, doc.mes, doc.anio, doc.tipo, doc.valor, extractDate(doc.createdAt)]
    );
  }
  const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM metas');
  return { sourceCount: rows.length, dbCount: c[0].n };
}

async function insertTotalesOverride(client, doc, entidad, environment) {
  if (!doc?.proyeccion) return 0;
  let n = 0;
  for (const [periodo, val] of Object.entries(doc.proyeccion)) {
    const m = periodo.match(/^(\d{4})_(.+)$/);
    if (!m || !val || typeof val !== 'object' || typeof val.total !== 'number') continue;
    const [, anio, mes] = m;
    await client.query(
      `INSERT INTO totales_override (entidad, environment, anio, mes, valor)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (entidad, environment, anio, mes) DO UPDATE SET valor = EXCLUDED.valor`,
      [entidad, environment, anio, mes, val.total]
    );
    n++;
  }
  return n;
}

async function seedProductosProyeccion(client) {
  const local = Object.entries(loadCollection('proyecciones_productos')).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_proyecciones_productos')).map(([id, doc]) => ({ id, doc, environment: 'international' }));
  const all = [...local, ...intl];

  let sentinelRows = 0, mensual = 0;
  const real = [];
  for (const { id, doc, environment } of all) {
    if (id === SENTINEL_ID) {
      sentinelRows += await insertTotalesOverride(client, doc, 'productos_proyeccion', environment);
      continue;
    }
    real.push({ id, doc, environment });
  }

  for (const { id, doc, environment } of real) {
    await client.query(
      `INSERT INTO productos_proyeccion (id, environment, nombre, ticket_promedio, created_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET environment=EXCLUDED.environment, nombre=EXCLUDED.nombre,
         ticket_promedio=EXCLUDED.ticket_promedio, created_at=EXCLUDED.created_at`,
      [id, environment, nn(doc.nombre), doc.ticketPromedio ?? null, extractDate(doc.createdAt)]
    );
    for (const [periodo, val] of Object.entries(doc.proyeccion || {})) {
      if (!val || typeof val !== 'object') continue;
      await client.query(
        `INSERT INTO producto_proyeccion_mensual (producto_id, periodo, cantidad, real, meta, total, probabilidad)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (producto_id, periodo) DO UPDATE SET
           cantidad=EXCLUDED.cantidad, real=EXCLUDED.real, meta=EXCLUDED.meta, total=EXCLUDED.total, probabilidad=EXCLUDED.probabilidad`,
        [id, periodo, val.cantidad ?? null, val.real ?? null, val.meta ?? null, val.total ?? null, val.probabilidad ?? null]
      );
      mensual++;
    }
  }

  const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM productos_proyeccion');
  return { sourceCount: real.length, dbCount: c[0].n, sentinelRows, mensual };
}

async function seedDatosComerciales(client) {
  const local = Object.entries(loadCollection('datos_comerciales')).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_datos_comerciales')).map(([id, doc]) => ({ id, doc, environment: 'international' }));
  const rows = [...local, ...intl];
  for (const { id, doc, environment } of rows) {
    await client.query(
      `INSERT INTO datos_comerciales (id, environment, empresa, sector, fecha_contacto, etapa, valor_negocio, fecha_reunion, comercial, observaciones, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO UPDATE SET environment=EXCLUDED.environment, empresa=EXCLUDED.empresa, sector=EXCLUDED.sector,
         fecha_contacto=EXCLUDED.fecha_contacto, etapa=EXCLUDED.etapa, valor_negocio=EXCLUDED.valor_negocio,
         fecha_reunion=EXCLUDED.fecha_reunion, comercial=EXCLUDED.comercial, observaciones=EXCLUDED.observaciones, created_at=EXCLUDED.created_at`,
      [id, environment, nn(doc.empresa), nn(doc.sector), extractDate(doc.fechaContacto), nn(doc.etapa),
       doc.valorNegocio ?? null, extractDate(doc.fechaReunion), nn(doc.comercial), nn(doc.observaciones), extractDate(doc.createdAt)]
    );
  }
  const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM datos_comerciales');
  return { sourceCount: rows.length, dbCount: c[0].n };
}

async function seedAllowedUsers(client) {
  const data = loadCollection('allowed_users');
  const rows = Object.entries(data);
  for (const [id, doc] of rows) {
    await client.query(
      `INSERT INTO allowed_users (id, email, modify_local, modify_international, is_cotizador, role, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET email=EXCLUDED.email, modify_local=EXCLUDED.modify_local,
         modify_international=EXCLUDED.modify_international, is_cotizador=EXCLUDED.is_cotizador,
         role=EXCLUDED.role, created_at=EXCLUDED.created_at`,
      [id, doc.email ?? id, !!doc.modifyLocal, !!doc.modifyInternational, !!doc.isCotizador, nn(doc.role ?? doc.Role), extractDate(doc.createdAt)]
    );
  }
  const { rows: c } = await client.query('SELECT COUNT(*)::int AS n FROM allowed_users');
  return { sourceCount: rows.length, dbCount: c[0].n };
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log('Conectado a PostgreSQL (Neon staging).\n');

  console.log('Aplicando schema (005_metas_productos_comerciales_usuarios.sql)...');
  await client.query(readFileSync(SCHEMA_FILE, 'utf8'));
  console.log('Schema aplicado.\n');

  const m = await seedMetas(client);
  console.log(`metas: ${m.dbCount} filas (origen: ${m.sourceCount}) ${m.dbCount === m.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  const p = await seedProductosProyeccion(client);
  console.log(`productos_proyeccion: ${p.dbCount} filas (origen: ${p.sourceCount} reales + 1 sentinela excluido) ${p.dbCount === p.sourceCount ? 'OK' : 'MISMATCH!!'}`);
  console.log(`  producto_proyeccion_mensual: ${p.mensual} filas | totales_override (del sentinela): ${p.sentinelRows} filas`);

  const d = await seedDatosComerciales(client);
  console.log(`datos_comerciales: ${d.dbCount} filas (origen: ${d.sourceCount}) ${d.dbCount === d.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  const u = await seedAllowedUsers(client);
  console.log(`allowed_users: ${u.dbCount} filas (origen: ${u.sourceCount}) ${u.dbCount === u.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
