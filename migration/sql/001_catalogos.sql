-- Fase 2 / Módulo piloto: catálogos (categorias, sectores, ciudades, estados, comerciales, lineas)
-- created_at es NULLABLE a propósito: varios documentos reales en Firestore no tienen este campo
-- (creados antes de que el código empezara a setearlo). No se fabrica una fecha falsa para ellos.

CREATE TABLE IF NOT EXISTS categorias (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ,
  UNIQUE (nombre, environment)
);

CREATE TABLE IF NOT EXISTS sectores (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ,
  UNIQUE (nombre, environment)
);

CREATE TABLE IF NOT EXISTS ciudades (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ,
  UNIQUE (nombre, environment)
);

CREATE TABLE IF NOT EXISTS estados (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ,
  UNIQUE (nombre, environment)
);

CREATE TABLE IF NOT EXISTS comerciales (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ,
  UNIQUE (nombre, environment)
);

CREATE TABLE IF NOT EXISTS lineas (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'local' CHECK (environment IN ('local','international')),
  created_at TIMESTAMPTZ,
  UNIQUE (nombre, environment)
);
