// Fusiona la colección `seguimiento_empresas` (y su variante `int_`) dentro de `empresas`,
// como parte de la unificación de las secciones "Empresas" y "Seguimiento" en el frontend.
//
// Uso:
//   node scripts/migrar-seguimiento-a-empresas.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/migrar-seguimiento-a-empresas.js --apply    -> aplica los cambios (hace backup antes de escribir)
//
// No borra `seguimiento_empresas` / `int_seguimiento_empresas`: quedan como respaldo.

import { Timestamp } from 'firebase-admin/firestore';
import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');
const PREFIXES = ['', 'int_'];

// Campos que hoy solo existen en SeguimientoEmpresa (embudo comercial).
const SEGUIMIENTO_ONLY_FIELDS = [
  'fecha', 'contacto', 'cargo', 'contactos', 'documentos', 'conexion',
  'notasEtapas', 'avanceGuardado', 'pendientesAceptadas', 'primerMensaje',
  'pitch', 'whatsapp', 'reunion', 'fechaReunion', 'cotizado', 'montoCotizado',
  'observaciones',
];

// Campos base: si la Empresa ya los tiene, se conservan; si están vacíos, se completan con Seguimiento.
const BASE_FIELDS = [
  'razonSocial', 'sector', 'departamento', 'ciudad', 'facturacionAnual',
  'porcentajeTecnologia', 'requerimientoArchivo',
];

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

// Clave de emparejamiento: NIT si existe; si no, razón social o nombre.
function empresaKey(doc) {
  const nit = normalize(doc.nit);
  if (nit) return { type: 'nit', value: nit };
  return { type: 'nombre', value: normalize(doc.razonSocial) || normalize(doc.nombre) };
}

function seguimientoKey(doc) {
  const nit = normalize(doc.nit);
  if (nit) return { type: 'nit', value: nit };
  return { type: 'nombre', value: normalize(doc.razonSocial) || normalize(doc.nombreComercial) };
}

async function fetchCollection(name) {
  const snap = await db.collection(name).get();
  return snap.docs.map(d => ({ id: d.id, ref: d.ref, data: d.data() }));
}

function isEmpty(value) {
  return value === undefined || value === null || value === '';
}

async function processPrefix(prefix) {
  const empresasCol = `${prefix}empresas`;
  const seguimientoCol = `${prefix}seguimiento_empresas`;

  const empresas = await fetchCollection(empresasCol);
  const seguimientos = await fetchCollection(seguimientoCol);

  const empresasByNit = new Map();
  const empresasByNombre = new Map();
  for (const e of empresas) {
    const key = empresaKey(e.data);
    if (!key.value) continue;
    const bucket = key.type === 'nit' ? empresasByNit : empresasByNombre;
    if (!bucket.has(key.value)) bucket.set(key.value, []);
    bucket.get(key.value).push(e);
  }

  const matched = [];
  const ambiguous = [];
  const unmatchedSeguimiento = [];

  for (const s of seguimientos) {
    const key = seguimientoKey(s.data);
    if (!key.value) {
      unmatchedSeguimiento.push(s);
      continue;
    }
    const candidates = (key.type === 'nit' ? empresasByNit : empresasByNombre).get(key.value) || [];
    if (candidates.length === 1) {
      matched.push({ seguimiento: s, empresa: candidates[0] });
    } else if (candidates.length > 1) {
      ambiguous.push({ seguimiento: s, candidates });
    } else {
      unmatchedSeguimiento.push(s);
    }
  }

  const matchedEmpresaIds = new Set(matched.map(m => m.empresa.id));
  const untouchedEmpresas = empresas.filter(e => !matchedEmpresaIds.has(e.id));

  const label = prefix ? 'Internacional' : 'Nacional';
  console.log(`\n=== ${label} (${empresasCol} / ${seguimientoCol}) ===`);
  console.log(`Empresas: ${empresas.length} | Seguimiento: ${seguimientos.length}`);
  console.log(`Emparejadas (se fusionan en la Empresa existente): ${matched.length}`);
  console.log(`Seguimiento sin empresa correspondiente (se crearán como nuevas Empresas): ${unmatchedSeguimiento.length}`);
  console.log(`Empresas sin seguimiento (quedan igual): ${untouchedEmpresas.length}`);
  console.log(`Ambiguos (más de un posible match — se omiten, requieren revisión manual): ${ambiguous.length}`);

  if (ambiguous.length > 0) {
    console.log('\n--- Ambiguos (no se tocan) ---');
    for (const a of ambiguous) {
      console.log(`  Seguimiento "${a.seguimiento.data.nombreComercial}" (${a.seguimiento.id}) coincide con ${a.candidates.length} empresas:`);
      a.candidates.forEach(c => console.log(`    - "${c.data.nombre}" (${c.id})`));
    }
  }

  if (!APPLY) {
    return { empresasCol, seguimientoCol, matched, unmatchedSeguimiento, ambiguous, untouchedEmpresas };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `seguimiento_a_empresas_${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(
    join(backupDir, `${empresasCol}.json`),
    JSON.stringify(Object.fromEntries(empresas.map(e => [e.id, toPlain(e.data)])), null, 2)
  );
  writeFileSync(
    join(backupDir, `${seguimientoCol}.json`),
    JSON.stringify(Object.fromEntries(seguimientos.map(s => [s.id, toPlain(s.data)])), null, 2)
  );
  console.log(`Backup guardado en ${backupDir}`);

  let updated = 0;
  for (const { seguimiento, empresa } of matched) {
    const update = {};
    for (const field of SEGUIMIENTO_ONLY_FIELDS) {
      if (seguimiento.data[field] !== undefined) update[field] = seguimiento.data[field];
    }
    for (const field of BASE_FIELDS) {
      if (isEmpty(empresa.data[field]) && !isEmpty(seguimiento.data[field])) {
        update[field] = seguimiento.data[field];
      }
    }
    if (Object.keys(update).length > 0) {
      await empresa.ref.update(update);
      updated++;
    }
  }

  let created = 0;
  for (const s of unmatchedSeguimiento) {
    const d = s.data;
    const newDoc = {
      nombre: d.nombreComercial || '',
      razonSocial: d.razonSocial || d.nombreComercial || '',
      nit: d.nit || '',
      sector: d.sector || '',
      departamento: d.departamento,
      ciudad: d.ciudad || '',
      facturacionAnual: d.facturacionAnual,
      porcentajeTecnologia: d.porcentajeTecnologia,
      requerimientoArchivo: d.requerimientoArchivo,
      createdAt: d.createdAt || Timestamp.now(),
    };
    for (const field of SEGUIMIENTO_ONLY_FIELDS) {
      if (d[field] !== undefined) newDoc[field] = d[field];
    }
    Object.keys(newDoc).forEach((k) => newDoc[k] === undefined && delete newDoc[k]);
    await db.collection(empresasCol).add(newDoc);
    created++;
  }

  console.log(`Empresas actualizadas: ${updated}`);
  console.log(`Empresas nuevas creadas: ${created}`);
  console.log(`Nota: ${seguimientoCol} NO se borró — queda como respaldo hasta que la borres manualmente.`);

  return { empresasCol, seguimientoCol, matched, unmatchedSeguimiento, ambiguous, untouchedEmpresas, updated, created };
}

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  for (const prefix of PREFIXES) {
    await processPrefix(prefix);
  }
  if (!APPLY) {
    console.log('\n(dry-run: no se escribió nada. Vuelve a correr con --apply para aplicar los cambios, tras revisar este reporte.)');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Error en la migración:', err);
  process.exit(1);
});
