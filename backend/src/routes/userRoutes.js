const express = require('express');
const router = express.Router();
const { getProfile, updateProfile, getStaff, addStaff, deleteStaff, getPublicDigitalCard, getPublicDigitalCardVCard, submitPublicCardLead, getPublicBlogPost } = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware'); 

// @route   GET /api/users/public-card/:userId (Public Visiting Card & NFC Profile)
router.get('/public-card/:userId', getPublicDigitalCard);
router.get('/public-card/:userId/vcard', getPublicDigitalCardVCard);
router.post('/public-card/:userId/lead', submitPublicCardLead);
router.get('/public-blog/:slug', getPublicBlogPost);
router.get('/public-blog/:userId/:slug', getPublicBlogPost);

// @route   GET /api/users/profile
router.get('/profile', protect, getProfile);

// @route   PUT /api/users/profile
router.put('/profile', protect, updateProfile);

// Staff Management Routes
router.get('/staff', protect, getStaff);
router.post('/staff', protect, addStaff);
router.delete('/staff/:staffId', protect, deleteStaff);

module.exports = router;