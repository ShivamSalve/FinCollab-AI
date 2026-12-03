const mongoose = require('mongoose');

const agentJobSchema = new mongoose.Schema({
  jobId: { type: String, required: true, unique: true, index: true },
  runId: { type: String, index: true },
  ticker: { type: String, required: true, uppercase: true, trim: true },
  asOf: { type: String, required: true },
  profile: { type: mongoose.Schema.Types.Mixed, default: {} },
  ablations: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: {
    type: String,
    enum: ['queued', 'running', 'completed', 'failed'],
    default: 'queued',
    index: true
  },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 3 },
  error: String,
  result: mongoose.Schema.Types.Mixed,
  startedAt: Date,
  completedAt: Date
}, { timestamps: true });

module.exports = mongoose.models.AgentJob || mongoose.model('AgentJob', agentJobSchema);
