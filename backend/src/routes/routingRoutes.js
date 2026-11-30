const express = require('express');
const router = express.Router();
const routingController = require('../controllers/routingController');
const { protect } = require('../middleware/authMiddleware');

router.get('/config', protect, routingController.getRoutingConfig);
router.put('/config', protect, routingController.updateRoutingConfig);

router.post('/agents', protect, routingController.addAgent);
router.patch('/agents/:agentId', protect, routingController.updateAgent);
router.delete('/agents/:agentId', protect, routingController.deleteAgent);

module.exports = router;
