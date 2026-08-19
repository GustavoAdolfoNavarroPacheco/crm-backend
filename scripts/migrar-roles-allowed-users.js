// Corrige SEC-001/SEC-002: reemplaza el sistema de permisos (modifyLocal/modifyInternational)
// por dos roles explícitos en `allowed_users` y deja solo a los 3 usuarios reales del equipo.
//
// Uso:
//   node scripts/migrar-roles-allowed-users.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/migrar-roles-allowed-users.js --apply    -> aplica los cambios (hace backup antes de escribir)
//
// No borra cuentas de Firebase Auth, solo los documentos de Firestore en `allowed_users`.
// Si gustavo.navarro@campuslands.com o hector.enriquez@campuslands.com aún no tienen cuenta
// de Firebase Auth, este script lo advierte pero no la crea (se hace desde la consola de
// Firebase o desde el panel de Usuarios de la app, ya corregido).

import { db, auth } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

// Los usuarios que deben conservar acceso, con su rol nuevo.
// hector.enriquez@campuslands.com queda fuera a propósito: todavía no tiene cuenta
// de Firebase Auth, así que se agrega desde el panel "Usuarios y Roles" de la app
// (ya con el sistema de roles corregido), que crea la cuenta y el permiso a la vez.
const KEEP_ROLES = {
  'gustavo.navarro@campuslands.com': 'dev',
  'gabriela.pedraza@campuslands.com': 'fullservice',
};

// Confirmados por el dueño del sistema para revocar acceso.
const DELETE_EMAILS = [
  'adolfonavarro0212@gmail.com',
  'campuslandsglobal@gmail.com',
  'campuslandshector@gmail.com',
  'gabrielapedrazacampuslands@gmail.com',
  'jmartineztapias15@gmail.com',
];

async function checkAuthAccount(email) {
  try {
    const user = await auth.getUserByEmail(email);
    return { exists: true, uid: user.uid };
  } catch (err) {
    if (err.code === 'auth/user-not-found') return { exists: false };
    throw err;
  }
}

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================\n');

  const snap = await db.collection('allowed_users').get();
  const currentDocs = new Map(snap.docs.map(d => [d.id, d.data()]));

  console.log(`Usuarios actuales en allowed_users: ${currentDocs.size}\n`);

  // --- Plan: usuarios a conservar/actualizar con su rol ---
  console.log('--- Se conservan (rol asignado) ---');
  const keepPlan = [];
  for (const [email, role] of Object.entries(KEEP_ROLES)) {
    const existing = currentDocs.get(email);
    const authAccount = await checkAuthAccount(email);
    keepPlan.push({ email, role, existing, authAccount });
    console.log(
      `  ${email} -> role: ${role}` +
      (existing ? ' (documento ya existe, se actualiza)' : ' (documento NO existe, se creará)') +
      (authAccount.exists ? '' : '  ⚠️ SIN CUENTA de Firebase Auth todavía — no podrá iniciar sesión hasta que se cree.')
    );
  }

  // --- Plan: usuarios a eliminar ---
  console.log('\n--- Se eliminan (acceso revocado, confirmado) ---');
  const deletePlan = [];
  for (const email of DELETE_EMAILS) {
    const existing = currentDocs.get(email);
    if (existing) {
      deletePlan.push({ email, existing });
      console.log(`  ${email} (rol/flags actuales: ${JSON.stringify({ isCotizador: existing.isCotizador ?? false })})`);
    } else {
      console.log(`  ${email} (ya no existe en allowed_users, nada que hacer)`);
    }
  }

  // --- Cualquier otro documento no contemplado explícitamente ---
  const known = new Set([...Object.keys(KEEP_ROLES), ...DELETE_EMAILS]);
  const unexpected = [...currentDocs.keys()].filter(email => !known.has(email));
  if (unexpected.length > 0) {
    console.log('\n⚠️ ATENCIÓN: hay usuarios en allowed_users que no estaban en ninguna lista (no se tocan):');
    unexpected.forEach(email => console.log(`  ${email}`));
  }

  if (!APPLY) {
    console.log('\n(dry-run: no se escribió nada. Revisa el reporte y vuelve a correr con --apply para aplicar.)');
    process.exit(0);
  }

  // --- Backup antes de escribir ---
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `allowed_users_${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(
    join(backupDir, 'allowed_users.json'),
    JSON.stringify(Object.fromEntries(currentDocs), null, 2)
  );
  console.log(`\nBackup guardado en ${backupDir}`);

  // --- Aplicar roles ---
  for (const { email, role, existing } of keepPlan) {
    await db.collection('allowed_users').doc(email).set(
      {
        email,
        role,
        nombre: existing?.nombre ?? '',
        isCotizador: existing?.isCotizador ?? false,
        createdAt: existing?.createdAt ?? new Date(),
      },
      { merge: true }
    );
    console.log(`✅ ${email} -> role: ${role}`);
  }

  // --- Aplicar eliminaciones ---
  for (const { email } of deletePlan) {
    await db.collection('allowed_users').doc(email).delete();
    console.log(`🗑️  Acceso revocado: ${email}`);
  }

  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN POST-MIGRACIÓN');
  console.log('====================================================');
  const verifySnap = await db.collection('allowed_users').get();
  verifySnap.forEach(doc => {
    const d = doc.data();
    console.log(`  ${doc.id} -> role: ${d.role ?? '(sin rol)'}, isCotizador: ${d.isCotizador ?? false}`);
  });
  console.log(`\nTotal usuarios con acceso tras la migración: ${verifySnap.size}`);
}

main().catch((err) => {
  console.error('Error en la migración:', err);
  process.exit(1);
});
