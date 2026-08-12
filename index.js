import cron from 'node-cron';
import { pathToFileURL } from 'url';
import { readExcel, loadJsonData, saveJsonData, filterFacturas, filterRecaudos } from './utils.js';
import { processFacturas, fetchUnassignedInternalInvoices } from './invoiceService.js';
import { processRecaudos } from './recaudoService.js';
import admin from 'firebase-admin';
import { db } from './config.js';

// --- Protección contra ejecuciones concurrentes de runBot() ---
// Motivo: se detectaron cientos de facturas/recaudos duplicados en Firestore
// porque dos procesos del bot llegaron a correr al mismo tiempo (uno vía la
// tarea programada de Windows, otro vía un proceso que quedó colgado) y cada
// uno insertó los mismos registros sin saber del otro (condición de carrera
// clásica: ambos consultan "¿ya existe?" antes de que el otro confirme su
// escritura). `isRunning` protege contra solapamientos DENTRO de un mismo
// proceso; el lock en Firestore (`adquirirLock`/`liberarLock`) protege
// también entre procesos/máquinas distintas.
let isRunning = false;
const LOCK_COLLECTION = 'bot_locks';
const LOCK_DOC_ID = 'execution';
const LOCK_TTL_MS = 15 * 60 * 1000; // si un proceso se cuelga sin liberar el lock, expira solo a los 15 min

async function adquirirLock() {
  const lockRef = db.collection(LOCK_COLLECTION).doc(LOCK_DOC_ID);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(lockRef);
    const ahora = Date.now();
    if (snap.exists) {
      const expiraEn = snap.data()?.expiresAt?.toMillis?.() || 0;
      if (expiraEn > ahora) return false; // otra ejecución tiene el lock activo
    }
    tx.set(lockRef, {
      expiresAt: admin.firestore.Timestamp.fromMillis(ahora + LOCK_TTL_MS),
      adquiridoEn: admin.firestore.FieldValue.serverTimestamp(),
      pid: process.pid,
    });
    return true;
  });
}

async function liberarLock() {
  await db.collection(LOCK_COLLECTION).doc(LOCK_DOC_ID).delete().catch(() => {});
}

async function fetchMappingFromFirestore(db) {
  const mapeo = {};

  try {
    // 1. Fetch local and international companies
    const localEmpresas = await db.collection('empresas').get();
    const intlEmpresas = await db.collection('int_empresas').get();

    const addEmpresas = (snapshot) => {
      snapshot.forEach(doc => {
        const data = doc.data();
        const empresaNombre = data.nombre || '';
        const razonSocial = data.razonSocial || data.nombre || '';
        const empresaId = doc.id;

        // Map commercial name
        if (empresaNombre.trim() !== '') {
          mapeo[empresaNombre.trim()] = {
            empresaNombre: empresaNombre.trim(),
            empresaId: empresaId,
            clienteId: ""
          };
        }

        // Map legal name (Razón Social)
        if (razonSocial.trim() !== '') {
          mapeo[razonSocial.trim()] = {
            empresaNombre: empresaNombre.trim(),
            empresaId: empresaId,
            clienteId: ""
          };
        }
      });
    };

    addEmpresas(localEmpresas);
    addEmpresas(intlEmpresas);

    // 2. Fetch local and international client contacts
    const localClientes = await db.collection('clientes').get();
    const intlClientes = await db.collection('int_clientes').get();

    const addClientes = (snapshot) => {
      // Helper to find empresa nombre by id
      const getEmpresaNombre = (empresaId) => {
        let name = "";
        localEmpresas.forEach(doc => { if (doc.id === empresaId) name = doc.data().nombre; });
        if (!name) {
          intlEmpresas.forEach(doc => { if (doc.id === empresaId) name = doc.data().nombre; });
        }
        return name || "Desconocido";
      };

      snapshot.forEach(doc => {
        const data = doc.data();
        const nombre = data.nombre || '';
        const nombreFacturacion = data.nombreFacturacion || '';
        const empresaId = data.empresaId || '';
        const clienteId = doc.id;

        if (!empresaId) return;
        const empresaNombre = getEmpresaNombre(empresaId);

        // Map contact name
        if (nombre.trim() !== '') {
          mapeo[nombre.trim()] = {
            empresaNombre: empresaNombre,
            empresaId: empresaId,
            clienteId: clienteId
          };
        }

        // Map billing name (nombre en facturación/Excel)
        if (nombreFacturacion.trim() !== '') {
          mapeo[nombreFacturacion.trim()] = {
            empresaNombre: empresaNombre,
            empresaId: empresaId,
            clienteId: clienteId
          };
        }
      });
    };

    addClientes(localClientes);
    addClientes(intlClientes);

    console.log(`📡 Mapeo descargado desde Firestore: ${Object.keys(mapeo).length} registros.`);
    return mapeo;
  } catch (error) {
    console.error("⚠️ Error descargando mapeo de Firestore, usando caché local:", error.message);
    return null;
  }
}

