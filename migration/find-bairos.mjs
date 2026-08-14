import { db } from '../config.js';
import { Client } from 'pg';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

async function findInFirestore() {
  console.log('=== Buscando en Firestore ===');
  const collections = ['empresas', 'seguimiento_empresas', 'int_empresas', 'int_seguimiento_empresas'];
  for (const col of collections) {
    const snap = await db.collection(col).get();
    snap.forEach(doc => {
      const data = doc.data();
      const str = JSON.stringify(data).toLowerCase();
      if (str.includes('bairos') || str.includes('fpdxgp')) {
        console.log(`Encontrado en Firestore colección "${col}" ID=${doc.id}:`, data);
      }
    });
  }

  // Buscar también proyectos, clientes, facturas asociados
  const subCols = ['clientes', 'proyectos', 'facturas', 'recaudos', 'int_clientes', 'int_proyectos', 'int_facturas', 'int_recaudos'];
  for (const col of subCols) {
    const snap = await db.collection(col).get();
    snap.forEach(doc => {
      const data = doc.data();
      const str = JSON.stringify(data).toLowerCase();
      if (str.includes('bairos') || str.includes('fpdxgp')) {
        console.log(`Relacionado en Firestore colección "${col}" ID=${doc.id}:`, data);
      }
    });
  }
}

async function findInPostgres() {
  if (!process.env.DATABASE_URL) return;
  console.log('\n=== Buscando en PostgreSQL ===');
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const { rows: empRows } = await client.query(
    "SELECT * FROM empresas WHERE LOWER(nombre) LIKE '%bairos%' OR LOWER(razon_social) LIKE '%bairos%' OR id = 'FpdXgpNbYDQpfJ8vX7x9'"
  );
  console.log('Empresas en Postgres:', empRows);

  if (empRows.length > 0) {
    const empId = empRows[0].id;
    const { rows: cliRows } = await client.query('SELECT * FROM clientes WHERE empresa_id = $1', [empId]);
    console.log('Clientes asociados en Postgres:', cliRows);

    const { rows: proyRows } = await client.query('SELECT * FROM proyectos WHERE empresa_id = $1', [empId]);
    console.log('Proyectos asociados en Postgres:', proyRows);

    const { rows: factRows } = await client.query('SELECT * FROM facturas WHERE empresa_id = $1', [empId]);
    console.log('Facturas asociadas en Postgres:', factRows);
  }

  await client.end();
}

async function main() {
  await findInFirestore();
  await findInPostgres();
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
