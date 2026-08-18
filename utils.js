import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import xlsx from 'xlsx';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const EXCEL_PATH = process.env.EXCEL_PATH;

/**
 * Reads specified sheets from the Excel file
 * @param {string[]} sheetNames 
 * @param {Buffer} [fileBuffer]
 * @returns {Object} { sheetName: data[] }
 */
export function readExcel(sheetNames, fileBuffer = null) {
  let workbook;
  
  if (fileBuffer) {
    workbook = xlsx.read(fileBuffer, { type: 'buffer', cellDates: true });
  } else {
    if (!existsSync(EXCEL_PATH)) {
      throw new Error(`Excel file not found at: ${EXCEL_PATH}`);
    }
    workbook = xlsx.readFile(EXCEL_PATH, { cellDates: true });
  }
  
  const result = {};
  
  sheetNames.forEach(name => {
    if (workbook.SheetNames.includes(name)) {
      result[name] = xlsx.utils.sheet_to_json(workbook.Sheets[name]);
    } else {
      console.warn(`Sheet "${name}" not found in workbook.`);
      result[name] = [];
    }
  });
  
  return result;
}

/**
 * Loads JSON data from bot/json directory
 * @param {string} filename 
 */
export function loadJsonData(filename) {
  const path = join(__dirname, 'json', filename);
  if (existsSync(path)) {
    try {
      const data = JSON.parse(readFileSync(path, 'utf8'));
      // Migrate array to object for unhandled historial arrays (except revisiones)
      if (Array.isArray(data) && !filename.includes('revisiones')) {
        const obj = {};
        data.forEach(item => {
          if (typeof item === 'string') {
            obj[item] = { legacy: true };
            // Add the underscored version since old IDs used '-' instead of '_'
            // We use a custom replace to only replace first one or two dashes if needed,
            // but replacing all is safest for these specific IDs
            const underscored = item.split('-').join('_');
            obj[underscored] = { legacy: true };
            
            // For facturas like "3252-Asopagos SA", split-join all dashes might replace a dash in the client name.
            // Let's also do a specific one-dash replacement just in case
            const firstDashIdx = item.indexOf('-');
            if (firstDashIdx !== -1) {
              const specificDash = item.substring(0, firstDashIdx) + '_' + item.substring(firstDashIdx + 1);
              obj[specificDash] = { legacy: true };
            }
          }
        });
        return obj;
      }
      return data;
    } catch (e) {
      console.error(`Error loading JSON ${filename}:`, e.message);
      return {};
    }
  }
  return {};
}

/**
 * Saves JSON data to bot/json directory
 * @param {string} filename 
 * @param {Object} data 
 */
export function saveJsonData(filename, data) {
  const path = join(__dirname, 'json', filename);
  writeFileSync(path, JSON.stringify(data, null, 2), 'utf8');
}

/**
 * Filter and Normalize Factura data
 */
export function filterFacturas(rows, mapeo, historial) {
  const validComerciales = ["PEDRAZA GABRIELA", "GABRIELA PEDRAZA", "PEREZ VALDERRAMA ELIZABETH"];
  
  return rows.filter(row => {
    // 1. Basic Filters
    if (row['Estado']?.toLowerCase() !== 'enviada') return false;
    if (row['Tipo']?.toLowerCase() !== 'factura') return false;
    if (row['Linea Negocio']?.toLowerCase() !== 'full service') return false;
    
    // 2. Comercial Filter
    const comercial = row['Comercial'] || '';
    if (!validComerciales.some(v => comercial.includes(v))) return false;
    
    // 3. Date Filter (2026+)
    const date = new Date(row['Fecha Factura']);
    if (isNaN(date.getTime()) || date < new Date('2026-01-01')) return false;
    
    // 4. Mapeo Filter
    const clientName = row['Nombre Cliente'];
    if (!mapeo[clientName]) return false;
    
    // 5. Duplicity check
    const id = `${row['No Factura']}_${clientName}`;
    const legacyId = `${row['No Factura']}-${clientName}`;
    if (historial[id] || historial[legacyId]) return false;
    
    return true;
  });
}

/**
 * Filter and Normalize Recaudo data
 */
export function filterRecaudos(rows, historial) {
  const validResponsables = ["PEDRAZA GABRIELA", "GABRIELA PEDRAZA", "PEREZ VALDERRAMA ELIZABETH", "ELIZABETH PEREZ VALDERRAMA"];
  
  return rows.filter(row => {
    // 1. Basic Filters
    if (row['L. Negocio']?.toLowerCase() !== 'full service') return false;
    
    const responsable = (row['Responsable '] || row['Responsable']) || '';
    if (!validResponsables.some(v => responsable.includes(v))) return false;
    
    // 2. Date Filter (2026+)
    const date = new Date(row['Fecha Pago Banco '] || row['Fecha Pago Banco']);
    if (isNaN(date.getTime()) || date < new Date('2026-01-01')) return false;
    
    // 3. Required Data
    const facturaNo = row['N. Factura '] || row['N. Factura'];
    if (!facturaNo) return false;
    
    // 4. Duplicity check
    const value = row['Vlr Pago '] || row['Vlr Pago'];
    const id = `${facturaNo}_${value}_${date.getTime()}`;
    const legacyId = `${facturaNo}-${value}-${date.getTime()}`;
    if (historial[id] || historial[legacyId]) return false;
    
    return true;
  });
}
