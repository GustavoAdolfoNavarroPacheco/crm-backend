// Siembra en Firestore los únicos registros mock de IA Academy que seguían teniendo datos
// reales (Permisos y Usuarios) al momento de migrar el módulo a backend real — el resto
// de colecciones de IA Academy (formaciones, sesiones, calendario, estudiantes,
// solicitudes de contacto) ya estaban vacías por el reinicio explícito anterior, así que
// no necesitan siembra: simplemente empiezan vacías en Firestore también.
//
// Uso:
//   node scripts/seed-ia-academy.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/seed-ia-academy.js --apply    -> aplica el cambio (hace backup antes de escribir)

import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

// --- ia_academy_permisos_solicitudes (4 registros, de permisosData.ts) ---
const PERMISOS = [
  { id: 'p-01', trainer: 'Juan Florez', fecha: '14 ago 2026', horaInicio: '16:00', horaFin: '18:00', motivo: 'Viaje personal', estado: 'Aprobado' },
  { id: 'p-02', trainer: 'Juan Florez', fecha: '15 ago 2026', horaInicio: '08:00', horaFin: '12:00', motivo: 'Viaje personal', estado: 'Aprobado' },
  { id: 'p-03', trainer: 'Juan Florez', fecha: '29 ago 2026', horaInicio: '06:00', horaFin: '12:00', motivo: 'Platzi Conf Bogotá', estado: 'Rechazado', motivoRechazo: 'Rechazado' },
  { id: 'p-04', trainer: 'Juan Florez', fecha: '29 ago 2026', horaInicio: '06:00', horaFin: '12:00', motivo: 'Platzi Conf Bogotá', estado: 'Aprobado' },
];

// --- ia_academy_usuarios (7 registros, de usuariosIaAcademyData.ts) ---
const USUARIOS = [
  { id: 'u-01', nombre: 'Maria Gongora', correo: 'maria.gongora@campuslands.com', rol: 'Admin', estado: 'Activo', ultimoIngreso: '06 de ago de 2026', creado: '03 de jun de 2026' },
  { id: 'u-02', nombre: 'Jorge Cristancho', correo: 'jorge.cristancho@campuslands.com', rol: 'Trainer', estado: 'Activo', ultimoIngreso: '25 de ago de 2026', creado: '25 de may de 2026' },
  { id: 'u-03', nombre: 'Ana Castro', correo: 'ana.castro@campuslands.com', rol: 'Admin', estado: 'Activo', ultimoIngreso: '25 de ago de 2026', creado: '04 de feb de 2026' },
  { id: 'u-04', nombre: 'Juan Florez', correo: 'juan.florez@campuslands.com', rol: 'Trainer', estado: 'Activo', ultimoIngreso: '21 de ago de 2026', creado: '04 de feb de 2026' },
  { id: 'u-05', nombre: 'Sergio Rojas', correo: 'sergio.rojas@campuslands.com', rol: 'Trainer', estado: 'Inactivo', ultimoIngreso: '09 de may de 2026', creado: '04 de feb de 2026' },
  { id: 'u-06', nombre: 'Santiago Laguado', correo: 'santiago.laguado@campuslands.com', rol: 'Trainer', estado: 'Activo', ultimoIngreso: '19 de ago de 2026', creado: '04 de feb de 2026' },
  { id: 'u-07', nombre: 'Alexandra Villamizar', correo: 'alexandra.villamizar@campuslands.com', rol: 'Admin', estado: 'Activo', ultimoIngreso: '25 de ago de 2026', creado: '04 de feb de 2026' },
];

async function seedCollection(name, docs) {
  console.log(`\n${name} (${docs.length} documentos)`);
  for (const { id, ...data } of docs) {
    const ref = db.collection(name).doc(id);
    const existing = await ref.get();
    console.log(`  ${id}: ${existing.exists ? 'ya existe (se sobrescribirá con merge)' : 'nuevo'} -> ${JSON.stringify(data)}`);
  }
}

async function applyCollection(name, docs, backupDir) {
  const snap = await db.collection(name).get();
  const current = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
  writeFileSync(join(backupDir, `${name}.json`), JSON.stringify(current, null, 2));

  for (const { id, ...data } of docs) {
    await db.collection(name).doc(id).set({ ...data, createdAt: new Date() }, { merge: true });
    console.log(`  ✅ ${name}/${id}`);
  }
}

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================');

  await seedCollection('ia_academy_permisos_solicitudes', PERMISOS);
  await seedCollection('ia_academy_usuarios', USUARIOS);

  if (!APPLY) {
    console.log('\n(dry-run: no se escribió nada. Vuelve a correr con --apply para aplicar.)');
    process.exit(0);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `ia_academy_seed_${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  console.log(`\nBackup (estado previo de ambas colecciones) guardado en ${backupDir}`);

  console.log('\nAplicando ia_academy_permisos_solicitudes...');
  await applyCollection('ia_academy_permisos_solicitudes', PERMISOS, backupDir);

  console.log('\nAplicando ia_academy_usuarios...');
  await applyCollection('ia_academy_usuarios', USUARIOS, backupDir);

  console.log('\n✅ Listo.');
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
