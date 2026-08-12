import { db } from './config.js';
import admin from 'firebase-admin';

function normalizeFirestoreInvoice(doc) {
  const data = doc.data();
  // Ensure date is a Date object (might be a Timestamp)
  let date = data.fecha;
  if (date && typeof date.toDate === 'function') date = date.toDate();
  else if (date) date = new Date(date);
  else date = new Date();

  return {
    'Nombre Cliente': data.empresaNombre,
    'Fecha Factura': date,
    'No Factura': data.numeroFactura,
    ' Vlr Total ': data.valorTotal || data.valor || 0,
    _firestoreRef: doc.ref,
    _isInternal: true
  };
}

export async function fetchUnassignedInternalInvoices() {
  const snapshot = await db.collection('facturas')
    .where('proyectoId', '==', null)
    .get();
  
  if (snapshot.empty) {
    // Also check for where projectID doesn't exist at all
    const snapshot2 = await db.collection('facturas').get();
    return snapshot2.docs
      .filter(doc => !doc.data().proyectoId)
      .map(normalizeFirestoreInvoice);
  }

  return snapshot.docs.map(normalizeFirestoreInvoice);
}

/**
 * Process Facturas: validate projections and sync to Firestore
 * @param {Object[]} facturas 
 * @param {Object} mapeo 
 */
