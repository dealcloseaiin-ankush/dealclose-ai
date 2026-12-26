const Call = require('../models/callModel');
const Lead = require('../models/leadModel');
const callService = require('../services/callService');
const User = require('../models/userModel');
const GatewayDevice = require('../models/gatewayDeviceModel');
const CallingContact = require('../models/callingContactModel');
const twilio = require('twilio');
const { placePlivoOutboundCall } = require('./plivo.webhook.controller');

// @desc    Real-time AI Calling & Telephony Diagnostics (OpenAI, Plivo, Deepgram, SIM Gateway, VyaparBook)
// @route   GET /api/calls/diagnostics
exports.getCallDiagnostics = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const hasOpenAi = Boolean(process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('dummy'));
    const hasPlivoAuth = Boolean(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN);
    const plivoNumber = process.env.PLIVO_PHONE_NUMBER || '';
    const plivoShopCallerId = process.env.PLIVO_SHOP_CALLER_ID || '';
    const hasDeepgram = Boolean(process.env.DEEPGRAM_API_KEY);

    const [devices, udharCount, vendorCount, quotationCount, totalSynced] = await Promise.all([
      GatewayDevice.find({ userId, isOnline: true, isActive: { $ne: false } }).select('deviceName batteryLevel').lean(),
      Lead.countDocuments({ userId, contactType: 'udhar' }),
      Lead.countDocuments({ userId, contactType: 'supplier' }),
      Lead.countDocuments({ userId, contactType: 'quotation' }),
      Lead.countDocuments({ userId, accountingSoftware: 'VyaparBook ERP' })
    ]);

    const voiceEngine = hasOpenAi && (process.env.AI_VOICE_ENGINE !== 'deepgram' || !hasDeepgram)
      ? `OpenAI Realtime (${process.env.OPENAI_REALTIME_MODEL || 'gpt-4o-realtime-preview'})`
      : (hasDeepgram ? 'Deepgram STT/TTS + GPT-4o-mini' : 'Not Configured');

    return res.status(200).json({
      success: true,
      diagnostics: {
        openaiReady: hasOpenAi,
        voiceEngine,
        plivoReady: hasPlivoAuth,
        plivoNumberSet: Boolean(plivoNumber || plivoShopCallerId),
        plivoFromHint: plivoNumber || plivoShopCallerId || 'Missing',
        deepgramReady: hasDeepgram,
        simGatewayOnlineCount: devices.length,
        simDevices: devices.map((d) => d.deviceName),
        vyaparbookSynced: {
          total: totalSynced,
          udhar: udharCount,
          vendors: vendorCount,
          quotations: quotationCount
        }
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// @desc    Get call history
// @route   GET /api/calls
exports.getCalls = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId } = req.query;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    
    const query = { userId };
    if (workspaceId && workspaceId !== 'main' && workspaceId !== 'all') {
      query.workspaceId = workspaceId;
    } else if (workspaceId === 'main') {
      query.$or = [{ workspaceId: 'main' }, { workspaceId: { $exists: false } }, { workspaceId: null }];
    }

    const calls = await Call.find(query).sort({ createdAt: -1 });
    res.status(200).json(calls);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Initiate a call
// @route   POST /api/calls/dial
exports.initiateCall = async (req, res) => {
  const { phoneNumber, leadId } = req.body;
  const userId = req.user?._id || req.user?.id;
  if (!userId) return res.status(401).json({ message: 'Unauthorized' });

  if (!phoneNumber) {
    return res.status(400).json({ message: 'Phone number is required' });
  }

  try {
    const user = await User.findById(userId);
    let newCall;

    // 🚀 OPTION 1: USER'S OWN TWILIO NUMBER (If Configured in Settings)
    if (user && user.twilioConfig && user.twilioConfig.accountSid && user.twilioConfig.authToken && user.twilioConfig.phoneNumber) {
      console.log(`📞 [Calling] Using User's Custom Twilio Number...`);
      const client = twilio(user.twilioConfig.accountSid, user.twilioConfig.authToken);
      
      const call = await client.calls.create({
        url: `${process.env.BASE_URL}/api/webhooks/twilio/voice`, // Yahan WebSocket ka route aayega
        to: phoneNumber,
        from: user.twilioConfig.phoneNumber
      });

      newCall = await Call.create({
        userId,
        sid: call.sid, 
        to: phoneNumber,
        status: call.status, 
        leadId: leadId,
        provider: 'twilio_custom'
      });
      
      if (leadId) {
        await Lead.findByIdAndUpdate(leadId, { $push: { timeline: { eventType: 'Call Made', description: `Outbound call initiated to ${phoneNumber} via Twilio`, timestamp: new Date() } } });
      }
    } 
    // 🚀 OPTION 2: PLATFORM'S MASTER EXOTEL NUMBER (Default System)
    else {
      console.log(`📞 [Calling] Using Master Exotel Number...`);
      const exotelNumber = process.env.EXOTEL_EXOPHONE;
      const webhookUrl = `${process.env.BASE_URL}/api/webhooks/voice`;
      const call = await callService.initiateCall(phoneNumber, exotelNumber, webhookUrl);

      newCall = await Call.create({
        userId,
        sid: call.Sid || call.sid || Date.now().toString(), 
        to: phoneNumber,
        status: call.Status || call.status || 'queued', 
        leadId: leadId,
        provider: 'exotel_master'
      });
      
      if (leadId) {
        await Lead.findByIdAndUpdate(leadId, { $push: { timeline: { eventType: 'Call Made', description: `Outbound call initiated to ${phoneNumber} via Exotel`, timestamp: new Date() } } });
      }
    }

    res.status(200).json({ success: true, message: 'Call initiated', call: newCall });
  } catch (error) {
    console.error('Exotel Error:', error);
    res.status(500).json({ message: 'Failed to initiate call', error: error.message });
  }
};

// @desc    Get all leads grouped by 5 calling buckets
// @route   GET /api/calls/buckets
exports.getCallingBuckets = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId } = req.query;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const query = { userId };
    if (workspaceId && workspaceId !== 'main' && workspaceId !== 'all') {
      query.lastSelectedWorkspaceId = workspaceId;
    } else if (workspaceId === 'main') {
      query.$or = [{ lastSelectedWorkspaceId: 'main' }, { lastSelectedWorkspaceId: { $exists: false } }, { lastSelectedWorkspaceId: null }];
    }

    const leads = await Lead.find(query).sort({ createdAt: -1 });

    const buckets = {
      fresh_pool: [],
      today_queue: [],
      scheduled_followup: [],
      busy_retry: [],
      lost_archive: []
    };

    leads.forEach(lead => {
      const bucket = lead.callingBucket || 'fresh_pool';
      if (buckets[bucket]) {
        buckets[bucket].push(lead);
      } else {
        buckets.fresh_pool.push(lead);
      }
    });

    // Sort scheduled_followup by followUpDate ascending (earliest first, including overdue!)
    buckets.scheduled_followup.sort((a, b) => {
      const dateA = a.followUpDate ? new Date(a.followUpDate).getTime() : Infinity;
      const dateB = b.followUpDate ? new Date(b.followUpDate).getTime() : Infinity;
      return dateA - dateB;
    });

    res.status(200).json({ success: true, buckets });
  } catch (error) {
    console.error('Get Calling Buckets Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// @desc    Move lead from one calling bucket to another (Drag & Drop or Manual)
// @route   PUT /api/calls/bucket-move
exports.moveCallingBucket = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { leadId, targetBucket } = req.body;

    if (!leadId || !targetBucket) {
      return res.status(400).json({ success: false, message: 'leadId and targetBucket are required' });
    }

    const lead = await Lead.findOne({ _id: leadId, userId });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    const previousBucket = lead.callingBucket || 'fresh_pool';
    lead.callingBucket = targetBucket;

    lead.timeline.push({
      eventType: 'Bucket Shift',
      description: `Lead moved from "${previousBucket}" to "${targetBucket}".`,
      timestamp: new Date()
    });

    await lead.save();

    res.status(200).json({ success: true, message: `Lead moved to ${targetBucket}`, lead });
  } catch (error) {
    console.error('Move Calling Bucket Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// @desc    Batch assign fresh leads to Today's Calling Queue (e.g. 50 or 100 leads)
// @route   POST /api/calls/batch-assign-today
exports.batchAssignToday = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { count = 50, workspaceId } = req.body;

    const query = { userId, callingBucket: { $in: ['fresh_pool', null] } };
    if (workspaceId && workspaceId !== 'main' && workspaceId !== 'all') {
      query.lastSelectedWorkspaceId = workspaceId;
    } else if (workspaceId === 'main') {
      query.$or = [{ lastSelectedWorkspaceId: 'main' }, { lastSelectedWorkspaceId: { $exists: false } }, { lastSelectedWorkspaceId: null }];
    }

    const leadsToMove = await Lead.find(query).limit(Number(count));

    if (leadsToMove.length === 0) {
      return res.status(200).json({ success: true, message: 'No fresh uncalled leads available in Fresh Pool.', count: 0 });
    }

    const leadIds = leadsToMove.map(l => l._id);

    await Lead.updateMany(
      { _id: { $in: leadIds } },
      {
        $set: { callingBucket: 'today_queue' },
        $push: {
          timeline: {
            eventType: 'Batch Assigned',
            description: `Assigned to Today's Calling Queue (Batch of ${leadsToMove.length})`,
            timestamp: new Date()
          }
        }
      }
    );

    res.status(200).json({
      success: true,
      message: `Successfully moved ${leadsToMove.length} fresh leads to Today's Calling Queue!`,
      count: leadsToMove.length
    });
  } catch (error) {
    console.error('Batch Assign Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// @desc    Log a manual call made by staff with outcome, summary/niskoor, and follow-up date
// @route   POST /api/calls/log-manual
exports.logManualCall = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const {
      leadId,
      outcome,
      summary,
      followUpDate,
      callerType = 'staff',
      targetBucket,
      calledFromNumber = '',
      callerIdentityLabel = '',
      durationSeconds = 0
    } = req.body;

    if (!leadId) return res.status(400).json({ success: false, message: 'leadId is required' });

    const lead = await Lead.findOne({ _id: leadId, userId });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    lead.callAttempts = (lead.callAttempts || 0) + 1;
    lead.lastCallDate = new Date();
    lead.lastCallOutcome = outcome;
    lead.lastCallerType = callerType;
    lead.lastCallerName = callerIdentityLabel || (callerType === 'ai' ? 'AI Voice Bot' : staffName);
    lead.lastCallSummary = summary || '';

    // Determine target bucket if not explicitly passed
    let finalBucket = targetBucket;
    if (!finalBucket) {
      if (outcome === 'callback_scheduled' || followUpDate) {
        finalBucket = 'scheduled_followup';
      } else if (outcome === 'busy' || outcome === 'no_answer') {
        finalBucket = 'busy_retry';
      } else if (outcome === 'not_interested' || outcome === 'wrong_number') {
        finalBucket = 'lost_archive';
      } else {
        finalBucket = 'today_queue';
      }
    }

    lead.callingBucket = finalBucket;

    if (followUpDate) {
      lead.followUpDate = new Date(followUpDate);
    }

    const callerLabel = callerType === 'ai' ? '🤖 AI Voice Bot' : `👤 ${callerIdentityLabel || `Staff [${staffName}]`}`;
    const originLabel = calledFromNumber ? ` (From: ${calledFromNumber})` : '';
    const durationLabel = durationSeconds > 0 ? ` [Duration: ${Math.floor(durationSeconds/60)}m ${durationSeconds%60}s]` : '';
    const outcomeLabel = outcome ? outcome.replace(/_/g, ' ').toUpperCase() : 'CALL COMPLETED';

    lead.timeline.push({
      eventType: 'Call Logged',
      description: `${callerLabel}${originLabel} logged call [${outcomeLabel}]${durationLabel}: ${summary || 'No notes'}${followUpDate ? ` | Next Callback: ${new Date(followUpDate).toLocaleString()}` : ''}`,
      timestamp: new Date()
    });

    await lead.save();

    res.status(200).json({
      success: true,
      message: 'Call logged successfully and lead bucket updated!',
      lead
    });
  } catch (error) {
    console.error('Log Manual Call Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// 🎙️ PRE-BUILT INDUSTRY AI VOICE CALLING SCRIPTS (Hindi + Hinglish Natural Audio Flows)
const VOICE_SCRIPTS = {
  real_estate: {
    id: 'real_estate',
    title: '🏡 Real Estate Site Visit Confirmation Call',
    language: 'Hindi / Hinglish (Warm & Professional)',
    audioAgent: 'Priya (Indian Female - Natural Conversational)',
    opening: 'Namaste {CustomerName} ji! Main {BusinessName} se baat kar rahi hoon. Aapne hamare luxury project ke liye inquiry ki thi.',
    pitch: 'Kya aap iss Sunday 11 AM hamare site visit par aakar sample flat dekhna pasand karenge? Exclusive pre-launch discount available hai.',
    objectionHandling: 'Agar weekend busy hai, toh main weekday me Tuesday ya Thursday ka slot reserve kar sakti hoon.',
    closingAction: 'Automated WhatsApp Location Pin & Calendar Invite sent.'
  },
  retail_fashion: {
    id: 'retail_fashion',
    title: '🛍️ VIP Festive Exclusive Discount Invitation',
    language: 'Hinglish (Exciting & Friendly)',
    audioAgent: 'Aman (Indian Male - Dynamic Retail)',
    opening: 'Hello {CustomerName} ji! {BusinessName} se special customer appreciation offer ke silsile me call kiya tha.',
    pitch: 'Aapke account par Flat 25% OFF ka festive voucher activate hua hai. Valid till this Sunday only!',
    objectionHandling: 'Aap online store se bhi order kar sakte hain ya shop par visit kar sakte hain.',
    closingAction: '25% OFF Coupon Code & Catalog link sent via WhatsApp.'
  },
  gym_fitness: {
    id: 'gym_fitness',
    title: '💪 Free VIP Workout Pass & Trainer Booking',
    language: 'Hinglish (Energetic Fitness Coach)',
    audioAgent: 'Rohit (Athletic & Enthusiastic)',
    opening: 'Hey {CustomerName}! {BusinessName} fitness team se baat kar raha hoon.',
    pitch: 'Aapka 3-Day Free VIP Gym Trial Pass confirm ho chuka hai. Aap morning 7 AM ya evening 6 PM kab aana pasand karenge?',
    objectionHandling: 'Hamare certified personal trainers aapko bilkul free guidance denge bina kisi extra charge ke.',
    closingAction: 'VIP Pass QR & Trainer Slot sent to WhatsApp.'
  },
  payment_reminder: {
    id: 'payment_reminder',
    title: '💳 Payment & Due Invoice Gentle Reminder',
    language: 'Hindi / English (Polite & Professional)',
    audioAgent: 'Neha (Courteous Account Manager)',
    opening: 'Namaste {CustomerName} ji! {BusinessName} accounts department se Neha baat kar rahi hoon.',
    pitch: 'Aapka recent invoice balance pending hai. Kya main WhatsApp par direct UPI / Payment link share kar doon?',
    objectionHandling: 'Agar aap already pay kar chuke hain toh kripya receipt WhatsApp par share kar dein, hum turant reconcile kar lenge.',
    closingAction: 'Instant Payment Gateway Link & Receipt sent to WhatsApp.'
  },
  service_feedback: {
    id: 'service_feedback',
    title: '⭐ 5-Star Customer Feedback & Quality Check',
    language: 'Hinglish (Polite & Attentive)',
    audioAgent: 'Priya (Customer Happiness Lead)',
    opening: 'Hello {CustomerName} ji! {BusinessName} se feedback check ke liye call kiya hai. Aapka recent experience kaisa raha?',
    pitch: 'Agar aapko hamari service pasand aayi toh 10 second nikal kar Google par review zaroor dein, aapko next order par surprise discount milega!',
    objectionHandling: 'Agar koi problem aayi ho toh batayein, hamari manager team turant resolve karegi.',
    closingAction: 'Google Review Link & Loyalty Voucher sent to WhatsApp.'
  }
};

// @desc    Get Available AI Voice Calling Scripts
// @route   GET /api/calls/voice-scripts
exports.getVoiceScripts = async (req, res) => {
  try {
    res.json({ success: true, scripts: VOICE_SCRIPTS });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Trigger Automated AI Voice Calling Campaign for CRM Leads
// @route   POST /api/calls/trigger-ai-campaign
exports.triggerAiVoiceCampaign = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { 
      scriptType = 'real_estate', 
      customPitch = '', 
      customAgent = 'Priya (AI Voice Bot)', 
      leadIds = [],
      contactIds = [],
      roleId = '',
      targetBucket = 'fresh_pool', 
      count = 10, 
      workspaceId = 'main',
      preferredCarrier = 'auto'
    } = req.body;

    const user = await User.findById(userId);
    const script = VOICE_SCRIPTS[scriptType] || {
      title: customPitch ? 'Custom Business Campaign' : 'AI Voice Calling Campaign',
      audioAgent: customAgent,
      pitch: customPitch || 'Automated customer outreach and engagement.'
    };

    const VALID_CRM_TYPES = new Set([
      'customer', 'udhar', 'supplier', 'quotation', 'plumber', 'painter',
      'bore_mistri', 'electrician', 'contractor', 'carpenter', 'mason', 'general'
    ]);

    let leads = [];
    const perLeadGoalMap = new Map();

    if (leadIds && Array.isArray(leadIds) && leadIds.length > 0) {
      leads = await Lead.find({ userId, _id: { $in: leadIds } });
    } else if ((Array.isArray(contactIds) && contactIds.length > 0) || (roleId && roleId !== 'all')) {
      const contactQuery = { userId, do_not_call: { $ne: true } };
      if (Array.isArray(contactIds) && contactIds.length > 0) {
        contactQuery.contact_id = { $in: contactIds };
      } else if (roleId && roleId !== 'all') {
        contactQuery.role_id = String(roleId).toLowerCase().trim();
      }
      const matchedContacts = await CallingContact.find(contactQuery).limit(Number(count) || 50);
      for (const c of matchedContacts) {
        const cleanDigits = String(c.phone || '').replace(/\D/g, '');
        const cleanTen = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;
        if (!cleanTen) continue;
        const rKey = String(c.role_id || 'general').toLowerCase().trim();
        const cType = VALID_CRM_TYPES.has(rKey) ? rKey : 'general';
        const leadDoc = await Lead.findOneAndUpdate(
          { userId, phoneNumber: { $regex: new RegExp(`${cleanTen}$`) } },
          {
            $set: {
              name: c.name || 'Contact',
              phoneNumber: c.phone || cleanTen,
              contactType: cType,
              ...(c.notes ? { notes: c.notes } : {})
            },
            $setOnInsert: {
              userId,
              createdBy: userId,
              status: 'contacted',
              source: 'contacts_batch_call',
              lastSelectedWorkspaceId: workspaceId || 'main',
              createdAt: new Date()
            },
            $addToSet: { tags: rKey }
          },
          { upsert: true, new: true }
        );
        if (c.notes && String(c.notes).trim()) {
          perLeadGoalMap.set(String(leadDoc._id), String(c.notes).trim());
        }
        leads.push(leadDoc);
      }
    } else {
      const query = { userId };
      if (targetBucket && targetBucket !== 'all') {
        query.callingBucket = { $in: [targetBucket, null] };
      }
      if (workspaceId && workspaceId !== 'main' && workspaceId !== 'all') {
        query.lastSelectedWorkspaceId = workspaceId;
      }
      leads = await Lead.find(query).limit(Number(count) || 10);
    }

    if (leads.length === 0) {
      return res.status(200).json({ success: true, message: `No leads found to call.`, calledCount: 0 });
    }

    let successCount = 0;
    const businessName = user?.businessName || user?.fullName || 'DealClose AI Partner';
    const hasCustomTwilio = Boolean(
      user?.twilioConfig?.accountSid &&
      user?.twilioConfig?.authToken &&
      user?.twilioConfig?.phoneNumber &&
      process.env.BASE_URL
    );
    const hasPlivo = Boolean(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN);
    const activeGateway = await GatewayDevice.findOne({ userId, isOnline: true, isActive: { $ne: false } });
    const dispatchMode = (preferredCarrier === 'plivo' && hasPlivo)
      ? 'plivo_live'
      : (preferredCarrier === 'sim' && activeGateway)
        ? 'sim_gateway_live'
        : hasCustomTwilio
          ? 'twilio_live'
          : activeGateway
            ? 'sim_gateway_live'
            : hasPlivo
              ? 'plivo_live'
              : 'simulation_no_carrier';
    const twilioClient = hasCustomTwilio
      ? twilio(user.twilioConfig.accountSid, user.twilioConfig.authToken)
      : null;
    let firstGatewayDialed = false;

    for (const lead of leads) {
      try {
        const cleanDigits = String(lead.phoneNumber || '').replace(/\D/g, '');
        if (cleanDigits.length < 10) {
          continue; // Skip contacts marked "No Phone" from live dialing
        }
        const custName = lead.name ? lead.name.split(' (')[0] : 'Customer';
        const individualScheme = perLeadGoalMap.get(String(lead._id)) || (lead.notes && String(lead.notes).trim()) || '';
        const callGoal = individualScheme
          ? (customPitch ? `${individualScheme} (${customPitch})` : individualScheme)
          : (customPitch || script.pitch || `${script.title} for ${businessName}`);
        let callSid = null;
        let providerUsed = 'ai_voice_agent';
        let statusUsed = 'completed';

        if (dispatchMode === 'plivo_live') {
          const plivoOut = await placePlivoOutboundCall({
            userId,
            phoneNumber: lead.phoneNumber,
            leadId: lead._id,
            mode: 'platform',
            customGoal: callGoal,
            host: req.get('host') || 'dealclose-ai.onrender.com'
          });
          if (plivoOut?.blockedByVyaparBook) {
            continue;
          }
          callSid = plivoOut.requestUuid;
          providerUsed = 'plivo';
          statusUsed = 'queued';
        } else if (dispatchMode === 'twilio_live' && twilioClient && lead.phoneNumber) {
          const tCall = await twilioClient.calls.create({
            url: `${process.env.BASE_URL}/api/webhooks/twilio/voice?leadId=${lead._id}`,
            to: lead.phoneNumber,
            from: user.twilioConfig.phoneNumber
          });
          callSid = tCall.sid;
          providerUsed = 'twilio_custom';
          statusUsed = tCall.status || 'queued';
        } else if (dispatchMode === 'sim_gateway_live' && activeGateway && lead.phoneNumber) {
          const cleanTen = String(lead.phoneNumber).replace(/\D/g, '').slice(-10);
          const contactId = `CRM_${lead._id}`;
          await CallingContact.findOneAndUpdate(
            { userId, contact_id: contactId },
            {
              $set: {
                userId,
                contact_id: contactId,
                name: custName,
                phone: String(lead.phoneNumber).trim(),
                phone_normalized: cleanTen,
                notes: callGoal,
                auto_call_enabled: true,
                status: 'queued'
              }
            },
            { upsert: true, new: true }
          );

          if (!firstGatewayDialed && (!activeGateway.currentCall?.status || ['idle', 'ended'].includes(activeGateway.currentCall.status))) {
            callSid = `CALL_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
            activeGateway.currentCall = {
              callId: callSid,
              contactId,
              phoneNumber: String(lead.phoneNumber).trim(),
              roleId: scriptType || 'general',
              customGoal: callGoal,
              simSlot: 1,
              startedAt: new Date(),
              status: 'dialing'
            };
            await activeGateway.save();
            firstGatewayDialed = true;
          }
          providerUsed = 'android_sim_gateway';
          statusUsed = firstGatewayDialed ? 'dialing' : 'queued';
        }

        let summaryText = dispatchMode === 'simulation_no_carrier'
          ? `CRM Queue Logged (No active SIM Gateway, Plivo or Twilio connected yet) for ${custName}. Script: [${script.title}].`
          : `Live AI Call dispatched via ${dispatchMode === 'plivo_live' ? 'Plivo + OpenAI Voice' : dispatchMode === 'twilio_live' ? 'Twilio' : activeGateway?.deviceName || 'Home SIM Gateway'} to ${custName}. Script: [${script.title}].`;

        if (scriptType === 'payment_reminder' || lead.dueAmount > 0) {
          const commitDays = lead.commitmentDays || 7;
          const overdue = lead.overdueDays || 0;
          let delayText = `${overdue} din`;
          if (overdue >= 60) delayText = `${Math.floor(overdue / 30)} mahine (${Math.floor(overdue / 30)} months)`;
          else if (overdue >= 30) delayText = '1 mahina (1 month)';
          else if (overdue >= 14) delayText = `${Math.floor(overdue / 7)} hafte (${Math.floor(overdue / 7)} weeks)`;

          summaryText = `${dispatchMode === 'simulation_no_carrier' ? 'CRM Queue Logged' : 'Live AI Call'} (${script.audioAgent || customAgent}) for ${custName} regarding pending Bill #${lead.invoiceNumber || 'N/A'} of ₹${Number(lead.dueAmount || 0).toLocaleString('en-IN')} (${delayText} past ${commitDays}-day commitment).`;
        }

        lead.callAttempts = (lead.callAttempts || 0) + 1;
        lead.lastCallDate = new Date();
        lead.lastCallOutcome = dispatchMode === 'simulation_no_carrier' ? 'queued_no_carrier' : 'dialing_initiated';
        lead.lastCallerType = 'ai';
        lead.lastCallerName = `🤖 ${script.audioAgent || customAgent}`;
        lead.lastCallSummary = summaryText;
        lead.callingBucket = dispatchMode === 'simulation_no_carrier' ? 'today_queue' : 'scheduled_followup';

        lead.timeline.push({
          eventType: dispatchMode === 'simulation_no_carrier' ? 'AI Campaign Queued (Offline)' : 'Live AI Voice Call Dispatched',
          description: `🤖 ${summaryText}`,
          timestamp: new Date()
        });

        await lead.save();

        if (dispatchMode !== 'plivo_live') {
          await Call.create({
            userId,
            workspaceId: lead.lastSelectedWorkspaceId || workspaceId || 'main',
            sid: callSid || undefined,
            to: lead.phoneNumber,
            status: statusUsed,
            leadId: lead._id,
            provider: providerUsed,
            duration: 0
          });
        }

        successCount++;
      } catch (err) {
        console.warn(`[AI Call Error for ${lead.phoneNumber}]:`, err.message);
      }
    }

    res.json({
      success: true,
      dispatchMode,
      message: dispatchMode === 'simulation_no_carrier'
        ? `No active Home SIM Gateway phone or Twilio configured — queued ${successCount} leads in Today's Calling Queue (connect Home SIM Phone in SIM Calling to dial live).`
        : `Live AI Voice Campaign dispatched (${dispatchMode === 'twilio_live' ? 'Twilio' : activeGateway?.deviceName}) for ${successCount} leads!`,
      calledCount: successCount,
      script: script.title
    });
  } catch (error) {
    console.error('Trigger AI Calling Campaign Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Import accounting dues / bills from Tally, Busy, Vyapar, Marg, or custom Excel
// @route   POST /api/calls/import-accounting-bills
exports.importAccountingBills = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { bills, accountingSoftware = 'Accounting Excel', workspaceId } = req.body;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!Array.isArray(bills) || bills.length === 0) {
      return res.status(400).json({ success: false, message: 'No bill records provided' });
    }

    let createdCount = 0;
    let updatedCount = 0;
    let skippedPaidCount = 0;

    for (const bill of bills) {
      const rawPhone = String(bill.phoneNumber || bill.phone || '').trim();
      const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10);
      const rawInvoice = String(bill.invoiceNumber || bill.billNo || '').trim();
      const partyName = String(bill.name || bill.partyName || 'Customer').trim();
      const dueAmount = parseFloat(bill.dueAmount || bill.amount || bill.balance || 0) || 0;
      let overdueDays = parseInt(bill.overdueDays || bill.days || 0, 10) || 0;
      const invoiceDate = String(bill.invoiceDate || bill.date || '').trim();

      // 🤝 Commitment / Credit Days (Shop Owner & Customer agreement, default 7 days)
      const commitmentDays = parseInt(bill.commitmentDays || bill.creditDays || bill.creditPeriod || bill.terms || 7, 10) || 7;
      let dueDate = String(bill.dueDate || '').trim();

      // If dueDate is not explicitly provided, calculate it from invoiceDate + commitmentDays
      if (!dueDate && invoiceDate) {
        const invD = new Date(invoiceDate);
        if (!isNaN(invD.getTime())) {
          invD.setDate(invD.getDate() + commitmentDays);
          dueDate = invD.toISOString().split('T')[0];

          // If overdueDays was not provided or 0, calculate delay beyond commitment due date
          if (!overdueDays) {
            const today = new Date();
            const diffTime = today.getTime() - invD.getTime();
            const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
            if (diffDays > 0) overdueDays = diffDays;
          }
        }
      }

      // Calculate readable overdue text (e.g. 1 month, 2 months, or N days)
      let delayText = overdueDays > 0 ? `${overdueDays} din` : 'On time';
      if (overdueDays >= 60) {
        delayText = `${Math.floor(overdueDays / 30)} mahine (${Math.floor(overdueDays / 30)} months)`;
      } else if (overdueDays >= 30) {
        delayText = '1 mahina (1 month)';
      } else if (overdueDays >= 14) {
        delayText = `${Math.floor(overdueDays / 7)} hafte (${Math.floor(overdueDays / 7)} weeks)`;
      }

      if (!partyName && !cleanPhone && !rawInvoice) continue;

      // Smart Deduplication Query:
      let query = { userId };
      if (rawInvoice) {
        query.invoiceNumber = { $regex: new RegExp('^' + rawInvoice.replace(/[-\/\^$*+?.()|[\]{}]/g, '\\$&') + '$', 'i') };
      } else if (cleanPhone) {
        query.phoneNumber = { $regex: cleanPhone };
      } else {
        query.name = { $regex: new RegExp('^' + partyName.replace(/[-\/\^$*+?.()|[\]{}]/g, '\\$&') + '$', 'i') };
      }

      const existingLead = await Lead.findOne(query);

      if (existingLead) {
        // SAFETY GUARD: Check if merchant already settled this payment or turned off calling
        if (existingLead.paymentStatus === 'paid' || existingLead.isCallEnabled === false) {
          // Do NOT reset to pending. Merchant already collected payment!
          skippedPaidCount++;
          continue;
        }

        // Existing bill is still pending: update balance / overdue days without creating duplicate cards
        existingLead.dueAmount = dueAmount;
        existingLead.overdueDays = overdueDays;
        if (invoiceDate) existingLead.invoiceDate = invoiceDate;
        if (accountingSoftware) existingLead.accountingSoftware = accountingSoftware;
        if (rawInvoice && !existingLead.invoiceNumber) existingLead.invoiceNumber = rawInvoice;
        if (cleanPhone && !existingLead.phoneNumber) existingLead.phoneNumber = cleanPhone;

        existingLead.notes = '[' + accountingSoftware + '] Pending dues: ₹' + dueAmount.toLocaleString('en-IN') + ', Overdue: ' + overdueDays + ' days (Invoice #' + (existingLead.invoiceNumber || 'N/A') + ').';

        existingLead.timeline.push({
          eventType: 'Accounting Sync',
          description: '🔄 Sheet Re-upload: Synced dues ₹' + dueAmount.toLocaleString('en-IN') + ' (' + overdueDays + ' days overdue). Preserved existing queue & call history.',
          timestamp: new Date()
        });

        await existingLead.save();
        updatedCount++;
      } else {
        // Fresh new overdue bill
        const newLead = new Lead({
          userId,
          lastSelectedWorkspaceId: workspaceId || 'main',
          name: partyName,
          phoneNumber: cleanPhone || rawPhone,
          invoiceNumber: rawInvoice,
          invoiceDate: invoiceDate,
          dueAmount: dueAmount,
          overdueDays: overdueDays,
          paymentStatus: 'pending',
          isCallEnabled: true,
          accountingSoftware: accountingSoftware || 'Accounting Excel',
          callingBucket: 'today_queue',
          status: dueAmount > 25000 || overdueDays > 30 ? 'hot' : 'new',
          tags: ['Payment Dues', accountingSoftware || 'Accounting'],
          notes: '[' + accountingSoftware + '] Pending dues ₹' + dueAmount.toLocaleString('en-IN') + ' for Invoice #' + (rawInvoice || 'N/A') + '. Overdue by ' + overdueDays + ' days.',
          timeline: [{
            eventType: 'Accounting Bill Imported',
            description: '📥 Imported from ' + accountingSoftware + ': Bill #' + (rawInvoice || 'N/A') + ' of ₹' + dueAmount.toLocaleString('en-IN') + ' (' + overdueDays + ' days overdue).',
            timestamp: new Date()
          }]
        });

        await newLead.save();
        createdCount++;
      }
    }

    res.status(200).json({
      success: true,
      message: 'Sync Complete: ' + createdCount + ' new bills imported, ' + updatedCount + ' existing bills updated, ' + skippedPaidCount + ' already-settled bills protected from calls.',
      summary: { createdCount, updatedCount, skippedPaidCount, totalProcessed: bills.length }
    });
  } catch (error) {
    console.error('Import Accounting Bills Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    1-Click Mark as Paid or Reopen Payment Dues
// @route   PATCH /api/calls/toggle-payment-status/:leadId
exports.togglePaymentStatus = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { leadId } = req.params;
    const { status, isCallEnabled } = req.body;

    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const lead = await Lead.findOne({ _id: leadId, userId });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });

    const targetStatus = status || (lead.paymentStatus === 'paid' ? 'pending' : 'paid');
    lead.paymentStatus = targetStatus;
    lead.isCallEnabled = targetStatus === 'paid' ? false : (isCallEnabled !== undefined ? isCallEnabled : true);

    const logDesc = targetStatus === 'paid'
      ? '💰 Payment Settled: Marked as PAID (पेमेंट जमा). AI Calling turned OFF.'
      : '🔄 Payment Re-opened: Marked as PENDING. AI Calling re-enabled.';

    lead.timeline.push({
      eventType: 'Payment Status Changed',
      description: logDesc,
      timestamp: new Date()
    });

    await lead.save();

    res.status(200).json({
      success: true,
      message: targetStatus === 'paid' ? 'Payment marked as Paid! AI calling disabled.' : 'Payment re-opened as Pending.',
      lead
    });
  } catch (error) {
    console.error('Toggle Payment Status Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};
