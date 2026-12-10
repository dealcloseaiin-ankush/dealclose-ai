const express = require('express');
const router = express.Router();
const walletController = require('../controllers/walletController');
const { protect } = require('../middleware/authMiddleware');

// Protected Razorpay Wallet & Subscription Routes
router.get('/', protect, walletController.getWalletSummary);
router.post('/create-order', protect, walletController.createRazorpayOrder);
router.post('/verify', protect, walletController.verifyRazorpayPayment);
router.post('/verify-payment', protect, walletController.verifyRazorpayPayment);

module.exports = router;
