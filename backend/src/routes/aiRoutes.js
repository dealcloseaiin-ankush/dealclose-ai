const express = require('express');
const router = express.Router();
const aiController = require('../controllers/aiController');
const { protect } = require('../middleware/authMiddleware');

// Get pending questions for training
router.get('/training-data', protect, aiController.getTrainingData);

// Handle Landing Page AI Chat Widget
router.post('/webchat', aiController.handleWebChat);

// Submit answer to train AI
router.post('/train', protect, aiController.trainAI);

// Answer a specific pending question
router.put('/training-data/:id/answer', protect, aiController.answerTrainingQuestion);

// Handle Dashboard Setup Assistant Chat
router.post('/dashboard-assistant', protect, aiController.handleDashboardAssistant);

// Turn the AI content-plan output into actual scheduled posts via the queue
router.post('/generate-content-plan-schedule', protect, aiController.generateContentPlanSchedule);

// Generate ReactFlow logic using AI Assistant
router.post('/generate-flow', protect, aiController.generateFlow);

// Generate Meta WhatsApp Template draft using AI Assistant
router.post('/generate-template', protect, aiController.generateWhatsappTemplate);

// 1-Click Toggle for AI Channels (Comments, DM, WhatsApp, Master)
router.post('/toggle-channel', protect, aiController.toggleAiChannel);

module.exports = router;