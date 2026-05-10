// routes/webhook.js
// Receives TradingView alerts and auto-creates/updates levels

const express = require('express');
const router = express.Router();
const Level = require('../models/Level');
const binanceService = require('../services/binanceService');
const telegramService = require('../services/telegramService');

// ─── TradingView Webhook ────────────────────────────────────────────────────
// In TradingView: Alerts → Create Alert → Webhook URL
// Set URL to: https://your-server.com/api/webhook/tradingview?secret=YOUR_SECRET
//
// Alert message body (JSON):
// {
//   "symbol": "BTCUSDT",
//   "type": "resistance",
//   "level": 70000,
//   "alertDistance": 500,
//   "label": "Weekly high",
//   "action": "add"   // "add" | "remove" | "update"
// }

router.post('/tradingview', async (req, res) => {
  // Verify secret
  const secret = req.query.secret || req.headers['x-webhook-secret'];
  if (process.env.WEBHOOK_SECRET && secret !== process.env.WEBHOOK_SECRET) {
    console.warn('⚠️  Webhook: Invalid secret from', req.ip);
    return res.status(401).json({ success: false, error: 'Invalid secret' });
  }

  const body = req.body;
  console.log('📩 TradingView webhook received:', JSON.stringify(body));

  try {
    // TradingView can send JSON or plain text; handle both
    let payload = body;
    if (typeof body === 'string') {
      try { payload = JSON.parse(body); } catch { payload = parsePlainText(body); }
    }

    const { symbol, type, level, alertDistance, label, action = 'add' } = payload;

    if (!symbol || !level) {
      return res.status(400).json({ success: false, error: 'symbol and level are required' });
    }

    const sym = symbol.toUpperCase().replace(':', '').replace('BINANCE', '');
    const levelNum = parseFloat(level);

    if (action === 'remove') {
      await Level.updateMany(
        { symbol: sym, level: { $gte: levelNum * 0.999, $lte: levelNum * 1.001 } },
        { active: false }
      );
      return res.json({ success: true, message: `Level removed near ${levelNum}` });
    }

    // Upsert: if a level very close to this one exists, update it
    const existing = await Level.findOne({
      symbol: sym,
      active: true,
      level: { $gte: levelNum * 0.998, $lte: levelNum * 1.002 }
    });

    let savedLevel;
    if (existing) {
      existing.level = levelNum;
      existing.alertDistance = parseFloat(alertDistance) || existing.alertDistance;
      existing.label = label || existing.label;
      existing.source = 'tradingview';
      existing.triggered = false;
      existing.cooldownUntil = null;
      savedLevel = await existing.save();
    } else {
      savedLevel = await Level.create({
        symbol: sym,
        type: type || 'resistance',
        level: levelNum,
        alertDistance: parseFloat(alertDistance) || 50,
        label: label || 'TradingView',
        source: 'tradingview'
      });
    }

    // Subscribe to Binance stream
    binanceService.subscribe(sym);

    // Notify Telegram
    await telegramService.sendLevelSyncedMessage({
      symbol: sym,
      type: savedLevel.type,
      level: levelNum,
      source: 'TradingView'
    });

    res.json({ success: true, message: 'Level synced from TradingView', data: savedLevel });

  } catch (err) {
    console.error('❌ Webhook error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Parse plain text TradingView alerts like:
// "BTCUSDT resistance 70000 distance=500"
function parsePlainText(text) {
  const parts = text.trim().split(/\s+/);
  const obj = {};
  if (parts[0]) obj.symbol = parts[0];
  if (parts[1]) obj.type = parts[1];
  if (parts[2]) obj.level = parseFloat(parts[2]);
  parts.slice(3).forEach(p => {
    const [k, v] = p.split('=');
    if (k && v) obj[k] = v;
  });
  return obj;
}

// GET /api/webhook/test — test endpoint to verify server is reachable
router.get('/test', (req, res) => {
  res.json({
    success: true,
    message: 'PriceRadar webhook endpoint is live',
    timestamp: new Date().toISOString(),
    usage: {
      url: `POST /api/webhook/tradingview?secret=YOUR_SECRET`,
      body: {
        symbol: 'BTCUSDT',
        type: 'resistance | support',
        level: 70000,
        alertDistance: 500,
        label: 'Weekly high',
        action: 'add | remove | update'
      }
    }
  });
});

module.exports = router;
