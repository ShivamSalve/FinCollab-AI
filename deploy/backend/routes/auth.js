const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'axia_finance_secret_key_2026';

router.post('/demo', async (req, res) => {
  if (process.env.VERCEL !== '1' && process.env.DEMO_MODE !== 'true') {
    return res.status(404).json({ msg: 'Demo sessions are not enabled' });
  }

  const email = (process.env.DEMO_ACCOUNT_EMAIL || 'demo@fincollab.local').trim().toLowerCase();
  const demoUserId = '000000000000000000000001';

  const returnOfflineDemo = () => {
    const token = jwt.sign({ id: demoUserId, demo: true }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: demoUserId,
        name: 'FinCollab Demo',
        email,
        income: 0,
        hasSetIncome: false
      }
    });
  };

  if (process.env.MONGO_URI && mongoose.connection.readyState !== 1) {
    return returnOfflineDemo();
  }

  try {
    let user = await User.findOne({ isDemo: true });
    if (!user) {
      user = await User.findOne({ email });
      if (user) {
        user.isDemo = true;
        await user.save();
      }
    }

    if (!user) {
      try {
        user = await new User({
          name: 'FinCollab Demo',
          email,
          password: crypto.randomBytes(32).toString('hex'),
          isDemo: true
        }).save();
      } catch (error) {
        if (error.code !== 11000) throw error;
        user = await User.findOne({ isDemo: true });
        if (!user) throw error;
      }
    }

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        income: user.income,
        hasSetIncome: user.hasSetIncome
      }
    });
  } catch (error) {
    console.error('Demo session creation failed:', error.message);
    return returnOfflineDemo();
  }
});

// @route   POST /api/auth/register
// @desc    Register a new user
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ msg: 'Please enter all fields' });

    // Check if user already exists
    let user = await User.findOne({ email: email.toLowerCase() });
    if (user) return res.status(400).json({ msg: 'User already exists' });

    user = new User({ name, email, password });
    const savedUser = await user.save();

    const token = jwt.sign({ id: savedUser._id }, JWT_SECRET, { expiresIn: '7d' });

    res.status(200).json({
      token,
      user: { 
        id: savedUser._id, 
        name: savedUser.name, 
        email: savedUser.email, 
        income: savedUser.income, 
        hasSetIncome: savedUser.hasSetIncome 
      }
    });
  } catch (err) {
    console.error('SERVER ERROR DURING REGISTRATION:', err.message);
    res.status(500).json({ msg: 'Server error. Please try again.' });
  }
});

// @route   POST /api/auth/login
// @desc    Login user
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ msg: 'Enter email and password' });

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) return res.status(400).json({ msg: 'Invalid credentials' });

    const isMatch = await user.comparePassword(password);
    if (!isMatch) return res.status(400).json({ msg: 'Invalid credentials' });

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '7d' });

    res.status(200).json({
      token,
      user: { 
        id: user._id, 
        name: user.name, 
        email: user.email, 
        income: user.income, 
        hasSetIncome: user.hasSetIncome 
      }
    });
  } catch (err) {
    console.error('SERVER ERROR DURING LOGIN:', err.message);
    res.status(500).json({ msg: 'Server error. Please try again.' });
  }
});

// @route   PUT /api/auth/profile
// @desc    Update user profile
router.put('/profile', async (req, res) => {
  try {
    const { userId, name, email } = req.body;
    console.log('Profile update request - userId:', userId, 'name:', name, 'email:', email);

    if (!userId) return res.status(400).json({ msg: 'userId is required' });
    if (process.env.MONGO_URI && mongoose.connection.readyState !== 1) {
      return res.json({
        id: userId,
        name: typeof name === 'string' ? name : 'FinCollab Demo',
        email: typeof email === 'string' ? email.toLowerCase().trim() : 'demo@fincollab.local',
        income: 0,
        hasSetIncome: false
      });
    }

    // Use findByIdAndUpdate to bypass the bcrypt pre-save hook
    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: { name: name, email: email.toLowerCase().trim() } },
      { returnDocument: 'after', runValidators: true }
    ).select('-password');

    if (!updatedUser) return res.status(404).json({ msg: 'User not found' });

    console.log('Profile updated successfully for:', updatedUser.name);
    
    res.json({
      id: updatedUser._id,
      name: updatedUser.name,
      email: updatedUser.email,
      income: updatedUser.income,
      hasSetIncome: updatedUser.hasSetIncome
    });
  } catch (err) {
    console.error('Profile update error:', err.message);
    res.status(500).json({ msg: err.message });
  }
});

// @route   PUT /api/auth/income
// @desc    Update user income
router.put('/income', async (req, res) => {
  try {
    const { userId, income } = req.body;
    console.log(`[INCOME UPDATE] Received: userId=${userId}, income=${income}`);
    
    if (!userId) {
      console.error('[INCOME UPDATE] Error: userId is missing');
      return res.status(400).json({ msg: 'userId is required' });
    }
    if (!Number.isFinite(Number(income)) || Number(income) < 0) {
      return res.status(400).json({ msg: 'Income must be a non-negative number' });
    }
    if (process.env.MONGO_URI && mongoose.connection.readyState !== 1) {
      return res.json({
        id: userId,
        name: 'FinCollab Demo',
        email: process.env.DEMO_ACCOUNT_EMAIL || 'demo@fincollab.local',
        income: Number(income),
        hasSetIncome: true
      });
    }

    const user = await User.findByIdAndUpdate(
      userId, 
      { income, hasSetIncome: true }, 
      { returnDocument: 'after' }
    ).select('-password');
    
    if (!user) {
      console.error(`[INCOME UPDATE] Error: User with ID ${userId} not found`);
      return res.status(404).json({ msg: 'User not found' });
    }
    
    console.log(`[INCOME UPDATE] Success for user: ${user.name}`);
    res.json(user);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

module.exports = router;

