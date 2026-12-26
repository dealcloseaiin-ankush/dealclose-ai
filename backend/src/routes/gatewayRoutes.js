const express = require('express');
const router = express.Router();
const {
  generatePairingCode,
  registerDevice,
  deviceHeartbeat,
  acknowledgeCallStatus,
  getUserDevices,
  dispatchRemoteCall,
  toggleDeviceActive,
  disconnectGatewayDevice,
  getCallingRoles,
  saveCallingRole,
  deleteCallingRole,
  getCallingContacts,
  importCallingContacts,
  aiFilterPhoneContacts,
  updateCallingContact,
  recordContactPurchase,
  getCallingAnalytics,
  getDailyCallingReport,
  triggerSchedulerEvaluation,
  submitCallResult,
  parseDiaryNotes,
  updateShopCallingProfile,
  getLatestAppVersion,
  downloadLatestApk,
  handleWhatsAppAppAutoReply
} = require('../controllers/gatewayController');
const { protect } = require('../middleware/authMiddleware');

// 📱 Android SIM Gateway Device Pairing & Heartbeat
router.get('/app-version', getLatestAppVersion); // Public latest APK version metadata
router.get('/download-apk', downloadLatestApk); // Direct APK stream/redirect for reliable WebView/Browser downloads
router.post('/wa-app-autoreply', handleWhatsAppAppAutoReply); // Android WhatsApp Business App notification auto-reply
router.post('/generate-code', protect, generatePairingCode);
router.post('/register', registerDevice); // Called by phone APK with pairing code
router.post('/heartbeat', deviceHeartbeat); // Called by phone APK to ping & fetch pending dial commands
router.post('/call-ack', acknowledgeCallStatus); // Called by phone APK when call starts/ends
router.get('/devices', protect, getUserDevices);
router.post('/remote-dial', protect, dispatchRemoteCall);
router.post('/devices/:deviceId/toggle', protect, toggleDeviceActive); // Pause/Resume remote calling
router.delete('/devices/:deviceId', protect, disconnectGatewayDevice); // Disconnect / Revoke permissions

// 🎭 Role-based Calling Brain Routes
router.get('/roles', protect, getCallingRoles);
router.post('/roles', protect, saveCallingRole);
router.delete('/roles/:roleId', protect, deleteCallingRole);

// 👥 Contacts, Notes & Purchase Billing
router.get('/contacts', protect, getCallingContacts);
router.post('/contacts/import', protect, importCallingContacts);
router.post('/ai-filter-contacts', protect, aiFilterPhoneContacts);
router.put('/contacts/:contactId', protect, updateCallingContact); // Update Nature Note, Tatkal Note, Balance
router.post('/contacts/:contactId/purchase', protect, recordContactPurchase); // Record Material Billing after call
router.get('/analytics', protect, getCallingAnalytics); // ROI & Business Growth Stats
router.get('/daily-report', protect, getDailyCallingReport); // Today's Role-wise Report & Transcripts
router.post('/evaluate-queue', protect, triggerSchedulerEvaluation);
router.post('/submit-result', protect, submitCallResult);

// 📝 Smart AI Diary / WhatsApp Note Parser & Shop Profile
router.post('/parse-diary', protect, parseDiaryNotes);
router.post('/shop-profile', protect, updateShopCallingProfile);

module.exports = router;
