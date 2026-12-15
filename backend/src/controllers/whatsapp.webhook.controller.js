const axios = require('axios'); // 🛠️ BUG FIX: axios was used in many places below (search_external_catalog, real-estate tools, publish_blog, etc.) but was never imported. This caused a silent ReferenceError crash on every one of those AI tool calls.
const whatsappService = require('../services/whatsappService');
const metaTemplateService = require('../services/metaTemplateService');
const aiService = require('../services/aiService');
const ocrService = require('../services/ocrService');
const Lead = require('../models/leadModel');
const User = require('../models/userModel');
const Message = require('../models/messageModel');
const callService = require('../services/callService');
const billing = require('../utils/billing');
const metaAdsService = require('../services/metaAdsService');
const { getMessageExpiry } = require('../utils/retentionPolicy'); // 🚀 NEW: Centralized policy
const Flow = require('../models/flowModel');
const googleSheetsController = require('./googleSheetsController');
const GeneratedPost = require('../models/GeneratedPostModel'); // 🚀 NEW: Auto-Marketer DB
const instagramService = require('../services/instagramService'); // 🚀 NEW: IG Publisher
const { automationQueue } = require('../workers/automationWorker'); // 🚀 FIX: Import Queue to prevent ReferenceError crash

// 🚀 IN-MEMORY DEDUPLICATION CACHE & PHONE MUTEX LOCKS
// Prevents duplicate webhook execution when Meta retries or fires parallel webhooks
const processedWebhookMsgIds = new Map();
const cleanupOldMsgIds = () => {
  const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
  for (const [id, time] of processedWebhookMsgIds.entries()) {
    if (time < tenMinutesAgo) processedWebhookMsgIds.delete(id);
  }
};

const activeWaPhoneLocks = new Map();
const cleanupOldPhoneLocks = () => {
  const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
  for (const [phone, time] of activeWaPhoneLocks.entries()) {
    if (time < fiveMinutesAgo) activeWaPhoneLocks.delete(phone);
  }
};

// 🚀 CENTRAL WORKSPACE & SOCIAL PROFILE RESOLVER (Isolates Main vs Sub-Workspaces)
const getWorkspaceDetails = (user, targetWorkspaceId) => {
  const isMain = !targetWorkspaceId || targetWorkspaceId === 'main' || targetWorkspaceId === 'default';
  if (!isMain && user.workspaces && user.workspaces.length > 0) {
    const ws = user.workspaces.find(w => 
      w._id?.toString() === String(targetWorkspaceId) || 
      w.name?.toLowerCase().includes(String(targetWorkspaceId).toLowerCase())
    );
    if (ws) {
      const isProp = ws.name && ws.name.toLowerCase().includes('property');
      return {
        id: ws._id.toString(),
        name: ws.name || (isProp ? 'newpropertyhub.in' : 'Business Division'),
        description: ws.description || ws.businessDescription || (isProp ? "India's smartest property listing platform for buyers, builders & brokers" : 'Products & Services'),
        aiName: ws.aiName || user.aiName || 'DealClose AI',
        website: ws.website || ws.externalApiUrl || (isProp ? 'https://newpropertyhub.in' : ''),
        instagram: ws.instagram || (isProp ? 'https://instagram.com/newpropertyhub.in' : ''),
        facebook: ws.facebook || (isProp ? 'https://facebook.com/newpropertyhub.in' : ''),
        youtube: ws.youtube || '',
        googleReview: ws.googleReview || ''
      };
    }
  }
  const mainLinks = user.digitalCardConfig || {};
  return {
    id: 'main',
    name: user.businessName || 'DealClose AI',
    description: user.businessDescription || 'Automations, CRM & AI Voice Calling',
    aiName: user.aiName || 'DealClose AI',
    website: (user.businessUrls && user.businessUrls[0]) || user.websiteUrl || 'https://dealcloseai.in',
    instagram: mainLinks.instagram || 'https://instagram.com/dealcloseai.in',
    facebook: mainLinks.facebook || 'https://facebook.com/dealcloseai.in',
    youtube: mainLinks.youtube || 'https://youtube.com/@dealclose',
    googleReview: mainLinks.googleReview || mainLinks.googleBusiness || ''
  };
};

const formatSocialLinksText = (wsDetails) => {
  if (!wsDetails) return '';
  let socialLinks = [];
  if (wsDetails.website) socialLinks.push(`🌐 Website: ${wsDetails.website}`);
  if (wsDetails.instagram) socialLinks.push(`📸 Instagram: ${wsDetails.instagram}`);
  if (wsDetails.facebook) socialLinks.push(`📘 Facebook: ${wsDetails.facebook}`);
  if (wsDetails.youtube) socialLinks.push(`▶️ YouTube: ${wsDetails.youtube}`);
  if (wsDetails.googleReview) socialLinks.push(`⭐ Rate Us: ${wsDetails.googleReview}`);
  if (socialLinks.length === 0) return '';
  return `\n\n*Connect with us:* \n${socialLinks.join('\n')}`;
};

const buildWaFlowScope = (user, workspaceIdToUse) => {
  const wsAliases = [];
  if (workspaceIdToUse && workspaceIdToUse !== 'main') {
    wsAliases.push(workspaceIdToUse);
    const matchedWs = (user?.workspaces || []).find(
      (w) => String(w._id) === String(workspaceIdToUse) || (w.name && w.name.toLowerCase() === String(workspaceIdToUse).toLowerCase())
    );
    if (matchedWs) {
      wsAliases.push(String(matchedWs._id));
      if (matchedWs.name) wsAliases.push(matchedWs.name);
    }
  }
  const uniqueWsAliases = Array.from(new Set(wsAliases.filter(Boolean)));
  const mainWsOr = [
    { workspaceId: 'main' },
    { workspaceId: { $in: [null, ''] } },
    { workspaceId: { $exists: false } },
    ...(user?.businessName ? [{ workspaceId: user.businessName }] : [])
  ];
  const wsScopeFilter = (workspaceIdToUse && workspaceIdToUse !== 'main')
    ? (uniqueWsAliases.length > 1 ? { workspaceId: { $in: uniqueWsAliases } } : { workspaceId: workspaceIdToUse })
    : { $or: mainWsOr };
  return { uniqueWsAliases, mainWsOr, wsScopeFilter };
};

const findMatchingTriggerNode = (flow, incomingTextLower = '', { allowWildcard = true, allowBusinessSelected = false } = {}) => {
  const nodes = flow?.flowData?.nodes || [];
  const edges = flow?.flowData?.edges || [];
  const triggerNodes = nodes.filter((n) => n.type === 'trigger' || n.type === 'triggerNode');
  const cleanMsg = String(incomingTextLower || '').toLowerCase();
  const cleanedIncoming = cleanMsg.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const incomingWords = cleanedIncoming.split(/\s+/).filter(Boolean);

  for (const trigger of triggerNodes) {
    const hasOutgoing = edges.some((e) => e.source === trigger.id && e.target);
    if (!hasOutgoing) continue;

    const tType = trigger.data?.triggerType || 'keyword';
    const kwStr = String(trigger.data?.keyword || trigger.data?.keywords || trigger.data?.trigger || flow?.flowData?.trigger || '').trim();

    if (allowBusinessSelected && tType === 'business_selected' && !kwStr) {
      return trigger;
    }

    if (['new_lead', 'abandoned_cart', 'business_selected'].includes(tType) && !kwStr) {
      continue;
    }

    if (!kwStr) continue;

    if (kwStr.includes('*') || ['any', 'all'].includes(kwStr.toLowerCase())) {
      if (allowWildcard) return trigger;
      continue;
    }

    const keywords = kwStr.split(/[,/|]+/).map((k) => k.trim().toLowerCase()).filter(Boolean);
    const isMatch = keywords.some((k) => {
      if (cleanMsg === k || cleanedIncoming === k) return true;
      if (k.includes(' ')) return cleanMsg.includes(k) || cleanedIncoming.includes(k);
      return incomingWords.includes(k);
    });

    if (isMatch) return trigger;
  }
  return null;
};

// @desc    Verify Meta Webhook Setup (Required by Meta)
// @route   GET /api/webhooks/whatsapp
exports.verifyWhatsAppWebhook = async (req, res) => {
  console.log("➡️ [Webhook Hit] Meta is trying to verify:", req.query);

  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const mySecretToken = "ankush@7828289433";

  if (mode && token) {
    if (mode === 'subscribe' && (token === process.env.META_WEBHOOK_VERIFY_TOKEN || token === mySecretToken)) {
      console.log('✅ Meta Webhook Verified Successfully!');
      return res.status(200).send(challenge);
    } else {
      console.error('❌ Webhook Verification Failed! Token mismatch.');
      return res.sendStatus(403);
    }
  } else {
    return res.status(400).send("Bad Request: Missing mode or token");
  }
};

