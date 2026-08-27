// Otorga acceso real a la web (colección allowed_users) a las 7 personas del área IA Academy:
// 3 admins + 4 trainers. Todas quedan con rol 'ia-academy' — la distinción Admin/Trainer que
// ven en el panel "Usuarios" propio del área es por correo (ver IA_ACADEMY_ADMIN_EMAILS en
// frontend/src/lib/permissions.ts), no un rol distinto en este sistema de permisos.
//
// Uso:
//   node scripts/autorizar-ia-academy.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/autorizar-ia-academy.js --apply    -> aplica el cambio (hace backup antes de escribir)

import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

const PERSONAS = [
  { email: 'alexandra.villamizar@campuslands.com', nombre: 'Alexandra Villamizar' },
  { email: 'ana.castro@campuslands.com', nombre: 'Ana Castro' },
  { email: 'maria.gongora@campuslands.com', nombre: 'Maria Gongora' },
  { email: 'santiago.laguado@campuslands.com', nombre: 'Santiago Laguado' },
  { email: 'sergio.rojas@campuslands.com', nombre: 'Sergio Rojas' },
  { email: 'juan.florez@campuslands.com', nombre: 'Juan Florez' },
  { email: 'jorge.cristancho@campuslands.com', nombre: 'Jorge Cristancho' },
];
const ROLES = ['ia-academy'];

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================\n');

  const reportes = [];
  for (const { email, nombre } of PERSONAS) {
    const docRef = db.collection('allowed_users').doc(email);
    const existing = await docRef.get();
    console.log(`${email}`);
    console.log(`  Estado actual: ${existing.exists ? `existe -> ${JSON.stringify(existing.data())}` : 'no existe en allowed_users'}`);
    console.log(`  Se escribirá:  roles: [${ROLES.join(', ')}], nombre: "${nombre}"`);
    reportes.push({ email, nombre, docRef, existing });
  }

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

  for (const { email, nombre, docRef, existing } of reportes) {
    await docRef.set(
      {
        email,
        nombre,
        roles: ROLES,
        isCotizador: existing.exists ? (existing.data().isCotizador ?? false) : false,
        createdAt: existing.exists ? existing.data().createdAt : new Date(),
      },
      { merge: true },
    );
    console.log(`✅ ${email} -> roles: [${ROLES.join(', ')}]`);
  }

  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN');
  console.log('====================================================');
  for (const { email, docRef } of reportes) {
    const verify = await docRef.get();
    console.log(`  ${email} -> ${JSON.stringify(verify.data())}`);
  }
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
