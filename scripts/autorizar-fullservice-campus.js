// Otorga acceso real a la web (colección allowed_users) a fullservice.campus@gmail.com, con
// rol 'ia-academy' (mismo patrón que autorizar-ia-academy.js).
//
// Uso:
//   node scripts/autorizar-fullservice-campus.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/autorizar-fullservice-campus.js --apply    -> aplica el cambio (hace backup antes de escribir)

import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

const EMAIL = 'fullservice.campus@gmail.com';
const NOMBRE = 'FullService Campus';
const ROLES = ['ia-academy'];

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
  const currentDocs = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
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
    { merge: true },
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
