const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { protect } = require('../middleware/authMiddleware');

router.get('/stats', protect, adminController.getSystemStats);
router.get('/growth-radar', protect, adminController.getGrowthRadar);
router.post('/nudge-merchant', protect, adminController.nudgeMerchant);
router.post('/weekly-digest', protect, adminController.sendWeeklyRoiDigest);

module.exports = router;