async function fetchHistoryFromFirestore(db, collectionName, cacheFilename) {
  try {
    const snapshot = await db.collection(collectionName).get();
    if (snapshot.empty) {
      // Migrate from local cache if Firestore is empty
      const local = loadJsonData(cacheFilename);
      if (local && Object.keys(local).length > 0) {
        console.log(`🚀 Migrando ${cacheFilename} local a Firestore (${collectionName})...`);
        const batch = db.batch();
        Object.entries(local).forEach(([id, data]) => {
          const safeId = encodeURIComponent(id).replace(/\./g, '%2E');
          const docRef = db.collection(collectionName).doc(safeId);
          batch.set(docRef, data);
        });
        await batch.commit();
      }
      return local;
    }
    
    const data = {};
    snapshot.forEach(doc => {
      const originalId = decodeURIComponent(doc.id);
      data[originalId] = doc.data();
    });
    return data;
  } catch (error) {
    console.error(`⚠️ Error recuperando ${collectionName} de Firestore, usando caché local:`, error.message);
    return loadJsonData(cacheFilename);
  }
}

async function saveHistoryToFirestore(db, collectionName, cacheFilename, dataMap, newItems) {
  // Save locally first
  saveJsonData(cacheFilename, dataMap);
  
  // Save new items to Firestore
  try {
    const batch = db.batch();
    let count = 0;
    for (const [id, val] of Object.entries(newItems)) {
      const safeId = encodeURIComponent(id).replace(/\./g, '%2E');
      const docRef = db.collection(collectionName).doc(safeId);
      batch.set(docRef, val);
      count++;
    }
    if (count > 0) {
      await batch.commit();
      console.log(`📡 Sincronizados ${count} registros de historial en Firestore (${collectionName}).`);
    }
  } catch (error) {
    console.error(`⚠️ Error guardando historial en Firestore (${collectionName}):`, error.message);
  }
}

