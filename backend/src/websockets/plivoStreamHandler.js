const OpenAI = require('openai');
const Call = require('../models/callModel');
const Lead = require('../models/leadModel');
const User = require('../models/userModel');
const vyaparbookService = require('../services/vyaparbookService');
const WebSocket = require('ws');

const ETHICAL_AI_GREETING = 'Namaste! Main DealClose ka AI assistant bol raha hoon. Boliye, main aapki kya madad kar sakta hoon?';
const DNC_REGEX = /(mat karo|nahi chahiye|band karo|call mat karna|phone mat karo|delete karo|dnd|don't call|do not call)/i;

/**
 * Send Plivo-compliant 8kHz mu-law playAudio event over WebSocket
 */
function sendPlivoAudio(ws, payloadBase64, streamId = null) {
  if (!payloadBase64 || ws.readyState !== WebSocket.OPEN) return;
  const msg = {
    event: 'playAudio',
    media: {
      contentType: 'audio/x-mulaw',
      sampleRate: 8000,
      payload: payloadBase64
    }
  };
  if (streamId) msg.streamId = streamId;
  ws.send(JSON.stringify(msg));
}

/**
 * Send Plivo clearAudio event (instant barge-in when customer interrupts)
 */
function sendPlivoClear(ws, streamId = null) {
  if (ws.readyState !== WebSocket.OPEN) return;
  const msg = { event: 'clearAudio' };
  if (streamId) msg.streamId = streamId;
  ws.send(JSON.stringify(msg));
}

/**
 * Synthesize Deepgram TTS in 8kHz mulaw (used when Deepgram fallback engine is active)
 */
async function synthesizePlivoTts(text) {
  if (!process.env.DEEPGRAM_API_KEY) return null;
  try {
    const ttsResponse = await fetch('https://api.deepgram.com/v1/speak?model=aura-asteria-en&encoding=mulaw&sample_rate=8000', {
      method: 'POST',
      headers: {
        Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`,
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
    console.warn('Plivo TTS synthesis error:', err.message);
  }
  return null;
}

/**
 * Assemble store, customer, Udhar, Quotation & custom goal context for Plivo Voice AI
 */
function buildPlivoVoiceContext({ lead, user, callRecord }) {
  const shopName = user?.brandKit?.businessName || user?.businessName || 'hamari dukan';
  const city = user?.city ? `${user.city} me ` : '';
  let dynamicGreeting = `Namaste! Main ${shopName} se AI assistant bol raha hoon. Boliye, main aapki kya madad kar sakta hoon?`;
  let systemPrompt = `You are a polite, warm, natural Hindi/Hinglish voice assistant representing "${shopName}" (${city}India). Keep every spoken reply short (1 to 2 sentences max, conversational tone, no markdown/asterisks).`;

  const goalMatch = callRecord?.summary?.startsWith('Goal:') ? callRecord.summary.replace(/^Goal:\s*/i, '').trim() : '';

  if (lead) {
    const leadName = lead.name || 'Ji';
    const type = lead.contactType || 'customer';
    const due = Number(lead.dueAmount || 0);
    const dealVal = Number(lead.dealValue || 0);

    if (type === 'plumber') {
      dynamicGreeting = `Namaste ${leadName}! ${shopName} se baat kar raha hoon. Plumbers bhaiyon ke liye pipes aur fittings par naya wholesale rate offer aaya hai.`;
      systemPrompt = `You represent "${shopName}". You are speaking with ${leadName}, a valued plumber/mistri. Discuss wholesale prices, fresh stock, and fast delivery. Keep replies brief (1-2 sentences in warm Hindi/Hinglish).`;
    } else if (type === 'electrician') {
      dynamicGreeting = `Namaste ${leadName}! ${shopName} se call hai. Electricians ke liye wires aur modular switches par special discount aaya hai.`;
      systemPrompt = `You represent "${shopName}". You are speaking with ${leadName}, an electrician. Offer wholesale prices on wires, switches, and MCBs. Keep replies to 1-2 short sentences in natural Hindi/Hinglish.`;
    } else if (type === 'quotation') {
      dynamicGreeting = `Namaste ${leadName}! Main ${shopName} se call kar raha hoon. Aapne jo quotation mangwaya tha${lead.quotationNumber ? ` number ${lead.quotationNumber}` : ''}, usi ke baare me puchna tha ki kya samaan pack kar dein?`;
      systemPrompt = `You represent "${shopName}". You are speaking with ${leadName} regarding their quotation${lead.quotationNumber ? ` #${lead.quotationNumber}` : ''} worth Rs. ${dealVal}. Items/demand: ${lead.demandDetails || 'store items'}. Ask politely when they plan to start work and if they need any discount or delivery help. Reply in 1-2 short Hindi/Hinglish sentences.`;
    } else if (type === 'supplier') {
      dynamicGreeting = `Namaste ${leadName}! ${shopName} se call kar raha hoon. Aapke stock rate aur agle order ke baare me baat karni thi.`;
      systemPrompt = `You represent "${shopName}" calling vendor/supplier ${leadName}. Discuss stock availability, wholesale rate, or billing status politely in 1-2 short Hindi/Hinglish sentences.`;
    } else if (type === 'udhar' || due > 0) {
      dynamicGreeting = `Namaste ${leadName}! Main ${shopName} ke accounts section se call kar raha hoon. Aapke pending balance ke baare me baat karni thi.`;
      systemPrompt = `You are a polite accounts assistant for "${shopName}". Speaking with ${leadName} who has a pending balance of Rs. ${due}. Speak respectfully in Hindi/Hinglish, ask when they can clear or send partial UPI payment. Never be aggressive. Keep replies to 1-2 short sentences.`;
    }

    if (lead.aiContextSummary) {
      systemPrompt = `${systemPrompt} Extra Business Context: "${lead.aiContextSummary}".`;
    }
  }

  if (goalMatch) {
    dynamicGreeting = `Namaste! Main ${shopName} se AI assistant bol raha hoon. ${goalMatch}`;
    systemPrompt = `${systemPrompt} SPECIFIC CALL GOAL: "${goalMatch}".`;
  }

  return { dynamicGreeting, systemPrompt };
}

module.exports = function (ws, req = null) {
  let callId = 'PLIVO_' + Date.now();
  try {
    if (req?.url) {
      const parsed = new URL(req.url, 'http://localhost');
      const queryCallUuid = parsed.searchParams.get('callUuid');
      if (queryCallUuid) callId = queryCallUuid;
    }
  } catch (_) {}

  let streamId = null;
  let rawTranscript = [];
  let conversationHistory = [];
  let isAiSpeaking = false;
  let activePhone = null;
  let currentLead = null;
  let currentUser = null;
  let callRecord = null;
  let activeSystemPrompt = 'You are a professional, polite AI calling assistant. Keep answers brief (1-2 short sentences maximum). Speak in natural conversational Hinglish.';

  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('dummy'));
  const hasDeepgram = Boolean(process.env.DEEPGRAM_API_KEY);
  const useOpenAiRealtime = hasOpenAi && (process.env.AI_VOICE_ENGINE !== 'deepgram' || !hasDeepgram);

  let openaiRealtimeWs = null;
  let realtimeReady = false;
  let pendingRealtimeSessionPayload = null;
  let pendingGreetingInstruction = null;

  let deepgramLive = null;
  const openaiClient = hasOpenAi ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

  function initOpenAiRealtime() {
    const realtimeModel = process.env.OPENAI_REALTIME_MODEL || 'gpt-4o-realtime-preview';
    openaiRealtimeWs = new WebSocket(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(realtimeModel)}`, {
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'OpenAI-Beta': 'realtime=v1'
      }
    });

    openaiRealtimeWs.on('open', () => {
      realtimeReady = true;
      console.log(`✅ [Plivo OpenAI Realtime] Connected (${realtimeModel}, native g711_ulaw 8kHz).`);
      if (pendingRealtimeSessionPayload) {
        openaiRealtimeWs.send(JSON.stringify(pendingRealtimeSessionPayload));
        pendingRealtimeSessionPayload = null;
      }
      if (pendingGreetingInstruction) {
        openaiRealtimeWs.send(JSON.stringify({
          type: 'response.create',
          response: { modalities: ['audio', 'text'], instructions: pendingGreetingInstruction }
        }));
        pendingGreetingInstruction = null;
      }
    });

    openaiRealtimeWs.on('message', (raw) => {
      try {
        const evt = JSON.parse(raw);
        if (evt.type === 'response.audio.delta' && evt.delta) {
          isAiSpeaking = true;
          sendPlivoAudio(ws, evt.delta, streamId);
        } else if (evt.type === 'input_audio_buffer.speech_started') {
          if (isAiSpeaking) {
            isAiSpeaking = false;
            sendPlivoClear(ws, streamId);
          }
        } else if (evt.type === 'conversation.item.input_audio_transcription.completed' && evt.transcript) {
          const text = String(evt.transcript).trim();
          if (text) {
            console.log(`👤 [Caller -> OpenAI Realtime]: "${text}"`);
            rawTranscript.push({ speaker: 'Customer', text, time: new Date() });
            if (DNC_REGEX.test(text)) {
              openaiRealtimeWs.send(JSON.stringify({ type: 'response.cancel' }));
              openaiRealtimeWs.send(JSON.stringify({
                type: 'response.create',
                response: {
                  modalities: ['audio', 'text'],
                  instructions: 'Say politely in Hindi: "Theek hai ji, main aapka number Do Not Call list me daal raha hoon. Aage se call nahi aayegi. Namaste."'
                }
              }));
            }
          }
        } else if (evt.type === 'response.audio_transcript.done' && evt.transcript) {
          const aiText = String(evt.transcript).trim();
          if (aiText) {
            console.log(`🤖 [OpenAI Realtime]: "${aiText}"`);
            rawTranscript.push({ speaker: 'AI', text: aiText, time: new Date() });
          }
        } else if (evt.type === 'response.done') {
          isAiSpeaking = false;
        } else if (evt.type === 'error') {
          console.error('❌ [OpenAI Realtime API Error]:', evt.error?.message || evt);
        }
      } catch (_) {}
    });

    openaiRealtimeWs.on('error', (err) => {
      console.error('❌ [OpenAI Realtime WS Error]:', err.message);
    });
  }

  function initDeepgramPipeline() {
    if (!hasDeepgram) {
      console.warn('⚠️ [Plivo] Neither OpenAI Realtime nor Deepgram key is available.');
      return;
    }
    try {
      deepgramLive = new WebSocket('wss://api.deepgram.com/v1/listen?model=nova-2&language=hi&smart_format=true&encoding=mulaw&sample_rate=8000&endpointing=300&interim_results=true', {
        headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}` }
      });

      deepgramLive.on('open', () => console.log('✅ [Plivo Deepgram STT] Live connection active.'));
      deepgramLive.on('message', async (data) => {
        try {
          const response = JSON.parse(data);
          const transcript = response.channel?.alternatives?.[0]?.transcript?.trim() || '';
          if (!transcript) return;

          if (isAiSpeaking && transcript.length > 3) {
            isAiSpeaking = false;
            sendPlivoClear(ws, streamId);
          }

          if (response.is_final || response.speech_final) {
            rawTranscript.push({ speaker: 'Customer', text: transcript, time: new Date() });
            conversationHistory.push({ role: 'user', content: transcript });
            if (DNC_REGEX.test(transcript)) {
              const dncClosing = 'Theek hai ji, main aapka number Do Not Call list me daal raha hoon. Aage se call nahi aayegi. Namaste.';
              rawTranscript.push({ speaker: 'AI', text: dncClosing, time: new Date() });
              const audioB64 = await synthesizePlivoTts(dncClosing);
              sendPlivoAudio(ws, audioB64, streamId);
              return;
            }
            await processDeepgramAiTurn();
          }
        } catch (err) {
          console.error('Plivo STT error:', err.message);
        }
      });
      deepgramLive.on('error', (err) => console.error('❌ [Plivo Deepgram STT Error]:', err.message));
    } catch (err) {
      console.error('Plivo Deepgram init error:', err.message);
    }
  }

  async function processDeepgramAiTurn() {
    if (!openaiClient) return;
    try {
      isAiSpeaking = true;
      const stream = await openaiClient.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [{ role: 'system', content: activeSystemPrompt }, ...conversationHistory],
        max_tokens: 65,
        temperature: 0.2,
        stream: true
      });

      let fullAiText = '';
      let sentenceBuffer = '';
      for await (const chunk of stream) {
        const token = chunk.choices[0]?.delta?.content || '';
        if (!token) continue;
        sentenceBuffer += token;
        fullAiText += token;
        const match = sentenceBuffer.match(/([^\.?!।\n]+[\.?!।\n]+)/);
        if (match) {
          const sentence = match[1].trim();
          sentenceBuffer = sentenceBuffer.slice(match[0].length);
          if (sentence) {
            const audioB64 = await synthesizePlivoTts(sentence);
            sendPlivoAudio(ws, audioB64, streamId);
          }
        }
      }
      if (sentenceBuffer.trim()) {
        const audioB64 = await synthesizePlivoTts(sentenceBuffer.trim());
        sendPlivoAudio(ws, audioB64, streamId);
      }
      if (fullAiText.trim()) {
        const clean = fullAiText.replace(/\*/g, '').trim();
        conversationHistory.push({ role: 'assistant', content: clean });
        rawTranscript.push({ speaker: 'AI', text: clean, time: new Date() });
      }
    } catch (e) {
      console.warn('Plivo AI turn error:', e.message);
    } finally {
      isAiSpeaking = false;
    }
  }

  if (useOpenAiRealtime) {
    initOpenAiRealtime();
  } else {
    initDeepgramPipeline();
  }

  ws.on('message', async (message) => {
    try {
      const msg = JSON.parse(message);

      if (msg.event === 'start') {
        callId = msg.start?.callId || callId;
        streamId = msg.start?.streamId || streamId;
        activePhone = msg.start?.to || msg.start?.from || activePhone;
        console.log(`📞 [Plivo Stream Start] Call ID: ${callId}, Stream: ${streamId}, Phone: ${activePhone}, Engine: ${useOpenAiRealtime ? 'OpenAI-Realtime' : 'Deepgram'}`);

        try {
          callRecord = await Call.findOne({ sid: callId }).lean();
          if (callRecord?.userId) {
            currentUser = await User.findById(callRecord.userId).lean();
          }
          if (callRecord?.leadId) {
            currentLead = await Lead.findById(callRecord.leadId).lean();
          }
          if (!currentLead && activePhone) {
            const cleanPhone = String(activePhone).replace(/\D/g, '').slice(-10);
            if (cleanPhone.length >= 10) {
              currentLead = await Lead.findOne({ phoneNumber: { $regex: cleanPhone + '$' } }).lean();
            }
          }
        } catch (lookupErr) {
          console.warn('Plivo context lookup non-fatal:', lookupErr.message);
        }

        const { dynamicGreeting, systemPrompt } = buildPlivoVoiceContext({
          lead: currentLead,
          user: currentUser,
          callRecord
        });
        activeSystemPrompt = systemPrompt;

        if (useOpenAiRealtime) {
          const sessionPayload = {
            type: 'session.update',
            session: {
              modalities: ['audio', 'text'],
              instructions: activeSystemPrompt,
              voice: process.env.OPENAI_VOICE || 'coral',
              input_audio_format: 'g711_ulaw',
              output_audio_format: 'g711_ulaw',
              input_audio_transcription: { model: 'whisper-1' },
              turn_detection: { type: 'server_vad', threshold: 0.5, prefix_padding_ms: 300, silence_duration_ms: 450 }
            }
          };
          const greetingInstr = `Speak warmly right now in Hindi/Hinglish and start the call by saying: "${dynamicGreeting}"`;
          if (realtimeReady && openaiRealtimeWs?.readyState === WebSocket.OPEN) {
            openaiRealtimeWs.send(JSON.stringify(sessionPayload));
            openaiRealtimeWs.send(JSON.stringify({
              type: 'response.create',
              response: { modalities: ['audio', 'text'], instructions: greetingInstr }
            }));
          } else {
            pendingRealtimeSessionPayload = sessionPayload;
            pendingGreetingInstruction = greetingInstr;
          }
        } else {
          const greetingAudio = await synthesizePlivoTts(dynamicGreeting);
          if (greetingAudio && ws.readyState === WebSocket.OPEN) {
            isAiSpeaking = true;
            rawTranscript.push({ speaker: 'AI', text: dynamicGreeting, time: new Date() });
            conversationHistory.push({ role: 'assistant', content: dynamicGreeting });
            sendPlivoAudio(ws, greetingAudio, streamId);
            setTimeout(() => { isAiSpeaking = false; }, 3200);
          }
        }
      } else if (msg.event === 'media' && msg.media?.payload) {
        if (useOpenAiRealtime && realtimeReady && openaiRealtimeWs?.readyState === WebSocket.OPEN) {
          openaiRealtimeWs.send(JSON.stringify({
            type: 'input_audio_buffer.append',
            audio: msg.media.payload
          }));
        } else if (deepgramLive && deepgramLive.readyState === WebSocket.OPEN) {
          deepgramLive.send(Buffer.from(msg.media.payload, 'base64'));
        }
      } else if (msg.event === 'stop') {
        console.log(`⏹️ [Plivo Stream Stop] Call ended: ${callId}`);
        if (openaiRealtimeWs && openaiRealtimeWs.readyState === WebSocket.OPEN) openaiRealtimeWs.close();
        if (deepgramLive && deepgramLive.readyState === WebSocket.OPEN) deepgramLive.close();
      }
    } catch (_) {}
  });

  ws.on('close', async () => {
    console.log(`🔌 [Plivo Stream Closed] Call ${callId}`);
    if (openaiRealtimeWs && openaiRealtimeWs.readyState === WebSocket.OPEN) openaiRealtimeWs.close();
    if (deepgramLive && deepgramLive.readyState === WebSocket.OPEN) deepgramLive.close();

    if (rawTranscript.length > 0) {
      try {
        const formatted = rawTranscript.map(t => ({ ...t, speaker: t.speaker === 'AI' ? 'Agent' : t.speaker }));
        await Call.findOneAndUpdate(
          { sid: callId },
          {
            $set: {
              status: 'completed',
              provider: 'plivo',
              transcript: formatted,
              summary: `Plivo AI Voice Call (${useOpenAiRealtime ? 'OpenAI Realtime' : 'Deepgram'}) — ${formatted.length} turns`
            },
            $setOnInsert: {
              sid: callId,
              to: activePhone || 'Customer',
              from: 'Plivo Number',
              callType: 'web',
              ...(callRecord?.userId ? { userId: callRecord.userId } : {}),
              ...(currentLead?._id ? { leadId: currentLead._id } : {})
            }
          },
          { upsert: true, new: true }
        );

        if (currentLead && (currentLead.vyaparbookPartyId || currentLead.accountingSoftware === 'VyaparBook ERP')) {
          let callOutcome = 'promised';
          const fullText = rawTranscript.map(t => t.text).join(' ').toLowerCase();

          if (/(dnd|mat call|band karo|don't call|do not call)/i.test(fullText)) callOutcome = 'do_not_call';
          else if (/(galat|wrong number|nahi hai)/i.test(fullText)) callOutcome = 'wrong_number';
          else if (/(de diya|jama ho gaya|paid|chuka diya)/i.test(fullText)) callOutcome = 'paid';
          else if (/(bhej dunga|kal|parso|tarikh|somwar|shukrawar|commitment|pakka)/i.test(fullText)) callOutcome = 'promised';
          else if (rawTranscript.length <= 2) callOutcome = 'did_not_pick';

          await vyaparbookService.logCallResult({
            partyId: currentLead.vyaparbookPartyId,
            phone: activePhone,
            callOutcome,
            followUpDays: 4,
            nextFollowUpDate: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
            promisedAmount: currentLead.dueAmount || 0,
            notes: `AI Voice Call completed (${rawTranscript.length} dialogue turns). Outcome: ${callOutcome}.`
          }).catch(vbErr => console.warn('VyaparBook Post Call log non-fatal error:', vbErr.message));
        }
      } catch (dbErr) {
        console.error('Plivo Call DB save error:', dbErr.message);
      }
    }
  });
};
