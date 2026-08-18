import { db } from '../config.js';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TARGET_COMERCIAL = 'PEDRAZA GABRIELA';

async function backupCollection(collectionName, backupDir) {
  const snap = await db.collection(collectionName).get();
  const docs = {};
  snap.forEach(doc => {
    docs[doc.id] = doc.data();
  });
  
  const filePath = join(backupDir, `${collectionName}.json`);
  writeFileSync(filePath, JSON.stringify(docs, null, 2), 'utf8');
  console.log(`📦 Respaldo guardado: ${collectionName} (${snap.size} documentos) -> ${filePath}`);
  return snap.size;
}

async function updateFacturasCollection(collectionName) {
  const snap = await db.collection(collectionName).get();
  console.log(`\n🔄 Procesando colección: ${collectionName} (${snap.size} documentos)...`);
  
  if (snap.empty) {
    console.log(`   (Colección ${collectionName} está vacía, no requiere cambios)`);
    return { total: 0, updated: 0 };
  }

  let batch = db.batch();
  let opCount = 0;
  let updatedCount = 0;

  for (const doc of snap.docs) {
    batch.update(doc.ref, { comercial: TARGET_COMERCIAL });
    opCount++;
    updatedCount++;

    if (opCount >= 400) {
      await batch.commit();
      console.log(`   💾 Commit de lote (${opCount} actualizaciones)...`);
      batch = db.batch();
      opCount = 0;
    }
  }

  if (opCount > 0) {
    await batch.commit();
    console.log(`   💾 Commit de lote final (${opCount} actualizaciones)...`);
  }

  return { total: snap.size, updated: updatedCount };
}

async function ensureCatalogComercial(collectionName) {
  const snap = await db.collection(collectionName).get();
  const exists = snap.docs.some(doc => doc.data()?.nombre?.trim()?.toUpperCase() === TARGET_COMERCIAL);

  if (!exists) {
    const docRef = await db.collection(collectionName).add({
      nombre: TARGET_COMERCIAL
    });
    console.log(`✅ Agregado "${TARGET_COMERCIAL}" al catálogo "${collectionName}" con ID: ${docRef.id}`);
  } else {
    console.log(`ℹ️ "${TARGET_COMERCIAL}" ya existe en el catálogo "${collectionName}"`);
  }
}

async function main() {
  console.log('====================================================');
  console.log(`🚀 INICIANDO ACTUALIZACIÓN MASIVA DE COMERCIAL -> "${TARGET_COMERCIAL}"`);
  console.log('====================================================\n');

  // 1. Crear directorio de respaldo
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(__dirname, '..', 'backups', `facturas_${timestamp}`);
  if (!existsSync(backupDir)) {
    mkdirSync(backupDir, { recursive: true });
  }

  console.log(`📁 Directorio de respaldo: ${backupDir}\n`);

  // 2. Respaldar colecciones
  await backupCollection('facturas', backupDir);
  await backupCollection('int_facturas', backupDir);
  await backupCollection('comerciales', backupDir);
  await backupCollection('int_comerciales', backupDir);

  // 3. Actualizar facturas (reemplazar todas las filas por "PEDRAZA GABRIELA")
  const localRes = await updateFacturasCollection('facturas');
  const intlRes = await updateFacturasCollection('int_facturas');

  // 4. Asegurar existencia en catálogos para filtros UI
  console.log('\n--- VERIFICANDO CATÁLOGOS DE COMERCIALES ---');
  await ensureCatalogComercial('comerciales');
  await ensureCatalogComercial('int_comerciales');

  // 5. Verificación final
  console.log('\n====================================================');
  console.log('🔍 VERIFICACIÓN POST-ACTUALIZACIÓN');
  console.log('====================================================');

  const verifySnap = await db.collection('facturas').get();
  const distribution = {};
  verifySnap.forEach(doc => {
    const com = doc.data().comercial || '(SIN COMERCIAL)';
    distribution[com] = (distribution[com] || 0) + 1;
  });

  console.log(`Total facturas locales: ${verifySnap.size}`);
  console.log('Distribución por comercial:', distribution);

  const nonCompliant = verifySnap.docs.filter(d => d.data().comercial !== TARGET_COMERCIAL);
  if (nonCompliant.length === 0) {
    console.log(`\n🎉 ÉXITO TOTAL: El 100% de las facturas (${verifySnap.size}/${verifySnap.size}) tienen asignado el comercial "${TARGET_COMERCIAL}".`);
  } else {
    console.error(`\n⚠️ ALERTA: Hay ${nonCompliant.length} facturas que no tienen el comercial esperado.`);
  }
}

main().catch(err => {
  console.error('❌ ERROR FATAL EN MIGRACIÓN:', err);
  process.exit(1);
});
