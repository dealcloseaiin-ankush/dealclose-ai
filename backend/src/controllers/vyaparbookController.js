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

function classifyVyaparBookContact(item, campaignType = 'debtors') {
  const name = String(item.name || 'Customer').trim();
  const rawType = String(item.partyType || '').toLowerCase();
  const rawCat = String(item.contactCategory || '').toLowerCase();
  const rawSrc = String(item.sourceType || '').toLowerCase();
  const currentBalance = parseFloat(item.currentBalance || item.balance || 0) || 0;

  if (rawSrc === 'quotation' || rawSrc === 'crm_lead' || rawType.includes('quotation') || rawType.includes('crmlead') || campaignType === 'quotations' || campaignType === 'leads' || campaignType === 'crm') {
    return 'quotation';
  }
  if (rawType.includes('supplier') || rawType.includes('vendor') || rawCat === 'supplier' || campaignType === 'suppliers') {
    return 'supplier';
  }
  if (rawCat === 'plumber' || rawType.includes('plumb') || name.toLowerCase().includes('plumb') || name.toLowerCase().includes('nal')) {
    return 'plumber';
  }
  if (rawCat === 'electrician' || rawType.includes('electr') || name.toLowerCase().includes('electr') || name.toLowerCase().includes('bijli')) {
    return 'electrician';
  }
  if (rawCat === 'contractor' || rawType.includes('contract') || name.toLowerCase().includes('thek')) {
    return 'contractor';
  }
  if (campaignType === 'debtors' || currentBalance > 0) {
    return 'udhar';
  }
  return 'customer';
}

