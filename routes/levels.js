// routes/levels.js
const express = require('express');
const router = express.Router();
const Level = require('../models/Level');
const binanceService = require('../services/binanceService');

// GET /api/levels — get all levels, optionally filter by ?symbol=BTCUSDT
router.get('/', async (req, res) => {
  try {
    const filter = { active: true };
    if (req.query.symbol) filter.symbol = req.query.symbol.toUpperCase();

    const levels = await Level.find(filter).sort({ symbol: 1, level: -1 });

    // Attach current price to each level
    const prices = binanceService.getCurrentPrices();
    const enriched = levels.map(lv => {
      const price = prices[lv.symbol];
      const dist = price ? Math.abs(price - lv.level) : null;
      const approaching = dist !== null && dist <= lv.alertDistance;
      return {
        ...lv.toObject(),
        currentPrice: price || null,
        distanceFromLevel: dist ? parseFloat(dist.toFixed(4)) : null,
        approaching,
        inCooldown: lv.inCooldown
      };
    });

    res.json({ success: true, data: enriched, count: enriched.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/levels — add a new level
router.post('/', async (req, res) => {
  try {
    const { symbol, type, level, alertDistance, label } = req.body;

    if (!symbol || !type || level === undefined) {
      return res.status(400).json({ success: false, error: 'symbol, type, and level are required' });
    }
    if (!['support', 'resistance'].includes(type)) {
      return res.status(400).json({ success: false, error: 'type must be support or resistance' });
    }
    if (isNaN(parseFloat(level))) {
      return res.status(400).json({ success: false, error: 'level must be a number' });
    }

    const newLevel = await Level.create({
      symbol: symbol.toUpperCase(),
      type,
      level: parseFloat(level),
      alertDistance: parseFloat(alertDistance) || 50,
      label: label || '',
      source: 'manual'
    });

    // Auto-subscribe to Binance stream for this symbol
    binanceService.subscribe(symbol.toUpperCase());

    res.status(201).json({ success: true, data: newLevel });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/levels/:id — update a level
router.put('/:id', async (req, res) => {
  try {
    const { level, alertDistance, label, active } = req.body;
    const updates = {};
    if (level !== undefined) updates.level = parseFloat(level);
    if (alertDistance !== undefined) updates.alertDistance = parseFloat(alertDistance);
    if (label !== undefined) updates.label = label;
    if (active !== undefined) updates.active = active;
    updates.triggered = false; // reset on edit
    updates.cooldownUntil = null;

    const updated = await Level.findByIdAndUpdate(req.params.id, updates, { new: true });
    if (!updated) return res.status(404).json({ success: false, error: 'Level not found' });

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/levels/:id — soft delete (sets active: false)
router.delete('/:id', async (req, res) => {
  try {
    const deleted = await Level.findByIdAndUpdate(
      req.params.id,
      { active: false },
      { new: true }
    );
    if (!deleted) return res.status(404).json({ success: false, error: 'Level not found' });
    res.json({ success: true, message: 'Level removed' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/levels/:id/reset — reset triggered/cooldown state
router.post('/:id/reset', async (req, res) => {
  try {
    const lv = await Level.findById(req.params.id);
    if (!lv) return res.status(404).json({ success: false, error: 'Level not found' });
    await lv.resetAlert();
    res.json({ success: true, message: 'Alert reset', data: lv });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
