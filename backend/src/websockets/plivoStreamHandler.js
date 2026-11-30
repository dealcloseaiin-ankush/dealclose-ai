const OpenAI = require('openai');
const Call = require('../models/callModel');
const Lead = require('../models/leadModel');
const vyaparbookService = require('../services/vyaparbookService');
const WebSocket = require('ws');

// Global Pre-cached Audio for Plivo (8kHz mulaw)
let cachedPlivoGreetingAudio = null;
const ETHICAL_AI_GREETING = "Namaste! Main DealClose ka AI assistant bol raha hoon. Boliye, main aapki kya madad kar sakta hoon?";
const DNC_REGEX = /(mat karo|nahi chahiye|band karo|call mat karna|phone mat karo|delete karo|dnd|don't call|do not call)/i;

/**
 * Synthesize Deepgram TTS in 8kHz mulaw for Plivo
 */
async function synthesizePlivoTts(text) {
  if (!process.env.DEEPGRAM_API_KEY) return null;
  try {
    const ttsResponse = await fetch('https://api.deepgram.com/v1/speak?model=aura-asteria-en&encoding=mulaw&sample_rate=8000', {
      method: 'POST',
      headers: {
        'Authorization': `Token ${process.env.DEEPGRAM_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text })
    });
    if (ttsResponse.ok) {
      let buf = Buffer.from(await ttsResponse.arrayBuffer());
      if (buf.length > 44 && buf.slice(0, 4).toString('ascii') === 'RIFF') {
        buf = buf.slice(44);
      }
      return buf.toString('base64');
    }
  } catch (err) {
    console.warn("Plivo TTS synthesis error:", err.message);
  }
  return null;
}

// Pre-warm greeting audio
if (process.env.DEEPGRAM_API_KEY) {
  synthesizePlivoTts(ETHICAL_AI_GREETING).then(audio => {
    if (audio) {
      cachedPlivoGreetingAudio = audio;
      console.log(`⚡ [Plivo] Pre-cached ethical greeting audio (8kHz mulaw)`);
    }
  });
}

module.exports = function (ws) {
  let callId = 'PLIVO_' + Date.now();
  let streamId = null;
  let rawTranscript = [];
  let conversationHistory = [];
  let isAiSpeaking = false;
  let activePhone = null;
  let currentLead = null;
  let activeSystemPrompt = "You are a professional, polite AI calling assistant. Keep answers brief (1-2 short sentences maximum). Speak in natural conversational Hinglish. Be respectful and warm.";

  const openai = process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('dummy')
    ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    : null;

  // 1. Deepgram STT (8kHz mulaw, Hindi/Hinglish, 300ms endpointing)
  let deepgramLive;
  try {
    deepgramLive = new WebSocket('wss://api.deepgram.com/v1/listen?model=nova-2&language=hi&smart_format=true&encoding=mulaw&sample_rate=8000&endpointing=300&interim_results=true', {
      headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}` }
    });

    deepgramLive.on('open', () => {
      console.log(`✅ [Plivo Deepgram STT] Live connection active.`);
    });

    deepgramLive.on('message', async (data) => {
      try {
        const response = JSON.parse(data);
        if (!response.channel || !response.channel.alternatives[0]) return;

        const transcript = response.channel.alternatives[0].transcript?.trim() || '';
        if (!transcript) return;

        // Barge-in: If customer speaks while AI is playing audio, interrupt!
        if (isAiSpeaking && transcript.length > 3) {
          console.log(`🚨 [Plivo Barge-in] Customer spoke: "${transcript}". Clearing audio queue.`);
          isAiSpeaking = false;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'clearAudio' }));
          }
        }

        if (response.is_final || response.speech_final) {
          console.log(`👤 [Customer on Plivo]: "${transcript}"`);
          rawTranscript.push({ speaker: 'Customer', text: transcript, time: new Date() });
          conversationHistory.push({ role: 'user', content: transcript });

          // DNC Check
          if (DNC_REGEX.test(transcript)) {
            await handleDnc(transcript);
            return;
          }

          await processAiTurn();
        }
      } catch (err) {
        console.error("Plivo STT error:", err.message);
      }
    });

    deepgramLive.on('error', (err) => {
      console.error(`❌ [Plivo STT Error]:`, err.message);
    });
  } catch (err) {
    console.error("Plivo Deepgram init error:", err.message);
    return ws.close();
  }

  async function handleDnc(transcript) {
    const dncClosing = "Theek hai ji, main aapka number Do Not Call list me daal raha hoon. Aage se call nahi aayegi. Namaste.";
    rawTranscript.push({ speaker: 'AI', text: dncClosing, time: new Date() });
    const audioB64 = await synthesizePlivoTts(dncClosing);
    if (audioB64 && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event: 'playAudio', media: { payload: audioB64 } }));
    }
  }

  async function processAiTurn() {
    if (!openai) return;
    try {
      isAiSpeaking = true;
      const systemPrompt = activeSystemPrompt;

      const stream = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'system', content: systemPrompt }, ...conversationHistory],
        max_tokens: 65,
        temperature: 0.2,
        stream: true
      });

      let fullAiText = "";
      let sentenceBuffer = "";

      for await (const chunk of stream) {
        const token = chunk.choices[0]?.delta?.content || "";
        if (!token) continue;

        sentenceBuffer += token;
        fullAiText += token;

        const match = sentenceBuffer.match(/([^\.?!।\n]+[\.?!।\n]+)/);
        if (match) {
          const sentence = match[1].trim();
          sentenceBuffer = sentenceBuffer.slice(match[0].length);

          if (sentence.length > 0) {
            const audioB64 = await synthesizePlivoTts(sentence);
            if (audioB64 && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ event: 'playAudio', media: { payload: audioB64 } }));
            }
          }
        }
      }

      if (sentenceBuffer.trim().length > 0 && ws.readyState === WebSocket.OPEN) {
        const trailing = sentenceBuffer.trim();
        const audioB64 = await synthesizePlivoTts(trailing);
        if (audioB64 && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ event: 'playAudio', media: { payload: audioB64 } }));
        }
      }

      if (fullAiText.trim().length > 0) {
        const clean = fullAiText.replace(/\*/g, '').trim();
        conversationHistory.push({ role: 'assistant', content: clean });
        rawTranscript.push({ speaker: 'AI', text: clean, time: new Date() });
      }
    } catch (e) {
      console.warn("Plivo AI turn error:", e.message);
    } finally {
      isAiSpeaking = false;
    }
  }

  // Receive WebSocket messages from Plivo
  ws.on('message', async (message) => {
    try {
      const msg = JSON.parse(message);

      if (msg.event === 'start') {
        callId = msg.start?.callId || callId;
        streamId = msg.start?.streamId || streamId;
        activePhone = msg.start?.to || msg.start?.from || activePhone;
        console.log(`📞 [Plivo Stream Start] Call ID: ${callId}, Stream: ${streamId}, Phone: ${activePhone}`);

        // Dynamic Persona Lookup based on Lead contactType (Plumber, Electrician, Udhar, Customer)
        let dynamicGreeting = ETHICAL_AI_GREETING;
        try {
          const cleanPhone = String(activePhone || '').replace(/\D/g, '').slice(-10);
          if (cleanPhone.length >= 10) {
            currentLead = await Lead.findOne({ phoneNumber: { $regex: cleanPhone + '$' } }).lean();
          }
        } catch (leadLookupErr) {
          console.warn("Plivo Lead lookup non-fatal:", leadLookupErr.message);
        }

        if (currentLead) {
          const leadName = currentLead.name || 'Ji';
          const type = currentLead.contactType || 'customer';
          const due = currentLead.dueAmount || 0;

          if (type === 'plumber') {
            dynamicGreeting = `Namaste ${leadName}! Dukan se baat kar raha hoon. Plumbers bhaiyon ke liye Astral aur Supreme pipes aur fittings par special wholesale rate offer aaya hai.`;
            activeSystemPrompt = `You are the AI caller for a premier Hardware & Sanitary store in Sarangarh. You are talking to ${leadName}, a valued plumber/mistri. Inform him about wholesale prices, fresh stock of Astral/Supreme fittings, PVC/CPVC pipes, and quick site delivery. Keep answers short (1-2 sentences in natural Hindi/Hinglish). Be respectful and address him respectfully.`;
          } else if (type === 'electrician') {
            dynamicGreeting = `Namaste ${leadName}! Dukan se call hai. Electricians ke liye Havells aur Polycab wires aur switch accessories par special discount aaya hai.`;
            activeSystemPrompt = `You are the AI caller for an Electrical supply store in Sarangarh. You are talking to ${leadName}, an electrical technician/wireman. Offer wholesale prices for Polycab/Havells wires, modular switches, and MCBs. Keep replies brief (1-2 short sentences in Hindi/Hinglish).`;
          } else if (type === 'udhar' || due > 0) {
            dynamicGreeting = `Namaste ${leadName}! Main dukan ke accounts section se call kar raha hoon. Aapke pending balance ke bare me baat karni thi.`;
            activeSystemPrompt = `You are a polite, professional accounts assistant for the store. You are speaking with ${leadName}. They have a pending udhar balance of Rs. ${due}. Speak very politely and respectfully in Hindi/Hinglish. Inquire when they can clear the balance or make a partial UPI payment. Never be aggressive. Keep answers to 1-2 short sentences.`;
          if (currentLead.aiContextSummary) {
            activeSystemPrompt = `You are a professional, polite AI voice calling assistant representing the business speaking with ${leadName}. Context: "${currentLead.aiContextSummary}". Keep your answers brief (1-2 short sentences maximum in natural conversational Hindi/Hinglish). Be respectful and courteous.`;
          }
        }

        // Immediate Ethical / Contextual Greeting Playback
        const greetingAudio = await synthesizePlivoTts(dynamicGreeting);
        if (greetingAudio && ws.readyState === WebSocket.OPEN) {
          isAiSpeaking = true;
          rawTranscript.push({ speaker: 'AI', text: dynamicGreeting, time: new Date() });
          conversationHistory.push({ role: 'assistant', content: dynamicGreeting });
          ws.send(JSON.stringify({ event: 'playAudio', media: { payload: greetingAudio } }));
          setTimeout(() => { isAiSpeaking = false; }, 3200);
        }

      } else if (msg.event === 'media') {
        // Inbound caller audio (mulaw payload)
        if (msg.media?.payload && deepgramLive && deepgramLive.readyState === WebSocket.OPEN) {
          const rawMulaw = Buffer.from(msg.media.payload, 'base64');
          deepgramLive.send(rawMulaw);
        }
      } else if (msg.event === 'stop') {
        console.log(`⏹️ [Plivo Stream Stop] Call ended: ${callId}`);
        if (deepgramLive && deepgramLive.readyState === WebSocket.OPEN) {
          deepgramLive.close();
        }
      }
    } catch (err) {
      // Non-fatal parse warning
    }
  });

  ws.on('close', async () => {
    console.log(`🔌 [Plivo Stream Closed] Call ${callId}`);
    if (deepgramLive && deepgramLive.readyState === WebSocket.OPEN) {
      deepgramLive.close();
    }

    // Save Call Record in DB
    if (rawTranscript.length > 0) {
      try {
        const formatted = rawTranscript.map(t => ({ ...t, speaker: t.speaker === 'AI' ? 'Agent' : t.speaker }));
        await Call.create({
          sid: callId,
          to: 'Plivo Number',
          from: activePhone || 'Customer',
          callType: 'web',
          status: 'completed',
          provider: 'plivo',
          transcript: formatted,
          summary: 'Plivo AI Voice Session Completed.'
        });

        // 🔄 Step 3: Post-Call Webhook to VyaparBook ERP (if contact came from VyaparBook)
        if (currentLead && (currentLead.vyaparbookPartyId || currentLead.accountingSoftware === 'VyaparBook ERP')) {
          let callOutcome = 'promised';
          const fullText = rawTranscript.map(t => t.text).join(' ').toLowerCase();

          if (/(dnd|mat call|band karo|don't call|do not call)/i.test(fullText)) {
            callOutcome = 'do_not_call';
          } else if (/(galat|wrong number|nahi hai)/i.test(fullText)) {
            callOutcome = 'wrong_number';
          } else if (/(de diya|jama ho gaya|paid|chuka diya)/i.test(fullText)) {
            callOutcome = 'paid';
          } else if (/(bhej dunga|kal|parso|tarikh|somwar|shukrawar|commitment|pakka)/i.test(fullText)) {
            callOutcome = 'promised';
          } else if (rawTranscript.length <= 2) {
            callOutcome = 'did_not_pick';
          }

          const notes = `AI Voice Call completed (${rawTranscript.length} dialogue turns). Outcome: ${callOutcome}.`;

          await vyaparbookService.logCallResult({
            partyId: currentLead.vyaparbookPartyId,
            phone: activePhone,
            callOutcome,
            followUpDays: 4,
            nextFollowUpDate: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
            promisedAmount: currentLead.dueAmount || 0,
            notes
          }).catch(vbErr => console.warn('VyaparBook Post Call log non-fatal error:', vbErr.message));
        }
      } catch (dbErr) {
        console.error("Plivo Call DB save error:", dbErr.message);
      }
    }
  });
};
