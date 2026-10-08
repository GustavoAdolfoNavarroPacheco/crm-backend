// Pasa a Firestore la lista de personas que administran el apartado "Usuarios" de IA Academy y de Tech Leap.
// Hasta ahora esa lista estaba escrita en el código (frontend/src/lib/permissions.ts y firestore.rules);
// ahora vive en el documento de cada persona (allowed_users/{email}) como una marca booleana:
//   adminUsuariosIaAcademy: true   (IA Academy)
//   adminUsuariosTechLeap:  true   (Tech Leap)
// Después se editan desde la web: Configuración > Usuarios > Editar permisos.
//
// Solo ESCRIBE la marca en quien ya existe en allowed_users y ya tiene el rol de su área; a quien no cumpla
// lo reporta y lo deja sin tocar (nunca crea usuarios ni cambia roles).
//
// Uso:
//   node scripts/migrar-admins-de-area.js            -> dry-run (solo lee, imprime un reporte)
//   node scripts/migrar-admins-de-area.js --apply    -> aplica (hace backup de allowed_users antes de escribir)

import { db } from '../config.js';
import { writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const APPLY = process.argv.includes('--apply');

// Las listas que estaban en el código (ya retiradas de frontend y reglas). Script de un solo uso, ya aplicado; se conserva como registro.
const AREAS = [
  {
    campo: 'adminUsuariosIaAcademy',
    rol: 'ia-academy',
    emails: [
      'alexandra.villamizar@campuslands.com',
      'ana.castro@campuslands.com',
      'maria.gongora@campuslands.com',
      'gabriela.pedraza@campuslands.com',
    ],
  },
  {
    campo: 'adminUsuariosTechLeap',
    rol: 'tech-leap',
    emails: [
      'karolain.huerfano@campuslands.com',
      'sara.lozano@campuslands.com',
      'marcela.parra@campuslands.com',
      'claudia.murillo@campuslands.com',
    ],
  },
];

// Mismo criterio que el frontend y las reglas: `roles` (array) o, en documentos viejos, `role` (texto).
const rolesDe = (data) => (Array.isArray(data.roles) ? data.roles : data.role ? [data.role] : []);

async function main() {
  console.log(APPLY ? 'MODO: APLICAR CAMBIOS (--apply)' : 'MODO: DRY-RUN (solo lectura, no se escribe nada)');
  console.log('====================================================\n');

  const aEscribir = [];
  const omitidos = [];

  for (const { campo, rol, emails } of AREAS) {
    console.log(`${campo}  (rol requerido: ${rol})`);
    for (const email of emails) {
      const docRef = db.collection('allowed_users').doc(email);
      const snap = await docRef.get();
      if (!snap.exists) {
        console.log(`  ⚠️  ${email} -> no existe en allowed_users: se omite`);
        omitidos.push({ email, campo, motivo: 'no existe en allowed_users' });
        continue;
      }
      const data = snap.data();
      if (!rolesDe(data).includes(rol)) {
        console.log(`  ⚠️  ${email} -> no tiene el rol '${rol}' (roles: ${JSON.stringify(rolesDe(data))}): se omite`);
        omitidos.push({ email, campo, motivo: `sin el rol ${rol}` });
        continue;
      }
      if (data[campo] === true) {
        console.log(`  ·  ${email} -> ya tiene la marca`);
        continue;
      }
      console.log(`  ✔  ${email} -> se escribirá ${campo}: true`);
      aEscribir.push({ email, campo, docRef });
    }
    console.log('');
  }

  if (!APPLY) {
    console.log(`(dry-run: ${aEscribir.length} marca(s) por escribir, ${omitidos.length} omitida(s). Vuelve a correr con --apply para aplicar.)`);
    process.exit(0);
  }

  if (aEscribir.length === 0) {
    console.log('Nada que escribir.');
    process.exit(0);
  }

  // --- Backup antes de escribir ---
  const snap = await db.collection('allowed_users').get();
  const currentDocs = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `allowed_users_${stamp}`);
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(join(backupDir, 'allowed_users.json'), JSON.stringify(currentDocs, null, 2));
  console.log(`Backup guardado en ${backupDir}\n`);

  for (const { email, campo, docRef } of aEscribir) {
    await docRef.set({ [campo]: true }, { merge: true });
    console.log(`✅ ${email} -> ${campo}: true`);
  }

  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN');
  console.log('====================================================');
  let fallos = 0;
  for (const { email, campo, docRef } of aEscribir) {
    const verify = await docRef.get();
    const ok = verify.data()?.[campo] === true;
    if (!ok) fallos += 1;
    console.log(`  ${ok ? '✅' : '❌'} ${email} -> ${campo}: ${verify.data()?.[campo]}`);
  }
  if (omitidos.length > 0) {
    console.log(`\n⚠️  ${omitidos.length} persona(s) de la lista no recibieron la marca (ver arriba). Mientras la lista siga en el código, conservan el acceso.`);
  }
  if (fallos > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Error:', err);
  process.exit(1);
});
