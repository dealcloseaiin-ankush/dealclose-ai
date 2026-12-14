const express = require('express');
const router = express.Router();
const multer = require('multer');
const { getProfile, updateProfile, getStaff, addStaff, deleteStaff, getPublicDigitalCard, getPublicDigitalCardVCard, submitPublicCardLead, uploadPublicCardImage, getPublicBlogPost } = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

const publicCardUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

// @route   GET /api/users/public-card/:userId (Public Visiting Card & NFC Profile)
router.get('/public-card/:userId', getPublicDigitalCard);
router.get('/public-card/:userId/vcard', getPublicDigitalCardVCard);
router.post('/public-card/:userId/upload', publicCardUpload.single('image'), uploadPublicCardImage);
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