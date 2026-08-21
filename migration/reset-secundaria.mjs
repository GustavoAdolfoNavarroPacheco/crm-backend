// Respaldo V2.0, Paso 4 — "reset limpio" de la BBDD SECUNDARIA antes del reseed, según lo
// confirmado con el usuario: TRUNCATE de todo lo que viene de Firestore, para que el reseed
// deje un espejo exacto (sin filas huérfanas de refrescos anteriores).
//
// EXCEPCIÓN — `departamentos` y `ciudades`: comparten tabla con el catálogo DIVIPOLA (municipios
// oficiales de Colombia), que NO viene de Firestore y no se re-siembra en este pipeline.
//   - departamentos: 100% DIVIPOLA -> NO se toca.
//   - ciudades: 1139 filas DIVIPOLA (codigo_dane IS NOT NULL) + 8 filas del catálogo Firestore
//     (codigo_dane IS NULL) -> solo se borran las 8 filas de Firestore, DIVIPOLA queda intacto.
//
// Uso:
//   node reset-secundaria.mjs            -> dry-run (solo lee, imprime un reporte)
//   node reset-secundaria.mjs --apply    -> aplica el TRUNCATE (pide confirmar el host primero)
import { Client } from 'pg';
import { readFileSync } from 'fs';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const APPLY = process.argv.includes('--apply');

// Todo el esquema, en orden. Se aplica siempre (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT
// EXISTS, todo idempotente) para poder contar/truncar tablas nuevas (007) aunque sea la primera
// vez que corre este script contra la secundaria.
const SCHEMA_FILES = [
  '001_catalogos.sql', '001b_departamentos_ciudades.sql', '002_empresas_clientes.sql',
  '003_facturas_recaudos.sql', '004_proyectos.sql', '005_metas_productos_comerciales_usuarios.sql',
  '006_ampliaciones_drift.sql', '006b_ampliaciones_drift_proyectos.sql',
  '007_operativo_notificaciones_seguimiento_chats.sql',
];

// Todas las tablas que sí vienen de Firestore (29 tablas totales - departamentos - ciudades = 27).
const TABLES_TO_TRUNCATE = [
  'allowed_users', 'categorias', 'clientes', 'comerciales', 'datos_comerciales', 'empresas',
  'estados', 'facturas', 'lineas', 'metas', 'producto_proyeccion_mensual', 'productos_proyeccion',
  'proyecto_alcances', 'proyecto_entregas', 'proyecto_proyeccion_mensual', 'proyecto_visitas',
  'proyectos', 'recaudos', 'sectores', 'totales_override',
  'notificaciones', 'bot_revisiones', 'bot_historial_facturas', 'bot_historial_recaudos',
  'seguimiento_empresas', 'chats', 'chat_mensajes',
];

async function main() {
  const url = process.env.DATABASE_URL;
  const hostMatch = url.match(/@([^./]+)/);
  const host = hostMatch ? hostMatch[1] : '(desconocido)';

  console.log(APPLY ? 'MODO: APLICAR (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log(`Host de conexión: ${host}\n`);

  if (!host.includes('floral-feather')) {
    console.error(`ABORTADO: esta connection string NO es la de la BBDD SECUNDARIA (floral-feather).`);
    console.error(`Este script solo debe correr contra la secundaria. Host detectado: ${host}`);
    process.exit(1);
  }

  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log('Aplicando esquema completo (001 a 007, idempotente)...');
  for (const f of SCHEMA_FILES) {
    await client.query(readFileSync(join(__dirname, 'sql', f), 'utf8'));
  }
  console.log('Esquema al día.\n');

  console.log('--- Conteos ANTES ---');
  for (const t of TABLES_TO_TRUNCATE) {
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM "${t}"`);
    console.log(`  ${String(rows[0].n).padStart(6)}  ${t}`);
  }
  const { rows: ciudadesDivipola } = await client.query(`SELECT COUNT(*)::int AS n FROM ciudades WHERE codigo_dane IS NOT NULL`);
  const { rows: ciudadesFirestore } = await client.query(`SELECT COUNT(*)::int AS n FROM ciudades WHERE codigo_dane IS NULL`);
  const { rows: departamentos } = await client.query(`SELECT COUNT(*)::int AS n FROM departamentos`);
  console.log(`  ${String(ciudadesFirestore[0].n).padStart(6)}  ciudades (catálogo Firestore — SE BORRA)`);
  console.log(`  ${String(ciudadesDivipola[0].n).padStart(6)}  ciudades (DIVIPOLA — NO se toca)`);
  console.log(`  ${String(departamentos[0].n).padStart(6)}  departamentos (DIVIPOLA — NO se toca)`);

  if (!APPLY) {
    console.log('\n(dry-run: no se truncó nada. Vuelve a correr con --apply para aplicar.)');
    await client.end();
    return;
  }

  console.log('\nAplicando TRUNCATE...');
  await client.query('BEGIN');
  try {
    await client.query(`TRUNCATE TABLE ${TABLES_TO_TRUNCATE.map(t => `"${t}"`).join(', ')} CASCADE`);
    await client.query(`DELETE FROM ciudades WHERE codigo_dane IS NULL`);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
  console.log('TRUNCATE aplicado (departamentos y ciudades-DIVIPOLA intactos).\n');

  console.log('--- Conteos DESPUÉS ---');
  for (const t of TABLES_TO_TRUNCATE) {
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM "${t}"`);
    console.log(`  ${String(rows[0].n).padStart(6)}  ${t}`);
  }
  const { rows: ciudadesDivipolaAfter } = await client.query(`SELECT COUNT(*)::int AS n FROM ciudades WHERE codigo_dane IS NOT NULL`);
  console.log(`  ciudades DIVIPOLA tras el reset: ${ciudadesDivipolaAfter[0].n} (debe seguir en ${ciudadesDivipola[0].n})`);

  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
