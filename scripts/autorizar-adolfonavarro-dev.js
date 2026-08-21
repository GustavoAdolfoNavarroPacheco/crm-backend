// Vuelve a autorizar a adolfonavarro0212@gmail.com con rol 'dev' (Developer: acceso total +
// gestión de usuarios). Esta cuenta había sido revocada a propósito en
// migrar-roles-allowed-users.js ("Confirmados por el dueño del sistema para revocar acceso");
// se reautoriza ahora por decisión explícita, confirmada de nuevo pese a ese antecedente.
// No es una cuenta @campuslands.com — el dominio de correo no es una restricción a nivel de
// Firebase Auth ni de firestore.rules, solo una convención de la UI para sugerir correos al
// dar de alta usuarios nuevos; cualquier cuenta de Google/Microsoft con un documento en
// allowed_users puede entrar.
//
// Uso:
//   node scripts/autorizar-adolfonavarro-dev.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/autorizar-adolfonavarro-dev.js --apply    -> aplica el cambio (hace backup antes de escribir)

import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

const EMAIL = 'adolfonavarro0212@gmail.com';
const NOMBRE = 'Adolfo Navarro';
const ROLES = ['dev'];

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================\n');

  const docRef = db.collection('allowed_users').doc(EMAIL);
  const existing = await docRef.get();

  console.log(`${EMAIL}`);
  console.log(`  Estado actual: ${existing.exists ? `existe -> ${JSON.stringify(existing.data())}` : 'no existe en allowed_users'}`);
  console.log(`  Se escribirá:  roles: [${ROLES.join(', ')}], nombre: "${NOMBRE}"`);

  if (!APPLY) {
    console.log('\n(dry-run: no se escribió nada. Vuelve a correr con --apply para aplicar.)');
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

  await docRef.set(
    {
      email: EMAIL,
      nombre: NOMBRE,
      roles: ROLES,
      isCotizador: existing.exists ? (existing.data().isCotizador ?? false) : false,
      createdAt: existing.exists ? existing.data().createdAt : new Date(),
    },
    { merge: true }
  );
  console.log(`✅ ${EMAIL} -> roles: [${ROLES.join(', ')}]`);

  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN');
  console.log('====================================================');
  const verify = await docRef.get();
  console.log(`  ${EMAIL} -> ${JSON.stringify(verify.data())}`);
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
