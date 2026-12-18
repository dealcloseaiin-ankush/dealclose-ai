const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const buyerIntelligenceController = require('../controllers/buyerIntelligenceController');

router.use(protect);
router.get('/buyer-radar', buyerIntelligenceController.getBuyerRadar);
router.get('/winning-posts', buyerIntelligenceController.getWinningPostAdvisor);
router.post('/trigger-action', buyerIntelligenceController.triggerBuyerAction);

module.exports = router;
