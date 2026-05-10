// models/Level.js
const mongoose = require('mongoose');

const levelSchema = new mongoose.Schema({
  symbol: {
    type: String,
    required: true,
    uppercase: true,
    trim: true,
    index: true
  },
  type: {
    type: String,
    enum: ['support', 'resistance'],
    required: true
  },
  level: {
    type: Number,
    required: true
  },
  alertDistance: {
    type: Number,
    required: true,
    default: 50
  },
  label: {
    type: String,
    default: ''
  },
  // Source of this level: 'manual' | 'tradingview'
  source: {
    type: String,
    enum: ['manual', 'tradingview'],
    default: 'manual'
  },
  active: {
    type: Boolean,
    default: true
  },
  triggered: {
    type: Boolean,
    default: false
  },
  triggeredAt: {
    type: Date,
    default: null
  },
  cooldownUntil: {
    type: Date,
    default: null
  },
  triggerCount: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

// Virtual: is currently in cooldown?
levelSchema.virtual('inCooldown').get(function () {
  return this.cooldownUntil && this.cooldownUntil > new Date();
});

// Instance method: reset alert state
levelSchema.methods.resetAlert = function () {
  this.triggered = false;
  this.cooldownUntil = null;
  return this.save();
};

// Instance method: mark as triggered
levelSchema.methods.markTriggered = function (cooldownMs = 60000) {
  this.triggered = true;
  this.triggeredAt = new Date();
  this.cooldownUntil = new Date(Date.now() + cooldownMs);
  this.triggerCount += 1;
  return this.save();
};

module.exports = mongoose.model('Level', levelSchema);
