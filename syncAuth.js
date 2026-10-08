// Autenticación del endpoint POST /sync (server.js): validación del token configurado, comparación en tiempo constante y
// limitador de intentos fallidos. Son funciones puras, sin red ni Firestore, para poder probarlas con `npm test`.
import { createHash, timingSafeEqual } from 'node:crypto';

/** Valor que el código traía «de fábrica». Es público (estaba en el repositorio): nunca debe usarse como token. */
export const TOKEN_POR_DEFECTO_ANTIGUO = 'eli_secret_token_2026';
export const LONGITUD_MINIMA_TOKEN = 24;

/**
 * ¿Sirve este token para proteger /sync? Rechaza el vacío, el valor público de antes y los demasiado cortos.
 * Para generar uno bueno: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */
export function validarTokenConfigurado(token) {
  if (typeof token !== 'string' || !token.trim()) {
    return { ok: false, motivo: 'SYNC_SECRET_TOKEN no está definido en el archivo .env.' };
  }
  if (token === TOKEN_POR_DEFECTO_ANTIGUO) {
    return { ok: false, motivo: 'SYNC_SECRET_TOKEN sigue siendo el valor por defecto antiguo, que es público (estaba escrito en el código).' };
  }
  if (token.length < LONGITUD_MINIMA_TOKEN) {
    return { ok: false, motivo: `SYNC_SECRET_TOKEN es demasiado corto (mínimo ${LONGITUD_MINIMA_TOKEN} caracteres).` };
  }
  return { ok: true };
}

// Se comparan las huellas SHA-256 (siempre de 32 bytes) con timingSafeEqual: el tiempo de respuesta no depende de cuántos
// caracteres iniciales acertó quien prueba, y evita el error de timingSafeEqual con longitudes distintas.
const huella = (texto) => createHash('sha256').update(texto).digest();
const iguales = (a, b) => timingSafeEqual(huella(a), huella(b));

/** Acepta `Authorization: Bearer <token>` y, por compatibilidad con quien ya llama, el token a secas. */
export function autorizado(cabeceraAuthorization, token) {
  if (typeof cabeceraAuthorization !== 'string' || !cabeceraAuthorization) return false;
  const comoBearer = iguales(cabeceraAuthorization, `Bearer ${token}`);
  const aSecas = iguales(cabeceraAuthorization, token);
  return comoBearer || aSecas;
}

/** Bloquea temporalmente a una IP tras demasiados intentos fallidos seguidos (en memoria; se reinicia con el servidor). */
export function crearLimitadorDeFallos({ maxFallos = 5, ventanaMs = 60_000, ahora = () => Date.now(), maxIps = 1000 } = {}) {
  const registro = new Map(); // ip -> { n, desde }
  const vigente = (r, t) => r && t - r.desde <= ventanaMs;
  return {
    bloqueado(ip) {
      const r = registro.get(ip);
      if (!vigente(r, ahora())) {
        registro.delete(ip);
        return false;
      }
      return r.n >= maxFallos;
    },
    registrarFallo(ip) {
      const t = ahora();
      const r = registro.get(ip);
      if (vigente(r, t)) {
        r.n += 1;
        return;
      }
      if (registro.size >= maxIps) {
        for (const [clave, valor] of registro) if (!vigente(valor, t)) registro.delete(clave);
        if (registro.size >= maxIps) registro.delete(registro.keys().next().value);
      }
      registro.set(ip, { n: 1, desde: t });
    },
    /** Un acceso correcto borra los fallos previos de esa IP. */
    limpiar(ip) {
      registro.delete(ip);
    },
  };
}