export async function processFacturas(facturas, mapeo) {
  const result = { success: 0, skipped: 0, errors: 0, summary: [] };
  
  // Group facturas by Cliente, Año, Mes
  const grouped = facturas.reduce((acc, f) => {
    const clientName = f['Nombre Cliente'];
    const date = new Date(f['Fecha Factura']);
    const year = date.getFullYear().toString();
    const month = getMonthName(date.getMonth());
    const key = `${clientName}_${year}_${month}`;
    
    if (!acc[key]) acc[key] = { facturas: [], total: 0, clientName, year, month };
    acc[key].facturas.push(f);
    acc[key].total += (f[' Vlr Total '] || f['Vlr Total'] || 0);
    return acc;
  }, {});

  for (const key of Object.keys(grouped)) {
    const { facturas: fs, clientName, year, month } = grouped[key];
    const clientMapping = mapeo[clientName];
    if (!clientMapping) continue;
    const empresaId = String(clientMapping.empresaId).trim();

    try {
      if (clientName === 'MPI') {
          console.log(`🔍 Debug MPI [${month} ${year}]: Total Value $${grouped[key].total} (Count: ${fs.length})`);
      }

      // Find all projects for this company
      const querySnapshot = await db.collection('proyectos')
        .where('empresaId', '==', empresaId)
        .get();
      
      const projects = querySnapshot.docs.map(doc => ({ id: doc.id, ref: doc.ref, ...doc.data() }));

      if (clientName === 'MPI') {
          console.log(`🔍 Debug MPI: Found ${projects.length} potential projects for ID ${empresaId}`);
      }

      // Remove exact duplicate invoices from the payload to prevent double-counting in SUM matching
      const uniqueFs = [];
      const seenFNumbers = new Set();
      for (const f of fs) {
        if (!seenFNumbers.has(f['No Factura'])) {
          seenFNumbers.add(f['No Factura']);
          uniqueFs.push(f);
        }
      }
      
      const unhandledFacturas = [...uniqueFs];

      // 1. PHASE: Individual Matching
      for (let i = unhandledFacturas.length - 1; i >= 0; i--) {
        const f = unhandledFacturas[i];
        const valorF = Math.round(f[' Vlr Total '] || f['Vlr Total'] || 0);
        
        const matchedProject = projects.find(p => {
          const projectionVal = Math.round(p.proyeccion?.[year]?.[month] || p.proyeccion?.[month] || 0);
          
          // Match by value and projection
          return projectionVal > 0 && Math.abs(projectionVal - valorF) < 100;
        });

        if (matchedProject) {
          // Pass the information that it might be a duplicate to skip array update but do global update
          await saveFacturasToProject(matchedProject, [f], valorF, year, month, clientName, empresaId);
          
          if (!matchedProject.facturas) matchedProject.facturas = [];
          // Skip pushing to in-memory array if already there (for Sum Matching safety)
          if (!matchedProject.facturas.some(pf => pf.numeroFactura === f['No Factura'])) {
            matchedProject.facturas.push({ numeroFactura: f['No Factura'] });
          }

          unhandledFacturas.splice(i, 1);
          result.success += 1;
          result.summary.push(`SUCCESS: ${clientName} - Factura ${f['No Factura']} ($${valorF}) processed for project ${matchedProject.nombre || matchedProject.id}`);
        }
      }

      // 2. PHASE: Sum Matching (for what's left)
      if (unhandledFacturas.length > 0) {
        const remainingTotal = Math.round(unhandledFacturas.reduce((sum, f) => sum + (f[' Vlr Total '] || f['Vlr Total'] || 0), 0));
        
        const matchedProject = projects.find(p => {
          // Prevenir duplicados en Sum Matching también
          if (p.facturas?.some(pf => unhandledFacturas.some(uf => uf['No Factura'] === pf.numeroFactura))) return false;

          const projectionVal = Math.round(p.proyeccion?.[year]?.[month] || p.proyeccion?.[month] || 0);
          
          if (clientName === 'MPI' && p.nombre.includes('BPO')) {
              console.log(`🔍 Debug MPI Sum Match [${month}]: Sum $${remainingTotal} vs Proj $${projectionVal}. Matchable: ${!!(projectionVal > 0 && Math.abs(projectionVal - remainingTotal) < 100)}`);
          }

          return projectionVal > 0 && Math.abs(projectionVal - remainingTotal) < 100;
        });

        if (matchedProject) {
          await saveFacturasToProject(matchedProject, unhandledFacturas, remainingTotal, year, month, clientName, empresaId);
          if (!matchedProject.facturas) matchedProject.facturas = [];
          unhandledFacturas.forEach(f => matchedProject.facturas.push({ numeroFactura: f['No Factura'] })); // Record in-memory

          result.success += unhandledFacturas.length;
          result.summary.push(`SUCCESS (Sum): ${clientName} (${month} ${year}) - Sum of ${unhandledFacturas.length} facturas ($${remainingTotal}) assigned to project ${matchedProject.nombre || matchedProject.id}`);
          unhandledFacturas.length = 0;
        }
      }

      // 3. PHASE: Report Skips
      if (unhandledFacturas.length > 0) {
        for (const f of unhandledFacturas) {
          const valor = f[' Vlr Total '] || f['Vlr Total'] || 0;
          result.skipped += 1;
          result.summary.push(`SKIPPED: ${clientName} - Factura ${f['No Factura']} ($${valor}) - No matching projection found (Individual or Sum)`);
        }
      }

    } catch (e) {
      console.error(`Error processing facturas for ${clientName}:`, e.message);
      result.errors += fs.length;
      result.summary.push(`ERROR: ${clientName} (${month} ${year}) - ${e.message}`);
    }
  }
  
  return result;
}

/**
 * Helper to save a batch of facturas and update the project
 */
