import http from 'http';
import { runBot } from './index.js';
import dotenv from 'dotenv';
import { autorizado, crearLimitadorDeFallos, validarTokenConfigurado } from './syncAuth.js';

dotenv.config();

const PORT = process.env.PORT || 8080;
const SECRET_TOKEN = process.env.SYNC_SECRET_TOKEN;
// Tamaño máximo del Excel que acepta /sync (el cuerpo se descarta apenas lo supera, sin acumularlo en memoria).
const MAX_BYTES = Number(process.env.SYNC_MAX_BYTES) > 0 ? Number(process.env.SYNC_MAX_BYTES) : 25 * 1024 * 1024;

// El token NO tiene valor por defecto: sin uno válido (definido, no el antiguo valor público y de al menos 24
// caracteres) el servidor no arranca, en vez de quedar abierto con una contraseña conocida.
const validacionToken = validarTokenConfigurado(SECRET_TOKEN);
if (!validacionToken.ok) {
  console.error(`❌ ${validacionToken.motivo}`);
  console.error('   El servidor de sincronización no se inicia sin un token seguro. Genera uno con:');
  console.error(`   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`);
  console.error('   y guárdalo como SYNC_SECRET_TOKEN en el .env; quien llama a /sync debe usar el mismo valor.');
  process.exit(1);
}

console.log(`🔒 Token de seguridad para sincronización configurado.`);

// 5 intentos con token incorrecto en un minuto bloquean a esa IP durante el resto de la ventana.
const limitadorDeFallos = crearLimitadorDeFallos({ maxFallos: 5, ventanaMs: 60_000 });

const responderJson = (res, estado, cuerpo) => {
  res.writeHead(estado, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(cuerpo));
};

const server = http.createServer((req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  // Health check endpoint
  if (req.url === '/' && req.method === 'GET') {
    responderJson(res, 200, { status: 'ok', service: 'bot-sincronizacion' });
    return;
  }

  // Sync endpoint
  if (req.url === '/sync' && req.method === 'POST') {
    const ip = req.socket.remoteAddress || 'desconocida';
    // Nunca se registran las cabeceras: incluyen `Authorization`, es decir, el token en texto claro.
    console.log(`\n📥 Recibida petición POST en /sync desde ${ip}`);

    // 1. Autorización
    if (limitadorDeFallos.bloqueado(ip)) {
      console.warn(`⛔ Demasiados intentos fallidos desde ${ip}: petición rechazada sin evaluar el token.`);
      res.setHeader('Retry-After', '60');
      responderJson(res, 429, { error: 'Demasiados intentos fallidos. Espera un minuto antes de volver a intentar.' });
      return;
    }
    if (!autorizado(req.headers['authorization'], SECRET_TOKEN)) {
      limitadorDeFallos.registrarFallo(ip);
      console.warn(`⚠️ Intento de sincronización no autorizado desde ${ip}`);
      responderJson(res, 401, { error: 'No autorizado. Token de seguridad inválido o ausente.' });
      return;
    }
    limitadorDeFallos.limpiar(ip);

    // 2. Tamaño: se rechaza de entrada si el cliente ya declara un cuerpo demasiado grande...
    const declarado = Number(req.headers['content-length']);
    if (Number.isFinite(declarado) && declarado > MAX_BYTES) {
      responderJson(res, 413, { error: `El archivo supera el máximo permitido (${MAX_BYTES} bytes).` });
      req.destroy();
      return;
    }

    const chunks = [];
    let recibidos = 0;
    let descartado = false;
    req.on('data', chunk => {
      if (descartado) return;
      recibidos += chunk.length;
      // ...y también si lo supera mientras llega (el encabezado puede faltar o mentir).
      if (recibidos > MAX_BYTES) {
        descartado = true;
        chunks.length = 0;
        console.warn(`⚠️ Cuerpo de /sync descartado: supera ${MAX_BYTES} bytes.`);
        responderJson(res, 413, { error: `El archivo supera el máximo permitido (${MAX_BYTES} bytes).` });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('error', (err) => {
      console.warn(`⚠️ Error leyendo el cuerpo de /sync: ${err.message}`);
    });

    req.on('end', async () => {
      if (descartado) return;
      try {
        const fileBuffer = Buffer.concat(chunks);
        console.log(`🏁 Transmisión finalizada. Total acumulado: ${fileBuffer.length} bytes`);

        if (fileBuffer.length === 0) {
          responderJson(res, 400, { error: 'El archivo Excel está vacío o no fue enviado.' });
          return;
        }

        console.log(`📡 Archivo Excel recibido (${fileBuffer.length} bytes). Iniciando procesamiento...`);

        // Run bot with the received buffer
        const result = await runBot(fileBuffer);

        responderJson(res, 200, {
          status: 'success',
          message: 'Sincronización completada exitosamente',
          details: result
        });
      } catch (error) {
        console.error(`❌ Error durante el procesamiento del bot:`, error.message);
        responderJson(res, 500, {
          status: 'error',
          message: 'Error interno al procesar el archivo Excel',
          error: error.message
        });
      }
    });
  } else {
    responderJson(res, 404, { error: 'Endpoint no encontrado' });
  }
});

server.listen(PORT, () => {
  console.log(`🚀 Servidor de sincronización del bot corriendo en el puerto ${PORT}`);
});
