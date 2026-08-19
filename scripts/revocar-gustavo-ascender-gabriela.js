// Parte de la eliminación del login manual (email/contraseña) del CRM.
// gustavo.navarro@campuslands.com solo tenía el proveedor 'password' (sin Google/Microsoft
// vinculado), así que en vez de migrarlo se decidió eliminar su cuenta por completo y
// ascender a gabriela.pedraza@campuslands.com (ya usa Microsoft) al rol 'dev'.
//
// Uso:
//   node scripts/revocar-gustavo-ascender-gabriela.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/revocar-gustavo-ascender-gabriela.js --apply    -> aplica los cambios (hace backup antes de escribir)

import { db, auth } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

const PROMOTE_EMAIL = 'gabriela.pedraza@campuslands.com';
const PROMOTE_TO_ROLE = 'dev';
const REMOVE_EMAIL = 'gustavo.navarro@campuslands.com';

async function getAuthAccount(email) {
  try {
    const user = await auth.getUserByEmail(email);
    return { exists: true, uid: user.uid, providers: user.providerData.map(p => p.providerId) };
  } catch (err) {
    if (err.code === 'auth/user-not-found') return { exists: false };
    throw err;
  }
}

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================\n');

  const promoteDoc = await db.collection('allowed_users').doc(PROMOTE_EMAIL).get();
  const promoteAuth = await getAuthAccount(PROMOTE_EMAIL);
  const removeDoc = await db.collection('allowed_users').doc(REMOVE_EMAIL).get();
  const removeAuth = await getAuthAccount(REMOVE_EMAIL);

  console.log(`--- Ascender a Dev ---`);
  console.log(`  ${PROMOTE_EMAIL}`);
  console.log(`    Firestore: ${promoteDoc.exists ? `role actual = ${promoteDoc.data().role ?? '(sin rol)'}` : 'NO EXISTE (se creará)'}`);
  console.log(`    Auth: ${promoteAuth.exists ? `existe, proveedores = ${promoteAuth.providers.join(', ')}` : 'NO EXISTE'}`);

  console.log(`\n--- Revocar acceso y eliminar cuenta ---`);
  console.log(`  ${REMOVE_EMAIL}`);
  console.log(`    Firestore: ${removeDoc.exists ? 'existe (se eliminará el documento)' : 'ya no existe'}`);
  console.log(`    Auth: ${removeAuth.exists ? `existe, proveedores = ${removeAuth.providers.join(', ')} (se eliminará la cuenta completa)` : 'ya no existe'}`);

  if (!APPLY) {
    console.log('\n(dry-run: no se escribió nada. Revisa el reporte y vuelve a correr con --apply para aplicar.)');
    process.exit(0);
  }

  // --- Backup antes de escribir ---
  const snap = await db.collection('allowed_users').get();
  const currentDocs = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `allowed_users_${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(join(backupDir, 'allowed_users.json'), JSON.stringify(currentDocs, null, 2));
  console.log(`\nBackup guardado en ${backupDir}`);

  // --- Ascender a Gabriela ---
  await db.collection('allowed_users').doc(PROMOTE_EMAIL).set(
    {
      email: PROMOTE_EMAIL,
      role: PROMOTE_TO_ROLE,
      nombre: promoteDoc.exists ? (promoteDoc.data().nombre ?? '') : '',
      isCotizador: promoteDoc.exists ? (promoteDoc.data().isCotizador ?? false) : false,
      createdAt: promoteDoc.exists ? promoteDoc.data().createdAt : new Date(),
    },
    { merge: true }
  );
  console.log(`✅ ${PROMOTE_EMAIL} -> role: ${PROMOTE_TO_ROLE}`);

  // --- Revocar y eliminar a Gustavo ---
  if (removeDoc.exists) {
    await db.collection('allowed_users').doc(REMOVE_EMAIL).delete();
    console.log(`🗑️  Documento de acceso eliminado: ${REMOVE_EMAIL}`);
  }
  if (removeAuth.exists) {
    await auth.deleteUser(removeAuth.uid);
    console.log(`🗑️  Cuenta de Firebase Auth eliminada: ${REMOVE_EMAIL}`);
  }

  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN POST-CAMBIO');
  console.log('====================================================');
  const verifySnap = await db.collection('allowed_users').get();
  verifySnap.forEach(doc => {
    const d = doc.data();
    console.log(`  ${doc.id} -> role: ${d.role ?? '(sin rol)'}, isCotizador: ${d.isCotizador ?? false}`);
  });
  console.log(`\nTotal usuarios con acceso: ${verifySnap.size}`);
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
