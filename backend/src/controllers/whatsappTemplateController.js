const User = require('../models/userModel');
const Lead = require('../models/leadModel');
const Contact = require('../models/contactModel');
const Message = require('../models/messageModel');
const metaTemplateService = require('../services/metaTemplateService');

const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Prevent accidental double-click duplicate broadcast runs within 15 seconds
const activeBroadcastLocks = new Map();

const resolveWaConfig = (user, workspaceId) => {
  if (!user) return {};
  if (workspaceId && workspaceId !== 'main' && Array.isArray(user.workspaces)) {
    const ws = user.workspaces.find(w => w._id?.toString() === String(workspaceId) || w.name === workspaceId);
    if (ws?.whatsappConfig?.accessToken && (ws.whatsappConfig.wabaId || ws.whatsappConfig.phoneNumberId)) {
      return ws.whatsappConfig;
    }
  }
  return user.whatsappConfig || {};
};

// @desc    Get all templates from Meta for the logged-in user
// @route   GET /api/whatsapp/templates
exports.getTemplates = async (req, res) => {
    try {
        const userId = req.user?._id || req.user?.id;
        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized. Please login again.' });
        }

        const user = await User.findById(userId);
        const waConfig = resolveWaConfig(user, req.query?.workspaceId);

        if (!user || !waConfig?.wabaId || !waConfig?.accessToken) {
            // Instead of throwing an error, return an empty array to prevent frontend crashes
            return res.status(200).json([]);
        }

        const templates = await metaTemplateService.getTemplatesFromMeta(
            waConfig.wabaId,
            waConfig.accessToken
        );

        res.status(200).json(templates);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Error fetching templates from Meta API.' });
    }
};

// @desc    Submit a new template to Meta for approval
// @route   POST /api/whatsapp/templates
exports.createTemplate = async (req, res) => {
    try {
        const { templateData, workspaceId } = req.body;
        const userId = req.user?._id || req.user?.id;
        
        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized. Please login again.' });
        }

        const user = await User.findById(userId);
        const waConfig = resolveWaConfig(user, workspaceId || req.query?.workspaceId);

        if (!user || !waConfig?.wabaId || !waConfig?.accessToken) {
            return res.status(400).json({ message: 'WhatsApp Business Account ID (WABA ID) and Access Token are required.' });
        }

        const result = await metaTemplateService.submitTemplateToMeta(
            waConfig.wabaId,
            waConfig.accessToken,
            templateData
        );

        res.status(201).json(result);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: error.message || 'Error submitting template to Meta API.' });
    }
};

// @desc    Delete a template from Meta by name
// @route   DELETE /api/whatsapp/templates/:name
exports.deleteTemplate = async (req, res) => {
    try {
        const userId = req.user?._id || req.user?.id;
        const templateName = req.params.name;
        if (!userId) return res.status(401).json({ message: 'Unauthorized. Please login again.' });
        if (!templateName) return res.status(400).json({ message: 'Template name is required.' });

        const user = await User.findById(userId);
        const waConfig = resolveWaConfig(user, req.query?.workspaceId);
        if (!user || !waConfig?.wabaId || !waConfig?.accessToken) {
            return res.status(400).json({ message: 'WhatsApp Business Account ID (WABA ID) and Access Token are required.' });
        }

        const result = await metaTemplateService.deleteTemplateFromMeta(
            waConfig.wabaId,
            waConfig.accessToken,
            templateName
        );
        res.json({ success: true, result });
    } catch (error) {
        console.error('Delete template error:', error);
        res.status(500).json({ success: false, message: error.message || 'Failed to delete template.' });
    }
};

// @desc    Get Pre-Approved Industry Reusable Template Bank
// @route   GET /api/whatsapp/templates/industry
exports.getIndustryTemplates = async (req, res) => {
    try {
        const { industry = 'all' } = req.query;
        if (industry !== 'all' && metaTemplateService.INDUSTRY_TEMPLATES[industry]) {
            return res.json({ success: true, templates: metaTemplateService.INDUSTRY_TEMPLATES[industry] });
        }
        res.json({ success: true, templates: metaTemplateService.INDUSTRY_TEMPLATES });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Error fetching industry templates.' });
    }
};

