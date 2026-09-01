// Corrige un typo: se había otorgado acceso a "fullservice.campus@gmail.com" (singular) por
// error; el correo correcto es "fullservices.campus@gmail.com" (plural). Elimina el doc mal
// escrito y crea el correcto con los mismos datos (rol 'ia-academy').
//
// Uso:
//   node scripts/corregir-fullservices-campus.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/corregir-fullservices-campus.js --apply    -> aplica el cambio (hace backup antes de escribir)

import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

const WRONG_EMAIL = 'fullservice.campus@gmail.com';
const CORRECT_EMAIL = 'fullservices.campus@gmail.com';
const NOMBRE = 'FullService Campus';
const ROLES = ['ia-academy'];

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================\n');

  const wrongRef = db.collection('allowed_users').doc(WRONG_EMAIL);
  const correctRef = db.collection('allowed_users').doc(CORRECT_EMAIL);
  const wrongDoc = await wrongRef.get();
  const correctDoc = await correctRef.get();

  console.log(`--- Eliminar (typo) ---`);
  console.log(`  ${WRONG_EMAIL}`);
  console.log(`    Estado actual: ${wrongDoc.exists ? `existe -> ${JSON.stringify(wrongDoc.data())}` : 'ya no existe'}`);

  console.log(`\n--- Crear (correcto) ---`);
  console.log(`  ${CORRECT_EMAIL}`);
  console.log(`    Estado actual: ${correctDoc.exists ? `ya existe -> ${JSON.stringify(correctDoc.data())}` : 'no existe (se creará)'}`);
  console.log(`    Se escribirá:  roles: [${ROLES.join(', ')}], nombre: "${NOMBRE}"`);

  if (!APPLY) {
    console.log('\n(dry-run: no se escribió nada. Vuelve a correr con --apply para aplicar.)');
    process.exit(0);
  }

  // --- Backup antes de escribir ---
  const snap = await db.collection('allowed_users').get();
  const currentDocs = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `allowed_users_${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(join(backupDir, 'allowed_users.json'), JSON.stringify(currentDocs, null, 2));
  console.log(`\nBackup guardado en ${backupDir}`);

  if (wrongDoc.exists) {
    await wrongRef.delete();
    console.log(`🗑️  Documento eliminado: ${WRONG_EMAIL}`);
  }

  await correctRef.set(
    {
      email: CORRECT_EMAIL,
      nombre: NOMBRE,
      roles: ROLES,
      isCotizador: correctDoc.exists ? (correctDoc.data().isCotizador ?? false) : false,
      createdAt: correctDoc.exists ? correctDoc.data().createdAt : new Date(),
    },
    { merge: true },
  );
  console.log(`✅ ${CORRECT_EMAIL} -> roles: [${ROLES.join(', ')}]`);

  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN');
  console.log('====================================================');
  const verifyWrong = await wrongRef.get();
  const verifyCorrect = await correctRef.get();
  console.log(`  ${WRONG_EMAIL} -> ${verifyWrong.exists ? JSON.stringify(verifyWrong.data()) : 'no existe (correcto)'}`);
  console.log(`  ${CORRECT_EMAIL} -> ${JSON.stringify(verifyCorrect.data())}`);
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
