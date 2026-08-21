import { db } from '../config.js';

async function checkSpecificEmpresas() {
  const snap = await db.collection('empresas').get();
  snap.forEach(d => {
    const data = d.data();
    const name = (data.nombre || data.razonSocial || '').toLowerCase();
    if (name.includes('bairos') || name.includes('smart') || name.includes('energas')) {
      console.log(`\nDoc ID: ${d.id}`);
      console.log(`Nombre: ${data.nombre}`);
      console.log(`Razón Social: ${data.razonSocial}`);
      console.log(`Pais: ${JSON.stringify(data.pais)}`);
      console.log(`Departamento: ${JSON.stringify(data.departamento)}`);
      console.log(`Ciudad: ${JSON.stringify(data.ciudad)}`);
    }
  });
}

checkSpecificEmpresas().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
