require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

const path = require('path');
const { processNextJob } = require('./engine/agentWorker');

// Middleware
app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, '../')));

// Global Logger
app.use((req, res, next) => {
  console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
  next();
});

// Root route to serve dashboard
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../index.html'));
});

// Connect to MongoDB
if (process.env.MONGO_URI) {
  mongoose.set('bufferCommands', false);
  mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000
  })
  .then(() => console.log('MongoDB Connected successfully to Axia Finance Database ✦'))
  .catch(err => console.error('MongoDB connection error:', err.message));
} else {
  console.warn('MONGO_URI is not configured; database-backed features will be unavailable');
}

// Define Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api/investments', require('./routes/investments'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/fincollab', require('./routes/fincollab'));
app.use('/api/market', require('./routes/market'));

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => console.log(`Backend Server started cleanly on port ${PORT}`));

let pollingWorker = null;
if (process.env.AGENT_WORKER_ENABLED !== 'false') {
  const intervalMs = Math.max(parseInt(process.env.AGENT_POLL_INTERVAL_MS, 10) || 5000, 1000);
  pollingWorker = setInterval(async () => {
    try {
      await processNextJob();
    } catch (error) {
      console.warn(`[AgentWorker] Job processing failed: ${error.message}`);
    }
  }, intervalMs);
  pollingWorker.unref();
}
