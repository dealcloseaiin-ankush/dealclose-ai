const vyaparbookService = require('../services/vyaparbookService');
const Lead = require('../models/leadModel');
const User = require('../models/userModel');

/**
 * 🤖 VyaparBook ERP (Red Accounting) Controller
 * ====================================================================
 */

// 1. Get Integration Configuration
exports.getConfig = (req, res) => {
  try {
    const config = vyaparbookService.getConfig();
    res.status(200).json({ success: true, config });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// 2. Sync Campaign Contacts from VyaparBook ERP
exports.syncCampaignContacts = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const {
      campaignType = 'debtors',
      companyId,
      apiKey,
      minBalance = 1,
      workspaceId = 'main'
    } = req.body;

    console.log(`🚀 [VyaparBook Controller] Syncing campaign "${campaignType}" for User: ${userId}`);

    const result = await vyaparbookService.fetchContacts({
      type: campaignType,
      companyId: companyId || undefined,
      apiKey: apiKey || undefined,
      minBalance: minBalance !== undefined ? minBalance : 1
    });

    const contacts = result.contacts || [];
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(200).json({
        success: true,
        message: `No active contacts found for campaign "${campaignType}" in VyaparBook ERP.`,
        count: 0,
        contacts: []
      });
    }

    let stats = { total: contacts.length, created: 0, updated: 0, udhar: 0, plumbers: 0, electricians: 0, customers: 0 };

    for (const item of contacts) {
      const rawPhone = String(item.phone || item.mobile || item.alternatePhone || '').trim();
      const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10);
      if (cleanPhone.length < 10) continue;

      const name = String(item.name || 'Customer').trim();
      const currentBalance = parseFloat(item.currentBalance || item.balance || 0) || 0;
      const partyId = String(item.partyId || item.id || '').trim();
      const aiContextSummary = String(item.aiContextSummary || '').trim();
      const rawType = String(item.partyType || '').toLowerCase();

      // Categorize contact
      let contactType = 'customer';
      if (campaignType === 'debtors' || currentBalance > 0) {
        contactType = 'udhar';
        stats.udhar++;
      } else if (campaignType === 'tradesmen' || rawType.includes('plumb') || name.toLowerCase().includes('plumb') || name.toLowerCase().includes('nal')) {
        contactType = 'plumber';
        stats.plumbers++;
      } else if (rawType.includes('electr') || name.toLowerCase().includes('electr') || name.toLowerCase().includes('bijli')) {
        contactType = 'electrician';
        stats.electricians++;
      } else {
        contactType = 'customer';
        stats.customers++;
      }

      const query = { userId, phoneNumber: { $regex: new RegExp(cleanPhone + '$') } };
      const updateData = {
        name,
        contactType,
        dueAmount: currentBalance,
        vyaparbookPartyId: partyId,
        aiContextSummary: aiContextSummary || (currentBalance > 0 ? `यह ग्राहक हैं (${name})। इन पर ₹${currentBalance} की उधारी बकाया है।` : ''),
        notes: aiContextSummary || `VyaparBook ERP - ${item.partyType || campaignType}`,
        accountingSoftware: 'VyaparBook ERP',
        lastSelectedWorkspaceId: workspaceId,
        paymentStatus: currentBalance > 0 ? 'pending' : 'paid',
        // Auto-assign to Today's Active Queue for debtor recovery
        callingBucket: (campaignType === 'debtors' || currentBalance > 0) ? 'today_queue' : 'fresh_pool'
      };

      const lead = await Lead.findOneAndUpdate(
        query,
        { $set: updateData, $setOnInsert: { createdBy: userId } },
        { upsert: true, new: true }
      );

      if (lead) stats.created++;
    }

    console.log(`✅ [VyaparBook Sync Complete] Total: ${stats.total} | Udhar: ${stats.udhar} | Plumbers: ${stats.plumbers}`);

    return res.status(200).json({
      success: true,
      message: `Successfully synced ${stats.total} contacts from VyaparBook ERP (${campaignType})!`,
      campaignType,
      stats
    });
  } catch (err) {
    console.error('❌ [VyaparBook Sync Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// 3. Pre-Call Live Eligibility Check
exports.checkCallEligibility = async (req, res) => {
  try {
    const { phone } = req.query;
    if (!phone) {
      return res.status(400).json({ success: false, message: 'Phone number is required' });
    }

    const eligibility = await vyaparbookService.checkCallEligibility(phone);
    return res.status(200).json(eligibility);
  } catch (err) {
    console.error('❌ [VyaparBook Eligibility Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// 4. Post-Call Log Forwarder
exports.logCall = async (req, res) => {
  try {
    const { partyId, quotationId, phone, callOutcome, followUpDays, nextFollowUpDate, promisedAmount, notes } = req.body;
    const result = await vyaparbookService.logCallResult({
      partyId,
      quotationId,
      phone,
      callOutcome,
      followUpDays,
      nextFollowUpDate,
      promisedAmount,
      notes
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('❌ [VyaparBook Post Call Log Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};
