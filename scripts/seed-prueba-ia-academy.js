// Rellena el área IA Academy con DATOS DE PRUEBA coherentes entre sí (formaciones, sesiones, calendario,
// estudiantes, asistencia, encuestas, solicitudes, masterclass, CRM de oportunidades/contactos y permisos).
// Toda empresa es «Test Company» (ya existe en `empresas`).
//
// Todo lo que siembra lleva: id con prefijo `prueba_` (los estudiantes, su cédula 92000xxxx), el campo
// `datoDePrueba: true` y un «(prueba)» en los nombres de personas. Nunca toca ni sobrescribe un documento que
// no sea suyo (si un id ya existe sin la marca, se detiene).
//
// Uso (desde crm/backend):
//   node scripts/seed-prueba-ia-academy.js                  -> simulacro: solo lee y cuenta lo que haría
//   node scripts/seed-prueba-ia-academy.js --apply          -> escribe los datos (y guarda la lista de ids en backups/)
//   node scripts/seed-prueba-ia-academy.js --borrar         -> simulacro del borrado
//   node scripts/seed-prueba-ia-academy.js --borrar --apply -> borra SOLO los documentos de esta siembra

import { Timestamp } from 'firebase-admin/firestore';
import { db } from '../config.js';
import { mkdirSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APPLY = process.argv.includes('--apply');
const BORRAR = process.argv.includes('--borrar');

const EMPRESA = { nombre: 'Test Company', id: 'FTmYiHVih2GgFmChq3uF' };
const MARCA = { datoDePrueba: true };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// ---------------------------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------------------------
const hoy = new Date();
hoy.setHours(12, 0, 0, 0);
const enDias = (n) => { const d = new Date(hoy); d.setDate(d.getDate() + n); return d; };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fechaCorta = (d) => `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`; // «7 oct 2026» (formato de Sesion.fecha)
const fechaLarga = (d) => `${String(d.getDate()).padStart(2, '0')} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
const fechaDMA = (d) => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; // «7/10/2026» (formato de inscritoDesde)
const minutos = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const sinTildes = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');
const ts = (d) => Timestamp.fromDate(d);

/** Generador pseudoaleatorio determinístico: la siembra es la misma cada vez que se corre. */
function mulberry32(semilla) {
  let a = semilla;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const azar = mulberry32(20261007);

// ---------------------------------------------------------------------------------------------------------------
// Formaciones y sesiones
// ---------------------------------------------------------------------------------------------------------------
const FORMACIONES = [
  { clave: 'n8n', nombre: 'Automatiza tus tareas con n8n', estado: 'Programada', org: 'Empresa', plan: 'Odyssey', modalidad: 'Virtual', trainer: 'Jorge Cristancho', dinero: 6400000, capacidad: 15, alumnos: 7, hora: ['14:00', '16:00'],
    sesiones: [[-21, 'R'], [-14, 'R'], [-7, 'R'], [7, 'P'], [14, 'P'], [21, 'P']] },
  { clave: 'ventas', nombre: 'Diplomado en Ventas y Marketing Digital con IA', estado: 'Pago Parcial', org: 'Empresa', plan: 'Odyssey', modalidad: 'Híbrida', trainer: 'Juan Florez', dinero: 9800000, capacidad: 20, alumnos: 9, hora: ['08:00', '10:00'],
    sesiones: [[-28, 'R'], [-21, 'R'], [-14, 'R'], [-8, 'R'], [3, 'P'], [10, 'P']] },
  { clave: 'comercial', nombre: 'IA Generativa para equipos comerciales', estado: 'Pagada', org: 'Empresa', plan: 'Booster', modalidad: 'Presencial', trainer: 'Santiago Laguado', dinero: 4200000, capacidad: 12, alumnos: 6, hora: ['10:00', '12:00'],
    sesiones: [[-10, 'R'], [-3, 'R'], [4, 'P'], [11, 'P']] },
  { clave: 'prompt', nombre: 'Prompt Engineering Avanzado', estado: 'Pendiente', org: 'Natural', plan: 'Booster', modalidad: 'Virtual', trainer: 'Sergio Rojas', dinero: 1800000, capacidad: 25, alumnos: 3, hora: ['18:00', '20:00'],
    sesiones: [[8, 'P'], [15, 'P'], [22, 'P'], [29, 'P']] },
  { clave: 'powerbi', nombre: 'Power BI con IA', estado: 'Finalizada', org: 'Empresa', plan: 'Booster', modalidad: 'Virtual', trainer: 'Jorge Cristancho', dinero: 3600000, capacidad: 10, alumnos: 5, hora: ['09:00', '11:00'],
    sesiones: [[-60, 'R'], [-53, 'R'], [-46, 'R'], [-39, 'R']] },
  { clave: 'agentes', nombre: 'Agentes de IA con Python', estado: 'Reprogramada', org: 'Empresa', plan: 'Odyssey', modalidad: 'Híbrida', trainer: 'Juan Florez', dinero: 11200000, capacidad: 18, alumnos: 5, hora: ['16:00', '18:00'],
    sesiones: [[-35, 'R'], [-28, 'R'], [-21, 'C'], [12, 'P'], [19, 'P'], [26, 'P']] },
  { clave: 'excel', nombre: 'Excel + Copilot para analistas', estado: 'Cancelada', org: 'Natural', plan: 'Booster', modalidad: 'Presencial', trainer: 'Santiago Laguado', dinero: 1200000, capacidad: 14, alumnos: 2, hora: ['14:00', '16:00'],
    sesiones: [[-5, 'C'], [2, 'C']] },
  { clave: 'intro', nombre: 'Introducción a la IA para todos', estado: 'Gratuito', org: 'Natural', plan: 'Booster', modalidad: 'Virtual', trainer: 'Sergio Rojas', dinero: 0, capacidad: 40, alumnos: 4, hora: ['17:00', '19:00'],
    sesiones: [[5, 'P'], [19, 'P']] },
].map((f) => ({ ...f, id: `prueba_form_${f.clave}`, nombreCompleto: `Prueba · ${f.nombre}` }));

const ESTADO_SESION = { R: 'Realizada', P: 'Programada', C: 'Cancelada' };
const UBICACION = { Virtual: 'Microsoft Teams', Presencial: 'Sede Principal — Sala 2', 'Híbrida': 'Sede Principal — Sala 2 + Teams' };

// ---------------------------------------------------------------------------------------------------------------
// Personas (estudiantes)
// ---------------------------------------------------------------------------------------------------------------
const NOMBRES = ['Camila', 'Andrés', 'Valentina', 'Santiago', 'Laura', 'Mateo', 'Daniela', 'Sebastián', 'Juliana', 'Felipe', 'Natalia', 'Esteban', 'Paula', 'David', 'Carolina', 'Nicolás', 'Sofía', 'Julián', 'Mariana', 'Diego', 'Alejandra', 'Samuel', 'Isabela', 'Tomás', 'Manuela', 'Cristian', 'Gabriela', 'Óscar', 'Lucía', 'Ricardo'];
const APELLIDOS = ['Gómez', 'Rodríguez', 'Martínez', 'López', 'Hernández', 'Torres', 'Ramírez', 'Vargas', 'Castro', 'Moreno', 'Rojas', 'Díaz', 'Ortiz', 'Cárdenas', 'Silva', 'Pardo', 'Mejía', 'Quintero', 'Restrepo', 'Salazar'];
const CARGOS = ['Analista comercial', 'Coordinador de ventas', 'Desarrollador', 'Analista de datos', 'Gerente de operaciones', 'Asistente administrativo', 'Ejecutivo de cuenta', 'Líder de proyecto'];
const ROLES = ['Estratégico', 'Táctico', 'Supervisión', 'Operativo', 'Soporte'];
const METODOS = ['Transferencia', 'PSE', 'Tarjeta', 'Efectivo'];

let consecutivo = 0;
const estudiantes = [];
for (const f of FORMACIONES) {
  const primera = f.sesiones[0][0];
  for (let i = 0; i < f.alumnos; i += 1) {
    consecutivo += 1;
    const nombre = NOMBRES[(consecutivo * 7) % NOMBRES.length];
    const apellido = APELLIDOS[(consecutivo * 11 + 3) % APELLIDOS.length];
    const cedula = String(920000000 + consecutivo);
    let estado = 'En formación';
    if (f.estado === 'Finalizada') estado = i === f.alumnos - 1 ? 'Retirado' : 'Formado';
    else if (f.estado === 'Cancelada') estado = 'Retirado';
    else if (['Pendiente', 'Gratuito'].includes(f.estado) || primera > 0) estado = i % 2 === 0 ? 'Inscrito' : 'Sin iniciar';
    else if (i === f.alumnos - 1 && f.alumnos > 4) estado = 'Retirado';
    const empresaPersona = f.org === 'Empresa' ? EMPRESA.nombre : 'Independiente';
    let estadoPago = 'Pagado';
    if (f.estado === 'Pendiente') estadoPago = 'Pendiente';
    else if (f.estado === 'Pago Parcial') estadoPago = i % 3 === 0 ? 'Pagado' : 'Parcial';
    else if (f.estado === 'Reprogramada') estadoPago = i % 2 === 0 ? 'Pagado' : 'Vencido';
    estudiantes.push({
      id: cedula,
      ...MARCA,
      nombre: `${nombre} ${apellido} (prueba)`,
      cedula,
      telefono: `300 555 ${String(1000 + consecutivo).slice(-4)}`,
      correo: `${sinTildes(nombre)}.${sinTildes(apellido)}.prueba${consecutivo}@example.com`,
      empresa: empresaPersona,
      subCompania: f.org === 'Empresa' ? ['Sede Norte', 'Sede Sur', 'Área comercial', 'Área TI'][i % 4] : 'No aplica',
      estado,
      plan: f.plan,
      inscritoDesde: fechaDMA(enDias(Math.min(primera, 0) - 12 - (i % 5))),
      fechaFinalizacion: estado === 'Formado' ? fechaDMA(enDias(f.sesiones[f.sesiones.length - 1][0] + 2)) : null,
      formacionesCount: i % 6 === 0 ? 2 : 1,
      formacionNombre: f.nombreCompleto,
      formacionId: f.id,
      referenciaPago: `PRUEBA-${String(consecutivo).padStart(4, '0')}`,
      valorPago: f.dinero > 0 ? Math.round(f.dinero / f.alumnos / 1000) * 1000 : 0,
      estadoPago,
      metodoPago: METODOS[i % METODOS.length],
      cargo: CARGOS[(consecutivo * 3) % CARGOS.length],
      rol: ROLES[(consecutivo * 5) % ROLES.length],
      createdAt: ts(enDias(Math.min(primera, 0) - 12 - (i % 5))),
      _formacionClave: f.clave,
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Sesiones, calendario, asistencia y encuestas
// ---------------------------------------------------------------------------------------------------------------
const sesiones = [];
const bloques = [];
const asistencia = [];
const encuestas = [];

for (const f of FORMACIONES) {
  const alumnos = estudiantes.filter((e) => e._formacionClave === f.clave);
  f.sesiones.forEach(([offset, codigo], idx) => {
    const dia = enDias(offset);
    const id = `prueba_ses_${f.clave}_${idx + 1}`;
    const estado = ESTADO_SESION[codigo];
    const modalidad = f.modalidad === 'Híbrida' ? (idx % 2 === 0 ? 'Virtual' : 'Presencial') : f.modalidad;
    let presentes = 0;
    if (estado === 'Realizada') {
      alumnos.filter((e) => e.estado !== 'Retirado').forEach((e) => {
        const presente = azar() < 0.85;
        if (presente) presentes += 1;
        asistencia.push({ id: `${id}_${e.id}`, ...MARCA, sesionId: id, estudianteId: e.id, presente });
      });
    }
    sesiones.push({
      id, ...MARCA, formacionId: f.id, estado, modalidad,
      nombre: `Sesión ${idx + 1}`, descripcion: `${f.nombre} — sesión ${idx + 1} de ${f.sesiones.length}.`,
      fecha: fechaCorta(dia), horaInicio: f.hora[0], horaFin: f.hora[1], responsable: f.trainer,
      participantesActuales: presentes, participantesCapacidad: f.capacidad, ubicacion: UBICACION[modalidad],
      outlookEventId: null, teamsMeetingUrl: null, outlookSincronizado: false, ultimoSyncOutlook: null,
      createdAt: ts(enDias(offset - 20)),
      _iso: iso(dia), _formacion: f,
    });
    bloques.push({
      id: `prueba_blq_${f.clave}_${idx + 1}`, ...MARCA, trainer: f.trainer, dia: iso(dia), horaInicio: f.hora[0], horaFin: f.hora[1],
      empresa: f.nombreCompleto, sesion: `Sesión ${idx + 1}`, sesionId: id, createdAt: ts(enDias(offset - 20)),
    });
  });
}

// Encuestas: respuestas de algunas sesiones ya realizadas (asistentes presentes).
const calif = () => 3 + Math.floor(azar() * 3); // 3..5
for (const claveForm of ['ventas', 'comercial', 'powerbi', 'n8n']) {
  const f = FORMACIONES.find((x) => x.clave === claveForm);
  const ultima = sesiones.filter((s) => s.formacionId === f.id && s.estado === 'Realizada').pop();
  asistencia.filter((a) => a.sesionId === ultima.id && a.presente).slice(0, 3).forEach((a, i) => {
    const e = estudiantes.find((x) => x.id === a.estudianteId);
    const q = [calif(), calif(), calif(), calif()];
    const nps = 6 + Math.floor(azar() * 5); // 6..10
    const promedio = Math.round(((q[0] + q[1] + q[2] + q[3] + (nps / 10) * 5) / 5) * 100) / 100;
    encuestas.push({
      id: `prueba_enc_${claveForm}_${i + 1}`, ...MARCA,
      formacionId: f.id, formacionNombre: f.nombreCompleto, sesionId: ultima.id, sesionNombre: ultima.nombre,
      estudianteNombre: e.nombre, estudianteDocumento: e.cedula, estudianteCorreo: e.correo,
      q1SatisfaccionGeneral: q[0], q2RelevanciaContenido: q[1], q3EnfoquePedagogico: q[2], q4AplicabilidadPractica: q[3], q5RecomendacionNps: nps,
      comentarios: ['Muy buena sesión, ejemplos claros.', 'Me gustaría más práctica en vivo.', 'El trainer explica muy bien.', ''][i % 4] || undefined,
      puntuacionPromedio: promedio, fechaCreacion: enDias(-2 - i).toISOString(), createdAt: ts(enDias(-2 - i)),
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Formaciones (con métricas calculadas desde sus sesiones, igual que sincronizarMetricasFormacion)
// ---------------------------------------------------------------------------------------------------------------
const formaciones = FORMACIONES.map((f) => {
  const propias = sesiones.filter((s) => s.formacionId === f.id).sort((a, b) => a._iso.localeCompare(b._iso));
  const realizadas = propias.filter((s) => s.estado === 'Realizada');
  const horas = realizadas.reduce((t, s) => t + (minutos(s.horaFin) - minutos(s.horaInicio)) / 60, 0);
  const defaults = f.plan === 'Odyssey' ? { horasTotales: 16, sesionesTotales: 6 } : { horasTotales: 8, sesionesTotales: 4 };
  return {
    id: f.id, ...MARCA, nombre: f.nombreCompleto,
    descripcion: `Formación de prueba (${f.plan}, ${f.modalidad}) para validar el área IA Academy.`,
    estado: f.estado, tipoOrganizacion: f.org,
    empresa: f.org === 'Empresa' ? EMPRESA.nombre : null, empresaId: f.org === 'Empresa' ? EMPRESA.id : null,
    plan: f.plan, modalidad: f.modalidad, dinero: f.dinero, trainer: f.trainer,
    fechaInicio: propias[0]._iso ? fechaCorta(new Date(`${propias[0]._iso}T12:00:00`)) : null,
    fechaFin: fechaCorta(new Date(`${propias[propias.length - 1]._iso}T12:00:00`)),
    horasRealizadas: Math.round(horas * 10) / 10, horasTotales: defaults.horasTotales,
    sesionesRealizadas: realizadas.length, sesionesTotales: defaults.sesionesTotales,
    personasActuales: estudiantes.filter((e) => e._formacionClave === f.clave).length, personasCapacidad: f.capacidad,
    propuestaUrl: null, propuestaNombre: null, createdBy: 'prueba', createdAt: ts(enDias(f.sesiones[0][0] - 25)),
  };
});

// ---------------------------------------------------------------------------------------------------------------
// Solicitudes de contacto, masterclass y permisos
// ---------------------------------------------------------------------------------------------------------------
const SOLICITANTES = [
  ['Lorena Beltrán (prueba)', 'Mañana', 'Pendiente', 'Automatiza tus tareas con n8n'],
  ['Hernán Ospina (prueba)', 'Tarde', 'Aprobado', 'Diplomado en Ventas y Marketing Digital con IA'],
  ['Viviana Pulido (prueba)', 'Tarde', 'Pendiente', 'Automatiza tus tareas con n8n'],
  ['Germán Acosta (prueba)', 'Mañana', 'Rechazado', 'Diplomado en Ventas y Marketing Digital con IA'],
  ['Marcela Duarte (prueba)', 'Mañana', 'Aprobado', 'Automatiza tus tareas con n8n'],
  ['Iván Cortés (prueba)', 'Tarde', 'Pendiente', 'Diplomado en Ventas y Marketing Digital con IA'],
];
const solicitudes = SOLICITANTES.map(([nombre, horario, estado, formacionInteres], i) => ({
  id: `prueba_sol_${i + 1}`, ...MARCA, nombre, telefono: `310 555 ${String(2000 + i * 13).slice(-4)}`, formacionInteres, horario, estado,
  creado: fechaLarga(enDias(-(i * 3 + 1))), createdAt: ts(enDias(-(i * 3 + 1))),
}));

const masterclass = { id: 'config', ...MARCA, nombre: 'Prueba · Masterclass: IA aplicada al trabajo diario', url: 'https://example.com/masterclass-prueba', trainer: 'Jorge Cristancho' };

const permisos = [
  { id: 'prueba_perm_1', trainer: 'Jorge Cristancho', fecha: fechaCorta(enDias(40)), horaInicio: '08:00', horaFin: '12:00', motivo: 'Cita médica', estado: 'Pendiente' },
  { id: 'prueba_perm_2', trainer: 'Santiago Laguado', fecha: fechaCorta(enDias(41)), horaInicio: '14:00', horaFin: '18:00', motivo: 'Trámite personal', estado: 'Aprobado' },
  { id: 'prueba_perm_3', trainer: 'Sergio Rojas', fecha: fechaCorta(enDias(42)), horaInicio: '06:00', horaFin: '10:00', motivo: 'Evento externo', estado: 'Rechazado', motivoRechazo: 'Hay una sesión programada en ese horario' },
].map((p) => ({ ...p, ...MARCA, createdAt: ts(enDias(-3)) }));

// ---------------------------------------------------------------------------------------------------------------
// CRM: contactos y oportunidades
// ---------------------------------------------------------------------------------------------------------------
const ETAPAS = ['Identificación', 'Primer Contacto', 'Reunión', 'Propuesta', 'Negociación', 'Ganada', 'Perdida'];
const TAREAS_POR_ETAPA = {
  Identificación: ['Investigación del cliente y sector', 'Identificar interlocutor clave', 'Definir necesidad inicial de formación'],
  'Primer Contacto': ['Envío de presentación de IA Academy', 'Llamada o correo de prospección', 'Agendar sesión de diagnóstico'],
  Reunión: ['Reunión de levantamiento de requerimientos', 'Dimensionar número de participantes y horas', 'Definir modalidad (Presencial/Virtual)'],
  Propuesta: ['Elaborar cotización formal y propuesta técnica', 'Enviar propuesta comercial al tomador de decisión', 'Presentar alcance del programa formativo'],
  Negociación: ['Ajuste de presupuesto y condiciones de pago', 'Revisión jurídica/contrato', 'Aprobación de orden de compra o carta de compromiso'],
  Ganada: ['Firmar acuerdo comercial', 'Crear formación en plataforma', 'Asignar trainer y fijar cronograma'],
};
/** Mismo formato que generarChecklistInicial(); marca como hechas las tareas de las etapas ya superadas. */
function checklistHasta(etapa) {
  const limite = ETAPAS.indexOf(etapa === 'Perdida' ? 'Reunión' : etapa);
  const items = [];
  Object.entries(TAREAS_POR_ETAPA).forEach(([et, tareas]) => tareas.forEach((tarea, i) => {
    const hecha = ETAPAS.indexOf(et) < limite || (etapa === 'Ganada');
    items.push({ id: `${et.toLowerCase().replace(/\s+/g, '_')}_${i + 1}`, etapa: et, tarea, completada: hecha, ...(hecha ? { fechaCompletada: enDias(-5).toISOString() } : {}) });
  }));
  return items;
}

const CONTACTOS_BASE = [
  ['Marta Villegas', 'Directora de Talento', 'Tomador de Decisión', true], ['Andrés Zuluaga', 'Gerente Comercial', 'Estratégico', true],
  ['Patricia Mora', 'Jefe de Capacitación', 'Táctico', false], ['Jorge Linares', 'Coordinador de TI', 'Operativo', false],
  ['Claudia Ibáñez', 'Gerente General', 'Tomador de Decisión', true], ['Fabián Rey', 'Analista de Formación', 'Operativo', false],
];
const contactos = CONTACTOS_BASE.map(([n, cargo, rolDecision, esTomadorDecision], i) => {
  const [nombre, apellido] = n.split(' ');
  return {
    id: `prueba_con_${i + 1}`, ...MARCA, nombre: `${n} (prueba)`, documento: String(930000000 + i + 1),
    correo: `${sinTildes(nombre)}.${sinTildes(apellido)}.prueba@example.com`, telefono: `320 555 ${String(3000 + i * 17).slice(-4)}`,
    empresa: EMPRESA.nombre, cargo, rolDecision, esTomadorDecision, cumpleanos: `${String(3 + i * 4).padStart(2, '0')}/${String(1 + i * 2).padStart(2, '0')}`,
    activo: i !== 5, createdAt: ts(enDias(-40 + i)),
  };
});

const OPORTUNIDADES_BASE = [
  ['Programa de IA para el área comercial', 'Identificación', 'Baja', 'Odyssey', 32, 16, 14000000],
  ['Capacitación en automatización con n8n', 'Primer Contacto', 'Media', 'Booster', 12, 8, 4200000],
  ['Diplomado IA para líderes', 'Reunión', 'Media', 'Odyssey', 20, 16, 9800000],
  ['Taller de Copilot para analistas', 'Propuesta', 'Alta', 'Booster', 18, 8, 5400000],
  ['Formación en agentes de IA', 'Negociación', 'Alta', 'Odyssey', 25, 16, 17500000],
  ['Power BI con IA para finanzas', 'Ganada', 'Ganada', 'Booster', 10, 8, 3600000],
  ['IA generativa para atención al cliente', 'Perdida', 'Perdida', 'Booster', 30, 8, 7500000],
];
const oportunidades = OPORTUNIDADES_BASE.map(([nombre, etapa, probabilidad, plan, personasCount, horasEstimadas, valorEstimado], i) => {
  const c = contactos[i % contactos.length];
  const base = {
    id: `prueba_opp_${i + 1}`, ...MARCA, nombre: `Prueba · ${nombre}`, empresa: EMPRESA.nombre, contactoId: c.id, contactoNombre: c.nombre,
    contactoEmail: c.correo, contactoTelefono: c.telefono, valorEstimado, etapa, probabilidad, plan, horasEstimadas, personasCount,
    fechaEstimadaCierre: iso(enDias(15 + i * 9)), observaciones: 'Oportunidad de prueba para validar el pipeline del CRM de IA Academy.',
    checklist: checklistHasta(etapa),
    bitacora: [
      { id: `nota_prueba_${i + 1}_1`, fecha: enDias(-20 + i).toISOString(), usuario: 'Sistema CRM', comentario: 'Oportunidad creada en el pipeline.' },
      { id: `nota_prueba_${i + 1}_2`, fecha: enDias(-10 + i).toISOString(), usuario: 'FullService Campus', comentario: `Seguimiento con ${c.nombre.replace(' (prueba)', '')}.` },
    ],
    createdAt: ts(enDias(-20 + i)),
  };
  if (etapa === 'Ganada') return { ...base, fechaCierreReal: enDias(-12).toISOString(), convertidaAFormacion: true, formacionIdCreada: 'prueba_form_powerbi' };
  if (etapa === 'Perdida') return { ...base, fechaCierreReal: enDias(-6).toISOString(), motivoPerdida: 'Eligieron a otro proveedor por presupuesto' };
  return base;
});

// ---------------------------------------------------------------------------------------------------------------
// Verificación interna: ningún trainer con dos bloques que se crucen
// ---------------------------------------------------------------------------------------------------------------
function verificarCruces() {
  const activos = bloques.filter((b) => sesiones.find((s) => s.id === b.sesionId).estado !== 'Cancelada');
  for (let i = 0; i < activos.length; i += 1) {
    for (let j = i + 1; j < activos.length; j += 1) {
      const a = activos[i]; const b = activos[j];
      if (a.trainer === b.trainer && a.dia === b.dia && minutos(a.horaInicio) < minutos(b.horaFin) && minutos(b.horaInicio) < minutos(a.horaFin)) {
        throw new Error(`Cruce de agenda de ${a.trainer} el ${a.dia}: ${a.sesion} y ${b.sesion}`);
      }
    }
  }
}
verificarCruces();

// ---------------------------------------------------------------------------------------------------------------
// Conjunto final por colección (sin campos internos que empiezan por «_»)
// ---------------------------------------------------------------------------------------------------------------
const limpiar = (d) => Object.fromEntries(Object.entries(d).filter(([k, v]) => !k.startsWith('_') && v !== undefined));
const CONJUNTOS = {
  ia_academy_formaciones: formaciones,
  ia_academy_sesiones: sesiones,
  ia_academy_calendario_bloques: bloques,
  ia_academy_estudiantes: estudiantes,
  ia_academy_asistencia: asistencia,
  ia_academy_encuestas: encuestas,
  ia_academy_solicitudes_contacto: solicitudes,
  ia_academy_masterclass: [masterclass],
  ia_academy_contactos: contactos,
  ia_academy_oportunidades: oportunidades,
  ia_academy_permisos_solicitudes: permisos,
};

async function main() {
  console.log(`${BORRAR ? 'BORRAR' : 'SEMBRAR'} — ${APPLY ? 'APLICANDO CAMBIOS (--apply)' : 'SIMULACRO (no se escribe nada)'}`);
  console.log('='.repeat(60));
  const manifiesto = {};
  let totalNuevos = 0; let totalExistentes = 0; let totalBorrar = 0;

  for (const [coleccion, docs] of Object.entries(CONJUNTOS)) {
    const refs = docs.map((d) => db.collection(coleccion).doc(d.id));
    const snaps = await db.getAll(...refs);
    const existentes = snaps.filter((s) => s.exists);
    // Nunca se pisa un documento real: si el id existe sin la marca, se detiene todo.
    const ajenos = existentes.filter((s) => s.data().datoDePrueba !== true && !(coleccion === 'ia_academy_masterclass' && String(s.data().nombre || '').startsWith('Prueba ·')));
    if (ajenos.length > 0) throw new Error(`${coleccion}: ${ajenos.map((s) => s.id).join(', ')} ya existe(n) y NO es(son) de prueba. No se toca nada.`);

    if (BORRAR) {
      console.log(`${coleccion}: ${existentes.length} de prueba a borrar`);
      totalBorrar += existentes.length;
      if (APPLY) for (let i = 0; i < existentes.length; i += 400) {
        const lote = db.batch();
        existentes.slice(i, i + 400).forEach((s) => lote.delete(s.ref));
        await lote.commit();
      }
      continue;
    }

    const nuevos = docs.length - existentes.length;
    console.log(`${coleccion}: ${docs.length} documentos (${nuevos} nuevos, ${existentes.length} ya sembrados se actualizan)`);
    totalNuevos += nuevos; totalExistentes += existentes.length;
    manifiesto[coleccion] = docs.map((d) => d.id);
    if (APPLY) for (let i = 0; i < docs.length; i += 400) {
      const lote = db.batch();
      docs.slice(i, i + 400).forEach((d) => lote.set(db.collection(coleccion).doc(d.id), limpiar(d)));
      await lote.commit();
    }
  }

  console.log('='.repeat(60));
  if (BORRAR) console.log(`${APPLY ? 'Borrados' : 'Se borrarían'}: ${totalBorrar} documentos de prueba.`);
  else console.log(`${APPLY ? 'Escritos' : 'Se escribirían'}: ${totalNuevos} nuevos + ${totalExistentes} actualizados.`);

  if (APPLY && !BORRAR) {
    const carpeta = join(__dirname, '..', 'backups', `ia_academy_prueba_${new Date().toISOString().replace(/[:.]/g, '-')}`);
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(join(carpeta, 'manifiesto-ids.json'), JSON.stringify(manifiesto, null, 2));
    console.log(`Lista de ids sembrados guardada en ${carpeta}`);
  }
  if (!APPLY) console.log('(Simulacro: vuelve a correr con --apply para aplicar.)');
  process.exit(0);
}

main().catch((err) => { console.error('ERROR:', err.message); process.exit(1); });
