const vyaparbookService = require('../services/vyaparbookService');
const Lead = require('../models/leadModel');
const User = require('../models/userModel');
const GatewayDevice = require('../models/gatewayDeviceModel');
const { placePlivoOutboundCall } = require('./plivo.webhook.controller');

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

const verifyBridgeApiKey = (req) => {
  const incomingKey = String(req.headers['x-api-key'] || req.body?.apiKey || '').trim();
  const expectedKey = String(process.env.DEALCLOSE_BRIDGE_SECRET || vyaparbookService.getApiKey()).trim();
  return Boolean(incomingKey && incomingKey === expectedKey);
};

const resolveVyaparBookBridgeOwner = async (userEmail = '') => {
  let owner = null;
  if (userEmail) {
    owner = await User.findOne({ email: String(userEmail).toLowerCase().trim() }).select('_id email businessName').lean();
  }
  if (!owner) {
    owner = await User.findOne({
      $or: [{ email: 'ankush.bani@gmail.com' }, { email: 'dealcloseai.in@gmail.com' }, { role: 'owner' }]
    }).sort({ createdAt: 1 }).select('_id email businessName').lean();
  }
  return owner;
};

const applyVyaparBookAutoSyncEvent = async (item, ownerId, workspaceId = 'main') => {
  const eventType = String(item.eventType || 'party_updated').toLowerCase();
  const rawPhone = String(item.phone || item.mobile || item.mobileNumber || item.customerMobile || item.customerPhone || '').trim();
  const digits = rawPhone.replace(/\D/g, '');
  const cleanPhone = digits.length >= 10 ? digits.slice(-10) : '';
  const hasPhone = cleanPhone.length === 10;

  const name = String(item.name || item.customerName || item.partyName || 'Party').trim();
  const partyId = String(item.partyId || '').trim();
  const quotationNumber = String(item.quotationNumber || '').trim();
  const invoiceNumber = String(item.invoiceNumber || item.billNumber || '').trim();
  const invoiceDate = String(item.invoiceDate || item.date || '').trim();
  const demandDetails = String(item.demandDetails || item.items || '').trim();
  const amountReceived = Math.max(0, Number(item.amountReceived || item.paidAmount || 0) || 0);
  const rawBalance = item.currentBalance !== undefined ? Number(item.currentBalance) : Number(item.dueAmount || 0);
  const isSupplier = String(item.contactType || item.partyType || '').toLowerCase().includes('supplier')
    || String(item.partyType || '').toLowerCase().includes('vendor');

  const isQuotationEvent = eventType.startsWith('quotation') || Boolean(quotationNumber && eventType !== 'quotation_converted');
  const isPaymentEvent = eventType === 'payment_received' || eventType === 'balance_cleared';
  const effectiveDue = isSupplier ? Math.abs(rawBalance || 0) : Math.max(0, rawBalance || 0);
  const totalAmount = Math.max(0, Number(item.totalAmount || item.finalAmount || effectiveDue || 0) || 0);

  let contactType = 'customer';
  if (isSupplier) contactType = 'supplier';
  else if (isQuotationEvent) contactType = 'quotation';
  else if (effectiveDue > 0 || eventType === 'bill_created' && item.paymentStatus !== 'paid') contactType = 'udhar';

  const isSettled = Boolean(item.isSettled)
    || eventType === 'balance_cleared'
    || (isPaymentEvent && effectiveDue <= 0)
    || (!isQuotationEvent && !isSupplier && item.paymentStatus === 'paid' && effectiveDue <= 0);

  let query;
  if (quotationNumber) {
    query = { userId: ownerId, quotationNumber };
  } else if (partyId) {
    query = { userId: ownerId, vyaparbookPartyId: partyId };
  } else if (hasPhone) {
    query = { userId: ownerId, phoneNumber: { $regex: new RegExp(cleanPhone + '$') } };
  } else if (invoiceNumber) {
    query = { userId: ownerId, invoiceNumber };
  } else {
    query = { userId: ownerId, name, accountingSoftware: 'VyaparBook ERP' };
  }

  let timelineEvent = null;
  if (isPaymentEvent) {
    timelineEvent = {
      eventType: isSettled ? 'Payment Settled (Auto-Sync)' : 'Partial Payment (Auto-Sync)',
      description: isSettled
        ? `💰 VyaparBook Auto-Sync: ₹${amountReceived.toLocaleString('en-IN')} received${invoiceNumber ? ` (Bill #${invoiceNumber})` : ''}. Balance ₹0 — AI Calling auto-stopped.`
        : `💳 VyaparBook Auto-Sync: ₹${amountReceived.toLocaleString('en-IN')} received. Remaining due: ₹${effectiveDue.toLocaleString('en-IN')}.`,
      timestamp: new Date()
    };
  } else if (eventType === 'quotation_created' || eventType === 'quotation_updated') {
    timelineEvent = {
      eventType: 'Quotation Auto-Synced',
      description: `📋 VyaparBook Quotation #${quotationNumber || 'N/A'} (₹${totalAmount.toLocaleString('en-IN')})${demandDetails ? ` — ${demandDetails}` : ''}`,
      timestamp: new Date()
    };
  } else if (eventType === 'quotation_converted') {
    timelineEvent = {
      eventType: 'Quotation Converted to Bill',
      description: `✅ Quotation #${quotationNumber || 'N/A'} converted to Bill #${invoiceNumber || 'N/A'} (₹${totalAmount.toLocaleString('en-IN')}).`,
      timestamp: new Date()
    };
  } else if (eventType === 'bill_created' || eventType === 'bill_updated') {
    timelineEvent = {
      eventType: 'Bill Auto-Synced',
      description: `🧾 VyaparBook Bill #${invoiceNumber || 'N/A'} of ₹${totalAmount.toLocaleString('en-IN')} (${isSettled ? 'Paid' : `Due ₹${effectiveDue.toLocaleString('en-IN')}`}).`,
      timestamp: new Date()
    };
  } else {
    timelineEvent = {
      eventType: 'Party Auto-Synced',
      description: `🔄 VyaparBook ${contactType.toUpperCase()} synced automatically (${name}).`,
      timestamp: new Date()
    };
  }

  const updateFields = {
    name,
    contactType,
    dueAmount: isQuotationEvent ? 0 : effectiveDue,
    dealValue: totalAmount,
    vyaparbookSourceType: eventType,
    accountingSoftware: 'VyaparBook ERP',
    lastSelectedWorkspaceId: workspaceId,
    paymentStatus: isSettled ? 'paid' : (isPaymentEvent && effectiveDue > 0 ? 'partial' : (isQuotationEvent || effectiveDue > 0 ? 'pending' : 'paid')),
    isCallEnabled: hasPhone && !isSupplier && !isSettled,
    callingBucket: isSettled ? 'fresh_pool' : ((contactType === 'udhar' || contactType === 'quotation') ? 'today_queue' : 'fresh_pool')
  };

  if (hasPhone) updateFields.phoneNumber = cleanPhone;
  if (partyId) updateFields.vyaparbookPartyId = partyId;
  if (quotationNumber) updateFields.quotationNumber = quotationNumber;
  if (invoiceNumber) updateFields.invoiceNumber = invoiceNumber;
  if (invoiceDate) updateFields.invoiceDate = invoiceDate;
  if (demandDetails) updateFields.demandDetails = demandDetails;
  if (item.notes || item.aiContextSummary) {
    updateFields.aiContextSummary = String(item.aiContextSummary || item.notes).trim();
    updateFields.notes = String(item.notes || item.aiContextSummary).trim();
  }
  if (eventType === 'quotation_converted' && isSettled) {
    updateFields.status = 'converted';
  }

  const updateOp = {
    $set: updateFields,
    $setOnInsert: {
      createdBy: ownerId,
      ...(hasPhone ? {} : { phoneNumber: 'No Phone' })
    },
    ...(timelineEvent ? { $push: { timeline: timelineEvent } } : {})
  };

  return await Lead.findOneAndUpdate(query, updateOp, { upsert: true, new: true });
};

// 5. Server-to-Server Live Call Bridge (Triggered directly from VyaparBook ERP Party / Quotation screens)
// @route   POST /api/vyaparbook/dispatch-call
exports.dispatchCallFromVyaparBook = async (req, res) => {
  try {
    if (!verifyBridgeApiKey(req)) {
      return res.status(401).json({ success: false, dispatched: false, message: 'Invalid bridge API key' });
    }

    const {
      phone,
      name = 'Customer',
      partyId = null,
      quotationId = null,
      quotationNumber = '',
      contactType: rawType = '',
      dueAmount = 0,
      totalAmount = 0,
      demandDetails = '',
      customGoal = '',
      notes = '',
      mode = 'platform',
      userEmail = ''
    } = req.body || {};

    const digits = String(phone || '').replace(/\D/g, '');
    const cleanPhone = digits.length >= 10 ? digits.slice(-10) : '';
    if (cleanPhone.length < 10) {
      return res.status(400).json({ success: false, dispatched: false, message: 'Valid 10-digit phone number is required.' });
    }

    const owner = await resolveVyaparBookBridgeOwner(userEmail);
    if (!owner) {
      return res.status(404).json({ success: false, dispatched: false, message: 'DealClose owner workspace not found.' });
    }

    const contactType = rawType === 'quotation' || quotationNumber
      ? 'quotation'
      : rawType === 'supplier'
        ? 'supplier'
        : (Number(dueAmount) > 0 || rawType === 'udhar' ? 'udhar' : 'customer');

    const leadQuery = quotationNumber
      ? { userId: owner._id, quotationNumber }
      : partyId
        ? { userId: owner._id, vyaparbookPartyId: String(partyId) }
        : { userId: owner._id, phoneNumber: { $regex: new RegExp(cleanPhone + '$') } };

    const lead = await Lead.findOneAndUpdate(
      leadQuery,
      {
        $set: {
          name: String(name).trim(),
          phoneNumber: cleanPhone,
          contactType,
          dueAmount: Number(dueAmount || 0),
          dealValue: Number(totalAmount || dueAmount || 0),
          vyaparbookPartyId: partyId ? String(partyId) : null,
          quotationNumber: String(quotationNumber || '').trim(),
          demandDetails: String(demandDetails || '').trim(),
          aiContextSummary: String(customGoal || notes || '').trim(),
          accountingSoftware: 'VyaparBook ERP',
          callingBucket: 'today_queue'
        },
        $setOnInsert: { createdBy: owner._id }
      },
      { upsert: true, new: true }
    );

    const hasPlivo = Boolean(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN);
    if (hasPlivo) {
      const plivoRes = await placePlivoOutboundCall({
        userId: owner._id,
        phoneNumber: cleanPhone,
        leadId: lead._id,
        mode: mode || 'platform',
        customGoal: customGoal || notes || '',
        host: req.get('host') || 'dealclose-ai.onrender.com'
      });
      if (plivoRes?.blockedByVyaparBook) {
        return res.status(200).json({
          success: true,
          dispatched: false,
          carrier: 'plivo',
          blockedByVyaparBook: true,
          message: plivoRes.message
        });
      }
      return res.status(200).json({
        success: true,
        dispatched: true,
        carrier: 'plivo',
        callId: plivoRes.requestUuid,
        leadId: lead._id,
        message: `Live AI Call initiated via Plivo + OpenAI to ${name} (${cleanPhone})!`
      });
    }

    const activeGateway = await GatewayDevice.findOne({ userId: owner._id, isOnline: true, isActive: { $ne: false } });
    if (activeGateway) {
      const callId = `VB_SIM_${Date.now()}`;
      activeGateway.currentCall = {
        callId,
        contactId: `CRM_${lead._id}`,
        phoneNumber: cleanPhone,
        roleId: contactType === 'udhar' ? 'udhar' : 'general',
        customGoal: String(customGoal || notes || `${contactType} follow-up`).slice(0, 300),
        simSlot: 1,
        startedAt: new Date(),
        status: 'dialing'
      };
      await activeGateway.save();
      return res.status(200).json({
        success: true,
        dispatched: true,
        carrier: 'sim_gateway',
        callId,
        leadId: lead._id,
        message: `Live AI Call triggered via Home SIM Gateway (${activeGateway.deviceName}) to ${name} (${cleanPhone})!`
      });
    }

    return res.status(200).json({
      success: true,
      dispatched: false,
      carrier: 'none',
      leadId: lead._id,
      reason: 'NO_CARRIER_CONFIGURED',
      message: 'Lead synced to DealClose Calling Queue, lekin Plivo keys ya online SIM Gateway abhi active nahi hai.'
    });
  } catch (err) {
    console.error('❌ [VyaparBook Dispatch Bridge Error]:', err.message);
    return res.status(500).json({ success: false, dispatched: false, message: err.message });
  }
};

// 6. Zero-Click Real-Time Auto-Sync Receiver (Receives new Parties, Bills, Quotations & Payments instantly from VyaparBook)
// @route   POST /api/vyaparbook/auto-sync-record
exports.receiveAutoSyncRecord = async (req, res) => {
  try {
    if (!verifyBridgeApiKey(req)) {
      return res.status(401).json({ success: false, message: 'Invalid auto-sync API key' });
    }

    const owner = await resolveVyaparBookBridgeOwner(req.body?.userEmail || '');
    if (!owner) {
      return res.status(404).json({ success: false, message: 'DealClose owner workspace not found.' });
    }

    const records = Array.isArray(req.body?.records) ? req.body.records : [req.body];
    let syncedCount = 0;
    let lastLead = null;

    for (const item of records) {
      if (!item || typeof item !== 'object') continue;
      lastLead = await applyVyaparBookAutoSyncEvent(
        { ...item, eventType: item.eventType || req.body?.eventType || 'party_updated' },
        owner._id,
        req.body?.workspaceId || 'main'
      );
      if (lastLead) syncedCount++;
    }

    console.log(`⚡ [VyaparBook Auto-Sync Receiver] Processed ${syncedCount} real-time event(s) for ${owner.email || owner._id}`);
    return res.status(200).json({
      success: true,
      syncedCount,
      leadId: lastLead?._id || null,
      paymentStatus: lastLead?.paymentStatus || null,
      isCallEnabled: lastLead?.isCallEnabled ?? null
    });
  } catch (err) {
    console.error('❌ [VyaparBook Auto-Sync Receiver Error]:', err.message);
    return res.status(500).json({ success: false, message: err.message });
  }
};

// @route   GET /api/vyaparbook/ai-call-report
exports.getAiCallReportForVyaparBook = async (req, res) => {
  try {
    if (!verifyBridgeApiKey(req)) {
      return res.status(401).json({ success: false, message: 'Invalid bridge API key' });
    }
    const owner = await resolveVyaparBookBridgeOwner(req.query?.userEmail || '');
    if (!owner) {
      return res.status(404).json({ success: false, message: 'DealClose owner workspace not found.' });
    }
    const { buildDailyCallingReport } = require('./gatewayController');
    const report = await buildDailyCallingReport(owner._id);
    return res.status(200).json({ success: true, report });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
