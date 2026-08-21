// Migra allowed_users/{email}.role (string | null) -> .roles (string[]), para soportar
// que un usuario tenga varios roles a la vez (CEO, Coordinador de Operaciones y los roles
// departamentales de solo lectura nuevos). El campo `role` viejo NO se borra (por seguridad,
// para poder revisar/revertir); el código deja de leerlo desde este cambio.
//
// Uso:
//   node scripts/migrar-role-a-roles.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/migrar-role-a-roles.js --apply    -> aplica los cambios (hace backup antes de escribir)

import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================\n');

  const snap = await db.collection('allowed_users').get();
  console.log(`Usuarios en allowed_users: ${snap.size}\n`);

  const plan = [];
  const warnings = [];

  snap.forEach((doc) => {
    const data = doc.data();
    if (Array.isArray(data.roles)) {
      console.log(`  ${doc.id} -> ya tiene roles: [${data.roles.join(', ')}] (sin cambios)`);
      return;
    }
    const roles = data.role ? [data.role] : [];
    plan.push({ email: doc.id, roles });
    if (roles.length === 0) {
      warnings.push(doc.id);
      console.log(`  ${doc.id} -> role: ${data.role ?? '(ninguno)'} => roles: [] ⚠️ quedará SIN acceso a ningún módulo`);
    } else {
      console.log(`  ${doc.id} -> role: ${data.role} => roles: [${roles.join(', ')}]`);
    }
  });

  if (warnings.length > 0) {
    console.log(`\n⚠️ ${warnings.length} usuario(s) quedarán con roles: [] tras la migración (no verán ningún módulo).`);
    console.log('   Antes de --apply, decide si conviene asignarles un rol real desde el panel Usuarios.');
    console.log(`   Afectados: ${warnings.join(', ')}`);
  }

  if (plan.length === 0) {
    console.log('\nNada que migrar: todos los documentos ya tienen `roles`.');
    process.exit(0);
  }

  if (!APPLY) {
    console.log(`\n(dry-run: ${plan.length} documento(s) se actualizarían. Vuelve a correr con --apply para aplicar.)`);
    process.exit(0);
  }

  // --- Backup antes de escribir ---
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `allowed_users_role_a_roles_${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(
    join(backupDir, 'allowed_users.json'),
    JSON.stringify(Object.fromEntries(snap.docs.map(d => [d.id, d.data()])), null, 2)
  );
  console.log(`\nBackup guardado en ${backupDir}`);

  for (const { email, roles } of plan) {
    await db.collection('allowed_users').doc(email).set({ roles }, { merge: true });
    console.log(`✅ ${email} -> roles: [${roles.join(', ')}]`);
  }

  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN POST-MIGRACIÓN');
  console.log('====================================================');
  const verifySnap = await db.collection('allowed_users').get();
  verifySnap.forEach((doc) => {
    const d = doc.data();
    console.log(`  ${doc.id} -> roles: [${(d.roles || []).join(', ')}], isCotizador: ${d.isCotizador ?? false}`);
  });
  console.log(`\nTotal usuarios migrados: ${plan.length}`);
}

main().catch((err) => {
  console.error('Error en la migración:', err);
  process.exit(1);
});
