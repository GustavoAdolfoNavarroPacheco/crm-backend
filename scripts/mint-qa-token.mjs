// Utilidad temporal para generar un custom token de Firebase Auth y probar el CRM localmente
// sin pasar por el popup real de Google/Microsoft (ver DevLoginPage.tsx en el frontend).
// Uso:  node scripts/mint-qa-token.mjs correo@ejemplo.com
// Bórrala cuando ya no la necesites — es un atajo de QA, no parte del producto.
import { auth } from '../config.js';

const email = process.argv[2];
if (!email) {
  console.error('Uso: node scripts/mint-qa-token.mjs correo@ejemplo.com');
  process.exit(1);
}

const usuario = await auth.getUserByEmail(email);
const token = await auth.createCustomToken(usuario.uid);
console.log('\nCustom token (dura 1h):\n');
console.log(token);
console.log('\nPégalo en la pantalla "Acceso de QA" del CRM.\n');