async function saveFacturasToProject(project, fs, total, year, month, clientName, empresaId) {
  const batch = db.batch();
  
  // DETECT PREFIX (Local vs International)
  const isInternational = project.ref.path.startsWith('int_');
  const prefix = isInternational ? 'int_' : '';
  
  const currentFacturas = project.facturas || [];
  let updatedFases = [...(project.fasesOrden || [])];
  
  // ... (rest of phase logic unchanged)
  let faseIndex = updatedFases.findIndex(fo => fo.mes === month && fo.type === 'factura');
  if (faseIndex === -1) {
    faseIndex = updatedFases.findIndex(fo => fo.type === 'factura' && fo.estado !== 'completado');
  }

  let assignedPhaseId = '';
  if (faseIndex === -1) {
    const nextNum = updatedFases.filter(fo => fo.type === 'factura').length + 1;
    assignedPhaseId = `factura${nextNum}`;
    const newFacturaFase = { id: assignedPhaseId, label: `Factura ${nextNum}`, type: 'factura', mes: month, estado: 'completado', valorReal: total };
    const newEntregaFase = { id: `entrega${nextNum}`, label: `Entrega ${nextNum}`, type: 'entrega' };
    updatedFases.push(newFacturaFase, newEntregaFase);
  } else {
    assignedPhaseId = updatedFases[faseIndex].id;
    updatedFases[faseIndex] = { 
      ...updatedFases[faseIndex], 
      valorReal: (updatedFases[faseIndex].valorReal || 0) + total, 
      estado: 'completado', 
      mes: month 
    };
  }

  const getPrefix = (id) => {
    if (id === 'factura1') return 'f1';
    if (id === 'factura2') return 'f2';
    if (id === 'factura3') return 'f3';
    return id;
  };
  const phasePrefix = getPrefix(assignedPhaseId);

  const facturaEntries = [];
  
  for (const f of fs) {
    let facturaRef;
    const valor = f[' Vlr Total '] || f['Vlr Total'] || 0;
    
    if (f._isInternal && f._firestoreRef) {
      facturaRef = f._firestoreRef;
      batch.update(facturaRef, {
        proyectoId: project.id,
        mes: month,
        año: year,
        actualizado: admin.firestore.FieldValue.serverTimestamp()
      });
    } else {
      // GLOBAL DUPLICATE CHECK
      const existingSnapshot = await db.collection(`${prefix}facturas`).where('numeroFactura', '==', f['No Factura']).limit(1).get();
      
      if (!existingSnapshot.empty) {
        facturaRef = existingSnapshot.docs[0].ref;
        // Even if it exists, update it with correct fields
        batch.update(facturaRef, {
          proyectoId: project.id,
          mes: month,
          año: year,
          // Re-ensure fields for UI
          comercial: "PEREZ VALDERRAMA ELIZABETH",
          linea: "FULL SERVICE",
          descripcion: `Actualizado por Bot: ${project.nombre}`,
          cantidad: 1,
          precioUnitario: valor,
          valorTotal: valor,
          empresaNombre: clientName,
          fecha: f['Fecha Factura'],
          createdAt: admin.firestore.FieldValue.serverTimestamp() // Renew for sorting if needed
        });
      } else {
        facturaRef = db.collection(`${prefix}facturas`).doc();
        batch.set(facturaRef, {
          numeroFactura: f['No Factura'],
          empresaNombre: clientName,
          valorTotal: valor,
          fecha: f['Fecha Factura'],
          proyectoId: project.id,
          empresaId: empresaId,
          mes: month,
          año: year,
          comercial: "PEREZ VALDERRAMA ELIZABETH",
          linea: "FULL SERVICE",
          descripcion: `Sincronizado por Bot: ${project.nombre}`,
          cantidad: 1,
          precioUnitario: valor,
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
      }
    }
    
    // Check if it's already in the project's array to avoid duplicates
    if (!currentFacturas.some(pf => pf.numeroFactura === f['No Factura'])) {
        facturaEntries.push({
          id: `${phasePrefix}-${facturaRef.id}`,
          fecha: f['Fecha Factura'],
          valor: valor,
          numeroFactura: f['No Factura']
        });
    }
  }

  const updateData = {
    fasesOrden: updatedFases,
    ultimaRevisionBot: admin.firestore.FieldValue.serverTimestamp()
  };

  if (facturaEntries.length > 0) {
    updateData.facturas = [...currentFacturas, ...facturaEntries];
  }

  batch.update(project.ref, updateData);
  
  await batch.commit();
}


function getMonthName(index) {
  const months = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  return months[index];
}
