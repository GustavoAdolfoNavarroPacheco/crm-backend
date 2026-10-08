import test from 'node:test';
import assert from 'node:assert/strict';
import { TOKEN_POR_DEFECTO_ANTIGUO, autorizado, crearLimitadorDeFallos, validarTokenConfigurado } from './syncAuth.js';

const TOKEN = 'a'.repeat(32);

test('validarTokenConfigurado rechaza vacío, solo espacios y no-texto', () => {
  for (const malo of [undefined, null, '', '   ', 123]) assert.equal(validarTokenConfigurado(malo).ok, false);
  assert.match(validarTokenConfigurado('').motivo, /no está definido/);
});

test('validarTokenConfigurado rechaza el valor por defecto público de antes', () => {
  const r = validarTokenConfigurado(TOKEN_POR_DEFECTO_ANTIGUO);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /valor por defecto antiguo/);
});

test('validarTokenConfigurado rechaza tokens cortos y acepta uno de 24 o más caracteres', () => {
  assert.match(validarTokenConfigurado('x'.repeat(23)).motivo, /demasiado corto/);
  assert.equal(validarTokenConfigurado('x'.repeat(24)).ok, true);
  assert.equal(validarTokenConfigurado(TOKEN).ok, true);
});

test('autorizado acepta «Bearer token» y el token a secas', () => {
  assert.equal(autorizado(`Bearer ${TOKEN}`, TOKEN), true);
  assert.equal(autorizado(TOKEN, TOKEN), true);
});

test('autorizado rechaza ausente, vacío, incorrecto, de otra longitud y de otro tipo', () => {
  for (const malo of [undefined, null, '', 'Bearer ', `Bearer ${TOKEN}x`, `Bearer x${TOKEN}`, TOKEN.slice(1), 'bearer ' + TOKEN, ['Bearer ' + TOKEN], 42]) {
    assert.equal(autorizado(malo, TOKEN), false, String(malo));
  }
});

test('autorizado distingue tokens que solo difieren en el último carácter', () => {
  assert.equal(autorizado(`Bearer ${TOKEN.slice(0, -1)}b`, TOKEN), false);
});

test('el valor por defecto antiguo ya no abre nada si el token configurado es otro', () => {
  assert.equal(autorizado(`Bearer ${TOKEN_POR_DEFECTO_ANTIGUO}`, TOKEN), false);
  assert.equal(autorizado(TOKEN_POR_DEFECTO_ANTIGUO, TOKEN), false);
});

test('limitador: bloquea tras 5 fallos y desbloquea al pasar la ventana', () => {
  let t = 1_000;
  const l = crearLimitadorDeFallos({ maxFallos: 5, ventanaMs: 60_000, ahora: () => t });
  for (let i = 0; i < 4; i++) l.registrarFallo('1.1.1.1');
  assert.equal(l.bloqueado('1.1.1.1'), false);
  l.registrarFallo('1.1.1.1');
  assert.equal(l.bloqueado('1.1.1.1'), true);
  assert.equal(l.bloqueado('2.2.2.2'), false, 'otra IP no se ve afectada');
  t += 60_001;
  assert.equal(l.bloqueado('1.1.1.1'), false);
});

test('limitador: un acceso correcto borra los fallos previos', () => {
  const l = crearLimitadorDeFallos({ maxFallos: 3 });
  l.registrarFallo('ip');
  l.registrarFallo('ip');
  l.limpiar('ip');
  l.registrarFallo('ip');
  assert.equal(l.bloqueado('ip'), false);
});

test('limitador: la ventana se reinicia con el primer fallo tras expirar', () => {
  let t = 0;
  const l = crearLimitadorDeFallos({ maxFallos: 2, ventanaMs: 1000, ahora: () => t });
  l.registrarFallo('ip');
  t = 2000;
  l.registrarFallo('ip'); // ventana nueva: cuenta como el primero
  assert.equal(l.bloqueado('ip'), false);
});

test('limitador: no crece sin límite (descarta entradas cuando se llena)', () => {
  const l = crearLimitadorDeFallos({ maxIps: 3 });
  for (let i = 0; i < 10; i++) l.registrarFallo(`ip-${i}`);
  assert.equal(l.bloqueado('ip-9'), false);
  // no revienta ni deja de contar a las más recientes: con 1 fallo + 4 más llega a 5 y se bloquea
  for (let i = 0; i < 4; i++) l.registrarFallo('ip-9');
  assert.equal(l.bloqueado('ip-9'), true);
});
