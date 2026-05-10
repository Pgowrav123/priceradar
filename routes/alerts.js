// routes/alerts.js
const express = require('express');
const router = express.Router();
const AlertLog = require('../models/AlertLog');

// GET /api/alerts — get alert history
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.symbol) filter.symbol = req.query.symbol.toUpperCase();
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const alerts = await AlertLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('levelId', 'label type level');
    res.json({ success: true, data: alerts, count: alerts.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/alerts/:id/acknowledge
router.post('/:id/acknowledge', async (req, res) => {
  try {
    const alert = await AlertLog.findByIdAndUpdate(
      req.params.id,
      { acknowledged: true, acknowledgedAt: new Date() },
      { new: true }
    );
    if (!alert) return res.status(404).json({ success: false, error: 'Alert not found' });
    res.json({ success: true, data: alert });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/alerts — clear all alerts
router.delete('/', async (req, res) => {
  try {
    await AlertLog.deleteMany({});
    res.json({ success: true, message: 'Alert log cleared' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
