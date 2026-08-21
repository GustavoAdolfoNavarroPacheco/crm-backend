// Respaldo V2.0, Paso 5 — extiende la verificación de Fase 3 (verify-fase3.mjs, que sigue cubriendo
// las tablas originales 001-005 sin cambios) con las tablas nuevas del respaldo de hoy: conteos,
// integridad referencial de chat_mensajes->chats, y una comprobación de que DIVIPOLA (ciudades/
// departamentos) no se tocó durante el reset.
import { Client } from 'pg';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const DUMP_NAME = process.env.DUMP_NAME;
if (!DUMP_NAME) {
  console.error('ERROR: definir DUMP_NAME (ej. DUMP_NAME=firestore_2026-08-20T13-41-01-056Z node verify-v2.mjs)');
  process.exit(1);
}
const DUMP_DIR = join(__dirname, '..', 'backups', DUMP_NAME, 'dump');

function load(name) {
  const f = join(DUMP_DIR, `${name}.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
}

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log('=== 1. Reconciliación de conteos — tablas nuevas del módulo 7 ===');
  const simplePairs = [
    ['notificaciones', ['notificaciones']],
    ['bot_revisiones', ['bot_revisiones']],
    ['bot_historial_facturas', ['bot_historial_facturas']],
    ['bot_historial_recaudos', ['bot_historial_recaudos']],
    ['chats', ['chats']],
  ];
  for (const [table, sources] of simplePairs) {
    const sourceCount = sources.reduce((acc, s) => acc + Object.keys(load(s)).length, 0);
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${table}`);
    check(`${table}: postgres=${rows[0].n} vs firestore=${sourceCount}`, rows[0].n === sourceCount);
  }
  {
    const sourceCount = Object.keys(load('seguimiento_empresas')).length + Object.keys(load('int_seguimiento_empresas')).length;
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM seguimiento_empresas`);
    check(`seguimiento_empresas: postgres=${rows[0].n} vs firestore=${sourceCount}`, rows[0].n === sourceCount);
  }
  {
    // chat_mensajes: suma de todos los dumps de subcolección chats__<id>__mensajes.json
    const chats = load('chats');
    let sourceCount = 0;
    for (const chatId of Object.keys(chats)) {
      sourceCount += Object.keys(load(`chats__${chatId}__mensajes`)).length;
    }
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM chat_mensajes`);
    check(`chat_mensajes: postgres=${rows[0].n} vs firestore=${sourceCount}`, rows[0].n === sourceCount);
  }

  console.log('\n=== 2. Integridad referencial — tablas nuevas ===');
  {
    const { rows } = await client.query(`SELECT COUNT(*)::int n FROM chat_mensajes m LEFT JOIN chats c ON c.id = m.chat_id WHERE c.id IS NULL`);
    check(`chat_mensajes.chat_id -> chats: ${rows[0].n} huérfanos`, rows[0].n === 0);
  }

  console.log('\n=== 3. Drift cerrado (006/006b) — columnas nuevas en empresas/proyectos tienen datos ===');
  {
    const empresasFs = { ...load('empresas'), ...load('int_empresas') };
    const conFlag = Object.values(empresasFs).filter(d => d.whatsapp !== undefined || d.pitch !== undefined || d.reunion !== undefined).length;
    const { rows } = await client.query(`SELECT COUNT(*)::int n FROM empresas WHERE whatsapp IS NOT NULL OR pitch IS NOT NULL OR reunion IS NOT NULL`);
    check(`empresas: filas con flags de embudo comercial capturadas — postgres=${rows[0].n} vs firestore=${conFlag}`, rows[0].n === conFlag);
  }
  {
    const proyectosFs = { ...load('proyectos'), ...load('int_proyectos') };
    const conFacturasEmb = Object.values(proyectosFs).filter(d => Array.isArray(d.facturas) && d.facturas.length > 0).length;
    const { rows } = await client.query(`SELECT COUNT(*)::int n FROM proyectos WHERE facturas_embebidas IS NOT NULL`);
    check(`proyectos: filas con facturas_embebidas capturadas — postgres=${rows[0].n} vs firestore=${conFacturasEmb}`, rows[0].n === conFacturasEmb);
  }

  console.log('\n=== 4. DIVIPOLA intacto (no debió tocarse en el reset) ===');
  {
    const { rows } = await client.query(`SELECT COUNT(*)::int n FROM ciudades WHERE codigo_dane IS NOT NULL`);
    check(`ciudades DIVIPOLA presentes: ${rows[0].n}`, rows[0].n > 1000, 'se esperaban ~1139, si es 0 el reset borró DIVIPOLA por error');
  }
  {
    const { rows } = await client.query(`SELECT COUNT(*)::int n FROM departamentos`);
    check(`departamentos presentes: ${rows[0].n}`, rows[0].n > 0, 'se esperaban 33');
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(failures === 0
    ? '✅ VERIFY V2.0 (módulo 7 + drift + DIVIPOLA): sin discrepancias.'
    : `⚠️ VERIFY V2.0: ${failures} verificaciones fallaron, revisar arriba.`);
  console.log('(Recuerda correr también verify-fase3.mjs con el mismo DUMP_NAME para las tablas 001-005 originales.)');

  await client.end();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
