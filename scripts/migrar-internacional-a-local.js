// Fusiona todas las colecciones `int_*` (entorno "Internacional") dentro de sus
// equivalentes locales, como parte de la unificación de los entornos Local/Internacional.
//
// Uso:
//   node scripts/migrar-internacional-a-local.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/migrar-internacional-a-local.js --apply    -> aplica los cambios (hace backup antes de escribir)
//
// No borra ninguna colección `int_*`: quedan como respaldo.
//
// Orden: primero los catálogos (sectores, categorias, ciudades, estados, comerciales, lineas),
// porque Empresa/Proyecto los referencian por ID; luego empresas (usa los mapas de catálogo para
// reescribir sector/ciudad); luego proyectos y clientes (usan el mapa de IDs de empresas para
// reescribir empresaId/categoriaId).

import admin from 'firebase-admin';
import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

const CATALOGS = ['sectores', 'categorias', 'ciudades', 'estados', 'comerciales', 'lineas'];

const isTimestamp = (v) => v && typeof v === 'object' && typeof v.toDate === 'function';

function toPlain(value) {
  if (isTimestamp(value)) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toPlain);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = toPlain(v);
    return out;
  }
  return value;
}

function normalize(str) {
  return (str || '').toString().trim().toLowerCase();
}

function isEmpty(value) {
  return value === undefined || value === null || value === '';
}

function stripUndefined(obj) {
  const out = { ...obj };
  Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
  return out;
}

async function fetchCollection(name) {
  const snap = await db.collection(name).get();
  return snap.docs.map((d) => ({ id: d.id, ref: d.ref, data: d.data() }));
}

function backupJson(backupDir, name, docs) {
  if (!backupDir) return;
  writeFileSync(
    join(backupDir, `${name}.json`),
    JSON.stringify(Object.fromEntries(docs.map((d) => [d.id, toPlain(d.data)])), null, 2)
  );
}

// Fusiona un catálogo `int_<name>` dentro de `<name>`, deduplicando por nombre normalizado.
// Devuelve un mapa intDocId -> idFinalEnLocal (existente si hubo match, o el mismo id preservado si es nuevo).
async function mergeCatalog(name, backupDir) {
  const localDocs = await fetchCollection(name);
  const intDocs = await fetchCollection(`int_${name}`);

  const localByName = new Map();
  for (const d of localDocs) {
    const key = normalize(d.data.nombre);
    if (key && !localByName.has(key)) localByName.set(key, d.id);
  }

  const idMap = new Map();
  let matched = 0;
  let created = 0;
  for (const d of intDocs) {
    const key = normalize(d.data.nombre);
    const existingId = key ? localByName.get(key) : undefined;
    if (existingId) {
      idMap.set(d.id, existingId);
      matched++;
    } else {
      idMap.set(d.id, d.id);
      created++;
    }
  }

  console.log(`  ${name}: local=${localDocs.length} int_${name}=${intDocs.length} -> emparejados=${matched}, nuevos=${created}`);

  if (APPLY) {
    backupJson(backupDir, name, localDocs);
    backupJson(backupDir, `int_${name}`, intDocs);
    for (const d of intDocs) {
      if (idMap.get(d.id) === d.id) {
        await db.collection(name).doc(d.id).set(stripUndefined(d.data), { merge: true });
      }
    }
  }

  return idMap;
}

