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
const SCHEMA_FILE = join(__dirname, 'sql', '003_facturas_recaudos.sql');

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

function numeroAsText(v) {
  // numeroFactura/numeroRecaudo vienen mezclados como number y string en Firestore; se normalizan a texto
  if (v === undefined || v === null) return null;
  return String(v).trim() || null;
}

async function seedFacturas(client) {
  const local = Object.entries(loadCollection('facturas')).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_facturas')).map(([id, doc]) => ({ id, doc, environment: 'international' }));
  const rows = [...local, ...intl];

  let skippedOrphan = 0;
  for (const { id, doc, environment } of rows) {
    const createdAt = extractDate(doc.createdAt) ?? extractDate(doc.creado);
    try {
      await client.query(
        `INSERT INTO facturas (
           id, environment, empresa_id, cliente_id, mes, anio, fecha, comercial, linea, nit,
           empresa_nombre, descripcion, cantidad, precio_unitario, valor_total, numero_factura,
           tipo, created_at, actualizado
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
         ON CONFLICT (id) DO UPDATE SET
           environment=EXCLUDED.environment, empresa_id=EXCLUDED.empresa_id, cliente_id=EXCLUDED.cliente_id,
           mes=EXCLUDED.mes, anio=EXCLUDED.anio, fecha=EXCLUDED.fecha, comercial=EXCLUDED.comercial,
           linea=EXCLUDED.linea, nit=EXCLUDED.nit, empresa_nombre=EXCLUDED.empresa_nombre,
           descripcion=EXCLUDED.descripcion, cantidad=EXCLUDED.cantidad, precio_unitario=EXCLUDED.precio_unitario,
           valor_total=EXCLUDED.valor_total, numero_factura=EXCLUDED.numero_factura, tipo=EXCLUDED.tipo,
           created_at=EXCLUDED.created_at, actualizado=EXCLUDED.actualizado`,
        [
          id, environment, doc.empresaId, nn(doc.clienteId), nn(doc.mes), nn(doc['año']),
          extractDate(doc.fecha), nn(doc.comercial), nn(doc.linea), nn(doc.nit), doc.empresaNombre,
          nn(doc.descripcion), doc.cantidad ?? null, doc.precioUnitario ?? null,
          doc.valorTotal ?? doc[' Vlr Total '] ?? 0, numeroAsText(doc.numeroFactura), nn(doc.tipo),
          createdAt, extractDate(doc.actualizado),
        ]
      );
    } catch (e) {
      if (e.code === '23503') {
        skippedOrphan++;
        console.warn(`   factura ${id} (${environment}) referencia empresa_id inexistente: ${doc.empresaId} — omitida`);
      } else {
        throw e;
      }
    }
  }
  const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS n FROM facturas`);
  return { sourceCount: rows.length, dbCount: countRows[0].n, skippedOrphan };
}

async function seedRecaudos(client) {
  const local = Object.entries(loadCollection('recaudos')).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_recaudos')).map(([id, doc]) => ({ id, doc, environment: 'international' }));
  const rows = [...local, ...intl];

  for (const { id, doc, environment } of rows) {
    await client.query(
      `INSERT INTO recaudos (
         id, environment, numero_factura, numero_recaudo, fecha, valor, empresa_nombre, nit,
         comercial, linea, metodo_pago, comentario, fuente, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO UPDATE SET
         environment=EXCLUDED.environment, numero_factura=EXCLUDED.numero_factura,
         numero_recaudo=EXCLUDED.numero_recaudo, fecha=EXCLUDED.fecha, valor=EXCLUDED.valor,
         empresa_nombre=EXCLUDED.empresa_nombre, nit=EXCLUDED.nit, comercial=EXCLUDED.comercial,
         linea=EXCLUDED.linea, metodo_pago=EXCLUDED.metodo_pago, comentario=EXCLUDED.comentario,
         fuente=EXCLUDED.fuente, created_at=EXCLUDED.created_at`,
      [
        id, environment, numeroAsText(doc.numeroFactura), numeroAsText(doc.numeroRecaudo),
        extractDate(doc.fecha), doc.valor ?? 0, doc.empresaNombre, nn(doc.nit), nn(doc.comercial),
        nn(doc.linea), nn(doc.metodoPago), nn(doc.comentario), nn(doc.fuente), extractDate(doc.createdAt),
      ]
    );
  }
  const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS n FROM recaudos`);
  return { sourceCount: rows.length, dbCount: countRows[0].n };
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log('Conectado a PostgreSQL (Neon staging).\n');

  console.log('Aplicando schema (003_facturas_recaudos.sql)...');
  await client.query(readFileSync(SCHEMA_FILE, 'utf8'));
  console.log('Schema aplicado.\n');

  console.log('Sembrando facturas...');
  const f = await seedFacturas(client);
  const expectedF = f.sourceCount - f.skippedOrphan;
  console.log(`  facturas: ${f.dbCount} filas en Postgres (origen: ${f.sourceCount}, omitidas por FK huérfana: ${f.skippedOrphan}) ${f.dbCount === expectedF ? 'OK' : 'MISMATCH!!'}`);

  console.log('\nSembrando recaudos...');
  const r = await seedRecaudos(client);
  console.log(`  recaudos: ${r.dbCount} filas en Postgres (origen: ${r.sourceCount}) ${r.dbCount === r.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