async function upsertVyaparBookContact(item, { userId, workspaceId, campaignType, stats }) {
  const rawPhone = String(item.phone || item.mobile || item.alternatePhone || '').trim();
  const digits = rawPhone.replace(/\D/g, '');
  const cleanPhone = digits.length >= 10 ? digits.slice(-10) : '';
  const hasPhone = cleanPhone.length === 10;

  const name = String(item.name || 'Party').trim();
  const currentBalance = parseFloat(item.currentBalance || item.balance || 0) || 0;
  const dealAmount = parseFloat(item.totalAmount || currentBalance || 0) || 0;
  const partyId = String(item.partyId || item.id || '').trim();
  const quotationNumber = String(item.quotationNumber || '').trim();
  const demandDetails = String(item.demandDetails || item.items || '').trim();
  const sourceType = String(item.sourceType || '').trim();
  const aiContextSummary = String(item.aiContextSummary || '').trim();

  const contactType = classifyVyaparBookContact(item, campaignType);
  if (contactType === 'udhar') stats.udhar++;
  else if (contactType === 'supplier') stats.suppliers++;
  else if (contactType === 'quotation') stats.quotations++;
  else if (contactType === 'plumber') stats.plumbers++;
  else if (contactType === 'electrician') stats.electricians++;
  else stats.customers++;
  if (!hasPhone) stats.noPhone++;

  // Deduplicate cleanly even when VyaparBook party lacks a phone number
  let query;
  if (quotationNumber) {
    query = { userId, quotationNumber };
  } else if (partyId) {
    query = { userId, vyaparbookPartyId: partyId };
  } else if (hasPhone) {
    query = { userId, phoneNumber: { $regex: new RegExp(cleanPhone + '$') } };
  } else {
    query = { userId, name, contactType, accountingSoftware: 'VyaparBook ERP' };
  }

  const defaultSummary = contactType === 'supplier'
    ? `यह सप्लायर/वेंडर हैं (${name})। ${currentBalance > 0 ? `बैलेंस: ₹${currentBalance}` : 'हिसाब चुकता है।'}`
    : contactType === 'quotation'
      ? `यह कोटेशन / डिमांड लीड हैं (${name})${quotationNumber ? ` (#${quotationNumber})` : ''}। राशि: ₹${dealAmount}। ${demandDetails}`
      : (currentBalance > 0 ? `यह ग्राहक हैं (${name})। इन पर ₹${currentBalance} की उधारी बकाया है।` : '');

  const updateData = {
    name,
    phoneNumber: hasPhone ? cleanPhone : 'No Phone',
    contactType,
    dueAmount: contactType === 'quotation' ? 0 : currentBalance,
    dealValue: dealAmount,
    vyaparbookPartyId: partyId || null,
    vyaparbookSourceType: sourceType || campaignType,
    quotationNumber,
    demandDetails,
    aiContextSummary: aiContextSummary || defaultSummary,
    notes: aiContextSummary || demandDetails || `VyaparBook ERP - ${item.partyType || campaignType}`,
    accountingSoftware: 'VyaparBook ERP',
    lastSelectedWorkspaceId: workspaceId,
    isCallEnabled: hasPhone && contactType !== 'supplier',
    paymentStatus: contactType === 'quotation' ? 'pending' : (currentBalance > 0 ? 'pending' : 'paid'),
    callingBucket: (contactType === 'udhar' || contactType === 'quotation') ? 'today_queue' : 'fresh_pool'
  };

  const lead = await Lead.findOneAndUpdate(
    query,
    { $set: updateData, $setOnInsert: { createdBy: userId } },
    { upsert: true, new: true }
  );

  if (lead) stats.created++;
}

// 2. Sync Campaign Contacts from VyaparBook ERP
exports.syncCampaignContacts = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const {
      campaignType = 'full_erp',
      companyId,
      apiKey,
      minBalance = 1,
      workspaceId = 'main'
    } = req.body;

    console.log(`🚀 [VyaparBook Controller] Syncing campaign "${campaignType}" for User: ${userId}`);

    let stats = { total: 0, created: 0, updated: 0, udhar: 0, suppliers: 0, quotations: 0, plumbers: 0, electricians: 0, customers: 0, noPhone: 0 };

    if (campaignType === 'full_erp' || campaignType === 'bundle') {
      const bundle = await vyaparbookService.fetchFullBundle({
        companyId: companyId || undefined,
        apiKey: apiKey || undefined,
        minBalance: minBalance !== undefined ? minBalance : 1
      });
      const tagged = [
        ...bundle.debtors.map((c) => ({ item: c, src: 'debtors' })),
        ...bundle.suppliers.map((c) => ({ item: c, src: 'suppliers' })),
        ...bundle.quotationsAndLeads.map((c) => ({ item: c, src: 'quotations' }))
      ];
      stats.total = tagged.length;

      for (const entry of tagged) {
        await upsertVyaparBookContact(entry.item, {
          userId,
          workspaceId,
          campaignType: entry.src,
          stats
        });
      }

      console.log(`✅ [VyaparBook Full Sync] Total: ${stats.total} | Udhar: ${stats.udhar} | Vendors: ${stats.suppliers} | Quotations: ${stats.quotations} | NoPhone: ${stats.noPhone}`);
      return res.status(200).json({
        success: true,
        message: `VyaparBook Sync Complete: ${stats.udhar} Udhar, ${stats.suppliers} Vendors, ${stats.quotations} Quotations loaded (${stats.noPhone} bina phone ke hain — View/Edit possible)!`,
        campaignType,
        stats
      });
    }

    const result = await vyaparbookService.fetchContacts({
      type: campaignType,
      companyId: companyId || undefined,
      apiKey: apiKey || undefined,
      minBalance: minBalance !== undefined ? minBalance : (campaignType === 'debtors' ? 1 : 0)
    });

    const contacts = result.contacts || [];
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(200).json({
        success: true,
        message: `No active contacts found for campaign "${campaignType}" in VyaparBook ERP.`,
        count: 0,
        stats
      });
    }

    stats.total = contacts.length;
    for (const item of contacts) {
      await upsertVyaparBookContact(item, { userId, workspaceId, campaignType, stats });
    }

    console.log(`✅ [VyaparBook Sync Complete] Total: ${stats.total} | Udhar: ${stats.udhar} | Vendors: ${stats.suppliers} | Quotations: ${stats.quotations}`);

    return res.status(200).json({
      success: true,
      message: `Successfully synced ${stats.total} records from VyaparBook ERP (${campaignType})!`,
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
