const GatewayDevice = require('../models/gatewayDeviceModel');
const CallingRole = require('../models/callingRoleModel');
const CallingContact = require('../models/callingContactModel');
const CallingLog = require('../models/callingLogModel');
const { evaluateCallingQueue, processPostCallOutcome, get_rate } = require('../services/autoCallingBrain');
const crypto = require('crypto');

// 🔑 1. GENERATE PAIRING CODE (Office Dashboard clicks "Pair Mobile Phone")
exports.generatePairingCode = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    // Generate 6-digit numeric code e.g. "784921"
    const code = Math.floor(100000 + Math.random() * 900000).toString();

    // Clean existing temp code for this user
    await GatewayDevice.deleteMany({ userId, isOnline: false, deviceId: /^PENDING_/ });

    const tempDevice = new GatewayDevice({
      userId,
      deviceId: `PENDING_${Date.now()}`,
      deviceName: 'Waiting for Android Phone connection...',
      pairingCode: code,
      isOnline: false
    });
    await tempDevice.save();

    res.status(200).json({
      success: true,
      pairingCode: code,
      qrData: JSON.stringify({ serverUrl: process.env.BASE_URL || 'https://dealclose.ai', pairingCode: code }),
      expiresInMinutes: 15
    });
  } catch (err) {
    console.error('Generate Pairing Code Error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📱 2. REGISTER / PAIR ANDROID PHONE (APK calls this with pairingCode)
exports.registerDevice = async (req, res) => {
  try {
    const { pairingCode, deviceId, deviceName, simPhoneNumber, simCarrier, batteryLevel, isDefaultDialer } = req.body;

    if (!deviceId) {
      return res.status(400).json({ success: false, message: 'deviceId is required' });
    }

    const cleanCode = (pairingCode || '').toString().trim().replace(/^DC-?/i, '');
    let pending = null;
    if (cleanCode) {
      pending = await GatewayDevice.findOne({
        $or: [
          { pairingCode: (pairingCode || '').toString().trim() },
          { pairingCode: `DC-${cleanCode}` },
          { pairingCode: cleanCode }
        ]
      });
    }

    const targetUserId = pending?.userId;

    // 1. Prefer an existing record belonging to the target user for this deviceId to prevent E11000 collisions
    let existing = targetUserId
      ? await GatewayDevice.findOne({ userId: targetUserId, deviceId })
      : null;

    if (!existing) {
      existing = await GatewayDevice.findOne({ deviceId });
    }

    if (existing) {
      const effectiveUserId = targetUserId || existing.userId;
      // Remove any pending temp doc and any duplicate docs for the same deviceId across old/duplicate records
      const excludeIds = [existing._id];
      if (pending && String(pending._id) !== String(existing._id)) {
        await GatewayDevice.findByIdAndDelete(pending._id).catch(() => {});
      }
      await GatewayDevice.deleteMany({
        $or: [
          { userId: effectiveUserId, deviceId, _id: { $nin: excludeIds } },
          ...(targetUserId ? [{ deviceId, _id: { $nin: excludeIds } }] : [])
        ]
      }).catch(() => {});

      existing.userId = effectiveUserId;
      existing.deviceName = deviceName || existing.deviceName || 'Android SIM Gateway';
      if (simPhoneNumber) existing.simPhoneNumber = simPhoneNumber;
      if (simCarrier) existing.simCarrier = simCarrier;
      if (typeof batteryLevel !== 'undefined') existing.batteryLevel = batteryLevel;
      if (typeof isDefaultDialer !== 'undefined') existing.isDefaultDialer = Boolean(isDefaultDialer);
      existing.isOnline = true;
      existing.lastPingAt = new Date();
      existing.pairingCode = cleanCode || existing.pairingCode || '';
      await existing.save();

      return res.status(200).json({
        success: true,
        message: 'Android Phone successfully paired as SIM Gateway!',
        device: existing,
        userId: existing.userId
      });
    }

    if (!pending) {
      return res.status(404).json({ success: false, message: 'Invalid or expired Pairing Code' });
    }

    // 2. Remove ANY other records matching (userId, deviceId) to avoid E11000 duplicate key error
    await GatewayDevice.deleteMany({ userId: pending.userId, deviceId, _id: { $ne: pending._id } });

    // 3. Link pending document
    pending.deviceId = deviceId;
    pending.deviceName = deviceName || 'Android SIM Gateway';
    pending.simPhoneNumber = simPhoneNumber || '';
    pending.simCarrier = simCarrier || 'Jio 4G';
    pending.batteryLevel = typeof batteryLevel !== 'undefined' ? batteryLevel : 100;
    pending.isDefaultDialer = Boolean(isDefaultDialer);
    pending.isOnline = true;
    pending.lastPingAt = new Date();
    pending.pairingCode = cleanCode;

    await pending.save();

    res.status(200).json({
      success: true,
      message: 'Android Phone successfully paired as SIM Gateway!',
      device: pending,
      userId: pending.userId
    });
  } catch (err) {
    console.error('Register Device Error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// 💓 3. HEARTBEAT / PING (Android APK sends this every 30-60 seconds)
exports.deviceHeartbeat = async (req, res) => {
  try {
    const { deviceId, batteryLevel, isCharging, isDefaultDialer } = req.body;
    if (!deviceId) return res.status(400).json({ success: false, message: 'deviceId is required' });

    const device = await GatewayDevice.findOne({ deviceId });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    device.batteryLevel = batteryLevel !== undefined ? batteryLevel : device.batteryLevel;
    device.isCharging = Boolean(isCharging);
    device.isDefaultDialer = isDefaultDialer !== undefined ? Boolean(isDefaultDialer) : device.isDefaultDialer;
    device.isOnline = true;
    device.lastPingAt = new Date();
    await device.save();

    const hasPendingDial =
      device.isActive !== false &&
      device.currentCall &&
      device.currentCall.status === 'dialing' &&
      Boolean(device.currentCall.phoneNumber);

    const pendingCall = hasPendingDial
      ? {
          callId: device.currentCall.callId || `CALL_${Date.now()}`,
          contactId: device.currentCall.contactId || 'MANUAL_TEST',
          phoneNumber: device.currentCall.phoneNumber,
          roleId: device.currentCall.roleId || 'general',
          customGoal: device.currentCall.customGoal || '',
          simSlot: device.currentCall.simSlot || 1,
          userId: String(device.userId)
        }
      : null;

    res.status(200).json({
      success: true,
      message: 'Heartbeat acknowledged',
      status: device.currentCall?.status || 'idle',
      pendingCall
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📞 3B. CALL ACKNOWLEDGEMENT FROM PHONE APK (Prevents double-dialing & resets idle state)
exports.acknowledgeCallStatus = async (req, res) => {
  try {
    const { deviceId, callId, status } = req.body;
    if (!deviceId) return res.status(400).json({ success: false, message: 'deviceId is required' });

    const device = await GatewayDevice.findOne({ deviceId });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    const nextStatus = ['idle', 'dialing', 'connected', 'ended'].includes(status) ? status : 'connected';
    if (!callId || !device.currentCall?.callId || device.currentCall.callId === callId) {
      if (nextStatus === 'idle' || nextStatus === 'ended') {
        device.currentCall = {
          callId: '',
          contactId: '',
          phoneNumber: '',
          roleId: '',
          customGoal: '',
          simSlot: 1,
          startedAt: null,
          status: 'idle'
        };
      } else {
        device.currentCall = device.currentCall || {};
        device.currentCall.status = nextStatus;
      }
      device.lastPingAt = new Date();
      device.isOnline = true;
      await device.save();
    }

    res.status(200).json({ success: true, status: device.currentCall?.status || 'idle' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📊 4. GET ALL CONNECTED DEVICES FOR USER
exports.getUserDevices = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const devices = await GatewayDevice.find({ userId }).sort({ updatedAt: -1 }).lean();
    
    // Check if device went offline (> 3 minutes without ping)
    const now = Date.now();
    const updatedDevices = devices.map(d => {
      const diffMinutes = (now - new Date(d.lastPingAt).getTime()) / (1000 * 60);
      return {
        ...d,
        isOnline: d.isOnline && diffMinutes <= 3
      };
    });

    res.status(200).json({ success: true, devices: updatedDevices });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🚀 5. TRIGGER REMOTE TEST CALL (Merchant in shop clicks "Test Dial on Home Phone")
exports.dispatchRemoteCall = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { contactId, phone, roleId, customGoal } = req.body;

    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    // Find active online gateway device
    const device = await GatewayDevice.findOne({ userId, isOnline: true });
    if (!device) {
      return res.status(400).json({ 
        success: false, 
        message: 'No active Android SIM Gateway phone is online at home. Please check if your home phone is connected to WiFi/Mobile net.' 
      });
    }

    let contact = null;
    if (contactId) {
      contact = await CallingContact.findOne({ userId, contact_id: contactId });
    }

    const targetPhone = phone || contact?.phone;
    if (!targetPhone) {
      return res.status(400).json({ success: false, message: 'Phone number is required' });
    }

    const activeRole = roleId || contact?.role_id
      ? await CallingRole.findOne({ userId, role_id: roleId || contact?.role_id })
      : null;

    const cleanGoal = String(customGoal || '').trim();
    const callId = `CALL_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    // Mark device busy with dial payload for APK heartbeat pickup
    device.currentCall = {
      callId,
      contactId: contactId || 'MANUAL_TEST',
      phoneNumber: String(targetPhone).trim(),
      roleId: activeRole?.role_id || roleId || 'general',
      customGoal: cleanGoal,
      simSlot: req.body.simSlot ? parseInt(req.body.simSlot, 10) : 1,
      startedAt: new Date(),
      status: 'dialing'
    };
    await device.save();

    res.status(200).json({
      success: true,
      callId,
      message: `Remote command dispatched to ${device.deviceName}! SIM call starting on ${targetPhone}...`,
      targetPhone,
      role: cleanGoal ? 'Custom Ad-Hoc Target' : (activeRole?.role_name || 'General Call'),
      customGoal: cleanGoal,
      device: device.deviceName
    });
  } catch (err) {
    console.error('Dispatch Remote Call Error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📋 6. ROLE MANAGEMENT (CRUD)
exports.getCallingRoles = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    let roles = await CallingRole.find({ userId }).sort({ createdAt: 1 });

    // Seed default roles if merchant has none
    if (!roles || roles.length === 0) {
      const bName = req.user?.businessName || 'My Business';
      const isProperty = /property|estate|hub|flat|plot|real/i.test(bName);

      const defaultRoles = isProperty ? [
        {
          userId,
          role_id: 'buyer',
          role_name: 'Property Buyer (प्रॉपर्टी खरीदार)',
          firm_name: bName,
          goal: 'Budget aur preferred 2/3 BHK / Plot location check karein, site visit schedule karein',
          offer: 'Special pre-launch spot booking discount + WhatsApp brochure',
          default_frequency_days: 3,
          call_window: { start: '10:00', end: '19:00' },
          max_attempts: 3
        },
        {
          userId,
          role_id: 'seller',
          role_name: 'Property Seller / Landlord (मालिक)',
          firm_name: bName,
          goal: 'Sell ya rent karne ke liye carpet area, demand price aur photos WhatsApp par mangwayein',
          offer: 'Zero brokerage listing on verified buyers network',
          default_frequency_days: 7,
          call_window: { start: '10:30', end: '19:30' },
          max_attempts: 3
        },
        {
          userId,
          role_id: 'site_visit',
          role_name: 'Site Visit Follow-up (विजिट कन्फर्मेशन)',
          firm_name: bName,
          goal: 'Sample flat visit ke baad feedback lein aur token booking close karein',
          offer: 'Free registry offer on weekend token advance',
          default_frequency_days: 2,
          call_window: { start: '11:00', end: '18:30' },
          max_attempts: 4
        }
      ] : [
        {
          userId,
          role_id: 'plumber',
          role_name: 'Plumber (प्लंबर / कारीगर)',
          firm_name: bName,
          goal: 'Check ongoing site plumbing requirements, take PVC pipe & fittings order',
          offer: 'Flat 5% Extra Cash Discount on full carton order this week',
          default_frequency_days: 7,
          call_window: { start: '10:00', end: '18:30' },
          max_attempts: 3
        },
        {
          userId,
          role_id: 'thekedar',
          role_name: 'Thekedar / Contractor (ठेकेदार)',
          firm_name: bName,
          goal: 'Check upcoming project foundation/finishing requirements, confirm bulk order delivery',
          offer: 'Priority same-day delivery + 15 days credit term on verified billing',
          default_frequency_days: 3,
          call_window: { start: '09:30', end: '19:00' },
          max_attempts: 4
        },
        {
          userId,
          role_id: 'painter',
          role_name: 'Painter (पेंटर / कारीगर)',
          firm_name: bName,
          goal: 'Check wall putty, primer, and emulsion requirements for festive season',
          offer: 'Buy 5 Buckets Emulsion, Get 1 Token Coupon Free',
          default_frequency_days: 7,
          call_window: { start: '10:00', end: '19:00' },
          max_attempts: 3
        },
        {
          userId,
          role_id: 'wholesale',
          role_name: 'Wholesale B2B Retailer (होलसेल/दुकानदार)',
          firm_name: bName,
          goal: 'Restock fast-moving hardware items, settle monthly account balance',
          offer: 'Zero freight charge on minimum order value of ₹25,000',
          default_frequency_days: 15,
          call_window: { start: '11:00', end: '18:00' },
          max_attempts: 3
        }
      ];

      roles = await CallingRole.insertMany(defaultRoles);
    }

    res.status(200).json({ success: true, roles });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.saveCallingRole = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { role_id, role_name, firm_name, goal, prompt_template, offer, default_frequency_days, call_window, max_attempts } = req.body;

    if (!role_id || !role_name) {
      return res.status(400).json({ success: false, message: 'role_id and role_name are required' });
    }

    const role = await CallingRole.findOneAndUpdate(
      { userId, role_id },
      {
        userId,
        role_id,
        role_name,
        firm_name: firm_name || 'DealClose Partner',
        goal,
        prompt_template,
        offer,
        default_frequency_days: Number(default_frequency_days) || 7,
        call_window: call_window || { start: '10:00', end: '19:00' },
        max_attempts: Number(max_attempts) || 3
      },
      { upsert: true, new: true }
    );

    res.status(200).json({ success: true, message: `Role ${role_name} saved!`, role });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteCallingRole = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });
    const { roleId } = req.params;
    await CallingRole.findOneAndDelete({ userId, role_id: roleId });
    res.status(200).json({ success: true, message: 'Role deleted successfully!' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 👥 7. CONTACTS QUEUE & REPORT
exports.getCallingContacts = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { roleId, filter = 'all' } = req.query;

    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const query = { userId };
    if (roleId && roleId !== 'all') query.role_id = roleId;

    const now = new Date();

    if (filter === 'due_today') {
      query.next_call_date = { $lte: now };
      query.do_not_call = false;
    } else if (filter === 'interested') {
      query.status = 'interested';
    } else if (filter === 'ordered') {
      query.status = 'ordered';
    } else if (filter === 'callback') {
      query.status = 'callback_scheduled';
    } else if (filter === 'no_answer') {
      query.status = 'no_answer';
    } else if (filter === 'do_not_call') {
      query.do_not_call = true;
    }

    const contacts = await CallingContact.find(query).sort({ next_call_date: 1 }).limit(100);
    const dueCount = await CallingContact.countDocuments({ userId, next_call_date: { $lte: now }, do_not_call: false });

    res.status(200).json({ success: true, contacts, dueCount });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📥 8. IMPORT CONTACTS FROM EXCEL / PHONEBOOK 1-TAP TAGGER (Saves to CallingContact + Main CRM Lead + Optional VyaparBook)
exports.importCallingContacts = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { contacts, defaultRoleId = 'customer', saveToCrm = false, customNote = '', workspaceId = 'main' } = req.body;

    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ success: false, message: 'No contacts provided' });
    }

    const Lead = require('../models/leadModel');
    let created = 0;
    let updated = 0;
    let crmSynced = 0;

    const ROLE_TO_CRM_TYPE = {
      plumber: 'plumber',
      painter: 'painter',
      bore_mistri: 'bore_mistri',
      electrician: 'electrician',
      thekedar: 'contractor',
      contractor: 'contractor',
      carpenter: 'carpenter',
      mason: 'mason',
      wholesale: 'customer',
      customer: 'customer'
    };

    for (const c of contacts) {
      const cleanPhone = String(c.phone || c.phoneNumber || '').replace(/\D/g, '').slice(-10);
      const name = String(c.name || 'Customer').trim();
      const role_id = String(c.role_id || c.role || defaultRoleId).toLowerCase().trim();
      const noteText = String(c.notes || customNote || '').trim();

      if (cleanPhone.length < 10) continue;

      const contact_id = `CUST_${cleanPhone}`;

      const existing = await CallingContact.findOne({ userId, phone: cleanPhone });
      if (existing) {
        existing.name = name || existing.name;
        existing.role_id = role_id || existing.role_id;
        if (noteText) existing.notes = noteText;
        await existing.save();
        updated++;
      } else {
        await CallingContact.create({
          userId,
          contact_id,
          name,
          phone: cleanPhone,
          role_id,
          notes: noteText,
          status: 'pending',
          next_call_date: new Date()
        });
        created++;
      }

      if (saveToCrm) {
        const crmType = ROLE_TO_CRM_TYPE[role_id] || 'general';
        const tagLabel = role_id === 'bore_mistri' ? 'Bore / Mistri' : (role_id.charAt(0).toUpperCase() + role_id.slice(1));
        await Lead.findOneAndUpdate(
          { userId, phoneNumber: { $regex: new RegExp(cleanPhone + '$') } },
          {
            $set: {
              name,
              phoneNumber: cleanPhone,
              contactType: crmType,
              lastSelectedWorkspaceId: workspaceId || 'main',
              ...(noteText ? { notes: noteText, aiContextSummary: noteText } : {})
            },
            $addToSet: { tags: { $each: [tagLabel, 'Phonebook 1-Tap'].filter(Boolean) } },
            $setOnInsert: {
              createdBy: userId,
              source: 'Phone Contacts 1-Tap Tagger',
              status: 'new',
              callingBucket: 'fresh_pool'
            }
          },
          { upsert: true, new: true }
        ).catch(() => {});
        crmSynced++;
      }
    }

    res.status(200).json({
      success: true,
      message: `${created + updated} contacts Calling Queue + CRM (${crmSynced} leads) me save ho gaye!`,
      summary: { created, updated, crmSynced }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🤖 8B. AI SMART PHONEBOOK FILTER (Finds Painters, Plumbers, Nal Mistris, Thekedars, Electricians, etc.)
exports.aiFilterPhoneContacts = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { contacts = [], customKeywords = '' } = req.body;
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ success: false, message: 'Contacts array is required' });
    }

    const TRADE_RULES = [
      { role_id: 'plumber', label: 'Plumber / Nal', regex: /(plumb|plamb|plmbr|palamb|plam|nal|sanit|pipe|toti|fitt?er|tank)/i },
      { role_id: 'painter', label: 'Painter / Putty', regex: /(paint|pent|pait|pntr|rang|putty|puti|patti|polish|pop|distem|asian|berger)/i },
      { role_id: 'thekedar', label: 'Thekedar / Contractor', regex: /(thek|theka|contractor|cont|builder|site|civil|rajmistri|mason)/i },
      { role_id: 'electrician', label: 'Electrician / Bijli', regex: /(elect|elek|bijli|wire|wirman|light|switch|ac\b|wiring|invt)/i },
      { role_id: 'carpenter', label: 'Carpenter / Wood', regex: /(carp|badhai|furniture|farnich|ply|wood|khat|darwaja)/i },
      { role_id: 'bore_mistri', label: 'Bore / Mistri', regex: /(bore|bor\b|borwel|tube.?wel|submers|motor|pump|mistri|mishtri|mishri|mistr|karigar)/i },
      { role_id: 'wholesale', label: 'Shop / Wholesale / Dealer', regex: /(hardware|traders|store|dukaan|shop|mart|agency|enterprise|tiles|marble)/i }
    ];

    const extraKeywords = String(customKeywords || '')
      .split(',')
      .map(k => k.trim().toLowerCase())
      .filter(Boolean);

    // Deduplicate and classify deterministically first (fast & offline-safe)
    const seenPhones = new Set();
    const normalized = [];

    for (const raw of contacts.slice(0, 1500)) {
      const name = String(raw.name || '').trim();
      const digits = String(raw.phone || raw.phoneNumber || '').replace(/\D/g, '');
      const cleanPhone = digits.length >= 10 ? digits.slice(-10) : '';
      if (!cleanPhone || seenPhones.has(cleanPhone)) continue;
      seenPhones.add(cleanPhone);

      const lowerName = name.toLowerCase();
      let matchedRule = TRADE_RULES.find(r => r.regex.test(name));
      const matchedExtra = extraKeywords.find(kw => lowerName.includes(kw));

      normalized.push({
        name: name || `Contact ${cleanPhone.slice(-4)}`,
        phone: cleanPhone,
        role_id: matchedRule ? matchedRule.role_id : (matchedExtra ? matchedExtra.replace(/[^a-z0-9]+/g, '_') : 'customer'),
        roleLabel: matchedRule ? matchedRule.label : (matchedExtra ? `Custom: ${matchedExtra}` : 'Other Contact'),
        isTradeMatch: Boolean(matchedRule || matchedExtra)
      });
    }

    // Optional AI enrichment for remaining unmatched contacts when Gemini key is available (top 80 ambiguous names)
    const unmatchedSample = normalized.filter(c => !c.isTradeMatch && c.name && !/^Contact \d+$/.test(c.name)).slice(0, 80);
    if (process.env.GEMINI_API_KEY && unmatchedSample.length > 0) {
      try {
        const { GoogleGenerativeAI } = require('@google/generative-ai');
        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-lite' });
        const prompt = `Classify these Indian phonebook contact names even with spelling mistakes or Hindi shortcuts (e.g. plmbr=plumber, pentar/paiter=painter, bor/mishtri=bore_mistri, theka=thekedar, bijli/elek=electrician${extraKeywords.length ? ', ' + extraKeywords.join(', ') : ''}).
Return ONLY a JSON array of matching objects: [{"phone":"...","role_id":"plumber|painter|bore_mistri|thekedar|electrician|carpenter|wholesale","label":"..."}]. If none match, return [].
Names:
${unmatchedSample.map(c => `${c.phone}: ${c.name}`).join('\n')}`;

        const aiResult = await model.generateContent(prompt);
        const rawText = aiResult.response.text().replace(/```json|```/gi, '').trim();
        const aiMatches = JSON.parse(rawText);
        if (Array.isArray(aiMatches)) {
          const matchMap = new Map(aiMatches.map(m => [String(m.phone || '').slice(-10), m]));
          normalized.forEach(item => {
            const aiHit = matchMap.get(item.phone);
            if (aiHit && aiHit.role_id) {
              item.role_id = String(aiHit.role_id).toLowerCase();
              item.roleLabel = aiHit.label || item.role_id;
              item.isTradeMatch = true;
            }
          });
        }
      } catch (aiErr) {
        console.warn('[AI Contact Filter] AI pass skipped, keyword matches returned:', aiErr.message);
      }
    }

    // Trade matches first, then alphabetical
    normalized.sort((a, b) => Number(b.isTradeMatch) - Number(a.isTradeMatch) || a.name.localeCompare(b.name));

    res.status(200).json({
      success: true,
      totalScanned: normalized.length,
      matchedCount: normalized.filter(c => c.isTradeMatch).length,
      contacts: normalized
    });
  } catch (err) {
    console.error('AI Filter Phone Contacts Error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🔄 9. RUN SCHEDULER MANUAL TRIGGER (Evaluate Queue)
exports.triggerSchedulerEvaluation = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const queuedCalls = await evaluateCallingQueue(userId);

    res.status(200).json({
      success: true,
      message: `Evaluated calling queue: Found ${queuedCalls.length} calls due right now within call windows!`,
      queuedCalls
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📝 10. SUBMIT POST-CALL RESULT (Calculates next_call_date deterministically)
exports.submitCallResult = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { contact_id, result_json, transcript_or_summary, durationSeconds, provider } = req.body;

    if (!contact_id) return res.status(400).json({ success: false, message: 'contact_id is required' });

    const outcome = await processPostCallOutcome({
      userId,
      contact_id,
      provider: provider || 'mobile_sim_apk',
      durationSeconds: Number(durationSeconds) || 0,
      transcript_or_summary: transcript_or_summary || '',
      result_json: result_json || {}
    });

    res.status(200).json({
      success: true,
      message: 'Call outcome processed and next calling date calculated!',
      outcome
    });
  } catch (err) {
    console.error('Submit Call Result Error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🧠 11. SMART AI DIARY / NOTES EXTRACTOR
// Takes rough handwritten OCR text, WhatsApp chat, or messy notes -> Extracts structured contacts
exports.parseDiaryNotes = async (req, res) => {
  try {
    const { rawText } = req.body;
    if (!rawText || !rawText.trim()) {
      return res.status(400).json({ success: false, message: 'Please provide notes text to extract.' });
    }

    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const genAI = process.env.GEMINI_API_KEY ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY) : null;

    const systemPrompt = `You are an expert Indian Hardware, Sanitary & Building Materials CRM AI assistant.
Extract contact entries from rough, messy merchant diary notes, WhatsApp messages, or spoken Hindi/Hinglish text.

For each contact detected, extract:
1. "name": Person's name (or "Mistri" / "Customer" if unknown)
2. "phone": 10-digit Indian mobile number (clean, no +91, no spaces)
3. "role_id": One of ["plumber", "painter", "electrician", "thekedar", "wholesale", "customer"]
4. "subSegment": Classify accurately into one of:
   - "regular": Takes material regularly / weekly / current sites.
   - "inactive": Used to buy earlier, stopped coming / dormant / comeback needed.
   - "new_cold": Completely new / doesn't know shop / needs address & intro.
   - "payment_due": Has pending balance / udhari / dues mention.
5. "pendingBalance": Number if any dues mentioned, else 0.
6. "siteLocation": Location / area / site name if mentioned (e.g. "Bilaspur", "Station Road"), else "".
7. "notes": Brief Hindi/English note about what they work on.

Return ONLY a valid JSON array of objects. No markdown backticks, no markdown codeblocks, no extra explanation text.
Example format:
[
  { "name": "Ramesh", "phone": "9826112345", "role_id": "plumber", "subSegment": "regular", "pendingBalance": 0, "siteLocation": "Bilaspur", "notes": "pipe fittings" },
  { "name": "Suresh", "phone": "9827098765", "role_id": "thekedar", "subSegment": "payment_due", "pendingBalance": 15000, "siteLocation": "Sector 4", "notes": "15k balance" }
]`;

    let parsedList = [];
    if (genAI) {
      try {
        const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-lite' });
        const result = await model.generateContent(`${systemPrompt}\n\nHere is the merchant's rough notes:\n${rawText}`);
        let textResp = result.response.text().trim();
        // Clean markdown backticks if any
        textResp = textResp.replace(/^```json/i, '').replace(/^```/i, '').replace(/```$/, '').trim();
        parsedList = JSON.parse(textResp);
      } catch (geminiErr) {
        console.warn('Gemini diary parsing failed, using regex fallback:', geminiErr.message);
      }
    }

    // Fallback parser if Gemini failed or missing
    if (!Array.isArray(parsedList) || parsedList.length === 0) {
      const lines = rawText.split('\n');
      parsedList = lines.map(line => {
        const phoneMatch = line.match(/(?:\+91|91)?[6-9]\d{9}/);
        if (!phoneMatch) return null;
        const cleanPhone = phoneMatch[0].replace(/^\+?91/, '').slice(-10);
        const isThekedar = /thekedar|contractor|theka/i.test(line);
        const isPainter = /painter|rang|paint|putty/i.test(line);
        const isPlumber = /plumber|nal|pipe|fitting/i.test(line);
        const isElectrician = /electric|wire|bijli/i.test(line);
        const isDue = /baaki|due|udhar|hisaab|rupaye|rs|₹/i.test(line);
        const isNew = /naya|new|cold|pata nahi/i.test(line);
        const isInactive = /pehle|chhod|nahi aa/i.test(line);

        return {
          name: line.replace(phoneMatch[0], '').replace(/[^a-zA-Z\s]/g, '').trim().split(' ')[0] || 'Customer',
          phone: cleanPhone,
          role_id: isThekedar ? 'thekedar' : isPainter ? 'painter' : isPlumber ? 'plumber' : isElectrician ? 'electrician' : 'plumber',
          subSegment: isDue ? 'payment_due' : isNew ? 'new_cold' : isInactive ? 'inactive' : 'regular',
          pendingBalance: 0,
          siteLocation: '',
          notes: line.trim()
        };
      }).filter(Boolean);
    }

    res.status(200).json({
      success: true,
      extractedCount: parsedList.length,
      contacts: parsedList
    });
  } catch (err) {
    console.error('Parse Diary Notes Error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🏪 12. UPDATE SHOP CALLING PROFILE (Address, Landmark, Google Map URL for AI Answers)
exports.updateShopCallingProfile = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { businessName, address, landmark, googleMapsUrl, upiId, whatsappNumber } = req.body;

    const User = require('../models/userModel');
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    user.brandKit = user.brandKit || {};
    if (businessName) user.brandKit.businessName = businessName;
    if (address) user.brandKit.address = address;
    if (whatsappNumber) user.brandKit.whatsapp = whatsappNumber;

    // Save extended metadata in user custom map
    user.brandKit.landmark = landmark || user.brandKit.landmark || '';
    user.brandKit.googleMapsUrl = googleMapsUrl || user.brandKit.googleMapsUrl || '';
    user.brandKit.upiId = upiId || user.brandKit.upiId || '';

    await user.save();

    res.status(200).json({
      success: true,
      message: 'Shop Calling Profile updated! AI Neha will now use your real address & Google Maps link.',
      profile: {
        businessName: user.brandKit.businessName,
        address: user.brandKit.address,
        landmark: user.brandKit.landmark,
        googleMapsUrl: user.brandKit.googleMapsUrl,
        upiId: user.brandKit.upiId,
        whatsappNumber: user.brandKit.whatsapp
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};


// ✏️ 13. UPDATE CONTACT NOTES & DETAILS (Nature Note, Tatkal Note, Balance, SubSegment)
exports.updateCallingContact = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { contactId } = req.params;
    const { name, phone, role_id, subSegment, natureNote, tatkalNote, pendingBalance, notes, do_not_call } = req.body;

    const contact = await CallingContact.findOne({ userId, contact_id: contactId });
    if (!contact) return res.status(404).json({ success: false, message: 'Contact not found' });

    if (name) contact.name = name;
    if (phone) contact.phone = phone;
    if (role_id) contact.role_id = role_id;
    if (subSegment) contact.subSegment = subSegment;
    if (natureNote !== undefined) contact.natureNote = natureNote;
    if (tatkalNote !== undefined) contact.tatkalNote = tatkalNote;
    if (pendingBalance !== undefined) contact.pendingBalance = Number(pendingBalance);
    if (notes !== undefined) contact.notes = notes;
    if (do_not_call !== undefined) contact.do_not_call = Boolean(do_not_call);

    await contact.save();
    res.status(200).json({ success: true, message: 'Contact updated successfully', contact });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🛍️ 14. RECORD PURCHASE / BILLING EVENT FOR A CONTACT
exports.recordContactPurchase = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { contactId } = req.params;
    const { amount, items, invoiceNo, notes, date } = req.body;

    const contact = await CallingContact.findOne({ userId, contact_id: contactId });
    if (!contact) return res.status(404).json({ success: false, message: 'Contact not found' });

    const purchaseAmount = Number(amount) || 0;
    const newPurchase = {
      date: date ? new Date(date) : new Date(),
      amount: purchaseAmount,
      items: items || 'Material / Samaan',
      invoiceNo: invoiceNo || '',
      notes: notes || ''
    };

    contact.purchases = contact.purchases || [];
    contact.purchases.push(newPurchase);
    contact.totalPurchases = (Number(contact.totalPurchases) || 0) + purchaseAmount;

    // Reset status to regular repeat customer if inactive
    if (contact.subSegment === 'inactive' || contact.subSegment === 'new_cold') {
      contact.subSegment = 'regular';
    }

    await contact.save();

    res.status(200).json({
      success: true,
      message: `Purchase of ₹${purchaseAmount} recorded! AI will reference this on next call.`,
      contact
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📊 15. CALLING & BUSINESS GROWTH ROI ANALYTICS
exports.getCallingAnalytics = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;

    // 1. Total contacts & role counts
    const totalContacts = await CallingContact.countDocuments({ userId });
    const subSegments = await CallingContact.aggregate([
      { $match: { userId } },
      { $group: { _id: '$subSegment', count: { $sum: 1 }, totalRevenue: { $sum: '$totalPurchases' }, totalDue: { $sum: '$pendingBalance' } } }
    ]);

    // 2. Call Logs stats
    const totalCalls = await CallingLog.countDocuments({ userId });
    const successfulCalls = await CallingLog.countDocuments({ userId, 'result_json.interest': { $in: ['haan', 'interested', 'order'] } });
    const totalOrders = await CallingLog.countDocuments({ userId, 'result_json.interest': 'order' });

    // 3. Revenue from recorded purchases
    const purchaseAgg = await CallingContact.aggregate([
      { $match: { userId } },
      { $group: { _id: null, totalRevenue: { $sum: '$totalPurchases' }, totalPendingDue: { $sum: '$pendingBalance' } } }
    ]);

    const totalRevenue = purchaseAgg[0]?.totalRevenue || 0;
    const totalPendingDue = purchaseAgg[0]?.totalPendingDue || 0;

    // 4. Cost comparison:
    // With Home SIM: 0 ₹ (unlimited voice call recharge)
    // Cloud Telephony would have cost ~ ₹0.80/min
    const estimatedMinutes = totalCalls * 1.5; // ~1.5 min avg call
    const cloudTelephonyCost = Math.round(estimatedMinutes * 0.80);
    const simGatewayCost = 0; // Free unlimited SIM
    const savings = cloudTelephonyCost;

    res.status(200).json({
      success: true,
      analytics: {
        totalContacts,
        totalCalls,
        successfulCalls,
        totalOrders,
        totalRevenueGenerated: totalRevenue,
        totalPendingDue,
        simCost: simGatewayCost,
        moneySavedVsCloud: savings,
        subSegments
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📊 15B. TODAY'S ROLE-WISE CALL REPORT & TRANSCRIPT VIEWER (Shared Helper)
async function buildDailyCallingReport(userId) {
  const Call = require('../models/callModel');
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [todayLogs, recentGatewayLogs, recentCalls] = await Promise.all([
    CallingLog.find({ userId, call_time: { $gte: startOfDay } }).sort({ call_time: -1 }).lean(),
    CallingLog.find({ userId }).sort({ call_time: -1 }).limit(30).lean(),
    Call.find({ userId }).sort({ createdAt: -1 }).limit(30).populate('leadId', 'name contactType').lean()
  ]);

  const roleStats = {};
  const ensureRole = (role) => {
    const key = String(role || 'general').toLowerCase().trim();
    if (!roleStats[key]) {
      roleStats[key] = {
        roleId: key,
        totalCalls: 0,
        interested: 0,
        ordered: 0,
        callback: 0,
        notInterested: 0,
        noAnswer: 0,
        paymentPromised: 0,
        wantsToJoin: 0,
        notJoining: 0,
        issuesCount: 0
      };
    }
    return roleStats[key];
  };

  for (const log of todayLogs) {
    const bucket = ensureRole(log.role_id);
    bucket.totalCalls++;
    const interest = String(log.result_json?.interest || '').toLowerCase().trim();
    const sTag = String(log.result_json?.smartTag || '').toLowerCase().trim();
    if (interest === 'haan' || interest === 'interested') bucket.interested++;
    else if (interest === 'ordered' || interest === 'order' || log.result_json?.order?.item) bucket.ordered++;
    else if (interest === 'baad_me' || log.result_json?.callback_date) bucket.callback++;
    else if (interest === 'na' || interest === 'not_interested' || interest === 'wrong_number') bucket.notInterested++;
    else if (interest === 'no_answer' || interest === 'busy') bucket.noAnswer++;

    if (sTag === 'payment_promised' || log.result_json?.payment_promise_date) bucket.paymentPromised++;
    if (sTag === 'wants_to_join') bucket.wantsToJoin++;
    if (sTag === 'not_joining') bucket.notJoining++;
    if (['rate_issue', 'other_issue', 'payment_dispute'].includes(sTag)) bucket.issuesCount++;
  }

  const formattedGateway = recentGatewayLogs.map((l) => ({
    id: String(l._id),
    contactName: l.contactName || 'Contact',
    contactPhone: l.contactPhone || '',
    roleId: l.role_id || 'general',
    outcome: l.result_json?.interest || 'called',
    smartTag: l.result_json?.smartTag || l.result_json?.interest || 'called',
    paymentPromiseDate: l.result_json?.payment_promise_date || null,
    transcript: l.transcript_or_summary || l.transitionDetails?.ruleApplied || '',
    durationSeconds: l.durationSeconds || 0,
    provider: l.provider || 'ai_voice',
    callTime: l.call_time || l.createdAt,
    recordingUrl: ''
  }));

  const formattedCalls = recentCalls.map((c) => {
    const transcriptLines = Array.isArray(c.transcript) && c.transcript.length > 0
      ? c.transcript.map((t) => `${t.role === 'assistant' ? '🤖 AI' : '👤 Customer'}: ${t.text}`).join('\n')
      : '';
    return {
      id: String(c._id),
      contactName: c.leadId?.name || c.to || 'Customer',
      contactPhone: c.to || '',
      roleId: c.leadId?.contactType || 'general',
      outcome: c.status || 'completed',
      transcript: transcriptLines || c.summary || '',
      durationSeconds: c.duration || 0,
      provider: c.provider || 'plivo',
      callTime: c.createdAt,
      recordingUrl: c.recordingUrl || ''
    };
  });

  const mergedTranscripts = [...formattedGateway, ...formattedCalls]
    .sort((a, b) => new Date(b.callTime || 0) - new Date(a.callTime || 0))
    .slice(0, 40);

  return {
    date: startOfDay.toISOString().split('T')[0],
    totalTodayCalls: todayLogs.length,
    roleBreakdown: Object.values(roleStats),
    recentTranscripts: mergedTranscripts
  };
}

exports.buildDailyCallingReport = buildDailyCallingReport;

exports.getDailyCallingReport = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const report = await buildDailyCallingReport(userId);
    return res.status(200).json({ success: true, report });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ⏸️ 16. TOGGLE DEVICE ACTIVE / PAUSE CALLING
exports.toggleDeviceActive = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { deviceId } = req.params;

    const device = await GatewayDevice.findOne({ userId, deviceId });
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });

    device.isActive = !device.isActive;
    await device.save();

    res.status(200).json({
      success: true,
      message: device.isActive ? '🟢 Remote Calling RESUMED for this device.' : '⏸️ Remote Calling PAUSED for this device.',
      isActive: device.isActive
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🗑️ 17. DISCONNECT / REVOKE GATEWAY DEVICE
exports.disconnectGatewayDevice = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { deviceId } = req.params;

    const query = { userId };
    if (deviceId && deviceId !== 'all') {
      query.deviceId = deviceId;
    }
    await GatewayDevice.deleteMany(query);

    res.status(200).json({
      success: true,
      message: 'Device disconnected and permissions revoked successfully.'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 🔄 18. LATEST ANDROID APK / APP VERSION CHECKER (Works for GitHub APK, Indus Appstore & Website Installs)
let cachedReleaseInfo = null;
let cachedReleaseAt = 0;

exports.getLatestAppVersion = async (req, res) => {
  const DEFAULT_VERSION = process.env.LATEST_ANDROID_VERSION || '1.8.6';
  const DEFAULT_APK_URL =
    process.env.LATEST_ANDROID_APK_URL ||
    'https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk';

  try {
    if (cachedReleaseInfo && Date.now() - cachedReleaseAt < 3 * 60 * 1000) {
      return res.status(200).json(cachedReleaseInfo);
    }

    // Primary fast check: GitHub web /releases/latest 302 Location header (never hits REST API IP rate limits!)
    try {
      const redirRes = await fetch('https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest', {
        method: 'HEAD',
        redirect: 'manual',
        headers: { 'User-Agent': 'DealClose-Server' }
      });
      const loc = redirRes.headers?.get?.('location') || '';
      const tagMatch = loc.match(/\/releases\/tag\/([^/?#]+)/i);
      if (tagMatch && tagMatch[1]) {
        const rawTag = tagMatch[1].trim();
        const cleanVer = rawTag.replace(/^v/i, '').replace(/-release$/i, '').trim();
        if (cleanVer) {
          cachedReleaseInfo = {
            success: true,
            latestVersion: cleanVer,
            latestVersionTag: rawTag,
            apkUrl: `https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/download/${rawTag}/dealclose-sim-gateway.apk`,
            releaseNotes: `DealClose AI ${rawTag}`,
            checkedAt: new Date().toISOString()
          };
          cachedReleaseAt = Date.now();
          return res.status(200).json(cachedReleaseInfo);
        }
      }
    } catch {
      // Fall through to GitHub REST API check
    }

    const ghRes = await fetch('https://api.github.com/repos/dealcloseaiin-ankush/dealclose-ai/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'DealClose-Server' }
    });

    if (ghRes.ok) {
      const rel = await ghRes.json();
      const rawTag = String(rel.tag_name || '').trim();
      const cleanVer = rawTag.replace(/^v/i, '').replace(/-release$/i, '').trim() || DEFAULT_VERSION;
      const apkAsset = Array.isArray(rel.assets)
        ? rel.assets.find((a) => a.name === 'dealclose-sim-gateway.apk') ||
          rel.assets.find((a) => a.name && a.name.endsWith('.apk'))
        : null;

      cachedReleaseInfo = {
        success: true,
        latestVersion: cleanVer,
        latestVersionTag: rawTag || `v${cleanVer}`,
        apkUrl: apkAsset?.browser_download_url || DEFAULT_APK_URL,
        releaseNotes: String(rel.body || rel.name || 'Performance & feature improvements').slice(0, 300),
        checkedAt: new Date().toISOString()
      };
      cachedReleaseAt = Date.now();
      return res.status(200).json(cachedReleaseInfo);
    }
  } catch (err) {
    console.warn('[AppVersion Check] GitHub release lookup warning:', err.message);
  }

  return res.status(200).json({
    success: true,
    latestVersion: cachedReleaseInfo?.latestVersion || DEFAULT_VERSION,
    latestVersionTag: cachedReleaseInfo?.latestVersionTag || `v${DEFAULT_VERSION}`,
    apkUrl: cachedReleaseInfo?.apkUrl || DEFAULT_APK_URL,
    releaseNotes: cachedReleaseInfo?.releaseNotes || 'Latest DealClose AI update available',
    checkedAt: new Date().toISOString()
  });
};

// 📦 19. DIRECT APK DOWNLOAD STREAM / REDIRECT (Reliable fallback for Android WebView & Browsers)
exports.downloadLatestApk = async (req, res) => {
  const FALLBACK_URL =
    process.env.LATEST_ANDROID_APK_URL ||
    'https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk';
  try {
    // Populate cachedReleaseInfo if server restarted recently
    if (!cachedReleaseInfo?.apkUrl) {
      try {
        const redirRes = await fetch('https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest', {
          method: 'HEAD',
          redirect: 'manual',
          headers: { 'User-Agent': 'DealClose-Server' }
        });
        const loc = redirRes.headers?.get?.('location') || '';
        const tagMatch = loc.match(/\/releases\/tag\/([^/?#]+)/i);
        if (tagMatch?.[1]) {
          const rawTag = tagMatch[1].trim();
          const cleanVer = rawTag.replace(/^v/i, '').replace(/-release$/i, '').trim();
          cachedReleaseInfo = {
            success: true,
            latestVersion: cleanVer || '1.8.8',
            latestVersionTag: rawTag,
            apkUrl: `https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/download/${rawTag}/dealclose-sim-gateway.apk`,
            releaseNotes: `DealClose AI ${rawTag}`,
            checkedAt: new Date().toISOString()
          };
          cachedReleaseAt = Date.now();
        }
      } catch (_) {}
    }

    const targetUrl = cachedReleaseInfo?.apkUrl || FALLBACK_URL;
    // Fast direct redirect by default so Android OkHttp/Chrome downloads at full GitHub CDN speed
    // instead of stalling on Render free-tier proxy bandwidth/timeouts.
    if (req.query.proxy !== '1') {
      return res.redirect(302, targetUrl);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const upstream = await fetch(targetUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'DealClose-Server' }
    }).finally(() => clearTimeout(timer));

    if (upstream.ok && upstream.body) {
      const contentLen = upstream.headers.get('content-length');
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', 'attachment; filename="dealclose-sim-gateway.apk"');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const { Readable } = require('stream');
      return Readable.fromWeb(upstream.body).pipe(res);
    }
    return res.redirect(302, targetUrl);
  } catch (err) {
    console.warn('[Download APK Proxy] Redirecting to GitHub:', err.message);
    return res.redirect(302, cachedReleaseInfo?.apkUrl || FALLBACK_URL);
  }
};

// 🤖 20. ANDROID WHATSAPP BUSINESS APP NOTIFICATION AUTO-REPLY (No Cloud API required!)
exports.handleWhatsAppAppAutoReply = async (req, res) => {
  try {
    const { deviceId, pairingCode, senderName, messageText, packageName } = req.body;
    if ((!deviceId && !pairingCode) || !messageText) {
      return res.status(400).json({ success: false, message: 'deviceId/pairingCode and messageText are required.' });
    }

    const User = require('../models/userModel');
    const Flow = require('../models/flowModel');
    const Message = require('../models/messageModel');
    const Lead = require('../models/leadModel');
    const aiService = require('../services/aiService');

    const device = await GatewayDevice.findOne(
      deviceId ? { deviceId } : { pairingCode }
    ).lean();

    if (!device?.userId) {
      return res.status(404).json({ success: false, message: 'Paired Android device not found.' });
    }

    const user = await User.findById(device.userId).lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'Owner account not found.' });
    }

    // Target workspace configured for WhatsApp Business App auto-reply (e.g., Ganesh Traders Sarangarh)
    const targetWs = (user.workspaces || []).find(w => w.whatsappBusinessAppAutoReply === true);
    if (!targetWs && user.whatsappAiReplyEnabled === false) {
      return res.status(200).json({ success: true, skip: true, reason: 'WhatsApp Business App Auto-Reply is turned off.' });
    }

    const wsId = targetWs?._id ? String(targetWs._id) : 'main';
    const cleanSender = String(senderName || 'Customer').trim().slice(0, 60);
    const senderKey = `WAB_${cleanSender.replace(/[^a-zA-Z0-9+]/g, '_').slice(0, 24)}`;

    // Check Flow triggers scoped to this workspace first
    const incomingLower = String(messageText || '').trim().toLowerCase();
    const flows = await Flow.find({ userId: user._id, workspaceId: wsId, isActive: { $ne: false } }).lean();
    let replyText = '';

    for (const flow of flows) {
      const nodes = flow.flowData?.nodes || [];
      const edges = flow.flowData?.edges || [];
      const trigger = nodes.find(n => n.type === 'trigger' || n.type === 'triggerNode');
      const kwStr = trigger?.data?.keyword || trigger?.data?.keywords || '';
      const kws = kwStr.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
      if (kws.some(k => incomingLower === k || incomingLower.includes(k))) {
        const nextEdge = edges.find(e => e.source === trigger.id);
        const nextNode = nextEdge ? nodes.find(n => n.id === nextEdge.target) : null;
        if (nextNode?.data?.message || nextNode?.data?.question) {
          replyText = nextNode.data.message || nextNode.data.question;
          break;
        }
      }
    }

    if (!replyText) {
      const bizName = targetWs?.name || user.businessName || 'DealClose Business';
      const bizDesc = targetWs?.businessDescription || user.businessDescription || '';
      const bizRules = targetWs?.aiRules || user.aiRules || '';
      const aiName = targetWs?.aiName || user.aiName || 'Assistant';
      const systemContext = `You are ${aiName}, responding on behalf of ${bizName} via WhatsApp Business.\nBusiness Details:\n${bizDesc}\nRules:\n${bizRules}\nKeep replies crisp (2-4 lines max) in natural polite Hinglish/Hindi matching customer language.`;

      replyText = await aiService.generateAIResponse(messageText, systemContext, 'whatsapp', user._id, 'wa-business-app-autoreply');
    }

    if (replyText) {
      await Lead.findOneAndUpdate(
        { userId: user._id, phoneNumber: senderKey },
        {
          $setOnInsert: { userId: user._id, name: cleanSender, phoneNumber: senderKey, source: `WhatsApp Business App (${targetWs?.name || 'Main'})`, status: 'new', createdBy: user._id },
          $set: { lastSelectedWorkspaceId: wsId }
        },
        { upsert: true }
      ).catch(() => {});

      await Message.create([
        { userId: user._id, workspaceId: wsId, customerPhone: senderKey, channel: 'whatsapp', messageText: `[${packageName || 'WA Business'}] ${messageText}`, direction: 'incoming', status: 'received', sentBy: 'customer', timestamp: new Date() },
        { userId: user._id, workspaceId: wsId, customerPhone: senderKey, channel: 'whatsapp', messageText: replyText, direction: 'outgoing', status: 'sent', sentBy: 'ai', timestamp: new Date() }
      ]).catch(() => {});
    }

    return res.status(200).json({ success: true, replyText, workspaceName: targetWs?.name || user.businessName });
  } catch (error) {
    console.error('handleWhatsAppAppAutoReply Error:', error.message);
    return res.status(500).json({ success: false, message: error.message });
  }
};