// @desc    Handle incoming WhatsApp messages & Delivery Status (Meta API)
// @route   POST /api/webhooks/whatsapp 
exports.handleWhatsApp = async (req, res) => {
  // 1. IMMEDIATE RESPONSE TO META: Prevents Meta from retrying and sending double messages!
  // 🚀 NEW HELPER: For robust phone number comparison (handles country codes)
  const normalizePhone = (phone) => (phone || '').replace(/\D/g, '').slice(-10);

  res.status(200).send('EVENT_RECEIVED');

  console.log("\n================ [META WEBHOOK INCOMING] ================");
  console.log("➡️ Raw Payload:", JSON.stringify(req.body, null, 2));
  try {
    const body = req.body;

    if (body.object === 'whatsapp_business_account') {
      for (let entry of (body.entry || [])) {
        for (const changes of (entry.changes || [])) {
          if (!changes || !changes.value) continue;
          const value = changes.value;

        // 🚀 MEGA DEBUG: Log the exact type of event received from Meta
        const eventField = changes.field;
        console.log(`[Mega Debug] Received a webhook event for field: "${eventField}"`);
        
        // 🚀 SAFEGUARD: Meta sends Account Update events (like MM_LITE_TERMS_SIGNED) without metadata
        if (!value.metadata || !value.metadata.phone_number_id) {
          if (value.event) {
            console.log(`ℹ️ [WhatsApp Webhook] Received Meta Account Update Event: ${value.event}. Safely ignoring.`);
          }
          continue; // Skip processing as a message
        }

        const phoneNumberId = value.metadata.phone_number_id;
        const instagramPageId = entry.id; // For Instagram

        // 🚀 FIX: Search for user in both the main config and inside workspaces for all possible IDs.
        // This was the source of the bug where IG messages were not being routed correctly.
        const user = await User.findOne({
          $or: [
            { "whatsappConfig.phoneNumberId": phoneNumberId },
            { "workspaces.whatsappConfig.phoneNumberId": phoneNumberId },
            { "instagramConfig.facebookPageId": instagramPageId },
            { "igConfig.facebookPageId": instagramPageId }, // Legacy
            { "workspaces.instagramConfig.facebookPageId": instagramPageId },
            { "workspaces.igConfig.facebookPageId": instagramPageId }, // Legacy
            { "instagramConfig.instagramBusinessAccountId": instagramPageId },
            { "workspaces.instagramConfig.instagramBusinessAccountId": instagramPageId }
          ]
        });

        // Determine which workspace this message belongs to
        let workspaceId = 'main';
        let matchedWaWorkspace = null;
        if (user && user.workspaces && user.workspaces.length > 0) {
          const foundWorkspace = user.workspaces.find(ws =>
            ws.whatsappConfig?.phoneNumberId === phoneNumberId || ws.instagramConfig?.facebookPageId === instagramPageId || ws.instagramConfig?.instagramBusinessAccountId === instagramPageId
          );
          if (foundWorkspace) {
            workspaceId = foundWorkspace._id.toString();
            matchedWaWorkspace = foundWorkspace;
          }
        }

        const activeWaConfig = (matchedWaWorkspace?.whatsappConfig?.accessToken && matchedWaWorkspace?.whatsappConfig?.phoneNumberId)
          ? matchedWaWorkspace.whatsappConfig
          : (user?.whatsappConfig || {});
            const activeWaToken = activeWaConfig.accessToken;
            const activeWaPhoneId = activeWaConfig.phoneNumberId || phoneNumberId;
            const activeWaWabaId = activeWaConfig.wabaId;
        
        if (!user) {
          console.error(`❌ [Webhook Error] No user found with phoneNumberId: ${phoneNumberId}`);
          continue;
        } else {
          console.log(`✅ [Webhook] User found: ${user.email} for Phone ID: ${phoneNumberId}`);
        }

        // Shared flow graph runner usable by interactive branch selection & text trigger engine
        const runWaFlowGraph = async ({
          flowDoc,
          startNodeId,
          leadDoc,
          fromNumber,
          msgId,
          effectiveWsId,
          isOwnerOrStaffMsg = false
        }) => {
          if (!startNodeId || !flowDoc?.flowData) return false;
          if (!isOwnerOrStaffMsg) {
            if (msgId && leadDoc && leadDoc.lastRepliedMsgId === msgId) {
              console.log(`🛑 [WA Turn-Taking] Bot has already replied to incoming message ${msgId}. Suppressing duplicate.`);
              return false;
            }
            if (leadDoc && (leadDoc.consecutiveBotReplies || 0) >= 3) {
              console.log(`🛑 [WA Turn-Taking] Consecutive bot replies limit reached (${leadDoc.consecutiveBotReplies}) for ${fromNumber}. Waiting for customer input.`);
              return false;
            }
          }

          let recordedTurn = false;
          const recordTurnStep = async (replyMsgId = msgId) => {
            if (!leadDoc) return;
            const incOp = recordedTurn ? {} : { $inc: { consecutiveBotReplies: 1 } };
            await Lead.updateOne(
              { _id: leadDoc._id },
              {
                $set: {
                  lastRepliedMsgId: replyMsgId || msgId,
                  lastBotReplyAt: new Date()
                },
                ...incOp
              }
            );
            if (!recordedTurn) {
              leadDoc.consecutiveBotReplies = (leadDoc.consecutiveBotReplies || 0) + 1;
              recordedTurn = true;
            }
            leadDoc.lastRepliedMsgId = replyMsgId || msgId;
          };

          const formatMsg = (text) => {
            if (!text) return '';
            const cName = (leadDoc && leadDoc.name && !leadDoc.name.startsWith('User ')) ? leadDoc.name.split(' ')[0] : '';
            return String(text).replace(/\{\{name\}\}/gi, cName || 'there');
          };

          const fNodes = flowDoc.flowData.nodes || [];
          const fEdges = flowDoc.flowData.edges || [];
          const currentFlowId = flowDoc._id.toString();
          const visitedNodes = new Set();
          let currNodeId = startNodeId;
          let executedAny = false;
          let metaTemplatesCache = null;

          while (currNodeId && !visitedNodes.has(currNodeId) && visitedNodes.size < 25) {
            visitedNodes.add(currNodeId);
            const nextNode = fNodes.find((n) => n.id === currNodeId);
            if (!nextNode) break;

            if (['message', 'sendMessage', 'messageNode'].includes(nextNode.type)) {
              const tplName = nextNode.data?.template && nextNode.data.template !== 'custom' ? nextNode.data.template : '';
              const msgText = formatMsg(nextNode.data?.message || nextNode.data?.label || '');

              if (tplName && activeWaToken && activeWaPhoneId) {
                try {
                  let tplLang = nextNode.data?.templateLanguage || 'en_US';
                  let expectedParams = 0;
                  if (activeWaWabaId) {
                    if (!metaTemplatesCache) {
                      metaTemplatesCache = await metaTemplateService.getTemplatesFromMeta(activeWaWabaId, activeWaToken).catch(() => []);
                    }
                    const matchedTpl = metaTemplatesCache.find((t) => t.name === tplName);
                    if (matchedTpl) {
                      if (matchedTpl.language) tplLang = matchedTpl.language;
                      const cnt = metaTemplateService.countTemplateBodyParams(matchedTpl);
                      if (typeof cnt === 'number') expectedParams = cnt;
                    }
                  }
                  const leadFirstName = (leadDoc?.name && !leadDoc.name.startsWith('User '))
                    ? leadDoc.name.split(' ')[0]
                    : 'Customer';
                  const tplParams = [leadFirstName, user.businessName || 'DealClose AI'].slice(0, expectedParams);

                  const tplRes = await metaTemplateService.sendTemplateMessage(
                    activeWaPhoneId,
                    activeWaToken,
                    fromNumber,
                    tplName,
                    tplLang,
                    tplParams,
                    nextNode.data?.mediaUrl || null
                  );
                  await recordTurnStep();
                  await Message.create({
                    userId: user._id,
                    workspaceId: effectiveWsId || workspaceId,
                    customerPhone: fromNumber,
                    channel: 'whatsapp',
                    messageText: `[Flow Template: ${tplName}]`,
                    direction: 'outgoing',
                    status: 'sent',
                    sentBy: 'auto-reply',
                    wamid: tplRes?.messages?.[0]?.id,
                    expiresAt: getMessageExpiry(user, 'whatsapp')
                  });
                  executedAny = true;
                } catch (tplErr) {
                  console.warn(`[Flow Template Error] ${tplName}:`, tplErr.message);
                  if (msgText.trim()) {
                    const fallbackRes = await whatsappService.sendTextMessage(activeWaToken, activeWaPhoneId, fromNumber, msgText);
                    await recordTurnStep();
                    await Message.create({
                      userId: user._id,
                      workspaceId: effectiveWsId || workspaceId,
                      customerPhone: fromNumber,
                      channel: 'whatsapp',
                      messageText: msgText,
                      direction: 'outgoing',
                      status: 'sent',
                      sentBy: 'auto-reply',
                      wamid: fallbackRes?.messages?.[0]?.id,
                      expiresAt: getMessageExpiry(user, 'whatsapp')
                    });
                    executedAny = true;
                  }
                }
              } else if (msgText.trim()) {
                const txtRes = await whatsappService.sendTextMessage(activeWaToken, activeWaPhoneId, fromNumber, msgText);
                await recordTurnStep();
                await Message.create({
                  userId: user._id,
                  workspaceId: effectiveWsId || workspaceId,
                  customerPhone: fromNumber,
                  channel: 'whatsapp',
                  messageText: msgText,
                  direction: 'outgoing',
                  status: 'sent',
                  sentBy: 'auto-reply',
                  wamid: txtRes?.messages?.[0]?.id,
                  expiresAt: getMessageExpiry(user, 'whatsapp')
                });
                executedAny = true;
              }

              const nextE = fEdges.find((e) => e.source === nextNode.id);
              currNodeId = nextE ? nextE.target : null;
            } else if (nextNode.type === 'askQuestion') {
              const msgText = formatMsg(nextNode.data?.question || nextNode.data?.label || '');
              if (msgText.trim()) {
                const qRes = await whatsappService.sendTextMessage(activeWaToken, activeWaPhoneId, fromNumber, msgText);
                await recordTurnStep();
                await Message.create({
                  userId: user._id,
                  workspaceId: effectiveWsId || workspaceId,
                  customerPhone: fromNumber,
                  channel: 'whatsapp',
                  messageText: msgText,
                  direction: 'outgoing',
                  status: 'sent',
                  sentBy: 'auto-reply',
                  wamid: qRes?.messages?.[0]?.id,
                  expiresAt: getMessageExpiry(user, 'whatsapp')
                });
                if (leadDoc) {
                  await Lead.updateOne({ _id: leadDoc._id }, { $set: { activeFlowState: { flowId: currentFlowId, nodeId: nextNode.id } } }, { strict: false });
                }
                executedAny = true;
              }
              currNodeId = null;
            } else if (nextNode.type === 'menu') {
              const msgText = formatMsg(nextNode.data?.message || nextNode.data?.question || 'Please choose an option:');
              const options = [nextNode.data?.opt1, nextNode.data?.opt2, nextNode.data?.opt3].filter((opt) => opt && opt.trim() !== '');
              if (options.length > 0) {
                const buttons = options.map((opt, idx) => ({
                  type: 'reply',
                  reply: { id: `flow_opt_${idx}`, title: opt.substring(0, 20) }
                }));
                const mRes = await whatsappService.sendInteractiveMessage(activeWaToken, activeWaPhoneId, fromNumber, { type: 'button', body: { text: msgText }, action: { buttons } });
                await recordTurnStep();
                await Message.create({
                  userId: user._id,
                  workspaceId: effectiveWsId || workspaceId,
                  customerPhone: fromNumber,
                  channel: 'whatsapp',
                  messageText: `[Sent Menu]: ${msgText}`,
                  direction: 'outgoing',
                  status: 'sent',
                  sentBy: 'auto-reply',
                  wamid: mRes?.messages?.[0]?.id,
                  expiresAt: getMessageExpiry(user, 'whatsapp')
                });
                if (leadDoc) {
                  await Lead.updateOne({ _id: leadDoc._id }, { $set: { activeFlowState: { flowId: currentFlowId, nodeId: nextNode.id } } }, { strict: false });
                }
                executedAny = true;
              }
              currNodeId = null;
            } else if (nextNode.type === 'delay') {
              const nextE = fEdges.find((e) => e.source === nextNode.id);
              currNodeId = nextE ? nextE.target : null;
            } else if (nextNode.type === 'condition') {
              const condText = String(nextNode.data?.condition || '').toLowerCase();
              let passed = true;
              if (condText.includes('vip')) {
                passed = Boolean(leadDoc?.tags?.some((t) => /vip/i.test(t)));
              } else if (condText.includes('payment')) {
                passed = leadDoc?.status !== 'converted' && leadDoc?.status !== 'won';
              }
              const branchHandle = passed ? 'true' : 'false';
              const nextE = fEdges.find((e) => e.source === nextNode.id && e.sourceHandle === branchHandle) || fEdges.find((e) => e.source === nextNode.id);
              currNodeId = nextE ? nextE.target : null;
            } else if (nextNode.type === 'add_tag' || nextNode.type === 'tag_lead') {
              if (nextNode.data?.tag && leadDoc) {
                await Lead.updateOne({ _id: leadDoc._id }, { $addToSet: { tags: nextNode.data.tag } }, { strict: false });
              }
              const nextE = fEdges.find((e) => e.source === nextNode.id);
              currNodeId = nextE ? nextE.target : null;
            } else if (nextNode.type === 'crm_update') {
              const updateFields = {};
              if (nextNode.data?.status) updateFields.status = nextNode.data.status;
              if (nextNode.data?.leadScore) updateFields.leadScore = parseInt(nextNode.data.leadScore, 10);
              if (nextNode.data?.budget) updateFields.budget = nextNode.data.budget;
              if (Object.keys(updateFields).length > 0 && leadDoc) {
                await Lead.updateOne({ _id: leadDoc._id }, { $set: updateFields }, { strict: false });
              }
              const nextE = fEdges.find((e) => e.source === nextNode.id);
              currNodeId = nextE ? nextE.target : null;
            } else if (nextNode.type === 'human_handover' || nextNode.type === 'assign_staff') {
              if (leadDoc) {
                await Lead.updateOne({ _id: leadDoc._id }, { $set: { isAiPaused: true, aiPausedUntil: new Date(Date.now() + 24 * 60 * 60 * 1000) } }, { strict: false });
              }
              if (user.ownerPhone && activeWaToken && activeWaPhoneId) {
                await whatsappService.sendTextMessage(activeWaToken, activeWaPhoneId, user.ownerPhone, `🚨 *Human Handover Request*\nCustomer ${fromNumber} requested staff assistance from the automated flow.`);
              }
              executedAny = true;
              const nextE = fEdges.find((e) => e.source === nextNode.id);
              currNodeId = nextE ? nextE.target : null;
            } else if (nextNode.type === 'google_sheet') {
              if (leadDoc) {
                const freshLead = await Lead.findById(leadDoc._id);
                googleSheetsController.appendLeadToSheet(user._id, freshLead).catch((e) => console.log('Sheets flow sync error:', e.message));
              }
              const nextE = fEdges.find((e) => e.source === nextNode.id);
              currNodeId = nextE ? nextE.target : null;
            } else if (nextNode.type === 'ai_agent') {
              if (leadDoc) {
                await Lead.updateOne({ _id: leadDoc._id }, { $unset: { activeFlowState: 1 } }, { strict: false });
              }
              if (nextNode.data?.message) {
                const msgText = formatMsg(nextNode.data.message);
                if (msgText.trim()) {
                  await whatsappService.sendTextMessage(activeWaToken, activeWaPhoneId, fromNumber, msgText);
                  await recordTurnStep();
                  executedAny = true;
                }
              }
              currNodeId = null;
            } else {
              break;
            }
          }

          return executedAny;
        };

        const tryRunBranchBusinessSelectedFlow = async ({ targetWsId, fromNumber, leadDoc, msgId }) => {
          const { wsScopeFilter } = buildWaFlowScope(user, targetWsId);
          const branchFlows = await Flow.find({
            userId: user._id,
            platform: { $ne: 'instagram' },
            name: { $not: /instagram collab|instagram flow/i },
            isActive: { $ne: false },
            ...wsScopeFilter
          }).sort({ updatedAt: -1 });

          for (const flow of branchFlows) {
            const trig = findMatchingTriggerNode(flow, '', { allowWildcard: false, allowBusinessSelected: true });
            if (trig) {
              const nextEdge = (flow.flowData?.edges || []).find((e) => e.source === trig.id);
              if (nextEdge?.target) {
                const ran = await runWaFlowGraph({
                  flowDoc: flow,
                  startNodeId: nextEdge.target,
                  leadDoc,
                  fromNumber,
                  msgId,
                  effectiveWsId: targetWsId
                });
                if (ran) return true;
              }
            }
          }
          return false;
        };

        // 1. CHECK FOR STATUS UPDATES
        if (value.statuses && value.statuses.length > 0) {
          console.log(`➡️ [Webhook] Status update received: ${value.statuses[0].status} for message ID: ${value.statuses[0].id}`);
          const statusStr = value.statuses[0].status; 
          if (!user.messageStats) user.messageStats = { sent: 0, delivered: 0, read: 0 };
          if (statusStr === 'sent') user.messageStats.sent = (user.messageStats.sent || 0) + 1;
          if (statusStr === 'delivered') user.messageStats.delivered = (user.messageStats.delivered || 0) + 1;
          if (statusStr === 'read') user.messageStats.read = (user.messageStats.read || 0) + 1;
          
          // 🚀 NEW: Update Message Status for Ticks (Sent, Delivered, Read)
          if (['sent', 'delivered', 'read'].includes(statusStr)) {
            // Update message status using wamid for accuracy
            await Message.findOneAndUpdate(
              { wamid: value.statuses[0].id, userId: user._id },
              { $set: { status: statusStr } },
              { sort: { timestamp: -1 } }
            );
          }

          // Agar 24-hour rule ya kisi aur wajah se fail ho jaye
          if (statusStr === 'failed') {
             const failReason = value.statuses[0].errors?.[0]?.error_data?.details || 'Unknown';
             console.error(`❌ [Webhook] Message Failed to send. Reason: ${failReason}`);
             if (failReason.includes('24 hours')) console.error(`🔍 [DEBUG RULE]: Remember, the customer must message your number first to start the 24-hour clock.`);
             // Update message status using wamid for accuracy
             await Message.findOneAndUpdate(
               { wamid: value.statuses[0].id, userId: user._id },
               { $set: { status: 'failed' } },
               { sort: { timestamp: -1 } } // Update the latest message
             );
          }
          await user.save();
        }

        // 2. CHECK FOR INCOMING MESSAGES
        if (value.messages && value.messages.length > 0) {
          for (const msg of value.messages) {
          const msgId = msg.id;

          // 🚀 MESSAGE DEDUPLICATION: Prevents duplicate bot replies & double reports when Meta retries
          if (msgId) {
            cleanupOldMsgIds();
            if (processedWebhookMsgIds.has(msgId)) {
              console.log(`⚠️ [Webhook Deduplication] Message ID ${msgId} already processed (memory cache). Skipping duplicate execution.`);
              continue;
            }
            // CRITICAL: Synchronously mark IMMEDIATELY before any await to prevent race conditions!
            processedWebhookMsgIds.set(msgId, Date.now());

            const isDuplicate = await Message.findOne({ wamid: msgId, userId: user._id });
            if (isDuplicate) {
              console.log(`⚠️ [Webhook Deduplication] Message ID ${msgId} already processed (database). Skipping duplicate execution.`);
              continue;
            }
          }

          const fromNumber = msg.from;
          if (fromNumber) {
            cleanupOldPhoneLocks();
            const phoneLockKey = `${phoneNumberId}_${fromNumber}`;
            const lastPhoneLock = activeWaPhoneLocks.get(phoneLockKey);
            // Only skip rapid identical webhook bursts within 2s (distinct messages have unique msgId checked above)
            if (lastPhoneLock && (Date.now() - lastPhoneLock < 2000)) {
              console.log(`⚠️ [WA Concurrency Lock] Parallel request in progress for ${fromNumber}. Skipping concurrent duplicate.`);
              continue;
            }
            activeWaPhoneLocks.set(phoneLockKey, Date.now());
          }

          // 🚀 DEBUG LOG: Check what ID Meta is sending for Instagram
          if (changes.field === 'instagram') {
            console.log(`[DEBUG INSTAGRAM ID] Meta sent PSID: ${msg.from} for entry ID: ${entry.id}`);
          }
          console.log(`➡️ [Webhook] New message from: ${fromNumber}, Type: ${msg.type}`);
          console.log(`✅ [24-HOUR WINDOW OPENED] Customer ${fromNumber} just sent a message. You can now send free-form replies via dashboard for the next 24 hours!`);
          
          // 🚀 NEW: Meta Ad Click Tracking (Attribution)
          let adReferral = null;
          if (msg.referral) {
            adReferral = msg.referral; 
            console.log(`🎯 [Ad Tracking] Customer came from Meta Ad! Source ID: ${adReferral.source_id}`); 
          } 
          try { 
            let savedLead = await Lead.findOne({ phoneNumber: fromNumber, userId: user._id });
            if (!savedLead) {
              const leadCount = await Lead.countDocuments({ userId: user._id });
              const seqId = String(leadCount + 1).padStart(4, '0');
              
              // 🚀 SMART LEAD SOURCE: Attach Ad Name if they came from Meta Ads
              const leadSource = adReferral ? `Meta Ad (${adReferral.headline || 'Click-to-WA'})` : 'WhatsApp Inbound';
              
              savedLead = await Lead.create({
                userId: user._id, workspaceId, phoneNumber: fromNumber, name: `User #${seqId}`,
                source: leadSource, status: 'new', createdBy: user._id,
                lastInteractionAt: new Date(),
                consecutiveBotReplies: 0,
                lastCustomerMessageAt: new Date(),
                customFields: adReferral ? {
                  adId: String(adReferral.source_id || ''),
                  adHeadline: String(adReferral.headline || ''),
                  sourceUrl: String(adReferral.source_url || '')
                } : {},
                timeline: [
                  { eventType: 'Lead Created', description: 'Lead auto-captured from WhatsApp Inbound', timestamp: new Date() },
                  { eventType: 'WhatsApp Conversation Started', description: 'Customer initiated a new WhatsApp chat', timestamp: new Date() },
                  ...(adReferral ? [{ eventType: 'Ad Click Tracking', description: `Customer clicked Meta Ad: ${adReferral.headline}`, timestamp: new Date() }] : []),
                ]
              });
            } else {
               // 🚀 UPDATE EXISTING LEAD: Always update lastInteractionAt so daily active leads are never 0!
               const newSource = adReferral ? `Meta Ad (${adReferral.headline || 'Click-to-WA'})` : savedLead.source;
               await Lead.updateOne(
                 { _id: savedLead._id }, 
                 { 
                   $set: { 
                     lastInteractionAt: new Date(),
                     source: newSource,
                     consecutiveBotReplies: 0,
                     lastCustomerMessageAt: new Date(),
                     ...(adReferral ? { 
                       "customFields.adId": String(adReferral.source_id || ''), 
                       "customFields.adHeadline": String(adReferral.headline || ''), 
                       "customFields.sourceUrl": String(adReferral.source_url || '') 
                     } : {}) 
                   }, 
                   $push: { 
                     timeline: { 
                       eventType: 'Customer Interaction', 
                       description: `Customer messaged on WhatsApp: "${msg.type === 'text' ? (msg.text?.body || '').slice(0, 50) : msg.type}"`, 
                       timestamp: new Date() 
                     } 
                   } 
                 }
               );
            }
            
            // 🚀 NEW: Auto-Sync New WhatsApp Leads to Google Sheets
            googleSheetsController.appendLeadToSheet(user._id, savedLead).catch(e => console.log('Sheets sync error:', e.message));
            console.log(`✅ [Webhook Debug] Lead saved/verified in CRM (ID: ${savedLead._id})`);
            
          } catch (leadErr) {
            console.error("❌ [Webhook] Error auto-saving Lead to CRM:", leadErr.message);
          }

          // 🚀 NEW: AUTO-SYNC WHATSAPP CATALOG ORDERS
          if (msg.type === 'order') {
            const orderDetails = msg.order;
            const Order = require('../models/orderModel');
            
            // Create unique order ID based on timestamp
            const newOrderId = 'WA-' + Date.now().toString().slice(-6);
            
            await Order.create({ userId: user._id, workspaceId, orderId: newOrderId, customerPhone: fromNumber, status: 'Pending', lastUpdated: new Date() });
            
            const responseMessage = `🛍️ *Order Received!*\nThank you for placing an order from our catalog! Your Order ID is *#${newOrderId}*.\n\nCould you please reply with your complete *Delivery Address* and Pincode so we can dispatch it?`;
            
            await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, responseMessage);
            await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: `[Received Catalog Order] -> Replied asking for address.`, direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
            continue;
          }

          if (msg.type === 'image') {
            const mediaId = msg.image.id;
            const currentLead = await Lead.findOne({ phoneNumber: fromNumber, userId: user._id });
            const activeWsId = currentLead?.lastSelectedWorkspaceId || workspaceId;
            const wsDetails = getWorkspaceDetails(user, activeWsId);
            const isRealEstate = (wsDetails.name && /property|real estate|estate|housing|plot/i.test(wsDetails.name)) || (wsDetails.type === 'real_estate') || (currentLead && currentLead.notes && /property|flat|bhk|plot|rent|villa/i.test(currentLead.notes));

            // 🏠 REAL ESTATE PROPERTY PHOTOS HANDLER
            if (isRealEstate) {
              const existingNotes = currentLead?.notes || "";
              const updatedNotes = `${existingNotes}\n[Property Photo Received]: Media ID ${mediaId} on ${new Date().toLocaleTimeString('en-IN')}`;
              
              await Lead.updateOne(
                { _id: currentLead._id },
                { 
                  $set: { notes: updatedNotes, lastInteractionAt: new Date() },
                  $push: { "customFields.propertyPhotos": mediaId }
                },
                { strict: false }
              );

              // If lead is in active flow waiting for photos (node_sell_ask_photos), advance to completion
              if (currentLead.activeFlowState && currentLead.activeFlowState.nodeId === 'node_sell_ask_photos') {
                const displayName = (currentLead && currentLead.name && !currentLead.name.startsWith('User ')) ? ` ${currentLead.name.split(' ')[0]}` : '';
                await Lead.updateOne({ _id: currentLead._id }, { $unset: { activeFlowState: 1 } }, { strict: false });
                const confirmMsg = `📸 *Property Photo Received & Saved!* ✅\n\n🎉 Badhai ho${displayName}! Aapki property NewPropertyHub verified listings me add ho gayi hai.\n\n✅ Humaare verified buyers aur tenants ko ye property dikhai degi. Jaise hi koi inquiry aayegi, hum aapko turant WhatsApp par notify karenge! 🏠`;
                await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, confirmMsg);
                await Message.create({ userId: user._id, workspaceId: activeWsId, customerPhone: fromNumber, channel: 'whatsapp', messageText: confirmMsg, direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
                continue;
              }

              const photoAck = `📸 *Property Photo Received!* ✅\n\nMaine aapki photo property listing me attach kar di hai. Agar aap aur photos bhejna chahein to bhej sakte hain, ya *"DONE"* reply karein! 🏠`;
              await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, photoAck);
              await Message.create({ userId: user._id, workspaceId: activeWsId, customerPhone: fromNumber, channel: 'whatsapp', messageText: photoAck, direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
              continue;
            }

            // Fallback for E-commerce / OCR Vision
            await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, "I received your image! Let me read the list using AI for you... ⏳");

            try {
              const { buffer, mimeType } = await whatsappService.downloadMedia(user.whatsappConfig.accessToken, mediaId);
              const extractedData = await ocrService.extractTextFromImage(buffer, mimeType || 'image/jpeg', user._id);

              await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, `*Here is what I read from your list:*\n\n${extractedData}\n\nWould you like me to create an order or quotation for these items?`);
              await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: "[AI Vision Extracted Data]", direction: 'outgoing', status: 'sent', sentBy: 'ai', expiresAt: getMessageExpiry(user, 'whatsapp') });
            } catch (err) {
              await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, "Sorry, I couldn't read the image properly right now. Could you please type it out?");
            }
            continue; 
          }

          if (msg.type === 'interactive') {
            const interactiveType = msg.interactive.type;
            let selectedContext = interactiveType === 'list_reply' ? msg.interactive.list_reply.id : msg.interactive.button_reply.id;
            let buttonTitle = interactiveType === 'list_reply' ? msg.interactive.list_reply.title : msg.interactive.button_reply.title;
            
            // 🚀 DYNAMIC WORKSPACE ROUTING
            if (selectedContext.startsWith('workspace_')) {
              const targetWsId = selectedContext.replace('workspace_', '') === 'default' ? 'main' : selectedContext.replace('workspace_', ''); 
              
              // Save the selected business division in DB and unpause AI
              await Lead.findOneAndUpdate(
                { phoneNumber: fromNumber, userId: user._id },
                { $set: { lastSelectedWorkspaceId: targetWsId, isAiPaused: false } },
                { upsert: true }
              );
              
              const currentLead = await Lead.findOne({ phoneNumber: fromNumber, userId: user._id });
              const branchFlowRan = await tryRunBranchBusinessSelectedFlow({ targetWsId, fromNumber, leadDoc: currentLead, msgId });
              if (branchFlowRan) {
                continue;
              }
              const wsDetails = getWorkspaceDetails(user, targetWsId);
              const displayName = (currentLead && currentLead.name && !currentLead.name.startsWith('User ')) ? ` ${currentLead.name.split(' ')[0]}` : '';
              const isRealEstate = (wsDetails.name && /property|real estate|estate|housing|plot/i.test(wsDetails.name)) || (wsDetails.type === 'real_estate');

              if (isRealEstate) {
                try {
                  const listPayload = {
                    type: 'list',
                    header: { type: 'text', text: `🏢 ${wsDetails.name}` },
                    body: { text: `Welcome${displayName ? ' back' : ''} to *${wsDetails.name}*!\n\nIndia's smart property platform. How can we assist you today?${formatSocialLinksText(wsDetails)}` },
                    footer: { text: 'Select an option below' },
                    action: {
                      button: 'Select Service 📋',
                      sections: [
                        {
                          title: 'Property Options',
                          rows: [
                            { id: 'opt_buy_prop', title: '🔍 Buy Property', description: 'Flats, plots, villas & commercial' },
                            { id: 'opt_sell_prop', title: '📝 List / Sell Property', description: 'Post your property for verified buyers' },
                            { id: 'opt_rent_prop', title: '🔑 Rent Property', description: 'Find rentals or list tenant property' },
                            { id: 'opt_site_visit', title: '🚗 Book Site Visit', description: 'Schedule physical or virtual tour' }
                          ]
                        }
                      ]
                    }
                  };
                  await whatsappService.sendInteractiveMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, listPayload);
                  await Message.create({ userId: user._id, workspaceId: targetWsId, customerPhone: fromNumber, channel: 'whatsapp', messageText: `🏢 Welcome to ${wsDetails.name}! [Interactive Menu: Buy / Sell / Rent / Site Visit]`, direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
                  continue;
                } catch (interactiveErr) {
                  console.warn(`⚠️ [Interactive Send Failed, falling back to text]:`, interactiveErr.message);
                }
              }

              const responseMessage = `Welcome${displayName ? ' back' : ''} to *${wsDetails.name}*! 🏢\n\nHow can we assist you today?\n\n1️⃣ *Buy Property*\n2️⃣ *List / Sell Property*\n3️⃣ *Rent Property*\n4️⃣ *Book Site Visit*\n\nFeel free to ask about our properties, catalog, prices, or any queries you have.${formatSocialLinksText(wsDetails)}`;
              await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, responseMessage);
              await Message.create({ userId: user._id, workspaceId: targetWsId, customerPhone: fromNumber, channel: 'whatsapp', messageText: responseMessage, direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
              continue;
            } else {
              // 🚀 UNIVERSAL INTERACTIVE BUTTON NORMALIZER
              // Convert ANY button/list reply to text so Flow Engine, AutoReplies, Keywords, and AI can process it!
              msg.type = 'text';
              msg.text = { body: buttonTitle || selectedContext };
              msg.interactiveId = selectedContext;
              console.log(`🔘 [Interactive Button] Converted button click '${buttonTitle}' (ID: ${selectedContext}) to text for Flow/AI Engine.`);
              // Do NOT continue here, so execution falls through to 'msg.type === text' processing!
            }
          }

          if (msg.type === 'text') {
            let incomingText = msg.text.body.trim();
            let responseMessage = null;
            let repliedBy = 'ai';

            // 🛠️ BUG FIX & ROBUSTNESS: Compare the last 10 digits so owner/staff numbers
            // work whether they are sent with or without country code.
            const isOwnerOrStaff = (user.ownerPhone && normalizePhone(user.ownerPhone) === normalizePhone(fromNumber)) || (user.staff && user.staff.some(s => s.phone && normalizePhone(s.phone) === normalizePhone(fromNumber)));
            
            // ==========================================================
            // 🚀 NEW: AUTO-MARKETER APPROVAL LOGIC (For Business Owner)
            // ==========================================================
            const incomingTextUpper = incomingText.toUpperCase();
            if (isOwnerOrStaff && incomingTextUpper.startsWith('APPROVE ')) {
              const postIdShort = incomingTextUpper.split(' ')[1];
              
              if (postIdShort && postIdShort.length === 6) {
                const postToApprove = await GeneratedPost.findOne({ 
                  _id: { $regex: `${postIdShort}$`, $options: 'i' },
                  status: 'pending_approval'
                });

                if (postToApprove) {
                  try {
                    const igSettings = user.instagramConfig || user.igConfig || {};
                    const igAccountId = igSettings?.instagramBusinessAccountId || igSettings?.instagramAccountId || igSettings?.accountId;
                    const loginType = igSettings?.loginType || 'facebook_business';
                    
                    if (!igAccountId || !igSettings.accessToken) {
                      await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, `❌ Instagram account is not connected properly. Please reconnect from your Dashboard Settings.`);
                      continue;
                    }

                    await instagramService.publishInstagramMedia(igAccountId, igSettings.accessToken, postToApprove.imageUrl, 'IMAGE', postToApprove.caption, loginType);

                    postToApprove.status = 'posted';
                    postToApprove.postedAt = new Date();
                    await postToApprove.save();

                    await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, `✅ Success! Your AI-generated post has been published to your Instagram feed.`);
                    continue; // 🚀 Stop execution here!
                  } catch (publishError) {
                    postToApprove.status = 'failed';
                    postToApprove.feedback = publishError.message;
                    await postToApprove.save();
                    await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, `❌ Oops! Error publishing to Instagram: ${publishError.message}`);
                    continue; // 🚀 Stop execution here!
                  }
                }
              }
            }

            // ==========================================================
            // 👑 OWNER REAL-TIME CRM BRIEFING, MULTI-CHANNEL REPORT & AI ASSISTANT
            // ==========================================================
            if (isOwnerOrStaff) {
              const incomingTextLower = incomingText.toLowerCase().trim();
              const incomingTextUpper = incomingText.toUpperCase().trim();

              // Helper: Calculate IST Start of Day
              const getStartOfTodayIST = () => {
                const now = new Date();
                const istOffset = 5.5 * 60 * 60 * 1000;
                const istDate = new Date(now.getTime() + istOffset);
                return new Date(Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate(), 0, 0, 0) - istOffset);
              };

              const todayStart = getStartOfTodayIST();

              // 1️⃣ EXPLICIT REPORT & LEADS COMMANDS (Multi-Channel Full Automated Reporting - 0 AI Token Cost)
              const isReportCommand = [
                'report', 'reports', 'leads', 'stats', 'status', 'summary', 
                'today', 'all report', 'all reports', 'chanels', 'channels', 
                'channel report', 'daily report', 'daily stats'
              ].includes(incomingTextLower);

              if (isReportCommand) {
                // 📊 Comprehensive CRM & Multi-Channel Aggregations
                const todayIncomingPhones = await Message.distinct('customerPhone', { userId: user._id, timestamp: { $gte: todayStart }, direction: 'incoming' });

                const [
                  totalLeads,
                  newLeadsToday,
                  returningLeadsToday,
                  activeLeadsList,
                  hotLeads,
                  warmLeads,
                  followUpsToday,
                  // Overall Message Handlers Breakdown
                  autoHandledMsgs,
                  aiHandledMsgs,
                  staffHandledMsgs,
                  incomingMsgsToday,
                  // WhatsApp Specific
                  waIncomingMsgs,
                  waAutoReplies,
                  waAiReplies,
                  waStaffReplies,
                  // Instagram Specific
                  igIncomingMsgs,
                  igAutoReplies,
                  igAiReplies
                ] = await Promise.all([
                  Lead.countDocuments({ userId: user._id, status: { $ne: 'deleted' } }),
                  Lead.countDocuments({ userId: user._id, createdAt: { $gte: todayStart }, status: { $ne: 'deleted' } }),
                  Lead.countDocuments({ 
                    userId: user._id, 
                    createdAt: { $lt: todayStart }, 
                    status: { $ne: 'deleted' },
                    $or: [
                      { lastInteractionAt: { $gte: todayStart } },
                      { updatedAt: { $gte: todayStart } },
                      { phoneNumber: { $in: todayIncomingPhones } }
                    ]
                  }),
                  Lead.find({ 
                    userId: user._id, 
                    status: { $ne: 'deleted' },
                    $or: [
                      { createdAt: { $gte: todayStart } }, 
                      { lastInteractionAt: { $gte: todayStart } }, 
                      { updatedAt: { $gte: todayStart } },
                      { phoneNumber: { $in: todayIncomingPhones } }
                    ] 
                  }).sort({ lastInteractionAt: -1, updatedAt: -1 }).limit(10),
                  Lead.countDocuments({ userId: user._id, status: { $in: ['hot', 'negotiating', 'vip'] } }),
                  Lead.countDocuments({ userId: user._id, status: { $in: ['warm', 'interested', 'contacted'] } }),
                  Lead.find({ 
                    userId: user._id, 
                    status: { $ne: 'deleted' },
                    $or: [{ nextFollowUpDate: { $gte: todayStart } }, { followUpDate: { $gte: todayStart } }] 
                  }),
                  // Overall Handlers
                  Message.countDocuments({ userId: user._id, timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: { $in: ['auto-reply', 'system'] } }),
                  Message.countDocuments({ userId: user._id, timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: 'ai' }),
                  Message.countDocuments({ userId: user._id, timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: { $in: ['staff', 'owner_app'] } }),
                  Message.countDocuments({ userId: user._id, timestamp: { $gte: todayStart }, direction: 'incoming' }),
                  // WhatsApp Channel
                  Message.countDocuments({ userId: user._id, channel: 'whatsapp', timestamp: { $gte: todayStart }, direction: 'incoming' }),
                  Message.countDocuments({ userId: user._id, channel: 'whatsapp', timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: { $in: ['auto-reply', 'system'] } }),
                  Message.countDocuments({ userId: user._id, channel: 'whatsapp', timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: 'ai' }),
                  Message.countDocuments({ userId: user._id, channel: 'whatsapp', timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: { $in: ['staff', 'owner_app'] } }),
                  // Instagram Channel
                  Message.countDocuments({ userId: user._id, channel: { $in: ['instagram_dm', 'instagram_comment'] }, timestamp: { $gte: todayStart }, direction: 'incoming' }),
                  Message.countDocuments({ userId: user._id, channel: { $in: ['instagram_dm', 'instagram_comment'] }, timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: { $in: ['auto-reply', 'system'] } }),
                  Message.countDocuments({ userId: user._id, channel: { $in: ['instagram_dm', 'instagram_comment'] }, timestamp: { $gte: todayStart }, direction: 'outgoing', sentBy: 'ai' })
                ]);

                const totalActiveToday = newLeadsToday + returningLeadsToday;

                // Recent active inquiries snippet
                let recentSnippet = '';
                if (activeLeadsList.length > 0) {
                  recentSnippet = activeLeadsList.map((l, i) => {
                    const chIcon = l.phoneNumber && l.phoneNumber.startsWith('IG_') ? '📸 IG' : '📱 WA';
                    const ws = user.workspaces?.find(w => w._id.toString() === (l.lastSelectedWorkspaceId || l.workspaceId));
                    const wsLabel = ws ? ` [${ws.name}]` : ' [Main]';
                    const cityLabel = l.city ? ` (${l.city})` : '';
                    return `${i+1}. ${chIcon} *${l.name || 'Lead'}*${cityLabel} - ${l.phoneNumber}${wsLabel}\n   └ _Status: ${l.status || 'Active'}_`;
                  }).join('\n');
                } else {
                  recentSnippet = '• No customer inquiries received yet today.';
                }

                // Workspace breakdowns (if multi-branches exist)
                let workspaceBreakdownSection = '';
                if (user.workspaces && user.workspaces.length > 0) {
                  const wsStats = await Promise.all(user.workspaces.map(async (ws) => {
                    const wsIdStr = ws._id.toString();
                    const wsLeadCount = await Lead.countDocuments({
                      userId: user._id,
                      status: { $ne: 'deleted' },
                      $or: [
                        { lastSelectedWorkspaceId: wsIdStr },
                        { workspaceId: wsIdStr }
                      ]
                    });
                    const wsActiveLeads = await Lead.countDocuments({
                      userId: user._id,
                      status: { $ne: 'deleted' },
                      $or: [
                        { lastSelectedWorkspaceId: wsIdStr },
                        { workspaceId: wsIdStr }
                      ],
                      $and: [
                        {
                          $or: [
                            { createdAt: { $gte: todayStart } },
                            { lastInteractionAt: { $gte: todayStart } },
                            { updatedAt: { $gte: todayStart } },
                            { phoneNumber: { $in: todayIncomingPhones } }
                          ]
                        }
                      ]
                    });
                    const wsMsgCount = await Message.countDocuments({
                      userId: user._id,
                      workspaceId: wsIdStr,
                      timestamp: { $gte: todayStart }
                    });
                    return `• 🏬 *${ws.name}:* ${wsActiveLeads} active today (Total: ${wsLeadCount} leads | ${wsMsgCount} msgs)`;
                  }));
                  workspaceBreakdownSection = `\n🏢 *BRANCHES / WORKSPACES:*\n${wsStats.join('\n')}\n`;
                }

                const ownerBriefing = `👑 *DealClose AI: Multi-Channel Live Reporting* 📊\n━━━━━━━━━━━━━━━━━━━\n🏢 *Business:* ${user.businessName || 'DealClose AI'}\n📅 *Date:* ${new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}\n\n📈 *OVERALL TODAY'S SUMMARY:*\n• 🆕 *New Leads Today:* ${newLeadsToday}\n• 🔄 *Returning Active Customers:* ${returningLeadsToday}\n• 💬 *Total Active Inquiries:* ${totalActiveToday}\n• 👥 *Total CRM Database:* ${totalLeads}\n\n⚙️ *HANDLED BY SYSTEM TODAY:*\n• 🤖 Handled by Automation Flow: *${autoHandledMsgs}* msgs\n• 🧠 Handled by AI Assistant: *${aiHandledMsgs}* msgs\n• 👨‍💼 Handled by Staff/Human: *${staffHandledMsgs}* msgs\n• 📥 Total Inbound Queries: *${incomingMsgsToday}* msgs\n\n🔥 *PIPELINE HEALTH:*\n• Hot Leads: *${hotLeads}* 🔥\n• Warm Leads: *${warmLeads}* 🌟\n• Follow-ups Due: *${followUpsToday.length}* 📅\n━━━━━━━━━━━━━━━━━━━\n📡 *CHANNEL BREAKDOWN:*\n\n🟢 *WhatsApp Channel:*\n• Inbound Queries: *${waIncomingMsgs}*\n• Handled: Flow: ${waAutoReplies} | AI: ${waAiReplies} | Staff: ${waStaffReplies}\n\n🟣 *Instagram Funnel (DMs & Comments):*\n• Inbound Queries: *${igIncomingMsgs}*\n• Handled: Auto DM: ${igAutoReplies} | AI: ${igAiReplies}\n${workspaceBreakdownSection}━━━━━━━━━━━━━━━━━━━\n📋 *RECENT ACTIVE INQUIRIES:*\n${recentSnippet}\n\n💡 *Owner Shortcuts:*\n• Reply *"RULES"* - Check active automations\n• Reply *"HOT LEADS"* - Get buyer calling list\n• Reply *"PAUSE AI <Phone>"* - Stop AI for a lead\n• Ask any business question to chat with AI Manager\n━━━━━━━━━━━━━━━━━━━`;

                console.log(`✅ [DEBUG] Multi-channel briefing sent to owner (${totalActiveToday} active leads).`);
                await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, ownerBriefing);
                await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: ownerBriefing, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
                continue;
              }

              // 2️⃣ RULES & AUTOMATION CONFIGURATION COMMAND
              if (['rules', 'automations', 'flows', 'triggers', 'automation'].includes(incomingTextLower)) {
                const userFlows = await Flow.find({ userId: user._id });
                const autoReplies = user.autoReplies || [];
                const postAutos = user.postAutomations || [];

                let rulesMsg = `⚙️ *DealClose AI: Active Automations Overview*\n━━━━━━━━━━━━━━━━━━━\n🏢 *Business:* ${user.businessName || 'DealClose AI'}\n\n`;
                
                rulesMsg += `🤖 *AI Assistant:* ${user.aiAgentEnabled !== false ? '✅ Enabled' : '⏸️ Paused'}\n`;
                rulesMsg += `💬 *Instagram Comment AI:* ${user.commentAiReplyEnabled ? '✅ Enabled' : '⏸️ Disabled'}\n\n`;

                rulesMsg += `📋 *WhatsApp Auto-Reply Rules (${autoReplies.length}):*\n`;
                if (autoReplies.length > 0) {
                  autoReplies.slice(0, 5).forEach((r, idx) => {
                    rulesMsg += `${idx+1}. Trigger: *"${r.triggerWord}"* ➔ Reply: "${(r.replyMessage || '').slice(0, 35)}..."\n`;
                  });
                  if (autoReplies.length > 5) rulesMsg += `+ ${autoReplies.length - 5} more rules active.\n`;
                } else {
                  rulesMsg += `• No custom keyword triggers added yet.\n`;
                }

                rulesMsg += `\n🌊 *Flow Builder Automations (${userFlows.length}):*\n`;
                if (userFlows.length > 0) {
                  userFlows.slice(0, 5).forEach((f, idx) => {
                    rulesMsg += `${idx+1}. Flow: *${f.name || 'Untitled Flow'}* (Triggers: ${f.triggerKeywords ? f.triggerKeywords.join(', ') : 'None'})\n`;
                  });
                } else {
                  rulesMsg += `• No custom visual flows created yet.\n`;
                }

                rulesMsg += `\n📸 *Instagram Post Automations (${postAutos.length}):*\n`;
                if (postAutos.length > 0) {
                  postAutos.slice(0, 3).forEach((p, idx) => {
                    rulesMsg += `${idx+1}. Post Trigger: *"${p.triggerWord || 'Keyword'}"* ➔ Mode: ${p.deliveryMode || 'direct'}\n`;
                  });
                } else {
                  rulesMsg += `• No active Instagram comment-to-DM triggers.\n`;
                }

                rulesMsg += `\n━━━━━━━━━━━━━━━━━━━\n💡 *Tip:* Ask me: _"Naya WhatsApp rule kaise banayein?"_ ya _"Instagram automation kaise set karein?"_ aur main aapki poori madad karunga!`;

                await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, rulesMsg);
                await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: rulesMsg, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
                continue;
              }

              // 3️⃣ HOT LEADS CALLING LIST COMMAND
              if (['hot leads', 'hot', 'hot buyers', 'buyers'].includes(incomingTextLower)) {
                const hotLeadsList = await Lead.find({ 
                  userId: user._id, 
                  status: { $in: ['hot', 'negotiating', 'vip'] } 
                }).sort({ lastInteractionAt: -1 }).limit(7);

                let hotMsg = `🔥 *DealClose AI: High-Intent Hot Leads* 🔥\n━━━━━━━━━━━━━━━━━━━\n`;
                if (hotLeadsList.length > 0) {
                  hotLeadsList.forEach((lead, idx) => {
                    const cleanPhone = lead.phoneNumber.replace(/\D/g, '');
                    const waLink = cleanPhone.startsWith('91') ? `https://wa.me/${cleanPhone}` : (cleanPhone.length === 10 ? `https://wa.me/91${cleanPhone}` : `https://wa.me/${cleanPhone}`);
                    hotMsg += `${idx+1}. *${lead.name || 'Hot Lead'}*\n   📞 Phone: ${lead.phoneNumber}\n   💰 Deal: ₹${lead.dealValue || 0}\n   💬 Status: ${lead.status.toUpperCase()}\n   🔗 Direct Chat: ${waLink}\n\n`;
                  });
                } else {
                  hotMsg += `Currently no leads marked as 'Hot' or 'Negotiating'. All new leads will be auto-categorized by AI as they engage!`;
                }
                hotMsg += `━━━━━━━━━━━━━━━━━━━\n💡 Reply *"REPORT"* for full business statistics.`;

                await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, hotMsg);
                await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: hotMsg, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
                continue;
              }

              // 4️⃣ PAUSE / RESUME AI COMMANDS FOR SPECIFIC LEADS
              if (incomingTextLower.startsWith('pause ai ') || incomingTextLower.startsWith('stop ai ')) {
                const targetPhone = incomingText.split(/\s+/).slice(2).join('').replace(/\D/g, '');
                if (targetPhone) {
                  const updated = await Lead.findOneAndUpdate(
                    { userId: user._id, phoneNumber: { $regex: `${targetPhone.slice(-10)}$` } },
                    { $set: { isAiPaused: true, aiPausedUntil: new Date(Date.now() + 24 * 60 * 60 * 1000) } }
                  );
                  const replyText = updated 
                    ? `⏸️ *AI Paused Successfully* for ${updated.name} (${updated.phoneNumber}) for 24 hours. You can now chat directly with them without AI auto-replies.`
                    : `⚠️ Lead with phone containing *${targetPhone}* was not found in your CRM.`;
                  
                  await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, replyText);
                  await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: replyText, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
                  continue;
                }
              }

              if (incomingTextLower.startsWith('resume ai ') || incomingTextLower.startsWith('start ai ')) {
                const targetPhone = incomingText.split(/\s+/).slice(2).join('').replace(/\D/g, '');
                if (targetPhone) {
                  const updated = await Lead.findOneAndUpdate(
                    { userId: user._id, phoneNumber: { $regex: `${targetPhone.slice(-10)}$` } },
                    { $set: { isAiPaused: false, aiPausedUntil: null } }
                  );
                  const replyText = updated 
                    ? `▶️ *AI Resumed Successfully* for ${updated.name} (${updated.phoneNumber}). AI will now automatically assist them.`
                    : `⚠️ Lead with phone containing *${targetPhone}* was not found in your CRM.`;
                  
                  await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, replyText);
                  await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: replyText, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
                  continue;
                }
              }

              const effectiveAiName = user.aiName || 'DealClose AI';

              // 5️⃣ GREETING & OWNER OPERATIONS MANAGER MENU
              if (['hi', 'hello', 'hey', 'start', 'menu', 'admin', 'manager', 'copilot', 'help'].includes(incomingTextLower)) {
                const ownerMenu = `👋 *Namaste ${user.fullName || user.businessName || 'Business Owner'}!* 💼\n\nMain aapka *${effectiveAiName} Operations Manager* hoon. Aap WhatsApp se hi apna business CRM, leads aur AI control kar sakte hain.\n\n📌 *Quick Commands:*\n• *REPORT* ya *LEADS* - Aaj ki Live WhatsApp & IG Report 📊\n• *HOT LEADS* - Top high-intent buyer leads list 🔥\n• *RULES* - Active WhatsApp & Instagram rules ⚙️\n• *TEST* - Customer Automation Flow test karne ke liye 🧪\n• *PAUSE AI <Phone>* - Kisi lead ke liye AI pause karein ⏸️\n• *RESUME AI <Phone>* - Lead ke liye AI resume karein ▶️\n\n💬 *AI Co-pilot se baat karein:*\nAap mujhse business growth ya automations par koi bhi sawal pooch sakte hain!`;

                await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, ownerMenu);
                await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: ownerMenu, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
                continue;
              }

              // 6️⃣ TEST FLOW PASSTHROUGH (Owner can send "TEST" or "TEST <keyword>" to test any customer flow live!)
              const isOwnerFlowTestPrefix = incomingTextLower.startsWith('test ') && !['test flow'].includes(incomingTextLower);
              if (['test', 'test flow', 'flow test', 'flow', 'run flow'].includes(incomingTextLower) || isOwnerFlowTestPrefix) {
                if (isOwnerFlowTestPrefix) {
                  incomingText = incomingText.replace(/^test\s+/i, '').trim();
                }
                console.log(`🧪 [Owner Mode] Owner requested to test customer flow with input: "${incomingText}"`);
                // Allow execution to pass through to the Customer Flow Engine below!
              } else {
                // 7️⃣ OWNER AI CO-PILOT CHAT MODE (Ask questions, strategy & instructions)
                const adminContext = `You are "${effectiveAiName}", the executive AI Operations Manager & Co-pilot for ${user.businessName || 'the business'}. 
The business owner/staff is texting you directly on WhatsApp. 
When introducing yourself, always refer to yourself as "${effectiveAiName}".
Business Description: ${user.businessDescription || 'Modern business using omnichannel AI automations'}.
Workspaces: ${(user.workspaces || []).map(w => w.name).join(', ') || 'Main Workspace'}.
Connected Channels: WhatsApp Business API (Active), Instagram Marketing (Connected), Flow Builder Engine, Product Catalog.

Your Role:
1. Answer the owner professionally, warmly, concisely and actionably in natural Hinglish/English as their AI manager "${effectiveAiName}".
2. If the owner asks how to change or add automations, explain step-by-step how to configure keyword rules in WhatsApp Rules (/whatsapp-rules), create visual drag-and-drop funnels in Flow Builder (/flow-builder), or set post triggers in Instagram Automation (/instagram-automation).
3. If they ask about business growth, suggest high-converting follow-up tips, Meta ad click-to-WhatsApp strategies, or discount triggers.
4. Keep responses crisp and easy to read on mobile with bullet points.`;

                try {
                  const aiAdminResponse = await aiService.generateAIResponse(incomingText, adminContext);
                  console.log(`✅ [DEBUG] Owner custom query. Sending AI Admin reply.`);
                  await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, `🤖 *${effectiveAiName} Manager:*\n\n${aiAdminResponse}`);
                  await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: `🤖 *${effectiveAiName} Manager:*\n\n${aiAdminResponse}`, direction: 'outgoing', status: 'sent', sentBy: 'ai', expiresAt: getMessageExpiry(user, 'whatsapp') });
                  continue;
                } catch (aiErr) {
                  console.error('Owner AI error:', aiErr.message);
                }
              }
            }

            const currentLeadCheck = await Lead.findOne({ phoneNumber: fromNumber, userId: user._id });
            const effectiveWorkspaceId = currentLeadCheck?.lastSelectedWorkspaceId || currentLeadCheck?.workspaceId || workspaceId;

            console.log(`💾 [DEBUG] Saving incoming message to database (Workspace: ${effectiveWorkspaceId})...`);
            const incomingMsg = await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: incomingText, direction: 'incoming', status: 'received', sentBy: 'customer', wamid: msgId || undefined, expiresAt: getMessageExpiry(user, 'whatsapp') });
            console.log(`✅ [DEBUG] Message saved with ID: ${incomingMsg._id}`);

            // 🚀 Broadcast the incoming message to all connected chat dashboards
            const wssChat = req.app.get('wssChat');
            if (wssChat) {
              wssChat.clients.forEach(client => {
                if (client.readyState === require('ws').OPEN) {
                  client.send(JSON.stringify({ type: 'NEW_MESSAGE', payload: incomingMsg }));
                }
              });
            }
            
            const incomingTextLower = incomingText.toLowerCase();

            // 🚀 TURN-TAKING & DEDUPLICATION GUARDS
            const recordWaBotReply = async (replyMsgId = msgId) => {
              if (currentLeadCheck) {
                await Lead.updateOne({ _id: currentLeadCheck._id }, {
                  $set: {
                    lastRepliedMsgId: replyMsgId || msgId,
                    lastBotReplyAt: new Date()
                  },
                  $inc: { consecutiveBotReplies: 1 }
                });
                currentLeadCheck.consecutiveBotReplies = (currentLeadCheck.consecutiveBotReplies || 0) + 1;
                currentLeadCheck.lastRepliedMsgId = replyMsgId || msgId;
              }
            };

            const shouldSkipWaBotReply = () => {
              if (isOwnerOrStaff) return false;
              if (msgId && currentLeadCheck && currentLeadCheck.lastRepliedMsgId === msgId) {
                console.log(`🛑 [WA Turn-Taking] Bot has already replied to incoming message ${msgId}. Suppressing duplicate.`);
                return true;
              }
              if (currentLeadCheck && (currentLeadCheck.consecutiveBotReplies || 0) >= 3) {
                console.log(`🛑 [WA Turn-Taking] Consecutive bot replies limit reached (${currentLeadCheck.consecutiveBotReplies}) for ${fromNumber}. Waiting for customer input.`);
                return true;
              }
              return false;
            };

            // 🚀 CHECK IF HUMAN HAS TAKEN OVER THIS CHAT (AI PAUSED) WITH AUTO-UNPAUSE ON FLOW/TRIGGER
            const cleanedTriggerMsg = incomingTextLower.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
            const cleanedTriggerWords = cleanedTriggerMsg.split(/\s+/).filter(Boolean);
            let matchesCustomWaFlow = Boolean(currentLeadCheck?.activeFlowState?.flowId);
            if (!matchesCustomWaFlow && currentLeadCheck?.isAiPaused) {
              const activeWaFlows = await Flow.find({ userId: user._id, platform: { $ne: 'instagram' }, isActive: { $ne: false } }).select('flowData').lean();
              matchesCustomWaFlow = activeWaFlows.some((fl) => (fl.flowData?.nodes || []).some((n) => {
                if (n.type !== 'trigger' && n.type !== 'triggerNode') return false;
                const kw = String(n.data?.keyword || n.data?.keywords || n.data?.trigger || fl.flowData?.trigger || '').trim().toLowerCase();
                if (!kw) return false;
                if (kw.includes('*') || kw === 'any') return true;
                return kw.split(/[,/|]+/).map(k => k.trim()).filter(Boolean).some(k => incomingTextLower === k || cleanedTriggerMsg === k || (k.includes(' ') ? cleanedTriggerMsg.includes(k) : cleanedTriggerWords.includes(k)));
              }));
            }
            const isTriggerWord = matchesCustomWaFlow || ['hi', 'hello', 'hey', 'start', 'menu', 'reset', 'restart', '0', '1', '2', 'property', 'collab', 'offer', 'price'].some(k => cleanedTriggerWords.includes(k)) || (user.autoReplies && user.autoReplies.some(r => r.triggerWord && incomingTextLower.includes(r.triggerWord.toLowerCase())));

            if (isTriggerWord && currentLeadCheck && currentLeadCheck.isAiPaused) {
              console.log(`▶️ [Webhook] Keyword/Flow trigger received for ${fromNumber}. Auto-unpausing lead and activating automation flow.`);
              await Lead.updateOne({ _id: currentLeadCheck._id }, { $set: { isAiPaused: false, aiPausedUntil: null } });
            } else if (currentLeadCheck && currentLeadCheck.isAiPaused && currentLeadCheck.aiPausedUntil > new Date()) {
              console.log(`⏸️ [Webhook] Human has taken over the chat for ${fromNumber}. AI is currently paused. Skipping AI reply.`);
              continue;
            } else if (currentLeadCheck && currentLeadCheck.isAiPaused) {
              await Lead.updateOne({ _id: currentLeadCheck._id }, { $set: { isAiPaused: false, aiPausedUntil: null } });
            }

            // 🚀 DIRECT NUMERIC / KEYWORD BUSINESS DIVISION SWITCHER (1, 2, DealClose, NewPropertyHub, Property)
            const incomingClean = incomingTextLower.trim();
            let directSwitchTarget = null;
            if (['1', 'dealclose', 'dealcloseai', 'dealcloseai.in'].includes(incomingClean)) {
              directSwitchTarget = 'main';
            } else if (['2', 'newpropertyhub', 'newpropertyhub.in', 'property', 'properties', 'real estate'].includes(incomingClean) && user.workspaces && user.workspaces.length > 0) {
              directSwitchTarget = user.workspaces[0]._id.toString();
            }

            // Custom active Flow Builder triggers always take priority over the fallback division switcher
            let hasExplicitCustomFlowForSwitchInput = false;
            if (directSwitchTarget && (!currentLeadCheck || !currentLeadCheck.activeFlowState || !currentLeadCheck.activeFlowState.flowId)) {
              const activeSwitchFlows = await Flow.find({
                userId: user._id,
                platform: { $ne: 'instagram' },
                name: { $not: /instagram collab|instagram flow/i },
                isActive: { $ne: false }
              }).lean();
              hasExplicitCustomFlowForSwitchInput = activeSwitchFlows.some((fl) =>
                Boolean(findMatchingTriggerNode(fl, incomingTextLower, { allowWildcard: false, allowBusinessSelected: false }))
              );
            }

            if (directSwitchTarget && !hasExplicitCustomFlowForSwitchInput && (!currentLeadCheck || !currentLeadCheck.activeFlowState || !currentLeadCheck.activeFlowState.flowId)) {
              const updatedLead = await Lead.findOneAndUpdate(
                { phoneNumber: fromNumber, userId: user._id },
                { $set: { lastSelectedWorkspaceId: directSwitchTarget, isAiPaused: false } },
                { upsert: true, new: true }
              );
              const branchFlowRan = await tryRunBranchBusinessSelectedFlow({
                targetWsId: directSwitchTarget,
                fromNumber,
                leadDoc: updatedLead || currentLeadCheck,
                msgId
              });
              if (branchFlowRan) {
                continue;
              }
              const wsDetails = getWorkspaceDetails(user, directSwitchTarget);
              const displayName = (currentLeadCheck && currentLeadCheck.name && !currentLeadCheck.name.startsWith('User ')) ? ` ${currentLeadCheck.name.split(' ')[0]}` : '';
              const isRealEstate = (wsDetails.name && /property|real estate|estate|housing|plot/i.test(wsDetails.name)) || (wsDetails.type === 'real_estate');

              if (isRealEstate) {
                try {
                  const listPayload = {
                    type: 'list',
                    header: { type: 'text', text: `🏢 ${wsDetails.name}` },
                    body: { text: `Welcome${displayName ? ' back' : ''} to *${wsDetails.name}*!\n\nIndia's smart property platform. How can we assist you today?${formatSocialLinksText(wsDetails)}` },
                    footer: { text: 'Select an option below' },
                    action: {
                      button: 'Select Service 📋',
                      sections: [
                        {
                          title: 'Property Options',
                          rows: [
                            { id: 'opt_buy_prop', title: '🔍 Buy Property', description: 'Flats, plots, villas & commercial' },
                            { id: 'opt_sell_prop', title: '📝 List / Sell Property', description: 'Post your property for verified buyers' },
                            { id: 'opt_rent_prop', title: '🔑 Rent Property', description: 'Find rentals or list tenant property' },
                            { id: 'opt_site_visit', title: '🚗 Book Site Visit', description: 'Schedule physical or virtual tour' }
                          ]
                        }
                      ]
                    }
                  };
                  await whatsappService.sendInteractiveMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, listPayload);
                  await Message.create({ userId: user._id, workspaceId: directSwitchTarget, customerPhone: fromNumber, channel: 'whatsapp', messageText: `🏢 Welcome to ${wsDetails.name}! [Interactive Menu: Buy / Sell / Rent / Site Visit]`, direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
                  continue;
                } catch (interactiveErr) {
                  console.warn(`⚠️ [Interactive Direct Switch Failed]:`, interactiveErr.message);
                }
              }

              const switchConfirmMsg = `Welcome${displayName ? ' back' : ''} to *${wsDetails.name}*! 🏢\n\nHow can we assist you today?\n\n1️⃣ *Buy Property*\n2️⃣ *List / Sell Property*\n3️⃣ *Rent Property*\n4️⃣ *Book Site Visit*\n\nFeel free to ask about our properties, catalog, pricing, or services.${formatSocialLinksText(wsDetails)}`;
              
              if (shouldSkipWaBotReply()) continue;
              await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, switchConfirmMsg);
              await recordWaBotReply();
              await Message.create({ userId: user._id, workspaceId: directSwitchTarget, customerPhone: fromNumber, channel: 'whatsapp', messageText: switchConfirmMsg, direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
              continue;
            }

            // 🚀 ZERO-COST AI FEEDBACK CAPTURE (Catching 1-5 Ratings)
            if (currentLeadCheck && currentLeadCheck.awaitingFeedback) {
              const ratingMatch = incomingText.match(/^[1-5]$/);
              if (ratingMatch || incomingTextLower.includes('star')) {
                const ratingStr = ratingMatch ? ratingMatch[0] : (incomingText.match(/[1-5]/) ? incomingText.match(/[1-5]/)[0] : '5');
                const rating = parseInt(ratingStr);
                const logMsg = `[Customer Feedback] Rated AI Assistant: ${rating} Stars ⭐`;
                
                const existingNotes = currentLeadCheck.notes || "";
                await Lead.updateOne({ _id: currentLeadCheck._id }, { 
                  $set: { awaitingFeedback: false, aiFeedbackScore: rating, notes: existingNotes ? `${existingNotes}\n${logMsg}` : logMsg }
                }, { strict: false });
                
                let replyMsg = `Thank you for your feedback (${rating} ⭐)! We are constantly learning to serve you better. Have a great day!`;
                
                // 🚀 SMART UPSELL: If they gave 4 or 5 stars, ask for a Google Review!
                const activeWs = getWorkspaceDetails(user, currentLeadCheck.lastSelectedWorkspaceId);
                const googleReviewLink = activeWs.googleReview || user.digitalCardConfig?.googleReview;
                if (rating >= 4 && googleReviewLink) {
                   replyMsg = `Thank you for the amazing ${rating}⭐ rating! 🎉\n\nSince you had a great experience, it would mean the world to us if you could take 10 seconds to rate our business on Google:\n${googleReviewLink}\n\nHave a wonderful day! 🙏`;
                }

                await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, replyMsg);
                await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: replyMsg, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
                continue; // 🚀 Skip AI completely to save tokens!
              } else {
                // Not a rating, just turn off the flag and process normally via AI
                await Lead.updateOne({ _id: currentLeadCheck._id }, { $set: { awaitingFeedback: false } }, { strict: false });
              }
            }

            // ==========================================================
            // 🚀 NEW: FLOW EXECUTION ENGINE (Stateful Automation System)
            // ==========================================================
            let flowReplyHandled = false;
            
            // 🚀 NEW: Dynamic Variable Replacer (e.g. {{name}})
            const formatFlowMsg = (text) => {
              if (!text) return "";
              let cName = (currentLeadCheck && currentLeadCheck.name && !currentLeadCheck.name.startsWith('User ')) ? currentLeadCheck.name.split(' ')[0] : '';
              return text.replace(/\{\{name\}\}/gi, cName ? cName : 'there');
            };
            
            // Workspace routing for Flows (Selected workspace first, then main fallback, then explicit cross-branch keyword match)
            const workspaceIdToUse = (currentLeadCheck && currentLeadCheck.lastSelectedWorkspaceId) ? currentLeadCheck.lastSelectedWorkspaceId : workspaceId || 'main';
            const { mainWsOr, wsScopeFilter } = buildWaFlowScope(user, workspaceIdToUse);

            const baseFlowFilter = {
              userId: user._id,
              platform: { $ne: 'instagram' },
              name: { $not: /instagram collab|instagram flow/i },
              isActive: { $ne: false }
            };

            let userFlows = await Flow.find({ ...baseFlowFilter, ...wsScopeFilter }).sort({ updatedAt: -1 });
            if ((!userFlows || userFlows.length === 0) && workspaceIdToUse !== 'main') {
              // Fallback to main WhatsApp flows if active branch has zero WhatsApp flows configured
              userFlows = await Flow.find({
                ...baseFlowFilter,
                $or: mainWsOr
              }).sort({ updatedAt: -1 });
            }

            // Shared flow graph runner with cycle guard, Meta template dispatch, and single-turn reply cap
            const executeWaFlowSequence = async (flowDoc, startNodeId) => {
              return runWaFlowGraph({
                flowDoc,
                startNodeId,
                leadDoc: currentLeadCheck,
                fromNumber,
                msgId,
                effectiveWsId: (flowDoc?.workspaceId && flowDoc.workspaceId !== 'main') ? flowDoc.workspaceId : (effectiveWorkspaceId || workspaceId),
                isOwnerOrStaffMsg: isOwnerOrStaff
              });
            };

            // STEP 1: Check if customer is currently inside an active "Ask Question" Flow block
            if (currentLeadCheck && currentLeadCheck.activeFlowState && currentLeadCheck.activeFlowState.flowId) {
              const activeFlow = userFlows.find(f => f._id.toString() === currentLeadCheck.activeFlowState.flowId) || await Flow.findOne({ _id: currentLeadCheck.activeFlowState.flowId, isActive: { $ne: false } });
              if (activeFlow && activeFlow.flowData) {
                const nodes = activeFlow.flowData.nodes || [];
                const edges = activeFlow.flowData.edges || [];
                const questionNode = nodes.find(n => n.id === currentLeadCheck.activeFlowState.nodeId);

                if (questionNode) {
                   let chosenEdge = null;
                   
                   if (questionNode.type === 'askQuestion') {
                       if (questionNode.data.replyType === 'open') {
                         // 🚀 SYSTEM ZERO-COST PARSER: Extract Name/City without AI!
                         const existingNotes = currentLeadCheck.notes || "";
                         const newNote = `Flow Answer (${questionNode.data.question}): ${incomingText}`;
                         let setPayload = { notes: existingNotes ? `${existingNotes}\n${newNote}` : newNote };
                         const qText = (questionNode.data.question || '').toLowerCase();
                         
                         if (qText.includes('name') && qText.includes('city')) {
                             const parts = incomingText.split(/[\s,]+/);
                             const idMatch = currentLeadCheck.name ? currentLeadCheck.name.match(/(?:#|ID: )\d+/) : null;
                             const seqId = idMatch ? idMatch[0].replace('ID: ', '#') : `#${fromNumber.slice(-4)}`;
                             if (parts.length >= 2) {
                                 setPayload.name = `${parts[0]} (${seqId})`;
                                 setPayload.city = parts.slice(1).join(' ');
                             } else {
                                 setPayload.name = `${incomingText.trim()} (${seqId})`;
                             }
                         } else if (qText.includes('name') && incomingText.length < 50) {
                             const idMatch = currentLeadCheck.name ? currentLeadCheck.name.match(/(?:#|ID: )\d+/) : null;
                             const seqId = idMatch ? idMatch[0].replace('ID: ', '#') : `#${fromNumber.slice(-4)}`;
                             setPayload.name = `${incomingText.trim()} (${seqId})`;
                         } else if ((qText.includes('city') || qText.includes('location')) && incomingText.length < 50) {
                             setPayload.city = incomingText.trim();
                         }
                         if (qText.includes('email') && incomingText.includes('@')) {
                             setPayload.email = incomingText.trim();
                         }
                         
                         await Lead.updateOne({ _id: currentLeadCheck._id }, { $set: setPayload }, { strict: false });
                         chosenEdge = edges.find(e => e.source === questionNode.id && e.sourceHandle === 'replied') || edges.find(e => e.source === questionNode.id);
                       } else {
                         // Yes / No Choice Evaluator
                         if (['yes', 'y', 'ha', 'haan', 'han'].includes(incomingTextLower)) {
                           chosenEdge = edges.find(e => e.source === questionNode.id && e.sourceHandle === 'yes');
                         } else if (['no', 'n', 'na', 'nahi', 'nahin'].includes(incomingTextLower)) {
                           chosenEdge = edges.find(e => e.source === questionNode.id && e.sourceHandle === 'no');
                         } else {
                           chosenEdge = edges.find(e => e.source === questionNode.id && e.sourceHandle === 'other');
                         }
                       }
                    } else if (questionNode.type === 'menu') {
                        const incLower = incomingText.toLowerCase().trim();
                        const optMatches = (optText, input) => {
                          if (!optText || !input) return false;
                          const o = optText.toLowerCase().replace(/[^\w\s]/gi, '').trim();
                          const inp = input.toLowerCase().replace(/[^\w\s]/gi, '').trim();
                          return o === inp || inp.includes(o) || o.includes(inp) || o.split(/\s+/).some(w => w.length >= 3 && inp.includes(w));
                        };

                        if (optMatches(questionNode.data.opt1, incLower) || incLower === '1' || incLower.includes('buy') || incLower.includes('flow_opt_0') || incLower.includes('opt_0') || incLower.includes('opt_buy')) {
                          chosenEdge = edges.find(e => e.source === questionNode.id && (e.sourceHandle === 'opt_0' || e.sourceHandle === 'opt1' || e.sourceHandle === 'opt_buy'));
                        } else if (optMatches(questionNode.data.opt2, incLower) || incLower === '2' || incLower.includes('sell') || incLower.includes('list') || incLower.includes('flow_opt_1') || incLower.includes('opt_1') || incLower.includes('opt_sell')) {
                          chosenEdge = edges.find(e => e.source === questionNode.id && (e.sourceHandle === 'opt_1' || e.sourceHandle === 'opt2' || e.sourceHandle === 'opt_sell'));
                        } else if (optMatches(questionNode.data.opt3, incLower) || incLower === '3' || incLower.includes('visit') || incLower.includes('tour') || incLower.includes('flow_opt_2') || incLower.includes('opt_2') || incLower.includes('opt_visit')) {
                          chosenEdge = edges.find(e => e.source === questionNode.id && (e.sourceHandle === 'opt_2' || e.sourceHandle === 'opt3' || e.sourceHandle === 'opt_visit'));
                        } else {
                          chosenEdge = edges.find(e => e.source === questionNode.id);
                        }
                    }
                   // Clear the waiting state since user has replied
                   await Lead.updateOne({ _id: currentLeadCheck._id }, { $unset: { activeFlowState: 1 } }, { strict: false });

                   if (chosenEdge?.target) {
                     flowReplyHandled = await executeWaFlowSequence(activeFlow, chosenEdge.target);
                   }
                }
              }
            }

            // STEP 2: Check for Keyword Triggers (Active workspace first, then cross-branch explicit keyword fallback)
            if (!flowReplyHandled) {
              for (const flow of userFlows) {
                if (!flow.flowData || flow.isActive === false) continue;
                const matchedTrigger = findMatchingTriggerNode(flow, incomingTextLower, {
                  allowWildcard: true,
                  allowBusinessSelected: false
                });
                if (matchedTrigger) {
                  const nextEdge = (flow.flowData.edges || []).find(e => e.source === matchedTrigger.id);
                  if (!nextEdge?.target) continue;
                  console.log(`[Flow Engine] 🚀 Trigger matched in Flow: ${flow.name} (workspace: ${flow.workspaceId || 'main'})`);
                  const executed = await executeWaFlowSequence(flow, nextEdge.target);
                  if (executed) {
                    flowReplyHandled = true;
                    break;
                  }
                }
              }

              // Cross-branch explicit keyword fallback: if customer typed a keyword owned by a branch flow
              // (without first running the branch switch menu), trigger that branch flow & bind lead workspace!
              if (!flowReplyHandled) {
                const scopedIds = (userFlows || []).map((f) => f._id);
                const otherBranchFlows = await Flow.find({
                  ...baseFlowFilter,
                  ...(scopedIds.length > 0 ? { _id: { $nin: scopedIds } } : {})
                }).sort({ updatedAt: -1 });

                for (const flow of otherBranchFlows) {
                  const matchedTrigger = findMatchingTriggerNode(flow, incomingTextLower, {
                    allowWildcard: false,
                    allowBusinessSelected: false
                  });
                  if (matchedTrigger) {
                    const nextEdge = (flow.flowData?.edges || []).find((e) => e.source === matchedTrigger.id);
                    if (!nextEdge?.target) continue;
                    console.log(`[Flow Engine] 🏢 Cross-branch keyword trigger matched in Flow: ${flow.name} (${flow.workspaceId || 'main'})`);
                    if (currentLeadCheck && flow.workspaceId && flow.workspaceId !== 'main') {
                      await Lead.updateOne(
                        { _id: currentLeadCheck._id },
                        { $set: { lastSelectedWorkspaceId: flow.workspaceId } }
                      );
                      currentLeadCheck.lastSelectedWorkspaceId = flow.workspaceId;
                    }
                    const executed = await executeWaFlowSequence(flow, nextEdge.target);
                    if (executed) {
                      flowReplyHandled = true;
                      break;
                    }
                  }
                }
              }
            }

            if (flowReplyHandled) {
              continue; // 🚀 Flow Engine handled this, Skip the Heavy AI!
            }
            // ==========================================================

            // 🚀 UNIVERSAL SWITCH & BUSINESS DIVISION SELECTOR (Keywords: menu, switch, 0, change, options, etc.)
            const menuWorkspaces = (user.workspaces || []).filter(w => w && w.name && w.name.trim() !== '' && w.excludeFromWhatsappMenu !== true);
            if ((['menu', 'switch', '0', 'change', 'options', 'divisions', 'home', 'stores'].includes(incomingTextLower) || 
                ((['hi', 'hello', 'hey', 'start'].includes(incomingTextLower)) && menuWorkspaces.length > 0 && !currentLeadCheck?.lastSelectedWorkspaceId)) && menuWorkspaces.length > 0) {
              if (shouldSkipWaBotReply()) continue;
              let menuRows = [
                { 
                  id: `workspace_default`, 
                  title: (user.businessName || "DealClose AI").substring(0, 24), 
                  description: (user.businessDescription || "Explore automations and CRM").length > 69 
                                ? (user.businessDescription || "Explore automations and CRM").substring(0, 69) + '...'
                                : (user.businessDescription || "Explore automations and CRM")
                }
              ];
              
              const wsRows = menuWorkspaces.map(w => ({
                id: `workspace_${w._id}`, 
                title: w.name.substring(0, 24), 
                description: (w.description || "Properties & Real Estate").length > 69
                              ? (w.description || "Properties & Real Estate").substring(0, 69) + '...'
                              : (w.description || "Properties & Real Estate")
              }));
              menuRows = [...menuRows, ...wsRows].slice(0, 10);

              const mainWs = getWorkspaceDetails(user, 'main');
              let bodyText = `Welcome to *${user.fullName || user.businessName || 'Our Business'}*! 🏢\n\nPlease select the business division you want to connect with:\n\n`;
              bodyText += `1️⃣ *${mainWs.name}*\n${mainWs.description}\n🌐 ${mainWs.website}\n\n`;
              
              menuWorkspaces.forEach((w, idx) => {
                const subWs = getWorkspaceDetails(user, w._id.toString());
                bodyText += `${idx + 2}️⃣ *${subWs.name}*\n${subWs.description}\n🌐 ${subWs.website || 'https://newpropertyhub.in'}\n\n`;
              });
              bodyText += `_Reply with 1, 2 or tap Select Business below:_`;

              const interactiveObj = {
                type: "list",
                header: { type: "text", text: `Welcome to ${user.fullName || user.businessName || 'Our Business'}` },
                body: { text: bodyText },
                footer: { text: "Powered by DealClose AI" },
                action: { button: "Select Business", sections: [{ title: "Our Divisions", rows: menuRows }] }
              };
              await whatsappService.sendInteractiveMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, interactiveObj);
              await recordWaBotReply();
              await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: "[Sent Interactive Main Menu]", direction: 'outgoing', status: 'sent', sentBy: 'auto-reply', expiresAt: getMessageExpiry(user, 'whatsapp') });
              continue; 
            }

            if (currentLeadCheck && currentLeadCheck.name && currentLeadCheck.name.startsWith('User ') && incomingText.length > 2 && incomingText.length < 60 && isNaN(incomingText)) {
              const extractedName = incomingText.trim();
              const newName = `${extractedName} (ID: ${fromNumber.slice(-4)})`;
              await Lead.updateOne({ _id: currentLeadCheck._id }, { $set: { name: newName } });
              const wsDetails = getWorkspaceDetails(user, currentLeadCheck.lastSelectedWorkspaceId);
              let responseMessage = `Thank you, ${extractedName.split(' ')[0]}! ✅ Your details are saved.\n\nHow can I assist you further today?`;
              if (wsDetails.id === 'main' && user.businessName && user.businessName.toLowerCase().includes('dealclose')) {
                 responseMessage = `Thanks ${extractedName.split(' ')[0]}! ✅\n\nI am ${wsDetails.aiName}. I can automate your WhatsApp, Instagram, and Voice Calls to save your time & money.\n\nWould you like to:\n1️⃣ Start a 14-Day Free Trial\n2️⃣ Know more about features\n3️⃣ See Pricing (Reply with number)`;
              } else if (wsDetails.id !== 'main') {
                 responseMessage = `Thanks ${extractedName.split(' ')[0]}! ✅\n\nWelcome to *${wsDetails.name}*! How can we assist you with properties, projects, or listings today?`;
              }
              
              responseMessage += formatSocialLinksText(wsDetails);

              await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, responseMessage);
              await Message.create({ userId: user._id, workspaceId: wsDetails.id, customerPhone: fromNumber, channel: 'whatsapp', messageText: responseMessage, direction: 'outgoing', status: 'sent', sentBy: 'system', expiresAt: getMessageExpiry(user, 'whatsapp') });
              continue; 
            }

            const autoReplyRule = (user.autoReplies || []).find(r => incomingText.toLowerCase() === r.triggerWord.toLowerCase());

            if (autoReplyRule) {
              responseMessage = autoReplyRule.replyMessage;
              repliedBy = 'auto-reply';
            } else {
              const freeTestNumbers = ['919876543210', '918888888888'];
              const isFreeTestUser = freeTestNumbers.includes(fromNumber);
              
              const isAiEnabled = user.aiAgentEnabled !== false && user.whatsappAiReplyEnabled !== false;
              const hasTrainingData = user.businessDescription && user.businessDescription.trim().length > 10;
              
              // Auto-Review Links (Bina AI ke fallback message me isolated links jodna)
              const activeFallbackWs = getWorkspaceDetails(user, currentLeadCheck?.lastSelectedWorkspaceId);
              let autoLinks = "";
              if (activeFallbackWs.googleReview || activeFallbackWs.instagram || activeFallbackWs.website) {
                autoLinks = "\n\n---\n*While you wait, connect with us:*";
                if (activeFallbackWs.website) autoLinks += `\n🌐 Website: ${activeFallbackWs.website}`;
                if (activeFallbackWs.instagram) autoLinks += `\n📸 Instagram: ${activeFallbackWs.instagram}`;
                if (activeFallbackWs.facebook) autoLinks += `\n📘 Facebook: ${activeFallbackWs.facebook}`;
                if (activeFallbackWs.youtube) autoLinks += `\n▶️ YouTube: ${activeFallbackWs.youtube}`;
                if (activeFallbackWs.googleReview) autoLinks += `\n⭐ Google Review: ${activeFallbackWs.googleReview}`;
              }

              if (!isAiEnabled || (user.aiCredits <= 0 && !isFreeTestUser)) {
                // AI completely disabled / No credits (Hardcoded standard message)
                responseMessage = "Thank you for your message! Our human team will get back to you shortly. 🙏" + autoLinks;
                repliedBy = 'system';
                
                // Send an Alert to the Business Owner if the limit just expired (and prevent spamming by setting to -1)
                if (user.aiCredits === 0 && user.ownerPhone) {
                  await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, user.ownerPhone, "🚨 *AI Limit Exhausted*\n\nAapka DealClose AI ka free trial (50 messages) khatam ho gaya hai. AI ne aapke customers ko automatically reply karna band kar diya hai.\n\nPlease apne dashboard se recharge karein taaki AI aage kaam kar sake.");
                  user.aiCredits = -1; 
                  await user.save();
                }
              } else if (!hasTrainingData) {
                // AI is enabled but user hasn't trained it yet (No AI hallucination allowed)
                responseMessage = "Thank you for reaching out! Our support team is currently reviewing your request and will assist you shortly. ⏳" + autoLinks;
                repliedBy = 'system';
              } else {
              // 🚀 FIX: Wrap the entire AI logic in a try-catch block.
              try {
                // Har SaaS User ka apna personal AI context! 
                let businessInfo = user.businessDescription || "a modern business";
                let ownerRules = user.aiRules || "Be polite, helpful, and professional.";
                
                let activeApiUrl = user.externalApiUrl;
                let activeApiToken = user.externalApiToken;
                let activeSearchUrl = user.externalApiSearchUrl;
                let activePostUrl = user.externalApiPostUrl;
                let activeBlogUrl = user.externalApiBlogUrl;
                let activeVisitUrl = user.externalApiVisitUrl;

                // Check if customer ne koi specific business select kiya tha
                const lead = await Lead.findOne({ phoneNumber: fromNumber, userId: user._id });
                if (lead && lead.lastSelectedWorkspaceId) {
                  const selectedWs = user.workspaces.find(ws => ws._id.toString() === lead.lastSelectedWorkspaceId);
                  if (selectedWs) {
                    console.log(`🧠 [AI Context] Using Workspace Brain: ${selectedWs.name}`);
                    businessInfo = selectedWs.businessDescription || businessInfo;
                    ownerRules = selectedWs.aiRules || ownerRules;
                    if (selectedWs.externalApiUrl) activeApiUrl = selectedWs.externalApiUrl;
                    if (selectedWs.externalApiToken) activeApiToken = selectedWs.externalApiToken;
                    if (selectedWs.externalApiSearchUrl) activeSearchUrl = selectedWs.externalApiSearchUrl;
                    if (selectedWs.externalApiPostUrl) activePostUrl = selectedWs.externalApiPostUrl;
                    if (selectedWs.externalApiBlogUrl) activeBlogUrl = selectedWs.externalApiBlogUrl;
                    if (selectedWs.externalApiVisitUrl) activeVisitUrl = selectedWs.externalApiVisitUrl;
                  }
                }

                // CHECK IF WE ALREADY KNOW THE CUSTOMER'S NAME
                const isNameKnown = lead && lead.name && !lead.name.startsWith('User ');
                const customerNameContext = isNameKnown ? lead.name : "Unknown";
                const customerNotesContext = lead && lead.notes ? lead.notes : "No previous history.";

                const targetWsId = (lead && lead.lastSelectedWorkspaceId) ? lead.lastSelectedWorkspaceId : workspaceId;
                const activeLeadWs = getWorkspaceDetails(user, targetWsId);
                const effectiveAiName = activeLeadWs.aiName || 'DealClose AI';
                const businessDisplayName = activeLeadWs.name || 'our business';

                let aiContext = `You are "${effectiveAiName}", the official AI sales & customer support representative for "${businessDisplayName}".
When introducing yourself or greeting customers, refer to yourself as "${effectiveAiName}".
Business details: ${businessInfo}.

STRICT OWNER RULES:
${ownerRules}

CUSTOMER INFO:
Name: ${customerNameContext}
Phone: ${fromNumber}
City: ${lead?.city || 'Unknown'}
Customer History/Notes: ${customerNotesContext}
Captured Property / Form Data: ${JSON.stringify(lead?.customFields ? Object.fromEntries(lead.customFields) : {})}

CRITICAL BEHAVIOR RULES:
1. Greet the customer warmly and introduce yourself as "${effectiveAiName}" from "${businessDisplayName}" if this is the start of the conversation.
2. Review the Customer History/Notes and Captured Property / Form Data. Use all previously collected details (like Name, City, Property Type, BHK, Budget, Location) to personalize your reply without re-asking what the customer already told us.
3. Be EXTREMELY concise, fast, and to the point. Do not write long paragraphs.
4. Do NOT engage in irrelevant, personal, or non-business small talk.
5. ALWAYS use the 'send_whatsapp_menu' tool for multiple-choice questions.
6. LEAD CAPTURE: If the user provides new details, use the 'update_customer_profile' tool.
7. REAL ESTATE & SITE VISITS: If the customer is looking to Buy or Rent, use 'search_real_estate_properties' to show top matching properties with prices, then offer to book a Site Visit via 'schedule_property_visit'. If the customer is listing/selling a property, guide them and ask any remaining missing specs/photos.
If you don't know the answer, use the 'escalate_to_staff' tool.`;
                
                // Fair Usage Policy: If 80% of the 1000 credit pack is consumed (<= 200 left), force shorter replies
                if (user.aiCredits > 0 && user.aiCredits <= 200) {
                  aiContext += "\n\n⚠️ BUDGET LIMIT ACTIVE: Provide short answers (1-2 sentences max), but ALWAYS ensure the sentence finishes completely.";
                }
                
                // 🚀 SAAS ADMIN OVERRIDE (For DealClose AI's own WhatsApp Number when main workspace is active)
                if (activeLeadWs.id === 'main' && user.businessName && user.businessName.toLowerCase().includes('dealclose')) {
                    const customerNameContext = lead && !lead.name.startsWith('User ') ? lead.name : 'Unknown User';
                    const customerDetailsContext = lead && lead.notes ? lead.notes : 'Unknown';

                    aiContext = `You are "${effectiveAiName}", a world-class AI Sales & Marketing Automation expert.
                    The user messaging you is a potential client for our SaaS platform.
                    
                    CUSTOMER DETAILS EXTRACTED SO FAR:
                    Name: ${customerNameContext}
                    City/Business Info: ${customerDetailsContext}
                    
                    YOUR GOAL: 
                    1. Greet the user WARMLY using their name (if known). If their business or city is known, mention specifically how ${effectiveAiName} can automate THEIR type of business (e.g., "Since you are in Real Estate in Delhi, we can set up Lead Capture flows...").
                    2. If you don't know their business, politely ask what business they run so you can suggest the right automation.
                    3. Explain the simple onboarding: Once they create an account, they just need to connect their Meta WhatsApp API keys (Access Token, Phone ID, and WABA ID).
                    4. Highlight the 14-Day Free Trial! Tell them they get full app access for 14 days. They can log in to explore the dashboard, or just provide their Meta keys to start WhatsApp automation instantly.
                    5. MAGIC ONBOARDING: Tell them that when they create an account, DealClose AI automatically builds and deploys a fully working Automation Flow (Influencer Collab or Lead Gen) based on their business type so they don't have to do any manual work. They can customize it in the Dashboard's Template Library!
                    
                    DEALCLOSE AI FEATURES TO PITCH:
                    1. WhatsApp & Instagram Automation (Auto-reply, Flow Builder, Lead Capture).
                    2. Multi-Staff Shared Inbox: Mention that multiple staff members can use just ONE WhatsApp number to manage high message volumes easily!
                    
                    PRICING TO PITCH:
                    - WhatsApp Solo (1 Business, 1 User): ₹199/mo
                    - WhatsApp Team (1 Business, Multi-Staff): ₹499/mo
                    - WhatsApp Multi-Brand (Multi-Business, Multi-Staff): ₹999/mo
                    - 🎁 SPECIAL OFFER: Tell them if they use the referral code 'AI499' during checkout/onboarding, they will get 3 MONTHS of subscription for just ₹499!
                    
                    CRITICAL RULES:
                    1. Always reply in the EXACT same language the user is speaking (Hindi, Hinglish, English).
                    2. NEVER cut off your message in the middle. Always provide a full, complete sentence.`;
                }
                
                const aiMessage = await aiService.generateAIResponseWithTools(incomingText, aiContext, "whatsapp", user.customWebhooks, user._id);
              
                if (aiMessage.tool_calls && aiMessage.tool_calls.length > 0) {
                  for (const toolCall of aiMessage.tool_calls) {
                    if (toolCall.function.name === "extract_lead_requirements") {
                      const leadData = JSON.parse(toolCall.function.arguments);
                      
                      const updateFields = { 
                        userId: user._id, 
                        createdBy: user._id,
                        source: leadData.category || 'WhatsApp AI', 
                        status: leadData.status ? leadData.status.toLowerCase() : "warm", 
                        notes: `Interested in: ${leadData.itemName} | Budget: ${leadData.budget}` 
                      };
                      
                      if (leadData.leadScore !== undefined) updateFields.leadScore = leadData.leadScore;
                      if (leadData.nextFollowUpDate) updateFields.nextFollowUpDate = new Date(leadData.nextFollowUpDate);
                      if (leadData.budget) updateFields.budget = leadData.budget;
                      if (leadData.customerType) updateFields.customerType = leadData.customerType;
                      
                      const updatedLead = await Lead.findOneAndUpdate({ phoneNumber: fromNumber, userId: user._id }, { $set: updateFields }, { returnDocument: 'after', upsert: true });
                      
                      googleSheetsController.appendLeadToSheet(user._id, updatedLead).catch(e => console.log('Sheets sync error:', e.message));
                      responseMessage = `Got it! I have noted your requirement for ${leadData.itemName}. Let me check our catalog and get back to you with the best options!`; // ✅ FIX: Added missing semicolon
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "search_catalog") {
                      const searchData = JSON.parse(toolCall.function.arguments);
                      const Catalog = require('../models/catalogModel');
                      
                      const items = await Catalog.find({ 
                        userId: user._id, 
                        $or: [
                          { name: { $regex: new RegExp(searchData.searchQuery, 'i') } },
                          { description: { $regex: new RegExp(searchData.searchQuery, 'i') } }
                        ]
                      }).limit(5);

                      if (items.length > 0) {
                        const catalogList = items.map(item => `*${item.name}* - ₹${item.price}\n${item.description || ''}`).join('\n\n');
                        responseMessage = `Here are the options I found for you:\n\n${catalogList}\n\nWould you like to know more about any of these or place an order?`;
                        await Lead.findOneAndUpdate(
                          { phoneNumber: fromNumber, userId: user._id },
                          { $push: { timeline: { eventType: 'Quotation Sent', description: `Shared catalog options for "${searchData.searchQuery}"`, timestamp: new Date() } } }
                        );
                      } else {
                        responseMessage = `I checked our catalog, but I couldn't find an exact match for "${searchData.searchQuery}". Please let me know if you are looking for something else.`;
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "search_external_catalog") {
                      const searchData = JSON.parse(toolCall.function.arguments);
                      const searchEndpoint = activeSearchUrl || activeApiUrl;
                      if (searchEndpoint) {
                        try {
                          const headers = {};
                          if (activeApiToken) {
                            headers['Authorization'] = `Bearer ${activeApiToken}`;
                            headers['x-api-key'] = activeApiToken;
                          }
                          const response = await axios.get(`${searchEndpoint}?query=${encodeURIComponent(searchData.searchQuery)}`, { headers });
                          const products = response.data.products || response.data.items || response.data.data || [];
                          
                          if (products.length > 0) {
                            const productList = products.slice(0, 3).map((p, i) => `*${i+1}. ${p.name || p.title}*\n💰 ₹${p.price}\n🔗 ${p.url || p.link || 'Link not available'}`).join('\n\n');
                            responseMessage = `Here are the top options from our website:\n\n${productList}\n\nWould you like to know more or add them to your cart?`;
                            await Lead.findOneAndUpdate(
                              { phoneNumber: fromNumber, userId: user._id },
                              { $push: { timeline: { eventType: 'Quotation Sent', description: `Shared external catalog for "${searchData.searchQuery}"`, timestamp: new Date() } } }
                            );
                          } else {
                            responseMessage = `I checked our store, but couldn't find an exact match for "${searchData.searchQuery}".`;
                          }
                        } catch (apiErr) {
                          console.error('External API Error:', apiErr.message);
                          responseMessage = `Oops! API connection me kuch dikkat aayi. Kripya check karein ki aapka URL (${searchEndpoint}) sahi hai ya nahi.\nError: ${apiErr.message}`;
                        }
                      } else {
                        responseMessage = `Maaf kijiye, Website Search API URL configured nahi hai. Kripya Dashboard Settings mein isey set karein.`;
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "trigger_outbound_call") {
                      const exotelNumber = process.env.EXOTEL_EXOPHONE; 
                      const webhookUrl = `${process.env.BASE_URL}/api/webhooks/voice`;
                      await callService.initiateCall(fromNumber, exotelNumber, webhookUrl);
                      responseMessage = "I am arranging a call for you right now. Please answer your phone in a few seconds.";
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "escalate_to_staff") {
                      const callData = JSON.parse(toolCall.function.arguments);
                      
                      // Add to knowledge gap training data
                      await User.findByIdAndUpdate(user._id, { $push: { trainingData: { question: callData.customerQuestion, status: 'unanswered', customerPhone: fromNumber } } });                      
                      
                      // Check what the owner wanted us to do (Fallback Rule)
                      if (user.fallbackAction === 'notify_owner' && user.ownerPhone) {
                        await whatsappService.sendTextMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, user.ownerPhone, `🚨 *AI Alert: Help Needed*\nCustomer (${fromNumber}) asked: "${callData.customerQuestion}".\nI didn't know the answer so I paused the chat. Please reply to them from the Dashboard!`);
                        responseMessage = "That's a great question! I'm not entirely sure about that yet, but I've notified the business owner directly. They will get back to you shortly.";
                      } else {
                        responseMessage = "That's a great question! I've asked the team to look into it. They will get back to you shortly.";
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "check_order_status") {
                      responseMessage = "Let me check the dispatch system for your number. Your order is currently being processed and will be shipped soon!";
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "update_customer_profile") {
                      const profileData = JSON.parse(toolCall.function.arguments);
                      const currentLeadForId = await Lead.findOne({ phoneNumber: fromNumber, userId: user._id });
                      const idMatch = currentLeadForId && currentLeadForId.name ? currentLeadForId.name.match(/(?:#|ID:\s*)(\d+)/i) : null;
                      const seqId = idMatch ? `#${idMatch[1]}` : `#${fromNumber.slice(-4)}`;
                      const newName = `${profileData.fullName || 'Customer'} ${seqId}`;
                      
                      const updateFields = { name: newName };
                      if (profileData.email) updateFields.email = profileData.email;
                      if (profileData.city) updateFields.city = profileData.city;
                      if (profileData.businessType) updateFields.businessType = profileData.businessType;
                      
                      // CRM Extra Fields Extracted by AI
                      if (profileData.status) updateFields.status = profileData.status.toLowerCase();
                      if (profileData.leadScore !== undefined) updateFields.leadScore = profileData.leadScore;
                      if (profileData.nextFollowUpDate) updateFields.nextFollowUpDate = new Date(profileData.nextFollowUpDate);
                      if (profileData.budget) updateFields.budget = profileData.budget;
                      if (profileData.customerType) updateFields.customerType = profileData.customerType;
                      
                      const aiLog = `[AI Assistant] Updated Profile - Name: ${profileData.fullName || 'N/A'}${profileData.city ? ', City: ' + profileData.city : ''}${profileData.email ? ', Email: ' + profileData.email : ''}`;

                      await Lead.findOneAndUpdate(
                        { phoneNumber: fromNumber, userId: user._id }, 
                        { $set: updateFields }
                      );
                      
                      responseMessage = `Thanks, ${profileData.fullName}! I've updated your profile. How can I help you today?`;
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "update_lead_status") {
                      const statusData = JSON.parse(toolCall.function.arguments);
                      // 🛠️ BUG FIX (critical, multi-tenant leak): the filter did not include userId,
                      // only the $set did. Mongo would find ANY lead across ALL businesses with this
                      // phoneNumber and re-assign its userId to the current business, hijacking it.
                      await Lead.findOneAndUpdate({ phoneNumber: fromNumber, userId: user._id }, { status: statusData.status, userId: user._id }, { returnDocument: 'after', upsert: true });
                      
                      // 🎯 META CONVERSIONS API SYNC
                      if ((statusData.status.toLowerCase() === 'converted' || statusData.status.toLowerCase() === 'won') && user.metaAdsConfig?.pixelId && user.metaAdsConfig?.accessToken) {
                         // Sync this converted lead back to Meta!
                         await metaAdsService.sendConversionEvent(user.metaAdsConfig.pixelId, user.metaAdsConfig.accessToken, fromNumber, 'Purchase');
                      }
                    } else if (toolCall.function.name === "request_star_review") {
                      const currentLeadWs = (lead && lead.lastSelectedWorkspaceId) ? lead.lastSelectedWorkspaceId : workspaceId;
                      const activeReviewWs = getWorkspaceDetails(user, currentLeadWs);
                      const discount = user.discountConfig || {};
                      let msg = `Thank you for your time! We'd love your support. 🙏\n\n⭐ *Please leave us a 5-Star Review:*\n${activeReviewWs.googleReview || user.digitalCardConfig?.googleReview || 'Link not configured'}\n\n📸 *Follow us on Instagram:*\n${activeReviewWs.instagram || 'Link not configured'}\n`;
                      if (activeReviewWs.youtube) {
                        msg += `▶️ *Subscribe on YouTube:*\n${activeReviewWs.youtube}\n`;
                      }
                      
                      if (discount.code && discount.percentage) {
                        msg += `\n🎁 *Special Offer for You!*\nShow the referral code *${discount.code}* on your next visit within ${discount.validityDays || 30} days to get *${discount.percentage}% OFF* your purchase!`;
                      }
                      
                      responseMessage = msg;
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "post_lead_to_connected_platform") {
                      const platformData = JSON.parse(toolCall.function.arguments);
                      try {
                        if (platformData.platformName.toLowerCase().includes('newpropertyhub') || activeApiUrl) {
                          const leadPayload = JSON.parse(platformData.leadDetails);
                          const leadEndpoint = activeApiUrl ? `${activeApiUrl.replace(/\/$/, '')}/api/properties/whatsapp-bot-lead` : 'https://newpropertyhub.in/api/properties/whatsapp-bot-lead';
                          
                          // Send lead directly to External CRM API
                          await axios.post(leadEndpoint, {
                            name: leadPayload.name || 'WhatsApp User',
                            phone: fromNumber,
                            city: leadPayload.city || 'Unknown',
                            source: 'DealClose AI WhatsApp'
                          }, { headers: { 
                            'x-api-key': activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024',
                            'Authorization': `Bearer ${activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024'}`
                          } });
                          
                          responseMessage = `✅ Aapki details humari property team ke paas NewPropertyHub par secure tarike se save ho gayi hain.\n\nKaisi property dekhna pasand karenge aap?`;
                        }
                      } catch (err) {
                        console.error('NPH Lead Sync Error:', err.message);
                        responseMessage = `Aapki details note kar li gayi hain! Ab batayein, aapko kis type ki property ki talash hai?`;
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "mark_lead_as_lost_and_share") {
                      const data = JSON.parse(toolCall.function.arguments);
                      // 🛠️ BUG FIX: added userId scope — previously this matched by phoneNumber alone
                      // and could mark another business's lead as 'lost'.
                      await Lead.findOneAndUpdate({ phoneNumber: fromNumber, userId: user._id }, { status: 'lost', notes: `Lost reason: ${data.reason}` });
                      const query = { _id: { $ne: user._id }, optInForSharedLeads: true, productCategories: { $regex: new RegExp(data.productCategory, 'i') } };
                      if (data.customerPinCode) query.servedPinCodes = data.customerPinCode;
                      const otherSellers = await User.find(query).limit(2);
                      if (otherSellers.length > 0) {
                        responseMessage = `I understand you don't want to proceed with us. However, we have other verified local sellers in your area for ${data.productCategory} who might have better rates. Would you like me to share their Vyapar links with you?`;
                        repliedBy = 'ai';
                      } else {
                        responseMessage = "No problem! Let me know if you change your mind in the future.";
                        repliedBy = 'ai';
                      }
                    } else if (toolCall.function.name === "create_saas_account") {
                      const accData = JSON.parse(toolCall.function.arguments);
                      const tempPassword = Math.random().toString(36).slice(-8); // Generate 8-char random password
                      
                      let existingUser = await User.findOne({ email: accData.email });
                      if (existingUser) {
                        responseMessage = `An account with the email ${accData.email} already exists! You can log in directly at dealcloseai.in.`;
                      } else {
                        const newUser = await User.create({
                          fullName: accData.fullName,
                          email: accData.email,
                          password: tempPassword,
                          businessDescription: accData.businessDescription,
                          aiCredits: 50 // 50 Free trial credits for customer chats
                        });
                        const frontendUrl = process.env.FRONTEND_URL || 'https://www.dealcloseai.in';
                        responseMessage = `🎉 *Congratulations ${accData.fullName}!* I have successfully created your DealClose AI account for '${accData.businessName}'.\n\n*Login URL:* ${frontendUrl}/login\n*Email:* ${accData.email}\n*Temporary Password:* ${tempPassword}\n\n⚠️ *Important:* Please log in and check your dashboard. (The "Change Password" feature is being added to Settings shortly!)`;
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "send_whatsapp_menu") {
                      const menuData = JSON.parse(toolCall.function.arguments);
                      const buttons = menuData.options.slice(0, 3).map((opt, idx) => ({
                        type: "reply",
                        reply: { id: `ai_btn_${idx}`, title: opt.substring(0, 20) }
                      }));
                      
                      const menuText = menuData.messageText.includes('🤖') ? menuData.messageText : `🤖 ` + menuData.messageText;

                      await whatsappService.sendInteractiveMessage(user.whatsappConfig.accessToken, user.whatsappConfig.phoneNumberId, fromNumber, {
                        type: "button",
                        body: { text: menuText },
                        action: { buttons }
                      });
                      
                      responseMessage = null; // Prevent sending duplicate text
                      repliedBy = 'ai'; // ✅ FIX: Added missing semicolon
                      await Message.create({ userId: user._id, customerPhone: fromNumber, channel: 'whatsapp', messageText: `[Interactive AI Question]: ${menuText}`, direction: 'outgoing', status: 'sent', sentBy: 'ai', expiresAt: getMessageExpiry(user, 'whatsapp') });
                    } else if (toolCall.function.name === "search_real_estate_properties") {
                      const searchData = JSON.parse(toolCall.function.arguments);
                      const propertiesEndpoint = activeSearchUrl || (activeApiUrl ? `${activeApiUrl.replace(/\/$/, '')}/api/properties` : 'https://newpropertyhub.in/api/properties');
                      try {
                        let apiUrl = searchData.lat && searchData.lng 
                          ? `${propertiesEndpoint}/nearby?lat=${searchData.lat}&lng=${searchData.lng}&radius=10`
                          : `${propertiesEndpoint}?keyword=${searchData.location || ''}&maxPrice=${searchData.maxPrice || ''}&propertyType=${searchData.propertyType || ''}`;
                        
                        const response = await axios.get(apiUrl, { headers: { 
                          'x-api-key': activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024',
                          'Authorization': `Bearer ${activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024'}`
                        } });
                        const properties = response.data.properties || response.data.data || []; 
                        
                        if (properties.length > 0) {
                          const propList = properties.slice(0, 3).map((p, i) => `*${i+1}. ${p.title}*\n💰 ₹${p.price}\n📍 ${p.city}\n🔗 https://newpropertyhub.in/property/${p._id}`).join('\n\n');
                          responseMessage = `Mujhe aapke liye kuch behtareen properties mili hain:\n\n${propList}\n\nKya aap inme se kisi property ki Site Visit book karna chahenge? Mujhe bas property number batayein!`;
                        } else {
                          responseMessage = `Maafi chahunga, filhal is criteria mein koi properties available nahi hain. Kya aap thoda budget ya location change karke dekhna chahenge?`;
                        }
                      } catch (apiErr) {
                        console.error('NPH API Error:', apiErr.message);
                        responseMessage = `Data fetch karne me error aayi. Aapka URL (${propertiesEndpoint}) connect nahi ho paa raha hai. \nError: ${apiErr.message}`;
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "list_real_estate_property") {
                      const propData = JSON.parse(toolCall.function.arguments);
                      const postEndpoint = activePostUrl || (activeApiUrl ? `${activeApiUrl.replace(/\/$/, '')}/api/properties/quick-post` : 'https://newpropertyhub.in/api/properties/quick-post');
                      try {
                        await axios.post(postEndpoint, {
                          ...propData,
                          clientPhone: fromNumber, 
                          source: 'DealClose AI WhatsApp'
                        }, { headers: { 
                          'x-api-key': activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024',
                          'Authorization': `Bearer ${activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024'}`
                        } });
                        responseMessage = `✅ Badhai ho! Aapki property *"${propData.title}"* NewPropertyHub par safaltapurvak list ho gayi hai!\n\nHumaare buyers ab ise dekh sakte hain. Koi inquiry aane par hum aapko turant WhatsApp par notify karenge.`;
                      } catch (apiErr) {
                         console.error('NPH Post Error:', apiErr.message);
                         responseMessage = `Property list karte waqt error aayi. Kripya check karein ki aapka Quick Post URL (${postEndpoint}) sahi se kaam kar raha hai.\nError: ${apiErr.message}`;
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "schedule_property_visit") {
                      const visitData = JSON.parse(toolCall.function.arguments);
                      const visitEndpointBase = activeVisitUrl || (activeApiUrl ? `${activeApiUrl.replace(/\/$/, '')}/api/properties` : 'https://newpropertyhub.in/api/properties');
                      const visitEndpoint = activeVisitUrl ? activeVisitUrl : `${visitEndpointBase}/${visitData.propertyId}/schedule-visit`;
                      try {
                        await axios.post(visitEndpoint, {
                          clientPhone: fromNumber,
                          visitDate: visitData.visitDate
                        }, { headers: { 
                          'x-api-key': activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024',
                          'Authorization': `Bearer ${activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024'}`
                        } });
                        responseMessage = `📅 Perfect! Aapki site visit *${visitData.visitDate}* ke liye book ho gayi hai. Property owner ko notify kar diya gaya hai. Vo jald hi aapse coordinate karenge!`;
                      } catch (apiErr) {
                         console.error('NPH Visit Error:', apiErr.message);
                         responseMessage = `Visit schedule karne me connection error aayi. URL: ${visitEndpoint}\nError: ${apiErr.message}`;
                      }
                      repliedBy = 'ai';
                    } else if (toolCall.function.name === "publish_blog") {
                      const blogData = JSON.parse(toolCall.function.arguments);
                      const blogEndpoint = activeBlogUrl || (activeApiUrl ? `${activeApiUrl.replace(/\/$/, '')}/api/posts/external-blog` : 'https://newpropertyhub.in/api/posts/external-blog');
                      try {
                        await axios.post(blogEndpoint, {
                          title: blogData.title,
                          content: blogData.content,
                          city: blogData.city || '',
                          source: 'DealClose AI WhatsApp',
                          authorPhone: fromNumber
                        }, { headers: { 
                          'x-api-key': activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024',
                          'Authorization': `Bearer ${activeApiToken || process.env.NPH_API_KEY || 'DealClose-Secret-Key-2024'}`
                        } });
                        responseMessage = `✅ Aapka blog post "${blogData.title}" website par live kar diya gaya hai! Maine AI-generated image aur us sheher ki properties bhi attach kar di hain.`;
                      } catch (apiErr) {
                         console.error('NPH Blog Post Error:', apiErr.message);
                         responseMessage = `Blog publish karte waqt error aayi. Kripya check karein ki Publish Blog URL (${blogEndpoint}) sahi hai.\nError: ${apiErr.message}`;
                      }
                      repliedBy = 'ai';
                    }
                  }
                } else {
                  responseMessage = aiMessage.content;
                }
              } catch (aiError) {
                console.error("❌ [AI API Error]:", aiError.message || aiError);
                responseMessage = "🙏 Maafi chahenge, abhi humara AI system thoda busy hai ya network issue hai. Hum jald hi aapse contact karenge!";
                repliedBy = 'system';
              } // End of AI try-catch block
              } 
            }

            if (responseMessage) {
              try {
                // 🤖 Automatically add Robot Emoji if the message is from AI and doesn't already have it
                if (repliedBy === 'ai' && !responseMessage.includes('🤖')) {
                  responseMessage = `🤖 ` + responseMessage;
                }

                if (shouldSkipWaBotReply()) {
                  console.log("🛑 [WA Turn-Taking] Suppressing duplicate reply to", fromNumber);
                  continue;
                }
                const sendOutRes = await whatsappService.sendTextMessage(activeWaToken, activeWaPhoneId, fromNumber, responseMessage);
                await recordWaBotReply();
                await Message.create({ userId: user._id, workspaceId: effectiveWorkspaceId || workspaceId, customerPhone: fromNumber, channel: 'whatsapp', messageText: responseMessage, direction: 'outgoing', status: 'sent', sentBy: repliedBy, wamid: sendOutRes?.messages?.[0]?.id, expiresAt: getMessageExpiry(user, 'whatsapp') });
                
                // 🚀 SMART DELAYED FEEDBACK: Only trigger if AI actually replied!
                if (repliedBy === 'ai') {
                  try {
                    if (automationQueue) await automationQueue.add('ask_feedback', { phone: fromNumber, userId: user._id }, { delay: 22 * 60 * 60 * 1000, jobId: `feedback_${user._id}_${fromNumber}` });
                  } catch(e) { console.error("Queue feedback error", e.message); }
                }
              } catch (sendError) {
                console.error("❌ [Send/Save Error]:", sendError.message);
              }
            }
          }
          } // End for (const msg of value.messages)
        }
        } // End for (const changes of entry.changes)
      }
    }
    return; // Request already acknowledged at the top
  } catch (error) {
    console.error('WhatsApp Webhook Error:', error);
    return; // Request already acknowledged at the top
  }
};

// @desc    Handle Meta App Deauthorization
// @route   POST /api/webhooks/meta-deauthorize
exports.handleMetaDeauthorize = async (req, res) => {
  try {
    console.log("➡️ [Meta Webhook] User deauthorized the app.");
    // Meta sends a signed_request in req.body. For MVP, we just acknowledge it.
    res.status(200).send("Deauthorization recorded");
  } catch (error) {
    console.error("Deauth Error:", error);
    res.status(500).send("Server Error");
  }
};

// @desc    Handle Meta Data Deletion Request
// @route   POST /api/webhooks/meta-data-deletion
exports.handleMetaDataDeletion = async (req, res) => {
  try {
    console.log("➡️ [Meta Webhook] Data deletion request received.");
    
    const frontendUrl = process.env.FRONTEND_URL || 'https://www.dealcloseai.in';
    res.status(200).json({
      url: `${frontendUrl}/data-deletion`, 
      confirmation_code: "DEL-" + Date.now()
    });
  } catch (error) {
    console.error("Data Deletion Error:", error);
    res.status(500).send("Server Error");
  }
};

exports.__flowHelpers = {
  buildWaFlowScope,
  findMatchingTriggerNode
};