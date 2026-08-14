import { db } from '../config.js';
import { Client } from 'pg';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const EMPRESA_ID = 'FpdXgpNbYDQpfJ8vX7x9';
const PROYECTO_ID = 'ZYbjnFS9eQOOHChwfCFW';

async function transferInFirestore() {
  console.log('--- 1. Verificando y transfiriendo en Firestore ---');
  
  // 1. Obtener documento de empresa
  const empDoc = await db.collection('empresas').doc(EMPRESA_ID).get();
  if (!empDoc.exists) {
    console.log('⚠️ La empresa ya no está en la colección local "empresas" (quizás ya fue transferida).');
  } else {
    const empData = empDoc.data();
    console.log('Empresa a transferir:', empData);

    // Guardar en int_empresas con ciudad = 'España'
    await db.collection('int_empresas').doc(EMPRESA_ID).set({
      ...empData,
      ciudad: 'España',
    });
    console.log('✅ Guardada en int_empresas con ID:', EMPRESA_ID);

    // Eliminar de empresas local
    await db.collection('empresas').doc(EMPRESA_ID).delete();
    console.log('✅ Eliminada de empresas (local).');
  }

  // 2. Obtener proyecto asociado
  const proyDoc = await db.collection('proyectos').doc(PROYECTO_ID).get();
  if (!proyDoc.exists) {
    console.log('⚠️ El proyecto ya no está en "proyectos" local.');
  } else {
    const proyData = proyDoc.data();
    console.log('Proyecto a transferir:', proyData.nombre);

    // Guardar en int_proyectos
    await db.collection('int_proyectos').doc(PROYECTO_ID).set(proyData);
    console.log('✅ Guardado en int_proyectos con ID:', PROYECTO_ID);

    // Eliminar de proyectos local
    await db.collection('proyectos').doc(PROYECTO_ID).delete();
    console.log('✅ Eliminado de proyectos (local).');
  }

  // Verificar si hay clientes, facturas o recaudos asociados a la empresa
  const clientesSnap = await db.collection('clientes').where('empresaId', '==', EMPRESA_ID).get();
  for (const doc of clientesSnap.docs) {
    await db.collection('int_clientes').doc(doc.id).set(doc.data());
    await db.collection('clientes').doc(doc.id).delete();
    console.log(`✅ Cliente ${doc.id} transferido a int_clientes.`);
  }

  const facturasSnap = await db.collection('facturas').where('empresaId', '==', EMPRESA_ID).get();
  for (const doc of facturasSnap.docs) {
    await db.collection('int_facturas').doc(doc.id).set(doc.data());
    await db.collection('facturas').doc(doc.id).delete();
    console.log(`✅ Factura ${doc.id} transferida a int_facturas.`);
  }
}

async function transferInPostgres() {
  if (!process.env.DATABASE_URL) return;
  console.log('\n--- 2. Actualizando en PostgreSQL ---');
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Asegurar que la ciudad 'FIBleT4S7J8snrKZFlGZ' o 'España' tenga environment 'international' o exista
  await client.query(
    `INSERT INTO ciudades (id, nombre, environment)
     VALUES ('FIBleT4S7J8snrKZFlGZ', 'España', 'international')
     ON CONFLICT (id) DO UPDATE SET environment = 'international', nombre = 'España'`
  );

  // Actualizar empresa a international
  const { rowCount: empUpdated } = await client.query(
    `UPDATE empresas SET environment = 'international', ciudad_id = 'FIBleT4S7J8snrKZFlGZ' WHERE id = $1`,
    [EMPRESA_ID]
  );
  console.log(`✅ Empresas actualizadas en Postgres: ${empUpdated}`);

  // Actualizar proyectos a international
  const { rowCount: proyUpdated } = await client.query(
    `UPDATE proyectos SET environment = 'international' WHERE empresa_id = $1`,
    [EMPRESA_ID]
  );
  console.log(`✅ Proyectos actualizados en Postgres: ${proyUpdated}`);

  // Actualizar clientes asociados si hubieran
  const { rowCount: cliUpdated } = await client.query(
    `UPDATE clientes SET environment = 'international' WHERE empresa_id = $1`,
    [EMPRESA_ID]
  );
  console.log(`✅ Clientes actualizados en Postgres: ${cliUpdated}`);

  await client.end();
}

async function main() {
  await transferInFirestore();
  await transferInPostgres();
  console.log('\n🎉 Traslado de "Clinica Bairos" a Internacional completado con éxito.');
  process.exit(0);
}

main().catch(err => {
  console.error('Error al transferir:', err);
  process.exit(1);
});
