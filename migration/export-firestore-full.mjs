// Respaldo V2.0 — export completo y fresco de Firestore, solo lectura contra Firestore,
// solo escribe en disco local (backend/backups/, ya cubierto por .gitignore).
//
// Autodescubre TODAS las colecciones raíz con db.listCollections() (no una lista fija a mano) y,
// para cada documento, también autodescubre subcolecciones anidadas (ej. chats/*/mensajes) — así
// no se puede dejar nada por fuera aunque aparezcan colecciones nuevas en el futuro.
//
// Mismo formato de dump que ya usan los scripts de seed/verify existentes:
//   { [docId]: { ...campos, <camposTimestamp>: { __type: 'timestamp', value: '<ISO 8601>' } } }
//
// Uso: node export-firestore-full.mjs
import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import admin from 'firebase-admin';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function isTimestamp(v) {
  return v instanceof admin.firestore.Timestamp;
}

function serialize(value) {
  if (value === null || value === undefined) return value ?? null;
  if (isTimestamp(value)) {
    return { __type: 'timestamp', value: value.toDate().toISOString() };
  }
  if (Array.isArray(value)) {
    return value.map(serialize);
  }
  if (value instanceof admin.firestore.GeoPoint) {
    return { __type: 'geopoint', latitude: value.latitude, longitude: value.longitude };
  }
  if (value instanceof admin.firestore.DocumentReference) {
    return { __type: 'docref', path: value.path };
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = serialize(v);
    return out;
  }
  return value;
}

async function dumpCollection(collectionRef, dumpDir, fileName) {
  const snap = await collectionRef.get();
  const out = {};
  snap.forEach(doc => {
    out[doc.id] = serialize(doc.data());
  });
  writeFileSync(join(dumpDir, `${fileName}.json`), JSON.stringify(out, null, 2));
  return { docs: snap.docs, count: snap.size };
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dumpDir = join(__dirname, '..', 'backups', `firestore_${stamp}`, 'dump');
  mkdirSync(dumpDir, { recursive: true });
  console.log(`Exportando a: ${dumpDir}\n`);

  const rootCollections = await db.listCollections();
  const names = rootCollections.map(c => c.id).sort();
  console.log(`Colecciones raíz encontradas: ${names.length}\n`);

  let totalDocs = 0;
  let totalSubDocs = 0;
  const report = [];

  for (const name of names) {
    const { docs, count } = await dumpCollection(db.collection(name), dumpDir, name);
    totalDocs += count;
    report.push({ name, count });
    console.log(`  ${String(count).padStart(6)}  ${name}`);

    // Subcolecciones: se buscan en cada documento y se vuelcan aparte, con nombre
    // <coleccion>__<docId>__<subcoleccion>.json
    for (const doc of docs) {
      const subcols = await doc.ref.listCollections();
      for (const sub of subcols) {
        const { count: subCount } = await dumpCollection(sub, dumpDir, `${name}__${doc.id}__${sub.id}`);
        totalSubDocs += subCount;
        console.log(`         └─ ${name}/${doc.id}/${sub.id}: ${subCount} docs`);
      }
    }
  }

  console.log(`\nTotal documentos raíz: ${totalDocs}`);
  console.log(`Total documentos en subcolecciones: ${totalSubDocs}`);
  console.log(`\nExport completo. Para usarlo en el reseed:`);
  console.log(`  DUMP_NAME=firestore_${stamp} npm run seed:all`);
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