// @desc    Get distinct Customer Broadcast Groups (tags) from Leads & Contacts
// @route   GET /api/whatsapp/templates/groups
exports.getBroadcastGroups = async (req, res) => {
    try {
        const userId = req.user?._id || req.user?.id;
        if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

        const { workspaceId } = req.query;
        const leadQuery = { userId, status: { $ne: 'deleted' } };
        if (workspaceId && workspaceId !== 'main') {
            leadQuery.lastSelectedWorkspaceId = workspaceId;
        }

        const [leads, contacts] = await Promise.all([
            Lead.find(leadQuery).select('tags phoneNumber phone').lean(),
            Contact.find({ userId }).select('tags phone phoneNumber').lean()
        ]);

        const groupMap = new Map();
        const addRecordTags = (rec) => {
            const rawPhone = String(rec?.phoneNumber || rec?.phone || '').replace(/\D/g, '').slice(-10);
            const recTags = Array.isArray(rec?.tags) ? rec.tags : [];
            recTags.forEach((rawTag) => {
                const tag = String(rawTag || '').trim();
                if (!tag || /^post_|^ig_comment|^public_comment/i.test(tag)) return;
                const key = tag.toLowerCase();
                if (!groupMap.has(key)) {
                    groupMap.set(key, { name: tag, phones: new Set(), totalCount: 0 });
                }
                const entry = groupMap.get(key);
                if (rawPhone) entry.phones.add(rawPhone);
                entry.totalCount += 1;
            });
        };

        (leads || []).forEach(addRecordTags);
        (contacts || []).forEach(addRecordTags);

        const groups = Array.from(groupMap.values())
            .map((g) => ({ name: g.name, count: g.phones.size || g.totalCount }))
            .sort((a, b) => b.count - a.count);

        res.json({ success: true, groups });
    } catch (error) {
        console.error('Get Broadcast Groups Error:', error);
        res.status(500).json({ success: false, message: 'Failed to load customer broadcast groups.' });
    }
};

