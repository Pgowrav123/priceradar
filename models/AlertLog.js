// models/AlertLog.js
const mongoose = require('mongoose');

const alertLogSchema = new mongoose.Schema({
  symbol: { type: String, required: true, uppercase: true },
  type: { type: String, enum: ['support', 'resistance'], required: true },
  levelId: { type: mongoose.Schema.Types.ObjectId, ref: 'Level' },
  levelPrice: { type: Number, required: true },
  triggerPrice: { type: Number, required: true },
  distance: { type: Number },        // pts away from level at trigger
  notified: {
    telegram: { type: Boolean, default: false },
    websocket: { type: Boolean, default: false }
  },
  acknowledged: { type: Boolean, default: false },
  acknowledgedAt: { type: Date, default: null }
}, {
  timestamps: true
});

module.exports = mongoose.model('AlertLog', alertLogSchema);
