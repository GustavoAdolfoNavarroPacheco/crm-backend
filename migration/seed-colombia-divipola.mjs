import { Client } from 'pg';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
dotenv.config({ path: join(__dirname, '.env') });

const SCHEMA_FILE = join(__dirname, 'sql', '001b_departamentos_ciudades.sql');

// Dataset DIVIPOLA Oficial
const DEPARTAMENTOS = [
  { id: '05', codigo: '05', nombre: 'Antioquia' },
  { id: '08', codigo: '08', nombre: 'Atlántico' },
  { id: '11', codigo: '11', nombre: 'Bogotá, D.C.' },
  { id: '13', codigo: '13', nombre: 'Bolívar' },
  { id: '15', codigo: '15', nombre: 'Boyacá' },
  { id: '17', codigo: '17', nombre: 'Caldas' },
  { id: '18', codigo: '18', nombre: 'Caquetá' },
  { id: '19', codigo: '19', nombre: 'Cauca' },
  { id: '20', codigo: '20', nombre: 'Cesar' },
  { id: '23', codigo: '23', nombre: 'Córdoba' },
  { id: '25', codigo: '25', nombre: 'Cundinamarca' },
  { id: '27', codigo: '27', nombre: 'Chocó' },
  { id: '41', codigo: '41', nombre: 'Huila' },
  { id: '44', codigo: '44', nombre: 'La Guajira' },
  { id: '47', codigo: '47', nombre: 'Magdalena' },
  { id: '50', codigo: '50', nombre: 'Meta' },
  { id: '52', codigo: '52', nombre: 'Nariño' },
  { id: '54', codigo: '54', nombre: 'Norte de Santander' },
  { id: '63', codigo: '63', nombre: 'Quindío' },
  { id: '66', codigo: '66', nombre: 'Risaralda' },
  { id: '68', codigo: '68', nombre: 'Santander' },
  { id: '70', codigo: '70', nombre: 'Sucre' },
  { id: '73', codigo: '73', nombre: 'Tolima' },
  { id: '76', codigo: '76', nombre: 'Valle del Cauca' },
  { id: '81', codigo: '81', nombre: 'Arauca' },
  { id: '85', codigo: '85', nombre: 'Casanare' },
  { id: '86', codigo: '86', nombre: 'Putumayo' },
  { id: '88', codigo: '88', nombre: 'San Andrés y Providencia' },
  { id: '91', codigo: '91', nombre: 'Amazonas' },
  { id: '94', codigo: '94', nombre: 'Guainía' },
  { id: '95', codigo: '95', nombre: 'Guaviare' },
  { id: '97', codigo: '97', nombre: 'Vaupés' },
  { id: '99', codigo: '99', nombre: 'Vichada' },
];

async function getFrontendDivipola() {
  const file = join(__dirname, '..', '..', 'frontend', 'src', 'data', 'colombiaDivipola.ts');
  const content = readFileSync(file, 'utf8');
  
  const regex = /\['(\d+)',\s*'([^']+)',\s*'(\d+)'\]/g;
  const matches = [];
  let match;
  while ((match = regex.exec(content)) !== null) {
    matches.push({
      id: match[1],
      codigo: match[1],
      nombre: match[2],
      departamentoId: match[3],
    });
  }
  return matches;
}

