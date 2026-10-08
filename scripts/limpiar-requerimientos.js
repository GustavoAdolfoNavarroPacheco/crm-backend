import { FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { db } from '../config.js';

const bucket = getStorage().bucket('dbfullservice-1b6ed.firebasestorage.app');

async function cleanFirestoreAndStorage() {
  console.log('--- Limpiando Firestore y Storage ---');
  
  // 1. Storage: delete the pdfs if they exist
  const filesToDelete = [
    'requerimientos/req_20260529_162601.pdf',
    'seguimiento/Test_Company_1784812652363_requerimiento.pdf'
  ];

  for (const filePath of filesToDelete) {
    try {
      const file = bucket.file(filePath);
      const [exists] = await file.exists();
      if (exists) {
        await file.delete();
        console.log(`✅ Archivo eliminado de Storage: ${filePath}`);
      } else {
        console.log(`ℹ️ Archivo no existe en Storage: ${filePath}`);
      }
    } catch (err) {
      console.warn(`⚠️ Error al borrar archivo ${filePath} de Storage:`, err.message);
    }
  }

  // 2. Firestore: delete field from all documents in relevant collections
  const collections = ['empresas', 'int_empresas', 'seguimiento_empresas', 'int_seguimiento_empresas'];

  for (const col of collections) {
    const snap = await db.collection(col).get();
    let updatedCount = 0;
    for (const doc of snap.docs) {
      const data = doc.data();
      const updates = {};
      if (data.requerimientoArchivo !== undefined) {
        updates.requerimientoArchivo = FieldValue.delete();
      }
      if (data.requerimiento !== undefined) {
        updates.requerimiento = FieldValue.delete();
      }
      if (data.requerimiento_archivo !== undefined) {
        updates.requerimiento_archivo = FieldValue.delete();
      }

      if (Object.keys(updates).length > 0) {
        await db.collection(col).doc(doc.id).update(updates);
        updatedCount++;
        console.log(`✅ Doc ${doc.id} en ${col} (${data.nombre || data.razonSocial || data.nombreComercial}) actualizado, campos de requerimiento eliminados.`);
      }
    }
    console.log(`Colección ${col}: ${updatedCount} docs actualizados.`);
  }

  console.log('--- Limpieza de BBDD y Storage finalizada con éxito ---');
}

cleanFirestoreAndStorage().then(() => process.exit(0)).catch(err => {
  console.error('Error fatal:', err);
  process.exit(1);
});
