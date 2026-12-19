const express = require('express');
const router = express.Router();
const multer = require('multer');
const { protect } = require('../middleware/authMiddleware');
const googleBusinessController = require('../controllers/googleBusinessController');

const gbpPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

router.get('/status', protect, googleBusinessController.getGbpStatus);
router.get('/auth-url', protect, googleBusinessController.getGbpAuthUrl);
router.post('/connect', protect, googleBusinessController.connectGbpAccount);
router.get('/locations', protect, googleBusinessController.listGbpLocations);
router.post('/select-location', protect, googleBusinessController.selectGbpLocation);
router.post('/disconnect', protect, googleBusinessController.disconnectGbpAccount);

router.post('/audit', protect, googleBusinessController.auditGbpProfile);
router.post('/apply-profile-fix', protect, googleBusinessController.applyGbpProfileFix);
router.get('/overview-hud', protect, googleBusinessController.getGbpOverviewHud);
router.get('/phase2-insights', protect, googleBusinessController.getGbpPhase2Insights);
router.post('/citations', protect, googleBusinessController.saveGbpCitations);
router.post(
  '/upload-photo',
  protect,
  gbpPhotoUpload.fields([{ name: 'image', maxCount: 1 }, { name: 'images', maxCount: 10 }]),
  googleBusinessController.uploadGbpPhoto
);
router.delete('/photo', protect, googleBusinessController.deleteGbpPhoto);
router.post('/auto-pilot', protect, googleBusinessController.updateGbpAutoPilot);
router.post('/auto-pilot/run-now', protect, googleBusinessController.runGbpAutoPilotNow);

router.get('/reviews', protect, googleBusinessController.getGbpReviews);
router.post('/reviews/ai-reply', protect, googleBusinessController.generateAiReviewReply);
router.post('/reviews/reply', protect, googleBusinessController.postGbpReviewReply);

router.get('/posts', protect, googleBusinessController.getGbpPosts);
router.post('/posts/ai-draft', protect, googleBusinessController.generateAiGbpPostDraft);
router.post('/posts/publish', protect, googleBusinessController.publishGbpPost);

module.exports = router;
