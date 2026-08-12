import { db } from './config.js';
import admin from 'firebase-admin';

/**
 * Process Recaudos: Find matching project by invoice number and link record.
 * @param {Object[]} recaudos 
 */
export async function processRecaudos(recaudos) {
  const result = { success: 0, skipped: 0, errors: 0, summary: [] };
  
  for (const r of recaudos) {
    const facturaNo = r['N. Factura '] || r['N. Factura'];
    const valorPago = r['Vlr Pago '] || r['Vlr Pago'];
    const fechaPago = new Date(r['Fecha Pago Banco '] || r['Fecha Pago Banco']);
    const clientName = r['Nombre Cliente'] || r['Cliente'] || r['Empresa'];
    
    try {
      // 1. Check if recaudo already exists in global collections (both)
      const localExists = await db.collection('recaudos').where('numeroRecaudo', '==', r['N. Recaudo'] || r['N. Recaudo '] || '').limit(1).get();
      const intlExists = await db.collection('int_recaudos').where('numeroRecaudo', '==', r['N. Recaudo'] || r['N. Recaudo '] || '').limit(1).get();

      if (!localExists.empty || !intlExists.empty) {
        result.skipped++;
        result.summary.push(`SKIPPED RECAUDO: ${r['N. Recaudo']} already exists.`);
        continue;
      }

      // 2. Try to find the project via factura number (Search both collections)
      let facturaDoc = null;
      let prefix = '';
      
      const localFactura = await db.collection('facturas').where('numeroFactura', '==', facturaNo).limit(1).get();
      if (!localFactura.empty) {
        facturaDoc = localFactura.docs[0];
      } else {
        const intlFactura = await db.collection('int_facturas').where('numeroFactura', '==', facturaNo).limit(1).get();
        if (!intlFactura.empty) {
          facturaDoc = intlFactura.docs[0];
          prefix = 'int_';
        }
      }

      let proyectoId = null;
      let projectData = null;
      let facturaData = null;

      if (facturaDoc) {
        facturaData = facturaDoc.data();
        proyectoId = facturaData.proyectoId;
        if (proyectoId) {
          const pDoc = await db.collection(`${prefix}proyectos`).doc(proyectoId).get();
          if (pDoc.exists) {
            projectData = pDoc.data();
          }
        }
      }

      const recaudoFinal = {
        numeroRecaudo: facturaNo || 'S/N', 
        numeroFactura: facturaNo || 'S/F',
        valor: valorPago || 0,
        fecha: fechaPago,
        empresaNombre: clientName || projectData?.empresaNombre || facturaData?.empresaNombre || 'Desconocido',
        nit: facturaData?.nit || '',
        comercial: projectData?.comercial || 'ELIZABETH PEREZ VALDERRAMA',
        linea: projectData?.linea || 'Full Service',
        metodoPago: 'Bot',
        comentario: projectData ? `Proyecto: ${projectData.nombre}` : (facturaData ? 'Vinculado a factura, sin proyecto' : 'Recaudo sin identificar'),
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      };

      // Save to the corresponding collection based on where the factura was found
      await db.collection(`${prefix}recaudos`).add(recaudoFinal);
      result.success++;
      result.summary.push(`SUCCESS RECAUDO: Saved to ${prefix || 'local'} GLOBAL module`);

    } catch (e) {
      console.error(`Error processing recaudo for ${facturaNo}:`, e.message);
      result.errors++;
      result.summary.push(`ERROR RECAUDO: Factura ${facturaNo} - ${e.message}`);
    }
  }
  
  return result;
}
