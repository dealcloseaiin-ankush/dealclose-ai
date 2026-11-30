/**
 * 🚀 PLIVO VOICE WEBHOOK CONTROLLER
 * ====================================================================
 * Handles incoming call webhooks from Plivo and instructs Plivo
 * to establish a real-time bidirectional WebSocket stream with DealClose AI.
 */

exports.handlePlivoVoice = async (req, res) => {
  try {
    const from = req.body?.From || req.query?.From || 'Unknown';
    const to = req.body?.To || req.query?.To || 'PlivoNumber';
    const callUuid = req.body?.CallUUID || req.query?.CallUUID || `PLIVO_${Date.now()}`;

    console.log(`📞 [Plivo Voice Webhook] Call connected: From=${from} -> To=${to} (UUID: ${callUuid})`);

    // Determine WebSocket URL (wss://dealclose-ai.onrender.com/api/webhooks/plivo/stream)
    const host = req.get('host') || 'dealclose-ai.onrender.com';
    const wsProto = host.includes('localhost') ? 'ws' : 'wss';
    const streamUrl = `${wsProto}://${host}/api/webhooks/plivo/stream`;

    console.log(`🔗 [Plivo Voice] Directing audio stream to: ${streamUrl}`);

    // Plivo XML Response instructing bidirectional audio streaming
    const plivoXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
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
