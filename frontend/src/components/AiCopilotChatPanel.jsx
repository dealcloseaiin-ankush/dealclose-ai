import React, { useState, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import { Bot, Mic, MicOff, Send, PhoneCall, Sparkles, Calendar, Package } from 'lucide-react';
import api from '../services/api';
import { useVoiceInput } from '../utils/useVoiceInput';

const QUICK_COMMANDS = [
  { label: '📦 Product Post Banao', text: 'Mere top product ka Instagram post bana kar kal subah 10 baje schedule karo' },
  { label: '🏪 Dukaan Brand Post', text: 'Meri dukaan ka aaj ka showcase post banao' },
  { label: '📞 Customer Ko Call Lagao', text: '9876543210 par payment follow-up ke liye SIM call lagao' },
  { label: '➕ Product Add Karein', text: 'Mere catalog me naya top-selling product add karo' }
];

export default function AiCopilotChatPanel({ activeWorkspaceId = 'main', onAiAction }) {
  const [messages, setMessages] = useState([
    {
      role: 'ai',
      content:
        'Namaste! Main aapka DealClose AI Copilot hoon 🤖. Aap bolkar (🎙️) ya likhkar mujhe koi bhi kaam de sakte hain:\n• Shop ya Product ka AI Post banakar schedule/publish karwana\n• Kisi bhi customer / number par AI SIM Call lagwana\n• Naya product ya business rule save karwana!'
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  const { isListening, startListening } = useVoiceInput((spoken) => {
    setInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendCommand = async (textOverride) => {
    const query = String(textOverride !== undefined ? textOverride : input).trim();
    if (!query || loading) return;

    const userMsg = { role: 'user', content: query };
    setMessages((prev) => [...prev, userMsg]);
    if (textOverride === undefined) setInput('');
    setLoading(true);

    try {
      const { data } = await api.post('/ai/dashboard-assistant', {
        message: query,
        history: [...messages, userMsg].slice(-5),
        workspaceId: activeWorkspaceId || 'main'
      });
      if (data?.success) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            content: data.reply,
            actionTaken: data.actionTaken,
            payload: data.payload
          }
        ]);
        if (data.actionTaken) {
          toast.success('AI Copilot ne action execute kar diya ✅');
          onAiAction?.(data.actionTaken, data.payload);
        }
      } else {
        setMessages((prev) => [...prev, { role: 'ai', content: data?.reply || 'Kuch error aaya, dubara bolein.' }]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'ai', content: err?.response?.data?.reply || err?.response?.data?.message || 'Network error, dubara try karein.' }
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col bg-[#0c0e15] border border-gray-800 rounded-2xl overflow-hidden h-[72vh] min-h-[440px]">
      <div className="p-3.5 bg-gradient-to-r from-indigo-950/70 to-emerald-950/50 border-b border-gray-800 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300">
            <Bot size={18} />
          </div>
          <div>
            <div className="text-xs font-black text-white">DealClose AI Voice &amp; Chat Copilot</div>
            <div className="text-[10px] text-emerald-300">Bolkar Post Banao, Schedule Karo &amp; SIM Call Lagao</div>
          </div>
        </div>
      </div>

      {/* Quick Chips */}
      <div className="px-3 py-2 bg-[#080a0f] border-b border-gray-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {QUICK_COMMANDS.map((cmd, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setInput(cmd.text)}
            className="px-2.5 py-1 rounded-full bg-[#151824] border border-gray-700 hover:border-emerald-500/50 text-[10px] font-bold text-gray-200 whitespace-nowrap cursor-pointer"
          >
            {cmd.label}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-emerald-600 text-white rounded-br-sm'
                  : 'bg-[#141724] border border-gray-800 text-gray-100 rounded-bl-sm'
              }`}
            >
              {m.content}

              {m.payload?.imageUrl && (
                <div className="mt-2.5 space-y-1.5 border-t border-gray-700/70 pt-2">
                  <img src={m.payload.imageUrl} alt="AI Generated" className="w-full max-h-56 object-contain rounded-xl bg-black" />
                  <div className="flex items-center gap-2 text-[10px] text-emerald-300 font-bold">
                    <Calendar size={12} />
                    <span>{m.payload.post ? 'Scheduled in Auto-Poster ✅' : 'Generated Preview ✅'}</span>
                  </div>
                </div>
              )}

              {(m.actionTaken === 'sim_call_started' || m.actionTaken === 'plivo_call_started') && m.payload && (
                <div className="mt-2 p-2 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-[10px] text-emerald-300 flex items-center gap-1.5 font-bold">
                  <PhoneCall size={12} /> {m.actionTaken === 'plivo_call_started' ? 'Plivo AI Call Active' : 'SIM Call Active'} on {m.payload.phoneNumber} ({m.payload.device})
                </div>
              )}

              {m.actionTaken === 'product_added' && m.payload && (
                <div className="mt-2 p-2 rounded-xl bg-amber-950/60 border border-amber-500/40 text-[10px] text-amber-200 flex items-center gap-1.5 font-bold">
                  <Package size={12} /> Saved to Catalog: {m.payload.name}
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="text-xs text-emerald-400 flex items-center gap-1.5">
            <Sparkles size={13} className="animate-spin" /> AI kaam kar raha hai...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendCommand();
        }}
        className="p-3 bg-[#090b10] border-t border-gray-800 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Bolkar ya likhkar command dein (Post, Schedule, Call)..."
          disabled={loading}
          className="flex-1 bg-[#141724] border border-gray-700 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none focus:border-emerald-500"
        />
        <button
          type="button"
          onClick={startListening}
          disabled={loading}
          title="Bolkar command dein"
          className={`w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer transition-all ${
            isListening ? 'bg-rose-600 text-white animate-pulse' : 'bg-gray-800 text-gray-200 hover:bg-gray-700'
          }`}
        >
          {isListening ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
        <button
          type="submit"
          disabled={!input.trim() || loading}
          className="w-10 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center disabled:opacity-50 cursor-pointer"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
