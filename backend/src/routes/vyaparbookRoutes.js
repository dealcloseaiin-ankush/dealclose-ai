const express = require('express');
const router = express.Router();
const vyaparbookController = require('../controllers/vyaparbookController');
const { protect } = require('../middleware/authMiddleware');

router.get('/config', protect, vyaparbookController.getConfig);
router.post('/sync-campaign', protect, vyaparbookController.syncCampaignContacts);
router.get('/call-eligibility', protect, vyaparbookController.checkCallEligibility);
router.post('/call-log', protect, vyaparbookController.logCall);
router.post('/dispatch-call', vyaparbookController.dispatchCallFromVyaparBook);
router.post('/auto-sync-record', vyaparbookController.receiveAutoSyncRecord);
router.get('/ai-call-report', vyaparbookController.getAiCallReportForVyaparBook);

module.exports = router;
