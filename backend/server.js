require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

// Middleware
app.use(express.json()); // Body Parsing
app.use(cors()); // Allow frontend to call the API

// Connect to MongoDB
// Just connect with no options
mongoose.connect(process.env.MONGO_URI)
.then(() => console.log('MongoDB Connected successfully to Axia Finance Database ✦'))
.catch(err => console.error('MongoDB connection error:', err));

// Define Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/transactions', require('./routes/transactions'));

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => console.log(`Backend Server started cleanly on port ${PORT}`));