// @desc    Send Approved Meta WhatsApp Template Broadcast to Filtered CRM Leads & Groups
// @route   POST /api/whatsapp/templates/broadcast
exports.sendTemplateBroadcast = async (req, res) => {
    const userId = req.user?._id || req.user?.id;
    const {
        templateName,
        languageCode = 'en_US',
        targetFilter = 'all',
        groupTag = '',
        groupTags = [],
        customVariables = {},
        workspaceId = 'main',
        headerMediaUrl = null
    } = req.body;
    const lockKey = `${userId}_${workspaceId}_${templateName}_${groupTag || 'all'}`;

    try {
        if (!templateName) {
            return res.status(400).json({ success: false, message: 'Template name is required.' });
        }

        const prevLockTime = activeBroadcastLocks.get(lockKey);
        if (prevLockTime && Date.now() - prevLockTime < 15000) {
            return res.status(429).json({ success: false, message: 'Broadcast already in progress. Duplicate send blocked.' });
        }
        activeBroadcastLocks.set(lockKey, Date.now());

        const user = await User.findById(userId);
        const waConfig = resolveWaConfig(user, workspaceId);
        if (!user || !waConfig?.phoneNumberId || !waConfig?.accessToken) {
            activeBroadcastLocks.delete(lockKey);
            return res.status(400).json({ success: false, message: 'WhatsApp Meta Cloud API is not connected. Please connect from Settings.' });
        }

        // Look up exact template metadata from Meta so language & {{N}} variable count match 100%
        let resolvedLanguage = languageCode;
        let expectedParamCount = null;
        if (waConfig.wabaId) {
            try {
                const allTemplates = await metaTemplateService.getTemplatesFromMeta(waConfig.wabaId, waConfig.accessToken);
                const matchedTpl = (allTemplates || []).find(t => t.name === templateName);
                if (matchedTpl) {
                    if (matchedTpl.status && matchedTpl.status !== 'APPROVED') {
                        activeBroadcastLocks.delete(lockKey);
                        return res.status(400).json({ success: false, message: `Template "${templateName}" abhi ${matchedTpl.status} hai. Meta se APPROVED hone ke baad hi bhej sakte hain.` });
                    }
                    if (matchedTpl.language) resolvedLanguage = matchedTpl.language;
                    expectedParamCount = metaTemplateService.countTemplateBodyParams(matchedTpl);
                }
            } catch (tplLookupErr) {
                console.warn('Template metadata lookup fallback:', tplLookupErr.message);
            }
        }

        const Lead = require('../models/leadModel');
        const Message = require('../models/messageModel');

        // 🎯 1. Target Filter + Custom Broadcast Group Tag Logic
        let leadQuery = { userId, status: { $ne: 'deleted' } };
        if (workspaceId && workspaceId !== 'main') leadQuery.lastSelectedWorkspaceId = workspaceId;

        if (targetFilter === 'new') leadQuery.status = 'new';
        else if (targetFilter === 'interested' || targetFilter === 'warm') leadQuery.status = { $in: ['interested', 'contacted', 'warm'] };
        else if (targetFilter === 'hot') leadQuery.status = { $in: ['proposal_sent', 'hot', 'site_visit_scheduled', 'negotiating'] };
        else if (targetFilter === 'converted') leadQuery.status = { $in: ['converted', 'won', 'closed'] };

        const requestedTags = [
            ...(groupTag && groupTag !== 'all' ? [String(groupTag).trim()] : []),
            ...(Array.isArray(groupTags) ? groupTags.map((t) => String(t || '').trim()) : [])
        ].filter(Boolean);

        if (requestedTags.length > 0) {
            const tagRegexes = requestedTags.map((t) => new RegExp(`^${escapeRegex(t)}$`, 'i'));
            leadQuery.tags = { $in: tagRegexes };
        }

        const matchedLeads = await Lead.find(leadQuery).limit(500);
        let targetLeads = [...matchedLeads];

        // Also include manually tagged Contacts when filtering by a Custom Broadcast Group (or 'all')
        if (targetLeads.length < 500) {
            const contactQuery = { userId };
            if (requestedTags.length > 0) {
                contactQuery.tags = { $in: requestedTags.map((t) => new RegExp(`^${escapeRegex(t)}$`, 'i')) };
            } else if (targetFilter && targetFilter !== 'all') {
                contactQuery.crmStage = targetFilter;
            }
            const matchedContacts = await Contact.find(contactQuery).limit(500 - targetLeads.length);
            targetLeads = [...targetLeads, ...matchedContacts];
        }

        if (!targetLeads || targetLeads.length === 0) {
            activeBroadcastLocks.delete(lockKey);
            return res.status(404).json({ success: false, message: `No leads found matching filter "${targetFilter}".` });
        }

        let sentCount = 0;
        let failCount = 0;
        let lastError = null;
        const seenPhones = new Set(); // Prevent sending twice to duplicate CRM rows for the same number

        // 🎯 2. Dispatch Bulk Messages with Exact Variable Count Matching
        for (const lead of targetLeads) {
            const rawRecipientPhone = lead.phoneNumber || lead.phone || '';
            const normalizedPhone = String(rawRecipientPhone).replace(/\D/g, '').slice(-10);
            if (!normalizedPhone || normalizedPhone.length < 10 || seenPhones.has(normalizedPhone)) {
                continue;
            }
            seenPhones.add(normalizedPhone);

            try {
                const customerName = lead.name ? lead.name.split(' (')[0] : 'Customer';
                const businessName = user.businessName || 'DealClose AI';

                const defaultVarPool = [
                    customerName,
                    businessName,
                    customVariables.price || customVariables.discount || 'Special Offer'
                ];
                const params = expectedParamCount === null
                    ? defaultVarPool
                    : defaultVarPool.slice(0, expectedParamCount);

                const sendRes = await metaTemplateService.sendTemplateMessage(
                    waConfig.phoneNumberId,
                    waConfig.accessToken,
                    rawRecipientPhone,
                    templateName,
                    resolvedLanguage,
                    params,
                    headerMediaUrl
                );

                sentCount++;
                const wamid = sendRes?.messages?.[0]?.id;

                await Message.create({
                    userId,
                    workspaceId,
                    customerPhone: rawRecipientPhone,
                    channel: 'whatsapp',
                    messageText: `[Broadcast Template: ${templateName}] -> Sent to ${customerName}`,
                    direction: 'outgoing',
                    status: 'sent',
                    sentBy: 'broadcast',
                    ...(wamid ? { wamid } : {})
                });

                await Lead.updateOne(
                    { _id: lead._id },
                    { $push: { timeline: { eventType: 'Template Broadcast Sent', description: `Received Meta Template: ${templateName}`, timestamp: new Date() } } }
                );
            } catch (err) {
                failCount++;
                lastError = err.message;
                console.warn(`[Broadcast Failed for ${lead.phoneNumber}]:`, err.message);
            }
        }

        res.json({
            success: sentCount > 0,
            message: sentCount > 0
                ? `Broadcast completed! Sent to ${sentCount} leads (${failCount} failed).`
                : `Broadcast failed for all recipients: ${lastError || 'Check Meta template status & parameters.'}`,
            stats: { target: seenPhones.size, sent: sentCount, failed: failCount }
        });
    } catch (error) {
        console.error('Broadcast Execution Error:', error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        setTimeout(() => activeBroadcastLocks.delete(lockKey), 3000);
    }
};