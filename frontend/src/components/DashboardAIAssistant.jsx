import React, { useState, useRef, useEffect } from 'react';
import api from '../services/api';
import { Bot, Send, ChevronDown, X, Mic, MicOff } from 'lucide-react';
import { toast } from 'react-hot-toast';
import Draggable from 'react-draggable';
import { useVoiceInput } from '../utils/useVoiceInput';

const FormattedMessage = ({ content, isUser }) => {
  if (isUser) {
    return <p className="whitespace-pre-wrap">{content}</p>;
  }

  // Strip raw code fences (```) and clean brackets
  const cleanContent = content
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/```/g, '');

  const lines = cleanContent.split('\n');

  const renderLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return null;

    // Headings (### or ##)
    if (trimmed.startsWith('#')) {
      const headingText = trimmed.replace(/^#+\s*/, '').replace(/\*\*/g, '');
      return (
        <span className="block font-bold text-blue-700 text-sm mt-2 mb-0.5 border-b border-blue-100 pb-0.5">
          {headingText}
        </span>
      );
    }

    // Dividers (---)
    if (trimmed === '---' || trimmed === '***') {
      return <hr className="my-1.5 border-gray-200" />;
    }

    // Bold formatting (**text**)
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span>
        {parts.map((part, i) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return <strong key={i} className="font-semibold text-gray-900">{part.slice(2, -2)}</strong>;
          }
          return part;
        })}
      </span>
    );
  };

  return (
    <div className="space-y-1 text-xs sm:text-sm text-gray-800 leading-relaxed">
      {lines.map((line, i) => {
        const rendered = renderLine(line);
        if (!rendered) return <div key={i} className="h-0.5" />;
        return <p key={i} className="mb-0.5 last:mb-0">{rendered}</p>;
      })}
    </div>
  );
};

const DashboardAIAssistant = ({ onAiAction, activeWorkspaceId }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    { role: 'ai', content: "Hi! Main aapka DealClose AI Onboarding Assistant hu. Main aapka pura business setup, auto-replies, aur WhatsApp templates configure kar sakta hu. Kaha se shuru karein?" }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);
  const { isListening, startListening } = useVoiceInput((spoken) => {
    setInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
  });

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const toggleChat = () => setIsOpen(!isOpen);

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage = { role: 'user', content: input.trim() };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const history = [...messages, userMessage].slice(-4);

      const response = await api.post('/ai/dashboard-assistant', { 
        message: userMessage.content, 
        history,
        workspaceId: activeWorkspaceId 
      });
      const data = response.data;

      if (data.success) {
        setMessages((prev) => [...prev, { role: 'ai', content: data.reply, actionTaken: data.actionTaken, payload: data.payload }]);
        if (data.actionTaken) {
          let toastMessage = 'AI has executed your command!';
          if (data.actionTaken === 'profile_updated') toastMessage = 'AI has updated your business profile!';
          if (data.actionTaken === 'rules_updated') toastMessage = 'AI has learned your new rules!';
          if (data.actionTaken === 'flow_created') toastMessage = 'AI has built a new automation flow!';
          if (data.actionTaken === 'template_drafted') toastMessage = 'AI has drafted the template for you!';
          if (data.actionTaken === 'post_generated' || data.actionTaken === 'post_published') toastMessage = 'AI ne aapka post banakar queue kar diya ✅';
          if (data.actionTaken === 'sim_call_started') toastMessage = 'SIM Gateway se AI call start ho gayi 📞';
          if (data.actionTaken === 'product_added') toastMessage = 'Product Catalog me add ho gaya 📦';

          if (onAiAction && data.payload) {
            onAiAction(data.actionTaken, data.payload);
          }

          toast.success(toastMessage, { icon: '🤖' });
        }
      } else {
        const errorMessage = data.reply || data.message || 'Oops! Something went wrong.';
        setMessages((prev) => [...prev, { role: 'ai', content: errorMessage }]);
      }
    } catch (error) {
      console.error('Chat Error:', error);
      const errorMessage = error.response?.data?.reply || error.response?.data?.message || 'Network error. Please try again.';
      setMessages((prev) => [...prev, { role: 'ai', content: errorMessage }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 font-sans">
      {/* Chat Window */}
      {isOpen && (
        <Draggable handle=".handle">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-80 sm:w-96 overflow-hidden flex flex-col mb-4 transition-all duration-300 animate-fade-in-up" style={{ height: '500px' }}>
            {/* Header - Added 'handle' class and cursor style for dragging */}
            <div className="handle bg-blue-600 text-white p-4 flex justify-between items-center shadow-md cursor-move">
              <div className="flex items-center gap-3">
                <Bot size={24} />
                <div>
                  <h3 className="font-bold text-sm">DealClose AI</h3>
                  <p className="text-xs text-blue-100">Setup & Analytics Assistant</p>
                </div>
              </div>
              <button onClick={toggleChat} className="text-blue-100 hover:text-white transition-colors p-1 hover:bg-white/20 rounded-md">
                <ChevronDown size={20} />
              </button>
            </div>

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-4 bg-gray-50 flex flex-col gap-3">
              {messages.map((msg, idx) => (
                <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] p-3 rounded-2xl text-sm leading-relaxed ${msg.role === 'user' ? 'bg-blue-600 text-white rounded-br-none shadow-sm' : 'bg-white border border-gray-200 text-gray-800 rounded-bl-none shadow-sm'}`}>
                    <FormattedMessage content={msg.content} isUser={msg.role === 'user'} />
                    {msg.payload?.imageUrl && (
                      <div className="mt-2 border-t border-gray-200 pt-2 space-y-1">
                        <img src={msg.payload.imageUrl} alt="Generated Post" className="w-full max-h-44 object-contain rounded-lg bg-black" />
                        <div className="text-[10px] font-bold text-emerald-700">
                          {msg.payload.post ? '✅ Scheduled in Auto-Poster' : '✅ Image & Caption Ready'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {isLoading && (
                <div className="flex justify-start">
                  <div className="bg-white border border-gray-200 p-3 rounded-2xl rounded-bl-none shadow-sm text-gray-500 text-sm flex gap-1.5 items-center">
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:0.1s]"></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:0.2s]"></div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-3 bg-white border-t border-gray-100">
              <form onSubmit={sendMessage} className="flex gap-2 relative">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Bolkar ya likhkar command dein..."
                  className="flex-1 bg-gray-100 text-gray-900 text-sm rounded-full px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 border border-gray-300"
                  disabled={isLoading}
                />
                <button
                  type="button"
                  onClick={startListening}
                  disabled={isLoading}
                  title="Bolkar command dein"
                  className={`rounded-full w-10 h-10 flex items-center justify-center transition-colors ${
                    isListening ? 'bg-rose-600 text-white animate-pulse' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  {isListening ? <MicOff size={17} /> : <Mic size={17} />}
                </button>
                <button 
                  type="submit" 
                  disabled={!input.trim() || isLoading}
                  className="bg-blue-600 text-white rounded-full w-10 h-10 flex items-center justify-center hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  <Send size={18} />
                </button>
              </form>
            </div>
          </div>
        </Draggable>
      )}

      {/* Floating Toggle Button */}
      <button 
        onClick={toggleChat} 
        className="bg-blue-600 hover:bg-blue-700 text-white w-16 h-16 rounded-full flex items-center justify-center shadow-2xl hover:scale-105 transition-all duration-300"
      >
        {isOpen ? <X size={28} /> : <span className="text-3xl">✨</span>}
      </button>
    </div>
  );
};

export default DashboardAIAssistant;
