// services/telegramService.js
const TelegramBot = require('node-telegram-bot-api');

let bot = null;
let isInitialized = false;

function init() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || token === 'your_bot_token_here') {
    console.log('⚠️  Telegram: No bot token configured — notifications disabled');
    return false;
  }
  if (!chatId || chatId === 'your_chat_id_here') {
    console.log('⚠️  Telegram: No chat ID configured — notifications disabled');
    return false;
  }

  try {
    bot = new TelegramBot(token, { polling: false });
    isInitialized = true;
    console.log('✅ Telegram bot initialized');
    return true;
  } catch (err) {
    console.error('❌ Telegram init failed:', err.message);
    return false;
  }
}

function formatPrice(price) {
  if (price >= 1000) return price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (price >= 1) return price.toFixed(4);
  return price.toFixed(6);
}

async function sendAlert({ symbol, type, currentPrice, levelPrice, distance, label }) {
  if (!isInitialized || !bot) return false;

  const chatId = process.env.TELEGRAM_CHAT_ID;
  const isResistance = type === 'resistance';

  const emoji = isResistance ? '🔴' : '🟢';
  const typeLabel = isResistance ? 'RESISTANCE' : 'SUPPORT';
  const direction = isResistance ? 'approaching from below ↗' : 'approaching from above ↘';

  const msg = [
    `${emoji} *PriceRadar Alert — ${symbol}*`,
    ``,
    `📍 *${typeLabel} LEVEL APPROACHING*`,
    ``,
    `💰 Current Price: \`${formatPrice(currentPrice)}\``,
    `🎯 ${typeLabel}: \`${formatPrice(levelPrice)}\``,
    `📏 Distance: \`${distance.toFixed(2)} pts\``,
    ``,
    `${direction}`,
    label ? `🏷 Label: ${label}` : '',
    ``,
    `⏰ ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`
  ].filter(Boolean).join('\n');

  try {
    await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
    return true;
  } catch (err) {
    console.error('❌ Telegram send failed:', err.message);
    return false;
  }
}

async function sendStartupMessage() {
  if (!isInitialized || !bot) return;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  try {
    await bot.sendMessage(chatId,
      `🚀 *PriceRadar is Online*\nServer started at ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST\n\nYou'll receive alerts here when price approaches your levels.`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    // Non-fatal
  }
}

async function sendLevelSyncedMessage({ symbol, type, level, source }) {
  if (!isInitialized || !bot) return;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  const emoji = type === 'resistance' ? '🔴' : '🟢';
  try {
    await bot.sendMessage(chatId,
      `${emoji} *Level Synced from TradingView*\n\n📊 ${symbol} — ${type.toUpperCase()}\n💰 Level: \`${formatPrice(level)}\`\n📡 Source: ${source}`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {}
}

module.exports = { init, sendAlert, sendStartupMessage, sendLevelSyncedMessage };
