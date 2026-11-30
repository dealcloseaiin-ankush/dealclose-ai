const Call = require('../models/callModel');
const Lead = require('../models/leadModel');
const vyaparbookService = require('../services/vyaparbookService');

/**
 * 🚀 PLIVO VOICE WEBHOOK CONTROLLER
 * ====================================================================
 * - Handles incoming/outbound call answer webhooks from Plivo.
 * - Activates call recording (free 90 days storage on Plivo).
 * - Connects bidirectional real-time audio WebSocket stream.
 * - Captures Plivo recording URL callback and links it in MongoDB Call history.
 */

// 1. Plivo Answer / Voice Webhook
exports.handlePlivoVoice = async (req, res) => {
  try {
    const from = req.body?.From || req.query?.From || 'Unknown';
    const to = req.body?.To || req.query?.To || 'PlivoNumber';
    const callUuid = req.body?.CallUUID || req.query?.CallUUID || `PLIVO_${Date.now()}`;
    const leadId = req.query?.leadId || req.body?.leadId || null;
    const userId = req.query?.userId || req.body?.userId || null;
    const callerMode = req.query?.callerMode || 'platform'; // 'shop' (verified shop mobile) or 'platform'

    console.log(`📞 [Plivo Voice Webhook] Call answered: From=${from} -> To=${to} (UUID: ${callUuid}, Mode: ${callerMode})`);

    const host = req.get('host') || 'dealclose-ai.onrender.com';
    const wsProto = host.includes('localhost') ? 'ws' : 'wss';
    const httpProto = host.includes('localhost') ? 'http' : 'https';

    const streamUrl = `${wsProto}://${host}/api/webhooks/plivo/stream`;
    const recordCallbackUrl = `${httpProto}://${host}/api/webhooks/plivo/record-callback`;

    // Ensure initial Call document exists in MongoDB
    Call.findOneAndUpdate(
      { sid: callUuid },
      {
        $setOnInsert: {
          sid: callUuid,
          userId: userId,
          to: to,
          from: from,
          callType: 'web',
          status: 'in-progress',
          provider: 'plivo',
          leadId: leadId
        }
      },
      { upsert: true, new: true }
    ).catch(e => console.warn("Call upsert non-fatal warning:", e.message));

    // Plivo XML Response:
    // 1. <Record> records the audio session and pings record-callback when done.
    // 2. <Stream> opens bidirectional WebSocket for Deepgram + OpenAI AI Agent.
    const plivoXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
    <Record action="${recordCallbackUrl}" method="POST" recordSession="true" startOnDialAnswer="true" redirect="false" maxLength="3600" />
    <Stream bidirectional="true" streamUrl="${streamUrl}">
        ${streamUrl}
    </Stream>
</Response>`;

    res.set('Content-Type', 'application/xml');
    return res.status(200).send(plivoXml);
  } catch (error) {
    console.error('❌ [Plivo Voice Error]:', error.message);
    const fallbackXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
    <Speak>Namaste, our AI system is currently busy. Please call back shortly.</Speak>
</Response>`;
    res.set('Content-Type', 'application/xml');
    return res.status(200).send(fallbackXml);
  }
};

