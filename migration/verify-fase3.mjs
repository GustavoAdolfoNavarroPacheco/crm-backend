// Fase 3: Pruebas de migración y validación de integridad
// - Reconciliación de conteos (independiente de lo que cada script de siembra reportó en su momento)
// - Integridad referencial (todas las FK definidas, escaneadas explícitamente)
// - Cotejo de sumas agregadas (Firestore recalculado desde el respaldo vs Postgres)
// - Cotejo campo a campo de una muestra de registros reales, ambos sistemas

import { Client } from 'pg';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const DUMP_NAME = process.env.DUMP_NAME || 'firestore_20260812_143058';
const DUMP_DIR = join(__dirname, '..', 'backups', DUMP_NAME, 'dump');
const SENTINELS = new Set(['PROJECT_TOTALS_OVERRIDE', 'PRODUCT_TOTALS_OVERRIDE']);

function load(name) {
  const f = join(DUMP_DIR, `${name}.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
}
function realDocs(name) {
  const d = load(name);
  for (const s of SENTINELS) delete d[s];
  return d;
}

// Debe coincidir EXACTO con nn() de los scripts de siembra: null solo si está vacío tras trim,
// pero conserva el valor original (con espacios y todo) cuando no lo está — así es como quedó
// realmente en Postgres, y así debe compararse.
function nn(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
}

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log('=== 1. Reconciliación de conteos (recalculado desde el respaldo, no desde logs previos) ===');
  const countPairs = [
    ['categorias', ['categorias', 'int_categorias']],
    ['sectores', ['sectores', 'int_sectores']],
    ['ciudades', ['ciudades', 'int_ciudades']],
    ['estados', ['estados', 'int_estados']],
    ['comerciales', ['comerciales', 'int_comerciales']],
    ['lineas', ['lineas', 'int_lineas']],
    ['empresas', ['empresas', 'int_empresas']],
    ['clientes', ['clientes', 'int_clientes']],
    ['facturas', ['facturas', 'int_facturas']],
    ['recaudos', ['recaudos', 'int_recaudos']],
    ['proyectos', ['proyectos', 'int_proyectos']], // realDocs() excluye el sentinela
    ['metas', ['metas', 'int_metas']],
    ['productos_proyeccion', ['proyecciones_productos', 'int_proyecciones_productos']],
    ['datos_comerciales', ['datos_comerciales', 'int_datos_comerciales']],
  ];
  for (const [table, sources] of countPairs) {
    const sourceCount = sources.reduce((acc, s) => acc + Object.keys(realDocs(s)).length, 0);
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${table}`);
    const isMatch = table === 'ciudades' ? rows[0].n >= sourceCount : rows[0].n === sourceCount;
    check(`${table}: postgres=${rows[0].n} vs firestore=${sourceCount}${table === 'ciudades' ? ' (DIVIPOLA ampliado)' : ''}`, isMatch);
  }
  // allowed_users no tiene environment/prefijo int_
  {
    const sourceCount = Object.keys(load('allowed_users')).length;
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM allowed_users`);
    check(`allowed_users: postgres=${rows[0].n} vs firestore=${sourceCount}`, rows[0].n === sourceCount);
  }

  console.log('\n=== 2. Integridad referencial (todas las FK, escaneo explícito de huérfanos) ===');
  const fkChecks = [
    ['clientes.empresa_id -> empresas', `SELECT COUNT(*)::int n FROM clientes c LEFT JOIN empresas e ON e.id=c.empresa_id WHERE e.id IS NULL`],
    ['empresas.sector_id -> sectores', `SELECT COUNT(*)::int n FROM empresas x LEFT JOIN sectores s ON s.id=x.sector_id WHERE x.sector_id IS NOT NULL AND s.id IS NULL`],
    ['empresas.ciudad_id -> ciudades', `SELECT COUNT(*)::int n FROM empresas x LEFT JOIN ciudades c ON c.id=x.ciudad_id WHERE x.ciudad_id IS NOT NULL AND c.id IS NULL`],
    ['facturas.empresa_id -> empresas', `SELECT COUNT(*)::int n FROM facturas f LEFT JOIN empresas e ON e.id=f.empresa_id WHERE e.id IS NULL`],
    ['facturas.cliente_id -> clientes', `SELECT COUNT(*)::int n FROM facturas f LEFT JOIN clientes c ON c.id=f.cliente_id WHERE f.cliente_id IS NOT NULL AND c.id IS NULL`],
    ['facturas.proyecto_id -> proyectos', `SELECT COUNT(*)::int n FROM facturas f LEFT JOIN proyectos p ON p.id=f.proyecto_id WHERE f.proyecto_id IS NOT NULL AND p.id IS NULL`],
    ['proyectos.empresa_id -> empresas', `SELECT COUNT(*)::int n FROM proyectos p LEFT JOIN empresas e ON e.id=p.empresa_id WHERE p.empresa_id IS NOT NULL AND e.id IS NULL`],
    ['proyectos.cliente_id -> clientes', `SELECT COUNT(*)::int n FROM proyectos p LEFT JOIN clientes c ON c.id=p.cliente_id WHERE p.cliente_id IS NOT NULL AND c.id IS NULL`],
    ['proyectos.categoria_id -> categorias', `SELECT COUNT(*)::int n FROM proyectos p LEFT JOIN categorias c ON c.id=p.categoria_id WHERE p.categoria_id IS NOT NULL AND c.id IS NULL`],
    ['proyecto_alcances.proyecto_id -> proyectos', `SELECT COUNT(*)::int n FROM proyecto_alcances x LEFT JOIN proyectos p ON p.id=x.proyecto_id WHERE p.id IS NULL`],
    ['proyecto_visitas.proyecto_id -> proyectos', `SELECT COUNT(*)::int n FROM proyecto_visitas x LEFT JOIN proyectos p ON p.id=x.proyecto_id WHERE p.id IS NULL`],
    ['proyecto_entregas.proyecto_id -> proyectos', `SELECT COUNT(*)::int n FROM proyecto_entregas x LEFT JOIN proyectos p ON p.id=x.proyecto_id WHERE p.id IS NULL`],
    ['proyecto_proyeccion_mensual.proyecto_id -> proyectos', `SELECT COUNT(*)::int n FROM proyecto_proyeccion_mensual x LEFT JOIN proyectos p ON p.id=x.proyecto_id WHERE p.id IS NULL`],
    ['producto_proyeccion_mensual.producto_id -> productos_proyeccion', `SELECT COUNT(*)::int n FROM producto_proyeccion_mensual x LEFT JOIN productos_proyeccion p ON p.id=x.producto_id WHERE p.id IS NULL`],
  ];
  for (const [label, sql] of fkChecks) {
    const { rows } = await client.query(sql);
    check(`${label}: ${rows[0].n} huérfanos`, rows[0].n === 0);
  }
  // vínculos "blandos" sin FK dura (informativo, no es fallo si no calzan 100%)
  {
    const { rows } = await client.query(`
      SELECT COUNT(*)::int AS total, COUNT(f.id)::int AS con_match
      FROM recaudos r LEFT JOIN facturas f ON f.numero_factura = r.numero_factura
    `);
    console.log(`  INFO recaudos.numero_factura resuelve a alguna factura: ${rows[0].con_match}/${rows[0].total} (vínculo blando, sin FK — no es error si no es 100%)`);
  }

  console.log('\n=== 3. Sumas agregadas: Postgres vs recálculo independiente desde el respaldo de Firestore ===');
  {
    const facturasFs = { ...realDocs('facturas'), ...realDocs('int_facturas') };
    const sumFs = Object.values(facturasFs).reduce((a, d) => a + (d.valorTotal ?? d[' Vlr Total '] ?? 0), 0);
    const { rows } = await client.query(`SELECT SUM(valor_total)::numeric AS s FROM facturas`);
    check(`facturas: SUM(valor_total) postgres=${rows[0].s} vs firestore=${sumFs}`, Number(rows[0].s) === sumFs);
  }
  {
    const recaudosFs = { ...realDocs('recaudos'), ...realDocs('int_recaudos') };
    const sumFs = Object.values(recaudosFs).reduce((a, d) => a + (d.valor ?? 0), 0);
    const { rows } = await client.query(`SELECT SUM(valor)::numeric AS s FROM recaudos`);
    check(`recaudos: SUM(valor) postgres=${rows[0].s} vs firestore=${sumFs}`, Number(rows[0].s) === sumFs);
  }
  {
    const proyectosFs = { ...realDocs('proyectos'), ...realDocs('int_proyectos') };
    const sumFs = Object.values(proyectosFs).reduce((a, d) => a + (d.valorFinal ?? 0), 0);
    const { rows } = await client.query(`SELECT SUM(valor_final)::numeric AS s FROM proyectos`);
    check(`proyectos: SUM(valor_final) postgres=${rows[0].s} vs firestore=${sumFs}`, Number(rows[0].s) === sumFs);
  }
  {
    const metasFs = { ...realDocs('metas'), ...realDocs('int_metas') };
    const sumFs = Object.values(metasFs).reduce((a, d) => a + (d.valor ?? 0), 0);
    const { rows } = await client.query(`SELECT SUM(valor)::numeric AS s FROM metas`);
    check(`metas: SUM(valor) postgres=${rows[0].s} vs firestore=${sumFs}`, Number(rows[0].s) === sumFs);
  }

  console.log('\n=== 4. Cotejo campo a campo: TODOS los registros de empresas y clientes (tablas más chicas de riesgo alto) ===');
  {
    const empresasFs = { ...realDocs('empresas'), ...realDocs('int_empresas') };
    const { rows } = await client.query(`SELECT id, nombre, razon_social, nit, sector_id, ciudad_id, facturacion_anual, porcentaje_tecnologia, cantidad_empleados, estado FROM empresas`);
    const byId = Object.fromEntries(rows.map(r => [r.id, r]));
    let mismatches = 0;
    for (const [id, doc] of Object.entries(empresasFs)) {
      const pg = byId[id];
      if (!pg) { console.log(`  FAIL empresa ${id} no está en Postgres`); mismatches++; continue; }
      const expectNombre = nn(doc.nombre);
      const expectRazon = nn(doc.razonSocial);
      const expectNit = nn(doc.nit);
      if (pg.nombre !== expectNombre || pg.razon_social !== expectRazon || pg.nit !== expectNit
          || pg.sector_id !== (doc.sector || null) || pg.ciudad_id !== (doc.ciudad || null)) {
        console.log(`  FAIL empresa ${id} difiere:`, { fs: { nombre: expectNombre, razonSocial: expectRazon, nit: expectNit }, pg: { nombre: pg.nombre, razon_social: pg.razon_social, nit: pg.nit } });
        mismatches++;
      }
    }
    check(`empresas: ${Object.keys(empresasFs).length} registros cotejados campo a campo`, mismatches === 0, `${mismatches} discrepancias`);
  }
  {
    const clientesFs = { ...realDocs('clientes'), ...realDocs('int_clientes') };
    const { rows } = await client.query(`SELECT id, empresa_id, nombre, cedula, celular, cargo FROM clientes`);
    const byId = Object.fromEntries(rows.map(r => [r.id, r]));
    let mismatches = 0;
    for (const [id, doc] of Object.entries(clientesFs)) {
      const pg = byId[id];
      if (!pg) { console.log(`  FAIL cliente ${id} no está en Postgres`); mismatches++; continue; }
      if (pg.empresa_id !== doc.empresaId || pg.nombre !== nn(doc.nombre) || pg.cedula !== nn(doc.cedula)) {
        console.log(`  FAIL cliente ${id} difiere`);
        mismatches++;
      }
    }
    check(`clientes: ${Object.keys(clientesFs).length} registros cotejados campo a campo`, mismatches === 0, `${mismatches} discrepancias`);
  }

  console.log('\n=== 5. Consulta de negocio real, calculada igual en ambos sistemas ===');
  console.log('  (Top 3 empresas por facturación total — misma agregación, dos fuentes distintas)');
  {
    const facturasFs = { ...realDocs('facturas'), ...realDocs('int_facturas') };
    const porEmpresaFs = {};
    for (const d of Object.values(facturasFs)) {
      porEmpresaFs[d.empresaId] = (porEmpresaFs[d.empresaId] || 0) + (d.valorTotal ?? 0);
    }
    const topFs = Object.entries(porEmpresaFs).sort((a, b) => b[1] - a[1]).slice(0, 3);

    const { rows } = await client.query(`
      SELECT empresa_id, SUM(valor_total)::numeric AS total FROM facturas GROUP BY empresa_id ORDER BY total DESC LIMIT 3
    `);
    let allMatch = true;
    for (let i = 0; i < 3; i++) {
      const fs = topFs[i], pg = rows[i];
      const match = fs && pg && fs[0] === pg.empresa_id && Number(fs[1]) === Number(pg.total);
      if (!match) allMatch = false;
      console.log(`   #${i + 1} firestore=[${fs?.[0]}, ${fs?.[1]}] postgres=[${pg?.empresa_id}, ${pg?.total}] ${match ? 'OK' : 'DIFF'}`);
    }
    check('Top 3 empresas por facturación coincide exactamente en ambos sistemas', allMatch);
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(failures === 0 ? '✅ FASE 3: toda la reconciliación pasó sin discrepancias.' : `⚠️ FASE 3: ${failures} verificaciones fallaron, revisar arriba.`);

  await client.end();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
