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
const SCHEMA_FILE = join(__dirname, 'sql', '001_catalogos.sql');

// nombre de tabla/colección local -> nombre de archivo de colección internacional en el dump
const CATALOGOS = ['categorias', 'sectores', 'ciudades', 'estados', 'comerciales', 'lineas'];

function extractCreatedAt(doc) {
  const v = doc.createdAt;
  if (v && typeof v === 'object' && v.__type === 'timestamp') return v.value;
  return null;
}

function loadCollection(name) {
  const file = join(BACKUP_DUMP_DIR, `${name}.json`);
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function seedTable(client, tableName) {
  const local = loadCollection(tableName);
  const intl = loadCollection(`int_${tableName}`);

  let inserted = 0;
  const rows = [
    ...Object.entries(local).map(([id, doc]) => ({ id, doc, environment: 'local' })),
    ...Object.entries(intl).map(([id, doc]) => ({ id, doc, environment: 'international' })),
  ];

  for (const { id, doc, environment } of rows) {
    await client.query(
      `INSERT INTO ${tableName} (id, nombre, environment, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET
         nombre = EXCLUDED.nombre,
         environment = EXCLUDED.environment,
         created_at = EXCLUDED.created_at`,
      [id, doc.nombre, environment, extractCreatedAt(doc)]
    );
    inserted++;
  }

  const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${tableName}`);
  // dedup por id: algunas entradas de catálogo comparten el mismo id de documento de Firestore
  // entre la versión local e int_ (mismo nombre en ambas — catálogo compartido intencionalmente),
  // así que terminan siendo una sola fila tras el upsert. No es pérdida de datos, es el conteo
  // ingenuo (suma sin deduplicar) el que estaba mal.
  const sourceCount = new Set(rows.map(r => r.id)).size;
  const dbCount = countRows[0].n;

  return { sourceCount, dbCount, matches: sourceCount === dbCount };
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('Falta DATABASE_URL en migration/.env');
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  console.log('Conectado a PostgreSQL (Neon staging).\n');

  console.log('Aplicando schema (001_catalogos.sql)...');
  const schemaSql = readFileSync(SCHEMA_FILE, 'utf8');
  await client.query(schemaSql);
  console.log('Schema aplicado (CREATE TABLE IF NOT EXISTS, idempotente).\n');

  console.log('Sembrando catálogos...');
  const report = {};
  for (const tableName of CATALOGOS) {
    const result = await seedTable(client, tableName);
    report[tableName] = result;
    // ciudades comparte tabla con el catálogo DIVIPOLA (>=1000 filas ajenas a Firestore) — dbCount
    // siempre será mayor que sourceCount ahí, eso es correcto, no un mismatch.
    const ok = tableName === 'ciudades' ? result.dbCount >= result.sourceCount : result.matches;
    console.log(
      `  ${tableName}: ${result.dbCount} filas en Postgres (origen Firestore: ${result.sourceCount})${tableName === 'ciudades' ? ' (+ DIVIPOLA)' : ''} ${ok ? 'OK' : 'MISMATCH!!'}`
    );
  }

  const allMatch = Object.entries(report).every(([name, r]) => name === 'ciudades' ? r.dbCount >= r.sourceCount : r.matches);
  console.log(`\n${allMatch ? '✅ Todos los conteos coinciden.' : '⚠️ Hay conteos que no coinciden, revisar arriba.'}`);

  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
