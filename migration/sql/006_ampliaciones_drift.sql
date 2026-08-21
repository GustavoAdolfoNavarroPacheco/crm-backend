-- Módulo 6a: cierra el drift encontrado en `empresas` durante el chequeo de esquema del respaldo
-- V2.0 (2026-08-20). Todo aditivo: solo ADD COLUMN nullable, nunca se borra ni renombra nada existente.
-- Se aplica junto con 002_empresas_clientes.sql (la tabla ya existe en ese punto del pipeline de seed).
--
-- Hallazgo: 9 campos reales sin columna. avanceGuardado/conexion/cotizado/pitch/primerMensaje/
-- reunion/whatsapp son flags booleanos del embudo comercial fusionados desde `seguimiento_empresas`
-- (scripts/migrar-seguimiento-a-empresas.js, 14 de agosto). departamento/pais son texto libre, parte
-- de la extensión del catálogo de ubicaciones (001b_departamentos_ciudades.sql) que nunca se propagó
-- como columna en empresas.

ALTER TABLE empresas ADD COLUMN IF NOT EXISTS avance_guardado BOOLEAN;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS conexion BOOLEAN;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS cotizado BOOLEAN;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS departamento TEXT;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS pais TEXT;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS pitch BOOLEAN;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS primer_mensaje BOOLEAN;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS reunion BOOLEAN;
ALTER TABLE empresas ADD COLUMN IF NOT EXISTS whatsapp BOOLEAN;
