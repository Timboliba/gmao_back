const http = require('http');
const router = require('./router');
require('dotenv').config();
require('./services/dbManager'); // Start DB Manager (Heartbeat & offline mirrors)

const PORT = process.env.PORT || 3000;
const MAX_BODY_SIZE = 10 * 1024 * 1024; // 10 MB maximum payload (supports base64 technical docs / photos)

const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
];

const server = http.createServer((req, res) => {
  // Setup secure CORS
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else if (!origin) {
    // Desktop apps (Electron) or direct API calls without Origin header
    res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
  } else {
    // Fallback allowed dev origin
    res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Parse JSON body with strict size boundary to prevent DoS (Out Of Memory attacks)
  req.body = new Promise((resolve, reject) => {
    let data = '';
    let totalBytes = 0;
    let isTooLarge = false;

    req.on('data', chunk => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_SIZE) {
        isTooLarge = true;
        req.pause();
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payload trop volumineux (Maximum 10 Mo)' }));
        reject(new Error('Payload too large'));
      } else {
        data += chunk;
      }
    });

    req.on('end', () => {
      if (isTooLarge) return;

      if (data) {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          resolve(null);
        }
      } else {
        resolve(null);
      }
    });

    req.on('error', (err) => {
      reject(err);
    });
  });

  // Delegate to router
  router(req, res);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Close the existing backend process or set another PORT in .env.`);
    process.exit(1);
  }

  throw error;
});

server.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});
