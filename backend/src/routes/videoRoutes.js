const express = require('express');
const router = express.Router();
const videoController = require('../controllers/videoController');
const { upload } = require('../middleware/uploadMiddleware');

// Image Generation Route
router.post('/generate-image', videoController.generateImage);
router.post('/distribute-script', videoController.distributeScript);

// Image to Video Animation Route
router.post('/animate-image', videoController.animateImage);

// Audio, Lip-Sync, Face-Swap & Library Routes
router.post('/generate-audio', videoController.generateAudio);
router.post('/generate-lipsync', videoController.generateLipSync);
router.post('/swap-face', videoController.swapFaceInVideo);
router.get('/library', videoController.getLibraryAssets);

// 🚀 Complete End-to-End AI Product Video Ad / 9:16 Reel Pipeline (Accepts productImage file or URL)
router.post('/generate-product-ad', upload.single('productImage'), videoController.createProductAdPipeline);

module.exports = router;