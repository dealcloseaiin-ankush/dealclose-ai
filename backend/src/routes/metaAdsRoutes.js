const express = require('express');
const router = express.Router();
const metaAdsController = require('../controllers/metaAdsController');
const { protect } = require('../middleware/authMiddleware');

router.get('/accounts', protect, metaAdsController.getAdAccounts);
router.get('/posts', protect, metaAdsController.getAvailablePostsForAds);
router.get('/analytics', protect, metaAdsController.getAnalyticsAndRoi);
router.post('/ai-prepare', protect, metaAdsController.aiPrepareAd);
router.post('/launch', protect, metaAdsController.launchAdCampaign);
router.post('/sync-leads', protect, metaAdsController.syncMetaLeads);
router.post('/create-audience', protect, metaAdsController.createAudience);
router.post('/lookalike', protect, metaAdsController.createLookalike);

module.exports = router;