async function saveRevisionToFirestore(db, report) {
  try {
    const docRef = db.collection('bot_revisiones').doc();
    await docRef.set({
      ...report,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    console.log(`📡 Reporte de ejecución guardado en Firestore (bot_revisiones).`);
  } catch (error) {
    console.error(`⚠️ Error guardando reporte en Firestore:`, error.message);
  }
}

async function fetchRevisionsFromFirestore(db, cacheFilename) {
  try {
    const snapshot = await db.collection('bot_revisiones')
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();
      
    if (snapshot.empty) {
      const local = loadJsonData(cacheFilename);
      const revisionList = Array.isArray(local) ? local : [];
      if (revisionList.length > 0) {
        console.log(`🚀 Migrando ${cacheFilename} local a Firestore (bot_revisiones)...`);
        const batch = db.batch();
        revisionList.forEach((report) => {
          const docRef = db.collection('bot_revisiones').doc();
          let parsedDate = new Date();
          if (report.timestamp) {
            const cleanTs = report.timestamp
              .replace(/a\.?\s*m\.?/i, 'AM')
              .replace(/p\.?\s*m\.?/i, 'PM')
              .replace(/\u00a0/g, ' ')
              .replace(/\u202f/g, ' ');
            const d = new Date(cleanTs);
            if (!isNaN(d.getTime())) {
              parsedDate = d;
            }
          }
          batch.set(docRef, {
            ...report,
            createdAt: admin.firestore.Timestamp.fromDate(parsedDate)
          });
        });
        await batch.commit();
        console.log(`📡 Sincronizados ${revisionList.length} registros de revisiones locales en Firestore.`);
      }
      return revisionList;
    }
    
    const list = [];
    snapshot.forEach(doc => {
      const data = doc.data();
      const { createdAt, ...report } = data;
      list.push(report);
    });
    return list;
  } catch (error) {
    console.error(`⚠️ Error recuperando bot_revisiones de Firestore, usando caché local:`, error.message);
    const local = loadJsonData(cacheFilename);
    return Array.isArray(local) ? local : [];
  }
}

export async function runBot(fileBuffer = null) {
  if (isRunning) {
    console.warn(`⚠️ Se descartó una ejecución de runBot() porque ya hay una en curso en este proceso.`);
    throw new Error('El bot ya se está ejecutando en este proceso; esta invocación se descartó para evitar duplicados.');
  }
  isRunning = true;

  const lockAdquirido = await adquirirLock();
  if (!lockAdquirido) {
    isRunning = false;
    console.warn(`⚠️ Se descartó una ejecución de runBot() porque otro proceso tiene el lock activo en Firestore.`);
    throw new Error('El bot ya se está ejecutando en otro proceso o máquina; esta invocación se descartó para evitar duplicados.');
  }

  try {
    return await ejecutarBot(fileBuffer);
  } finally {
    isRunning = false;
    await liberarLock();
  }
}

async function ejecutarBot(fileBuffer) {
  const startTime = new Date();
  const timeStr = startTime.toLocaleString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  console.log(`\n🚀 [${timeStr}] INICIANDO EL BOT DE AUTOMATIZACION...`);

  let mapeo = loadJsonData('mapeo-empresas.json');
  const firestoreMapeo = await fetchMappingFromFirestore(db);
  if (firestoreMapeo && Object.keys(firestoreMapeo).length > 0) {
    mapeo = firestoreMapeo;
    saveJsonData('mapeo-empresas.json', mapeo); // Cache/save locally
  }
  const historialFacturas = await fetchHistoryFromFirestore(db, 'bot_historial_facturas', 'historial-enviadas.json');
  const historialRecaudos = await fetchHistoryFromFirestore(db, 'bot_historial_recaudos', 'historial-recaudos.json');
  const historialRevisiones = await fetchRevisionsFromFirestore(db, 'historial-revisiones.json');

  const newFacturasHistory = {};
  const newRecaudosHistory = {};

  try {
    const { Solicitud: rawFacturas, Recaudo: rawRecaudos } = readExcel(['Solicitud', 'Recaudo'], fileBuffer);
    
    const facturasToProcess = filterFacturas(rawFacturas, mapeo, historialFacturas);
    const recaudosToProcess = filterRecaudos(rawRecaudos, historialRecaudos);

    const internalInvoices = await fetchUnassignedInternalInvoices();
    const allFacturasToProcess = [...facturasToProcess, ...internalInvoices];

    console.log(`📊 Total a procesar: ${allFacturasToProcess.length} facturas (${internalInvoices.length} internas), ${recaudosToProcess.length} recaudos.`);

    const facturasResult = await processFacturas(allFacturasToProcess, mapeo);
    allFacturasToProcess.forEach(f => {
      const id = `${f['No Factura']}_${f['Nombre Cliente']}`;
      
      if (historialFacturas[id]) return;

      const isSuccess = facturasResult.summary.some(s => 
        s.includes("SUCCESS") && s.includes(`Factura ${f['No Factura']}`) && s.includes(f['Nombre Cliente'])
      );

      if (isSuccess) {
        const entry = { 
          fecha: new Date(), 
          valor: f[' Vlr Total '] || f['Vlr Total'] || 0, 
          cliente: f['Nombre Cliente'],
          tipo: f._isInternal ? 'Interna' : 'Excel'
        };
        historialFacturas[id] = entry;
        newFacturasHistory[id] = entry;
      }
    });

    // Phase 3: Process Recaudos
    const recaudosResult = await processRecaudos(recaudosToProcess);
    
    // Update Recaudo history
    recaudosToProcess.forEach(r => {
      const facturaNo = r['N. Factura '] || r['N. Factura'];
      const valorPago = r['Vlr Pago '] || r['Vlr Pago'];
      const date = new Date(r['Fecha Pago Banco '] || r['Fecha Pago Banco']);
      const id = `${facturaNo}_${valorPago}_${date.getTime()}`;
      
      const entry = { fecha: date, valor: valorPago, facturaNo };
      historialRecaudos[id] = entry;
      newRecaudosHistory[id] = entry;
    });

    // Phase 4: Final Summary
    const endTime = new Date();
    const durationMs = endTime - startTime;
    const durationSec = Math.floor(durationMs / 1000);
    
    const executionReport = {
      timestamp: startTime.toLocaleString('es-CO', { timeZone: 'America/Bogota' }),
      duration: `${durationSec}s`,
      facturas: {
        total: facturasToProcess.length,
        success: facturasResult.success,
        skipped: facturasResult.skipped,
        errors: facturasResult.errors,
        details: facturasResult.summary
      },
      recaudos: {
        total: recaudosToProcess.length,
        success: recaudosResult.success,
        skipped: recaudosResult.skipped,
        errors: recaudosResult.errors,
        details: recaudosResult.summary
      }
    };

    // Save outputs
    await saveHistoryToFirestore(db, 'bot_historial_facturas', 'historial-enviadas.json', historialFacturas, newFacturasHistory);
    await saveHistoryToFirestore(db, 'bot_historial_recaudos', 'historial-recaudos.json', historialRecaudos, newRecaudosHistory);
    
    // Update revision history (keep last 100 entries)
    const revisionList = Array.isArray(historialRevisiones) ? historialRevisiones : [];
    revisionList.unshift(executionReport);
    if (revisionList.length > 100) revisionList.pop();
    saveJsonData('historial-revisiones.json', revisionList);

    // Save revision report to Firestore
    await saveRevisionToFirestore(db, executionReport);

    console.log(`\n✅ [${new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' })}] EJECUCION COMPLETADA en ${durationSec}s.`);
    console.log(`📈 Resultado: ${facturasResult.success} facturas, ${recaudosResult.success} recaudos sincronizados.`);
    
    return executionReport;
  } catch (error) {
    const errorTime = new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' });
    console.error(`\n❌ [${errorTime}] ERROR CRITICO EN LA EJECUCION:`, error.message);
    throw error;
  }
}

// Todo lo de abajo (registrar el cron y el modo CLI --once) SOLO debe ocurrir
// cuando este archivo se ejecuta directamente (`node bot/index.js`), nunca
// cuando otro módulo (como server.js) hace `import { runBot } from './index.js'`.
// Antes, este bloque corría siempre al importar el módulo: server.js quedaba
// con su propio cron registrado además del de la tarea programada de Windows,
// y el modo --once nunca cerraba el proceso porque el cron mantenía vivo el
// event loop — el proceso quedaba "zombie" corriendo su propio scheduler.
const esEjecutadoDirectamente = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (esEjecutadoDirectamente) {
  if (process.argv.includes('--once')) {
    runBot()
      .then(() => process.exit(0))
      .catch((err) => {
        console.error('❌ Ejecución --once finalizada con error:', err.message);
        process.exit(1);
      });
  } else {
    const cronOptions = {
      scheduled: true,
      timezone: "America/Bogota"
    };

    cron.schedule('0 5 * * *', () => {
      const now = new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' });
      console.log(`⏰ [${now}] Ejecutando revisión programada (05:00 AM)...`);
      runBot().catch(err => console.error('❌ Error en ejecución programada:', err.message));
    }, cronOptions);

    cron.schedule('0 11 * * *', () => {
      const now = new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' });
      console.log(`⏰ [${now}] Ejecutando revisión programada (11:00 AM)...`);
      runBot().catch(err => console.error('❌ Error en ejecución programada:', err.message));
    }, cronOptions);

    cron.schedule('0 17 * * *', () => {
      const now = new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' });
      console.log(`⏰ [${now}] Ejecutando revisión programada (05:00 PM)...`);
      runBot().catch(err => console.error('❌ Error en ejecución programada:', err.message));
    }, cronOptions);

    const now = new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: true });
    console.log(`🤖 Bot listo (${now}). Programado para las 05:00 AM, 11:00 AM y 05:00 PM.`);
    console.log(`⚠️ ATENCION: El bot debe permanecer abierto en la consola para ejecutarse.`);
    console.log(`Si el computador entra en suspensión o se cierra esta ventana, el bot no se ejecutará.`);
  }
}