const LEGACY_MAPPINGS = {
  'vhBc8mAuOVIDRCkC1zuu': { nombre: 'Bogotá', deptoId: '11', codigoDane: '11001' },
  'Fot74RnQahA3RRQ1OaGA': { nombre: 'Medellín', deptoId: '05', codigoDane: '05001' },
  '7Gs4AiTaWfa0Z4TcHuh6': { nombre: 'Cali', deptoId: '76', codigoDane: '76001' },
  'b2XxclpAUQRC2net2NHJ': { nombre: 'Barranquilla', deptoId: '08', codigoDane: '08001' },
  'xkHwo39GYLf0K6nWSudn': { nombre: 'Cartagena', deptoId: '13', codigoDane: '13001' },
  'p3hqTzqDWqtNFPm67Ivg': { nombre: 'Bucaramanga', deptoId: '68', codigoDane: '68001' },
  'CbgzwlfKdbkBV9iEZdRK': { nombre: 'Cucuta', deptoId: '54', codigoDane: '54001' },
  '7Sbs8ck0qAH5Og5S0fZ3': { nombre: 'Pereira', deptoId: '66', codigoDane: '66001' },
  'kbRXFfhlHzJ7mmtdz2CK': { nombre: 'Pasto', deptoId: '52', codigoDane: '52001' },
  'j9wWD69wnpxVVUP3sDlH': { nombre: 'Barranca', deptoId: '68', codigoDane: '68081' },
  'PniHdgPguD03uIt3UPXJ': { nombre: 'Santander', deptoId: '68', codigoDane: '68001' },
  'TnvXzXNt1gi0CbZMGI9J': { nombre: 'Antioquia', deptoId: '05', codigoDane: '05001' },
  'mGdpd3x9xTj0JjMReCBM': { nombre: 'Cundinamarca', deptoId: '25', codigoDane: '25001' },
  'pMGIGbLpw6L1lupLgkfA': { nombre: 'Norte de Santander', deptoId: '54', codigoDane: '54001' },
  'c1': { nombre: 'Bogotá', deptoId: '11', codigoDane: '11001' },
  'c2': { nombre: 'Medellín', deptoId: '05', codigoDane: '05001' },
  'c3': { nombre: 'Cali', deptoId: '76', codigoDane: '76001' },
  'c4': { nombre: 'Barranquilla', deptoId: '08', codigoDane: '08001' },
  'c5': { nombre: 'Cartagena', deptoId: '13', codigoDane: '13001' },
};

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('Falta DATABASE_URL en migration/.env');
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  console.log('Conectado a PostgreSQL.\n');

  console.log('1. Aplicando esquema SQL para departamentos y ciudades...');
  const schemaSql = readFileSync(SCHEMA_FILE, 'utf8');
  await client.query(schemaSql);
  console.log('✅ Esquema aplicado con éxito.\n');

  console.log('2. Sembrando Departamentos (32 Departamentos + Bogotá D.C.)...');
  const deptoValues = [];
  const deptoParams = [];
  DEPARTAMENTOS.forEach((d, i) => {
    const idx = i * 4;
    deptoValues.push(`($${idx + 1}, $${idx + 2}, $${idx + 3}, $${idx + 4})`);
    deptoParams.push(d.id, d.nombre, d.codigo, 'local');
  });
  await client.query(
    `INSERT INTO departamentos (id, nombre, codigo_dane, environment)
     VALUES ${deptoValues.join(', ')}
     ON CONFLICT (id) DO UPDATE SET
       nombre = EXCLUDED.nombre,
       codigo_dane = EXCLUDED.codigo_dane`,
    deptoParams
  );
  const { rows: deptoCount } = await client.query('SELECT COUNT(*)::int as n FROM departamentos');
  console.log(`✅ Departamentos en base de datos: ${deptoCount[0].n}\n`);

  console.log('3. Sembrando Municipios oficiales DIVIPOLA (en lotes)...');
  const municipios = await getFrontendDivipola();
  console.log(`Municipios encontrados en dataset: ${municipios.length}`);

  // Insertar en lotes de 100
  const BATCH_SIZE = 100;
  for (let i = 0; i < municipios.length; i += BATCH_SIZE) {
    const batch = municipios.slice(i, i + BATCH_SIZE);
    const valPlaceholders = [];
    const params = [];
    batch.forEach((m, j) => {
      const idx = j * 5;
      valPlaceholders.push(`($${idx + 1}, $${idx + 2}, $${idx + 3}, $${idx + 4}, $${idx + 5})`);
      params.push(m.id, m.departamentoId, m.nombre, m.codigo, 'local');
    });

    await client.query(
      `INSERT INTO ciudades (id, departamento_id, nombre, codigo_dane, environment)
       VALUES ${valPlaceholders.join(', ')}
       ON CONFLICT (id) DO UPDATE SET
         departamento_id = EXCLUDED.departamento_id,
         nombre = EXCLUDED.nombre,
         codigo_dane = EXCLUDED.codigo_dane`,
      params
    );
  }

  console.log('4. Preservando y mapeando IDs legados de Firestore...');
  for (const [legacyId, mapping] of Object.entries(LEGACY_MAPPINGS)) {
    await client.query(
      `INSERT INTO ciudades (id, departamento_id, nombre, codigo_dane, environment)
       VALUES ($1, $2, $3, $4, 'local')
       ON CONFLICT (id) DO UPDATE SET
         departamento_id = EXCLUDED.departamento_id,
         nombre = EXCLUDED.nombre,
         codigo_dane = EXCLUDED.codigo_dane`,
      [legacyId, mapping.deptoId, mapping.nombre, mapping.codigoDane]
    );
  }

  const { rows: ciudadCount } = await client.query('SELECT COUNT(*)::int as n FROM ciudades');
  console.log(`✅ Ciudades / Municipios totales en base de datos: ${ciudadCount[0].n}\n`);

  // Verificación de búsqueda typeahead de prueba
  console.log('5. Verificando consulta Typeahead de prueba (WHERE c.nombre ILIKE \'med%\' LIMIT 5)...');
  const { rows: searchResults } = await client.query(
    `SELECT c.id, c.nombre as ciudad, d.nombre as departamento
     FROM ciudades c
     JOIN departamentos d ON c.departamento_id = d.id
     WHERE c.nombre ILIKE 'med%'
     LIMIT 5`
  );
  console.table(searchResults);

  console.log('\n✅ Proceso de estructuración y siembra DIVIPOLA completado exitosamente.');
  await client.end();
}

main().catch(err => {
  console.error('ERROR:', err);
  process.exit(1);
});
