import http from 'http';
import { runBot } from './index.js';
import dotenv from 'dotenv';

dotenv.config();

const PORT = process.env.PORT || 8080;
const SECRET_TOKEN = process.env.SYNC_SECRET_TOKEN || 'eli_secret_token_2026';

console.log(`🔒 Token de seguridad para sincronización configurado.`);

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
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'bot-sincronizacion' }));
    return;
  }

  // Sync endpoint
  if (req.url === '/sync' && req.method === 'POST') {
    console.log(`\n📥 Recibida petición POST en /sync`);
    console.log(`Method: ${req.method}`);
    console.log(`Headers:`, JSON.stringify(req.headers, null, 2));

    // 1. Authorization Check
    const authHeader = req.headers['authorization'];
    const expectedBearer = `Bearer ${SECRET_TOKEN}`;
    if (!authHeader || (authHeader !== expectedBearer && authHeader !== SECRET_TOKEN)) {
      console.warn(`⚠️ Intento de sincronización no autorizado desde ${req.socket.remoteAddress}`);
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'No autorizado. Token de seguridad inválido o ausente.' }));
      return;
    }

    const chunks = [];
    req.on('data', chunk => {
      console.log(`📦 Recibido chunk de datos: ${chunk.length} bytes`);
      chunks.push(chunk);
    });
    
    req.on('end', async () => {
      try {
        const fileBuffer = Buffer.concat(chunks);
        console.log(`🏁 Transmisión finalizada. Total acumulado: ${fileBuffer.length} bytes`);

        if (fileBuffer.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'El archivo Excel está vacío o no fue enviado.' }));
          return;
        }

        console.log(`📡 Archivo Excel recibido (${fileBuffer.length} bytes). Iniciando procesamiento...`);

        // Run bot with the received buffer
        const result = await runBot(fileBuffer);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'success',
          message: 'Sincronización completada exitosamente',
          details: result
        }));
      } catch (error) {
        console.error(`❌ Error durante el procesamiento del bot:`, error.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'error',
          message: 'Error interno al procesar el archivo Excel',
          error: error.message
        }));
      }
    });
  } else {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Endpoint no encontrado' }));
  }
});

server.listen(PORT, () => {
  console.log(`🚀 Servidor de sincronización del bot corriendo en el puerto ${PORT}`);
});
