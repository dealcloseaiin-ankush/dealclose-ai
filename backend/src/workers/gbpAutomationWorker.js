const cron = require('node-cron');
const User = require('../models/userModel');
const Post = require('../models/postModel');
const googleBusinessService = require('../services/googleBusinessService');
const googlePlacesService = require('../services/googlePlacesService');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Runs complete GBP Auto-Pilot cycle for one business scope (main or workspace):
 * 1) Sync live Google star rating & review count
 * 2) Pull live Google Search / Autocomplete ranking keywords & run 22-point audit
 * 3) Auto-reply to unreplied Google reviews (when autoReplyEnabled is true)
 * 4) Publish 1 policy-safe weekly GBP Post (when autoPostEnabled is true & >= 7 days old)
 */
async function runWorkspaceGbpAutoPilot(userId, workspaceId = 'main', { force = false } = {}) {
  const { user, ws, cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
  if (!user) return { ok: false, reason: 'user_not_found' };

  const isMain = !workspaceId || workspaceId === 'main' || workspaceId === 'ws_main';
  const gbp = cfg || (isMain ? user.gbpConfig : ws?.gbpConfig) || {};
  const ctx = googleBusinessService.buildBusinessContext(user, workspaceId);

  const summary = {
    workspaceId: isMain ? 'main' : String(workspaceId),
    ratingSynced: false,
    auditScore: null,
    keywordsFound: 0,
    repliesPosted: 0,
    postPublished: false,
    warnings: []
  };

  // 1. Auto-Sync Google Star Rating & Review Count
  try {
    const ratingResult = await googlePlacesService.syncUserGoogleRating(userId, isMain ? 'main' : String(workspaceId));
    if (ratingResult) {
      summary.ratingSynced = true;
      summary.rating = ratingResult.rating;
      summary.reviewCount = ratingResult.userRatingCount;
    }
  } catch (err) {
    summary.warnings.push(`Rating sync: ${err.message}`);
  }

  // 2. Auto-Fetch Ranking Keywords & 22-Point Audit (max once per 24h unless forced)
  const lastAuditAt = gbp?.lastAutoAuditAt ? new Date(gbp.lastAutoAuditAt).getTime() : 0;
  if (force || Date.now() - lastAuditAt >= ONE_DAY_MS) {
    try {
      let liveLocation = null;
      let localPostsCount = 0;
      let reviewsSummary = null;

      if (accessToken && gbp?.locationName) {
        try { liveLocation = await googleBusinessService.getLiveLocation(accessToken, gbp.locationName); } catch (_) {}
        if (gbp?.accountName) {
          try {
            const posts = await googleBusinessService.listLocalPosts(accessToken, gbp.accountName, gbp.locationName);
            localPostsCount = Array.isArray(posts) ? posts.length : 0;
          } catch (_) {}
          try {
            reviewsSummary = await googleBusinessService.listReviews(accessToken, gbp.accountName, gbp.locationName);
          } catch (_) {}
        }
      }

      const keywordInsights = await googleBusinessService.fetchLiveSearchKeywords({
        accessToken,
        locationName: gbp?.locationName || '',
        businessName: ctx.businessName,
        category: ctx.category,
        city: ctx.address,
        products: ctx.products
      }).catch(() => ({ realGbpSearchKeywords: [], googleTrendingKeywords: [] }));

      const socialPostsCount = await Post.countDocuments({ userId }).catch(() => 0);
      const audit = await googleBusinessService.auditProfileAndGenerateFill({
        userId,
        ctx,
        liveLocation,
        localPostsCount,
        socialPostsCount,
        reviewsSummary,
        keywordInsights
      });

      summary.auditScore = audit.score;
      summary.keywordsFound = (audit.aiSuggestions?.seoKeywords || []).length;

      const setPatch = isMain
        ? {
            'gbpConfig.lastAutoAuditAt': new Date(),
            'gbpConfig.lastSyncedAt': new Date(),
            'digitalCardConfig.lastGbpAuditScore': audit.score,
            ...((audit.aiSuggestions?.seoKeywords?.length && !(ctx.seoKeywords || []).length)
              ? { 'digitalCardConfig.seoKeywords': audit.aiSuggestions.seoKeywords }
              : {})
          }
        : {
            'workspaces.$.gbpConfig.lastAutoAuditAt': new Date(),
            'workspaces.$.gbpConfig.lastSyncedAt': new Date(),
            'workspaces.$.digitalCardConfig.lastGbpAuditScore': audit.score,
            ...((audit.aiSuggestions?.seoKeywords?.length && !(ctx.seoKeywords || []).length)
              ? { 'workspaces.$.digitalCardConfig.seoKeywords': audit.aiSuggestions.seoKeywords }
              : {})
          };

      const filter = isMain ? { _id: userId } : { _id: userId, 'workspaces._id': workspaceId };
      await User.updateOne(filter, { $set: setPatch });

      // 3. Auto-Reply to Unreplied Reviews (if opted in & live GBP available)
      if (gbp?.autoReplyEnabled && accessToken && gbp?.accountName && gbp?.locationName && Array.isArray(reviewsSummary?.reviews)) {
        const pending = reviewsSummary.reviews.filter((r) => !r.reviewReply?.comment).slice(0, 3);
        for (const rev of pending) {
          try {
            const rid = rev.reviewId || rev.name?.split('/').pop();
            if (!rid) continue;
            const replyText = await googleBusinessService.generateAiReviewReply({
              userId,
              ctx,
              reviewerName: rev.reviewer?.displayName || 'Customer',
              starRating: rev.starRating || 'FIVE',
              comment: rev.comment || '',
              language: 'Hinglish'
            });
            await googleBusinessService.replyToReview(accessToken, gbp.accountName, gbp.locationName, rid, replyText);
            summary.repliesPosted += 1;
          } catch (repErr) {
            summary.warnings.push(`Auto-reply: ${repErr.message}`);
            break;
          }
        }
      }
    } catch (auditErr) {
      summary.warnings.push(`Audit/Keywords: ${auditErr.message}`);
    }
  }

  // 4. Policy-Safe Weekly Auto-Post (if opted in & >= 7 days since last auto-post)
  const lastPostAt = gbp?.lastAutoPostAt ? new Date(gbp.lastAutoPostAt).getTime() : 0;
  if (gbp?.autoPostEnabled && accessToken && gbp?.accountName && gbp?.locationName && (Date.now() - lastPostAt >= SEVEN_DAYS_MS)) {
    try {
      const draftText = await googleBusinessService.generateAiGbpPost({
        userId,
        ctx,
        topic: `Weekly spotlight on ${ctx.category || 'our latest stock'} in ${ctx.address || 'our showroom'}`,
        language: 'Hinglish'
      });
      const safety = googleBusinessService.sanitizeAndValidateGbpPost(draftText);
      if (safety.allowed) {
        await googleBusinessService.createLocalPost(accessToken, gbp.accountName, gbp.locationName, {
          summary: safety.cleanedSummary,
          topicType: 'STANDARD',
          ctaType: 'LEARN_MORE',
          ctaUrl: ctx.website || ''
        });
        summary.postPublished = true;
        const postFilter = isMain ? { _id: userId } : { _id: userId, 'workspaces._id': workspaceId };
        const postPatch = isMain ? { 'gbpConfig.lastAutoPostAt': new Date() } : { 'workspaces.$.gbpConfig.lastAutoPostAt': new Date() };
        await User.updateOne(postFilter, { $set: postPatch });
      } else {
        summary.warnings.push(`Auto-post blocked by Anti-Ban Guard: ${safety.reasons.join(', ')}`);
      }
    } catch (postErr) {
      summary.warnings.push(`Auto-post: ${postErr.message}`);
    }
  }

  return { ok: true, summary };
}

function scheduleGbpAutomationJob() {
  // Run every 6 hours so Google star ratings, keywords, and opted-in GBP automation stay fresh
  cron.schedule('0 */6 * * *', async () => {
    try {
      const users = await User.find({
        $or: [
          { 'gbpConfig.locationName': { $exists: true, $ne: '' } },
          { 'digitalCardConfig.googlePlaceId': { $exists: true, $ne: '' } },
          { 'workspaces.gbpConfig.locationName': { $exists: true, $ne: '' } },
          { 'workspaces.googlePlaceId': { $exists: true, $ne: '' } }
        ]
      }).select('_id gbpConfig digitalCardConfig workspaces._id workspaces.gbpConfig workspaces.googlePlaceId').lean();

      for (const u of users) {
        if ((u.gbpConfig?.locationName || u.digitalCardConfig?.googlePlaceId) && u.gbpConfig?.autoSyncEnabled !== false) {
          await runWorkspaceGbpAutoPilot(u._id, 'main').catch(() => {});
        }
        for (const ws of (u.workspaces || [])) {
          if ((ws.gbpConfig?.locationName || ws.googlePlaceId) && ws.gbpConfig?.autoSyncEnabled !== false) {
            await runWorkspaceGbpAutoPilot(u._id, String(ws._id)).catch(() => {});
          }
        }
      }
    } catch (err) {
      console.error('❌ [GBP Auto-Pilot Cron Error]:', err.message);
    }
  });
  console.log('✅ Scheduled 6-hourly Google Business Profile Auto-Pilot job.');
}

module.exports = {
  runWorkspaceGbpAutoPilot,
  scheduleGbpAutomationJob
};
