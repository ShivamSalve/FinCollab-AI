const mongoose = require('mongoose');

const agentStepSchema = new mongoose.Schema({
  agent: { type: String, required: true },
  attempt: { type: Number, required: true },
  startedAt: Date,
  completedAt: Date,
  input: mongoose.Schema.Types.Mixed,
  output: mongoose.Schema.Types.Mixed,
  status: { type: String, enum: ['completed', 'failed'], required: true },
  error: String
}, { _id: false });

const agentRunSchema = new mongoose.Schema({
  runId: { type: String, required: true, unique: true, index: true },
  ticker: { type: String, required: true },
  asOf: { type: String, required: true },
  scenarioName: { type: String, default: 'full_system' },
  ablations: mongoose.Schema.Types.Mixed,
  finalDecision: mongoose.Schema.Types.Mixed,
  steps: [agentStepSchema],
  status: { type: String, enum: ['completed', 'failed'], required: true }
}, { timestamps: true });

module.exports = mongoose.models.AgentRun || mongoose.model('AgentRun', agentRunSchema);