// 2. Plivo Recording Complete Callback
exports.handlePlivoRecordCallback = async (req, res) => {
  try {
    const callUuid = req.body?.CallUUID || req.query?.CallUUID;
    const recordUrl = req.body?.RecordUrl || req.query?.RecordUrl;
    const duration = parseInt(req.body?.RecordingDuration || req.query?.RecordingDuration || '0', 10);

    console.log(`🎙️ [Plivo Recording Saved] CallUUID: ${callUuid} | URL: ${recordUrl} | Duration: ${duration}s`);

    if (callUuid && recordUrl) {
      await Call.findOneAndUpdate(
        { sid: callUuid },
        {
          $set: {
            recordingUrl: recordUrl,
            duration: duration,
            status: 'completed'
          }
        }
      );
      console.log(`✅ [MongoDB Call Updated] Linked Plivo recording URL to Call ${callUuid}`);
    }

    res.status(200).json({ success: true, message: 'Recording URL saved' });
  } catch (error) {
    console.error('❌ [Plivo Record Callback Error]:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
};

// 3. Initiate Outbound Call via Plivo REST API (Dual Mode: Shop Mobile vs Plivo Virtual Number)
exports.initiatePlivoCall = async (req, res) => {
  try {
    const { phoneNumber, leadId, mode } = req.body; // mode: 'shop' or 'platform'
    const userId = req.user?._id || req.user?.id;
    if (!phoneNumber) {
      return res.status(400).json({ message: 'Phone number is required' });
    }

    // 🛡️ Step 2: Pre-Call Live Eligibility Check (VyaparBook ERP Integration)
    if (leadId) {
      try {
        const targetLead = await Lead.findById(leadId);
        if (targetLead && (targetLead.accountingSoftware === 'VyaparBook ERP' || targetLead.vyaparbookPartyId)) {
          const eligibility = await vyaparbookService.checkCallEligibility(targetLead.phoneNumber);
          if (eligibility && eligibility.eligibleToCall === false) {
            console.log(`⛔ [VyaparBook Pre-Call Gate] Skipping call to ${targetLead.phoneNumber}. Reason: ${eligibility.reason || eligibility.message}`);
            return res.status(200).json({
              success: false,
              blockedByVyaparBook: true,
              reason: eligibility.reason,
              message: eligibility.message || 'Call skipped: VyaparBook reports customer already paid or has active promise date.'
            });
          }
        }
      } catch (eligErr) {
        console.warn('VyaparBook Pre-Call check warning:', eligErr.message);
      }
    }

    const authId = process.env.PLIVO_AUTH_ID;
    const authToken = process.env.PLIVO_AUTH_TOKEN;

    if (!authId || !authToken) {
      return res.status(400).json({
        message: 'PLIVO_AUTH_ID or PLIVO_AUTH_TOKEN is not configured on server env yet. Please add them in Settings/Environment.'
      });
    }

    // Determine Caller ID based on user preference:
    // 'shop': Masked with user's verified shop mobile number (+917828289433)
    // 'platform': Official Plivo virtual business number
    const shopCallerId = process.env.PLIVO_SHOP_CALLER_ID || '+917828289433';
    const platformCallerId = process.env.PLIVO_PHONE_NUMBER || shopCallerId;
    const chosenCallerId = (mode === 'shop') ? shopCallerId : platformCallerId;

    const host = req.get('host') || 'dealclose-ai.onrender.com';
    const httpProto = host.includes('localhost') ? 'http' : 'https';
    const answerUrl = `${httpProto}://${host}/api/webhooks/plivo/voice?leadId=${leadId || ''}&userId=${userId || ''}&callerMode=${mode || 'platform'}`;

    console.log(`🚀 [Plivo Outbound] Dialing ${phoneNumber} with Caller ID: ${chosenCallerId} (Mode: ${mode || 'platform'})`);

    const plivoEndpoint = `https://api.plivo.com/v1/Account/${authId}/Call/`;
    const basicAuth = Buffer.from(`${authId}:${authToken}`).toString('base64');

    const plivoRes = await fetch(plivoEndpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${basicAuth}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: chosenCallerId,
        to: phoneNumber.replace(/\D/g, '').length === 10 ? `+91${phoneNumber.replace(/\D/g, '')}` : phoneNumber,
        answer_url: answerUrl,
        answer_method: 'POST'
      })
    });

    const data = await plivoRes.json();

    if (!plivoRes.ok) {
      console.error('❌ Plivo Outbound API Error:', data);
      return res.status(plivoRes.status).json({ message: data.message || 'Plivo call initiation failed', error: data });
    }

    const callUuid = data.request_uuid || `PLIVO_${Date.now()}`;

    const newCall = await Call.create({
      userId,
      sid: callUuid,
      to: phoneNumber,
      from: chosenCallerId,
      status: 'queued',
      leadId: leadId,
      provider: 'plivo',
      callType: 'web'
    });

    if (leadId) {
      await Lead.findByIdAndUpdate(leadId, {
        $push: {
          timeline: {
            eventType: 'AI Call Placed',
            description: `Outbound AI Call queued via Plivo (Caller ID: ${chosenCallerId})`,
            timestamp: new Date()
          }
        }
      }).catch(() => {});
    }

    res.status(200).json({ success: true, message: 'Call initiated via Plivo', call: newCall });
  } catch (err) {
    console.error('❌ [Plivo Dial Error]:', err.message);
    res.status(500).json({ message: 'Internal Server Error', error: err.message });
  }
};
