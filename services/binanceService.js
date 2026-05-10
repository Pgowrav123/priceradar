// services/binanceService.js
// Manages Binance WebSocket streams, price tracking, and alert checking

const WebSocket = require('ws');
const Level = require('../models/Level');
const AlertLog = require('../models/AlertLog');
const telegramService = require('./telegramService');

const BINANCE_WS_BASE = 'wss://stream.binance.com:9443/ws';
const RECONNECT_INTERVAL = parseInt(process.env.WS_RECONNECT_INTERVAL) || 5000;
const COOLDOWN_MS = parseInt(process.env.ALERT_COOLDOWN_MS) || 60000;

// symbol -> { ws, price, subscribers: Set<wsClient> }
const streams = new Map();
// symbol -> price
const prices = new Map();
// levelId -> cooldown timestamp
const cooldowns = new Map();

let broadcastFn = null; // injected from server.js

function setBroadcast(fn) {
  broadcastFn = fn;
}

function getCurrentPrices() {
  return Object.fromEntries(prices);
}

// ─── Subscribe to a Binance symbol stream ──────────────────────────────────
function subscribe(symbol) {
  const sym = symbol.toLowerCase();
  if (streams.has(sym)) return;

  console.log(`📡 Connecting Binance stream: ${symbol}`);
  connectStream(sym);
}

function unsubscribe(symbol) {
  const sym = symbol.toLowerCase();
  const stream = streams.get(sym);
  if (stream) {
    stream.ws.terminate();
    streams.delete(sym);
    prices.delete(symbol.toUpperCase());
    console.log(`🔌 Disconnected stream: ${symbol}`);
  }
}

function connectStream(sym) {
  const url = `${BINANCE_WS_BASE}/${sym}@ticker`;
  let ws;

  try {
    ws = new WebSocket(url);
  } catch (err) {
    console.error(`❌ WS connect error for ${sym}:`, err.message);
    scheduleReconnect(sym);
    return;
  }

  const streamData = { ws, reconnectTimer: null };
  streams.set(sym, streamData);

  ws.on('open', () => {
    console.log(`✅ Stream open: ${sym.toUpperCase()}`);
  });

  ws.on('message', async (data) => {
    try {
      const ticker = JSON.parse(data.toString());
      const price = parseFloat(ticker.c);
      const symbol = sym.toUpperCase();

      prices.set(symbol, price);

      // Broadcast to all connected frontend clients
      if (broadcastFn) {
        broadcastFn({ type: 'price', symbol, price, time: Date.now() });
      }

      // Check levels for this symbol
      await checkLevels(symbol, price);

    } catch (err) {
      // Parse errors are non-fatal
    }
  });

  ws.on('error', (err) => {
    console.error(`❌ WS error ${sym}:`, err.message);
  });

  ws.on('close', () => {
    console.log(`🔄 Stream closed: ${sym} — reconnecting in ${RECONNECT_INTERVAL}ms`);
    streams.delete(sym);
    scheduleReconnect(sym);
  });
}

function scheduleReconnect(sym) {
  setTimeout(() => connectStream(sym), RECONNECT_INTERVAL);
}

// ─── Alert Logic ──────────────────────────────────────────────────────────
async function checkLevels(symbol, price) {
  try {
    const levels = await Level.find({ symbol, active: true });

    for (const lv of levels) {
      const lvId = lv._id.toString();

      // Skip if in cooldown
      const cooldownUntil = cooldowns.get(lvId);
      if (cooldownUntil && cooldownUntil > Date.now()) continue;

      const dist = price - lv.level;
      const absDist = Math.abs(dist);
      let triggered = false;

      if (lv.type === 'resistance') {
        // Price approaching resistance from below
        triggered = price >= lv.level - lv.alertDistance && price < lv.level;
      } else {
        // Price approaching support from above
        triggered = price <= lv.level + lv.alertDistance && price > lv.level;
      }

      if (!triggered) continue;

      // Set cooldown BEFORE async operations to prevent duplicate fires
      cooldowns.set(lvId, Date.now() + COOLDOWN_MS);

      console.log(`🚨 ALERT: ${symbol} ${lv.type} @ ${lv.level} — current: ${price}`);

      // Save to DB
      const alertLog = await AlertLog.create({
        symbol,
        type: lv.type,
        levelId: lv._id,
        levelPrice: lv.level,
        triggerPrice: price,
        distance: absDist,
        notified: { telegram: false, websocket: false }
      });

      // Broadcast to frontend
      if (broadcastFn) {
        broadcastFn({
          type: 'alert',
          alertId: alertLog._id,
          symbol,
          levelType: lv.type,
          levelPrice: lv.level,
          currentPrice: price,
          distance: absDist,
          label: lv.label || '',
          time: Date.now()
        });
        await AlertLog.findByIdAndUpdate(alertLog._id, { 'notified.websocket': true });
      }

      // Send Telegram
      const tgSent = await telegramService.sendAlert({
        symbol,
        type: lv.type,
        currentPrice: price,
        levelPrice: lv.level,
        distance: absDist,
        label: lv.label
      });
      if (tgSent) {
        await AlertLog.findByIdAndUpdate(alertLog._id, { 'notified.telegram': true });
      }

      // Update level in DB
      await lv.markTriggered(COOLDOWN_MS);
    }
  } catch (err) {
    console.error('❌ checkLevels error:', err.message);
  }
}

// On startup: re-subscribe to all symbols that have active levels
async function resubscribeAll() {
  try {
    const symbols = await Level.distinct('symbol', { active: true });
    symbols.forEach(sym => subscribe(sym));
    console.log(`📡 Auto-subscribed to ${symbols.length} symbol(s):`, symbols.join(', ') || 'none');
  } catch (err) {
    console.error('❌ resubscribeAll error:', err.message);
  }
}

module.exports = { subscribe, unsubscribe, setBroadcast, getCurrentPrices, resubscribeAll };
