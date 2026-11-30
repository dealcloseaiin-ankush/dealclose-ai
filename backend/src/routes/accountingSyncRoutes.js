const express = require('express');
const router = express.Router();
const accountingSyncController = require('../controllers/accountingSyncController');
const { protect } = require('../middleware/authMiddleware');

// Authenticated route for manual or one-click sync from Single Link URL
router.post('/sync-url', protect, accountingSyncController.syncFromUrl);

// Public webhook endpoint for accounting apps pushing contact updates
router.post('/webhook', accountingSyncController.handleAccountingWebhook);

module.exports = router;