async function migrateEmpresas(sectorMap, ciudadMap, backupDir) {
  const localEmpresas = await fetchCollection('empresas');
  const intEmpresas = await fetchCollection('int_empresas');

  const localByKey = new Map();
  for (const e of localEmpresas) {
    const nit = normalize(e.data.nit);
    const key = nit || normalize(e.data.razonSocial) || normalize(e.data.nombre);
    if (!key) continue;
    if (!localByKey.has(key)) localByKey.set(key, []);
    localByKey.get(key).push(e);
  }

  const matched = [];
  const ambiguous = [];
  const toCreate = [];
  for (const e of intEmpresas) {
    const nit = normalize(e.data.nit);
    const key = nit || normalize(e.data.razonSocial) || normalize(e.data.nombre);
    const candidates = key ? (localByKey.get(key) || []) : [];
    if (candidates.length === 1) matched.push({ intDoc: e, localDoc: candidates[0] });
    else if (candidates.length > 1) ambiguous.push({ intDoc: e, candidates });
    else toCreate.push(e);
  }

  console.log(`  empresas: local=${localEmpresas.length} int_empresas=${intEmpresas.length} -> emparejadas=${matched.length}, nuevas=${toCreate.length}, ambiguas=${ambiguous.length}`);
  if (ambiguous.length > 0) {
    console.log('  --- Ambiguas (no se tocan, requieren revisión manual) ---');
    for (const a of ambiguous) {
      console.log(`    "${a.intDoc.data.nombre}" (${a.intDoc.id}) coincide con ${a.candidates.length} empresas locales:`);
      a.candidates.forEach((c) => console.log(`      - "${c.data.nombre}" (${c.id})`));
    }
  }

  const empresaIdMap = new Map();
  for (const { intDoc, localDoc } of matched) empresaIdMap.set(intDoc.id, localDoc.id);
  for (const e of toCreate) empresaIdMap.set(e.id, e.id);

  if (APPLY) {
    backupJson(backupDir, 'empresas', localEmpresas);
    backupJson(backupDir, 'int_empresas', intEmpresas);

    const BASE_FIELDS = ['razonSocial', 'sector', 'departamento', 'ciudad', 'facturacionAnual', 'porcentajeTecnologia', 'cantidadEmpleados', 'requerimientoArchivo'];
    for (const { intDoc, localDoc } of matched) {
      const update = {};
      for (const f of BASE_FIELDS) {
        if (isEmpty(localDoc.data[f]) && !isEmpty(intDoc.data[f])) update[f] = intDoc.data[f];
      }
      if (Object.keys(update).length > 0) await localDoc.ref.update(update);
    }

    let sinPais = 0;
    for (const e of toCreate) {
      const data = { ...e.data };
      if (data.sector && sectorMap.has(data.sector)) data.sector = sectorMap.get(data.sector);
      if (data.ciudad && ciudadMap.has(data.ciudad)) data.ciudad = ciudadMap.get(data.ciudad);
      if (isEmpty(data.pais)) sinPais++;
      await db.collection('empresas').doc(e.id).set(stripUndefined(data), { merge: true });
    }
    if (sinPais > 0) {
      console.log(`  Nota: ${sinPais} empresa(s) migradas sin campo "País" — no hay forma confiable de inferirlo del texto libre de ciudad. Complétalo manualmente cuando puedas.`);
    }
  }

  return empresaIdMap;
}

async function migrateSimpleCollection(name, { empresaIdMap, categoriaMap } = {}, backupDir) {
  const localDocs = await fetchCollection(name);
  const intDocs = await fetchCollection(`int_${name}`);

  console.log(`  ${name}: local=${localDocs.length} int_${name}=${intDocs.length} -> se crean ${intDocs.length} (sin deduplicar, cada registro es único)`);

  if (APPLY) {
    backupJson(backupDir, name, localDocs);
    backupJson(backupDir, `int_${name}`, intDocs);
    for (const doc of intDocs) {
      const data = { ...doc.data };
      if (empresaIdMap && data.empresaId && empresaIdMap.has(data.empresaId)) data.empresaId = empresaIdMap.get(data.empresaId);
      if (categoriaMap && data.categoriaId && categoriaMap.has(data.categoriaId)) data.categoriaId = categoriaMap.get(data.categoriaId);
      await db.collection(name).doc(doc.id).set(stripUndefined(data), { merge: true });
    }
  }
}

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');

  let backupDir = null;
  if (APPLY) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupDir = join(__dirname, '..', 'backups', `internacional_a_local_${stamp}`);
    mkdirSync(backupDir, { recursive: true });
  }

  console.log('\n=== Catálogos ===');
  const catalogMaps = {};
  for (const name of CATALOGS) {
    catalogMaps[name] = await mergeCatalog(name, backupDir);
  }

  console.log('\n=== Empresas ===');
  const empresaIdMap = await migrateEmpresas(catalogMaps.sectores, catalogMaps.ciudades, backupDir);

  console.log('\n=== Proyectos ===');
  await migrateSimpleCollection('proyectos', { empresaIdMap, categoriaMap: catalogMaps.categorias }, backupDir);

  console.log('\n=== Clientes ===');
  await migrateSimpleCollection('clientes', { empresaIdMap }, backupDir);

  if (!APPLY) {
    console.log('\n(dry-run: no se escribió nada. Revisa el reporte y vuelve a correr con --apply para aplicar los cambios.)');
  } else {
    console.log(`\nBackup guardado en ${backupDir}`);
    console.log('Nota: ninguna colección int_* se borró — quedan como respaldo hasta que las borres manualmente.');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Error en la migración:', err);
  process.exit(1);
});
