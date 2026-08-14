-- Fase 2.5: Catálogos oficiales DIVIPOLA (departamentos y ciudades de Colombia)
-- Permite búsqueda typeahead optimizada con ILIKE / GIN trigram e integridad referencial

CREATE TABLE IF NOT EXISTS departamentos (
  id TEXT PRIMARY KEY,               -- Código DANE de departamento ('05', '11', '68', etc.)
  nombre TEXT NOT NULL,              -- Nombre del departamento ('Antioquia', 'Santander', etc.)
  codigo_dane TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (nombre, environment)
);

CREATE TABLE IF NOT EXISTS ciudades (
  id TEXT PRIMARY KEY,               -- Código DANE de municipio ('05001', '68001', etc.) o ID legado
  nombre TEXT NOT NULL,              -- Nombre del municipio ('Medellín', 'Bucaramanga', etc.)
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Asegurar columnas si la tabla ya existía previamente
ALTER TABLE ciudades ADD COLUMN IF NOT EXISTS departamento_id TEXT REFERENCES departamentos(id);
ALTER TABLE ciudades ADD COLUMN IF NOT EXISTS codigo_dane TEXT;

-- En Colombia varios municipios en distintos departamentos tienen el mismo nombre (ej: Bolívar, Villanueva, Barbosa, Armenia).
-- Por ello, removemos la restricción antigua UNIQUE (nombre, environment) si existe:
ALTER TABLE ciudades DROP CONSTRAINT IF EXISTS ciudades_nombre_environment_key;

-- Índices para búsqueda typeahead rápida con ILIKE y filtrado por departamento
CREATE INDEX IF NOT EXISTS idx_ciudades_departamento ON ciudades (departamento_id);
CREATE INDEX IF NOT EXISTS idx_ciudades_nombre_lower ON ciudades (LOWER(nombre));
CREATE INDEX IF NOT EXISTS idx_ciudades_env ON ciudades (environment);

-- Si la extensión pg_trgm está habilitada, se puede usar para autocompletado fuzzy
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_ciudades_nombre_trgm ON ciudades USING gin (nombre gin_trgm_ops);
