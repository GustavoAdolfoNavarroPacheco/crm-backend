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
const SCHEMA_FILE = join(__dirname, 'sql', '002_empresas_clientes.sql');
const DRIFT_SCHEMA_FILE = join(__dirname, 'sql', '006_ampliaciones_drift.sql');

function bool(v) {
  if (v === undefined || v === null) return null;
  return !!v;
}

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
  // vacío/undefined -> null; no se inventan valores
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
}

async function seedEmpresas(client) {
  const local = Object.entries(loadCollection('empresas')).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_empresas')).map(([id, doc]) => ({ id, doc, environment: 'international' }));
  const rows = [...local, ...intl];

  let nulledFkCount = 0;
  for (const { id, doc, environment } of rows) {
    let sectorId = nn(doc.sector);
    let ciudadId = nn(doc.ciudad);
    // reintenta hasta 2 veces, poniendo en NULL el/los campo(s) de FK que resulten inválidos
    // (dato sucio real, ej. ciudad="España" — un país, no una ciudad) en vez de perder la empresa
    // entera y en cascada sus clientes/facturas/proyectos.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await client.query(
          `INSERT INTO empresas (
             id, environment, nombre, razon_social, nit, sector_id, ciudad_id,
             facturacion_anual, porcentaje_tecnologia, cantidad_empleados,
             estado, contacto, rut_archivo, camara_comercio_archivo, inscripcion_cliente_archivo, created_at,
             avance_guardado, conexion, cotizado, departamento, pais, pitch, primer_mensaje, reunion, whatsapp
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
           ON CONFLICT (id) DO UPDATE SET
             environment = EXCLUDED.environment, nombre = EXCLUDED.nombre, razon_social = EXCLUDED.razon_social,
             nit = EXCLUDED.nit, sector_id = EXCLUDED.sector_id, ciudad_id = EXCLUDED.ciudad_id,
             facturacion_anual = EXCLUDED.facturacion_anual, porcentaje_tecnologia = EXCLUDED.porcentaje_tecnologia,
             cantidad_empleados = EXCLUDED.cantidad_empleados,
             estado = EXCLUDED.estado, contacto = EXCLUDED.contacto, rut_archivo = EXCLUDED.rut_archivo,
             camara_comercio_archivo = EXCLUDED.camara_comercio_archivo,
             inscripcion_cliente_archivo = EXCLUDED.inscripcion_cliente_archivo, created_at = EXCLUDED.created_at,
             avance_guardado = EXCLUDED.avance_guardado, conexion = EXCLUDED.conexion, cotizado = EXCLUDED.cotizado,
             departamento = EXCLUDED.departamento, pais = EXCLUDED.pais, pitch = EXCLUDED.pitch,
             primer_mensaje = EXCLUDED.primer_mensaje, reunion = EXCLUDED.reunion, whatsapp = EXCLUDED.whatsapp`,
          [
            id, environment, nn(doc.nombre), nn(doc.razonSocial), nn(doc.nit), sectorId, ciudadId,
            doc.facturacionAnual ?? null, doc.porcentajeTecnologia ?? null, doc.cantidadEmpleados ?? null,
            nn(doc.estado), nn(doc.contacto), nn(doc.rutArchivo),
            nn(doc.camaraComercioArchivo), nn(doc.inscripcionClienteArchivo), extractDate(doc.createdAt),
            bool(doc.avanceGuardado), bool(doc.conexion), bool(doc.cotizado), nn(doc.departamento), nn(doc.pais),
            bool(doc.pitch), bool(doc.primerMensaje), bool(doc.reunion), bool(doc.whatsapp),
          ]
        );
        break;
      } catch (e) {
        if (e.code === '23503' && e.constraint === 'empresas_sector_id_fkey' && sectorId !== null) {
          console.warn(`   empresa ${id} (${environment}): sector_id inválido "${sectorId}" — se guarda en NULL (valor original preservado en el respaldo JSON)`);
          sectorId = null;
          nulledFkCount++;
        } else if (e.code === '23503' && e.constraint === 'empresas_ciudad_id_fkey' && ciudadId !== null) {
          console.warn(`   empresa ${id} (${environment}): ciudad_id inválido "${ciudadId}" — se guarda en NULL (valor original preservado en el respaldo JSON)`);
          ciudadId = null;
          nulledFkCount++;
        } else {
          throw e;
        }
      }
    }
  }

  const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS n FROM empresas`);
  // dedup por id: algunas empresas están intencionalmente compartidas entre local/int_ con el mismo
  // id y contenido idéntico — colapsan a una sola fila, no es pérdida (ver 006_ampliaciones_drift.sql).
  return { sourceCount: new Set(rows.map(r => r.id)).size, dbCount: countRows[0].n, nulledFkCount };
}

async function seedClientes(client) {
  const local = Object.entries(loadCollection('clientes')).map(([id, doc]) => ({ id, doc, environment: 'local' }));
  const intl = Object.entries(loadCollection('int_clientes')).map(([id, doc]) => ({ id, doc, environment: 'international' }));
  const rows = [...local, ...intl];

  let skippedOrphan = 0;
  for (const { id, doc, environment } of rows) {
    try {
      await client.query(
        `INSERT INTO clientes (
           id, environment, empresa_id, nombre, nombre_facturacion, contacto, celular, cargo, cedula,
           correo, rol, observaciones, rut_archivo, camara_comercio_archivo, inscripcion_cliente_archivo, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (id) DO UPDATE SET
           environment = EXCLUDED.environment, empresa_id = EXCLUDED.empresa_id, nombre = EXCLUDED.nombre,
           nombre_facturacion = EXCLUDED.nombre_facturacion, contacto = EXCLUDED.contacto, celular = EXCLUDED.celular,
           cargo = EXCLUDED.cargo, cedula = EXCLUDED.cedula, correo = EXCLUDED.correo, rol = EXCLUDED.rol,
           observaciones = EXCLUDED.observaciones, rut_archivo = EXCLUDED.rut_archivo,
           camara_comercio_archivo = EXCLUDED.camara_comercio_archivo,
           inscripcion_cliente_archivo = EXCLUDED.inscripcion_cliente_archivo, created_at = EXCLUDED.created_at`,
        [
          id, environment, doc.empresaId, nn(doc.nombre), nn(doc.nombreFacturacion), nn(doc.contacto),
          nn(doc.celular), nn(doc.cargo), nn(doc.cedula), nn(doc.correo), nn(doc.rol), nn(doc.observaciones),
          nn(doc.rutArchivo), nn(doc.camaraComercioArchivo), nn(doc.inscripcionClienteArchivo), extractDate(doc.createdAt),
        ]
      );
    } catch (e) {
      if (e.code === '23503') { // foreign_key_violation
        skippedOrphan++;
        console.warn(`   cliente ${id} (${environment}) referencia empresa_id inexistente: ${doc.empresaId} — omitido`);
      } else {
        throw e;
      }
    }
  }

  const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS n FROM clientes`);
  return { sourceCount: new Set(rows.map(r => r.id)).size, dbCount: countRows[0].n, skippedOrphan };
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log('Conectado a PostgreSQL (Neon staging).\n');

  console.log('Aplicando schema (002_empresas_clientes.sql)...');
  await client.query(readFileSync(SCHEMA_FILE, 'utf8'));
  console.log('Aplicando ampliaciones de drift (006_ampliaciones_drift.sql)...');
  await client.query(readFileSync(DRIFT_SCHEMA_FILE, 'utf8'));
  console.log('Schema aplicado.\n');

  console.log('Sembrando empresas...');
  const empResult = await seedEmpresas(client);
  console.log(`  empresas: ${empResult.dbCount} filas en Postgres (origen Firestore: ${empResult.sourceCount}, FKs inválidas puestas en NULL: ${empResult.nulledFkCount}) ${empResult.dbCount === empResult.sourceCount ? 'OK' : 'MISMATCH!!'}`);

  console.log('\nSembrando clientes...');
  const cliResult = await seedClientes(client);
  const expectedCli = cliResult.sourceCount - cliResult.skippedOrphan;
  console.log(`  clientes: ${cliResult.dbCount} filas en Postgres (origen Firestore: ${cliResult.sourceCount}, omitidos por FK huérfana: ${cliResult.skippedOrphan}) ${cliResult.dbCount === expectedCli ? 'OK' : 'MISMATCH!!'}`);

  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
