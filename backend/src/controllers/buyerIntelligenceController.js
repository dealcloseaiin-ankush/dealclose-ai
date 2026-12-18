const buyerIntelligenceService = require('../services/buyerIntelligenceService');
const winningPostAdvisorService = require('../services/winningPostAdvisorService');

// @desc    System 2: Buyer 360 Intent Radar & Auto-Segmentation
// @route   GET /api/intelligence/buyer-radar
exports.getBuyerRadar = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const workspaceId = req.query?.workspaceId || 'main';
    const data = await buyerIntelligenceService.computeBuyerIntelligenceRadar(userId, workspaceId);
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error('Buyer Radar Error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to load buyer intelligence' });
  }
};

// @desc    System 2: 1-Tap Behavior-Triggered WhatsApp Offer + Dynamic Coupon
// @route   POST /api/intelligence/trigger-action
exports.triggerBuyerAction = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { leadId, phone, buyerName, discountType, discountValue, customMessage, workspaceId = 'main' } = req.body || {};
    if (!phone && !leadId) {
      return res.status(400).json({ success: false, message: 'Buyer phone ya leadId zaroori hai.' });
    }

    const result = await buyerIntelligenceService.triggerBuyerWinbackAction({
      userId,
      leadId,
      phone,
      buyerName,
      discountType,
      discountValue,
      customMessage,
      workspaceId
    });

    res.status(200).json({
      ...result,
      message: result.sentViaApi
        ? `Coupon ${result.coupon.code} & WhatsApp offer bhej diya gaya!`
        : `Coupon ${result.coupon.code} ready hai — WhatsApp par send karein.`
    });
  } catch (error) {
    console.error('Trigger Buyer Action Error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to trigger offer' });
  }
};

// @desc    Closed-Loop Winning Post Advisor & Next-Week AI Content / Meta Ads Suggestions
// @route   GET /api/intelligence/winning-posts
exports.getWinningPostAdvisor = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const workspaceId = req.query?.workspaceId || 'main';
    const includeAi = req.query?.ai !== '0';
    const data = await winningPostAdvisorService.analyzeWinningPostsAndAdvise(userId, workspaceId, { includeAi });
    res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error('Winning Post Advisor Error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to analyze winning posts' });
  }
};
