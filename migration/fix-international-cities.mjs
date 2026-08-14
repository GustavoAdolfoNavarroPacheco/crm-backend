import { db } from '../config.js';
import { Client } from 'pg';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const INT_CITIES_MAP = {
  '5mhk5pOFjB6S9ytCRZbA': 'Houston',
  'GBRQg6kufyrImiePXt1o': 'New York',
  'IubIierlRO4ZSco6tgXT': 'Miami',
  'WlxwoOG3ENqOvHmYS2fK': 'Naples',
  'h4govjt3CVBp6bCk8m9c': 'San Francisco',
  'ix5SNnFD5GZqIvkjkwDG': 'Orlando',
  'FIBleT4S7J8snrKZFlGZ': 'España',
};

async function fixFirestore() {
  console.log('=== 1. Normalizando ciudades internacionales en Firestore ===');
  
  // 1. int_empresas
  const empSnap = await db.collection('int_empresas').get();
  for (const doc of empSnap.docs) {
    const data = doc.data();
    if (data.ciudad && INT_CITIES_MAP[data.ciudad]) {
      const cityName = INT_CITIES_MAP[data.ciudad];
      await db.collection('int_empresas').doc(doc.id).update({
        ciudad: cityName,
      });
      console.log(`✅ int_empresas "${data.nombre}" (${doc.id}): ciudad "${data.ciudad}" -> "${cityName}"`);
    }
  }

  // 2. int_seguimiento_empresas
  const segSnap = await db.collection('int_seguimiento_empresas').get();
  for (const doc of segSnap.docs) {
    const data = doc.data();
    if (data.ciudad && INT_CITIES_MAP[data.ciudad]) {
      const cityName = INT_CITIES_MAP[data.ciudad];
      await db.collection('int_seguimiento_empresas').doc(doc.id).update({
        ciudad: cityName,
      });
      console.log(`✅ int_seguimiento_empresas "${data.nombreComercial}" (${doc.id}): ciudad "${data.ciudad}" -> "${cityName}"`);
    }
  }
}

async function fixPostgres() {
  if (!process.env.DATABASE_URL) return;
  console.log('\n=== 2. Asegurando catálogo y registros internacionales en PostgreSQL ===');
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Asegurar ciudades internacionales en tabla ciudades
  for (const [id, nombre] of Object.entries(INT_CITIES_MAP)) {
    await client.query(
      `INSERT INTO ciudades (id, nombre, environment)
       VALUES ($1, $2, 'international')
       ON CONFLICT (id) DO UPDATE SET
         nombre = EXCLUDED.nombre,
         environment = 'international'`,
      [id, nombre]
    );
  }
  console.log('✅ Ciudades internacionales aseguradas en PostgreSQL.');

  const { rows } = await client.query(
    "SELECT id, nombre, ciudad_id, environment FROM empresas WHERE environment = 'international'"
  );
  console.log('Empresas internacionales en PostgreSQL:', rows);

  await client.end();
}

async function main() {
  await fixFirestore();
  await fixPostgres();
  console.log('\n🎉 Normalización de ciudades internacionales completada con éxito.');
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
