// server.js — PriceRadar Backend Entry Point
require('dotenv').config();

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const binanceService = require('./services/binanceService');
const telegramService = require('./services/telegramService');
const levelsRouter = require('./routes/levels');
const alertsRouter = require('./routes/alerts');
const webhookRouter = require('./routes/webhook');

const app = express();
const server = http.createServer(app);

// ─── WebSocket Server (for frontend real-time feed) ────────────────────────
const wss = new WebSocket.Server({ server, path: '/ws' });
const frontendClients = new Set();

wss.on('connection', (ws, req) => {
  console.log(`🔌 Frontend client connected (${frontendClients.size + 1} total)`);
  frontendClients.add(ws);

  // Send current prices immediately on connect
  const prices = binanceService.getCurrentPrices();
  ws.send(JSON.stringify({ type: 'prices_snapshot', data: prices }));

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      // Client can request subscription to specific symbol
      if (msg.type === 'subscribe' && msg.symbol) {
        binanceService.subscribe(msg.symbol.toUpperCase());
      }
    } catch {}
  });

  ws.on('close', () => {
    frontendClients.delete(ws);
    console.log(`🔌 Frontend client disconnected (${frontendClients.size} remaining)`);
  });

  ws.on('error', () => frontendClients.delete(ws));
});

// Broadcast to all connected frontend clients
function broadcast(payload) {
  const msg = JSON.stringify(payload);
  frontendClients.forEach(ws => {
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(msg); } catch {}
    }
  });
}

// Inject broadcast into Binance service
binanceService.setBroadcast(broadcast);

// ─── Middleware ───────────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: [
    process.env.FRONTEND_URL || 'http://localhost:3000',
    'http://localhost:5173',   // Vite dev
    'http://localhost:3000'
  ],
  credentials: true
}));
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Rate limiting
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300, message: { error: 'Too many requests' } });
const webhookLimiter = rateLimit({ windowMs: 60 * 1000, max: 60 });
app.use('/api/', limiter);
app.use('/api/webhook', webhookLimiter);

// ─── Routes ──────────────────────────────────────────────────────────────
app.use('/api/levels', levelsRouter);
app.use('/api/alerts', alertsRouter);
app.use('/api/webhook', webhookRouter);

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    connections: frontendClients.size,
    prices: Object.keys(binanceService.getCurrentPrices()).length,
    timestamp: new Date().toISOString()
  });
});

// 404 handler
app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// Error handler
app.use((err, req, res, next) => {
  console.error('❌ Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ─── Database + Startup ──────────────────────────────────────────────────
async function start() {
  const PORT = process.env.PORT || 3001;
  const MONGO_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/priceradar';

  console.log('\n🚀 PriceRadar Backend Starting...\n');

  // Connect MongoDB
  try {
    await mongoose.connect(MONGO_URI);
    console.log('✅ MongoDB connected:', MONGO_URI.replace(/\/\/.*@/, '//***@'));
  } catch (err) {
    console.error('❌ MongoDB connection failed:', err.message);
    console.log('⚠️  Running without database — levels will not persist\n');
  }

  // Init Telegram
  telegramService.init();

  // Start server
  server.listen(PORT, () => {
    console.log(`\n✅ Server running on http://localhost:${PORT}`);
    console.log(`📡 WebSocket on ws://localhost:${PORT}/ws`);
    console.log(`🔗 Webhook URL: http://localhost:${PORT}/api/webhook/tradingview`);
    console.log(`💊 Health: http://localhost:${PORT}/health\n`);
  });

  // Re-subscribe to all symbols from DB
  if (mongoose.connection.readyState === 1) {
    await binanceService.resubscribeAll();
    await telegramService.sendStartupMessage();
  }

  // Graceful shutdown
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

async function shutdown() {
  console.log('\n⏹  Shutting down gracefully...');
  server.close(() => {
    mongoose.connection.close();
    process.exit(0);
  });
}

start().catch(console.error);
