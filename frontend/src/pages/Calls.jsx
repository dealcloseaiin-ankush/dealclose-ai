import React, { useState, useEffect, useMemo } from 'react';
import toast from 'react-hot-toast';
import {
  Phone, PhoneOff, Mic, MicOff, PlayCircle, History, Bot, Volume2, Database,
  FileText, Clock, Radio, Smartphone, Zap, Calendar, User, CheckCircle2,
  AlertTriangle, RefreshCw, X, ArrowRight, ArrowLeft, MessageSquare, ChevronRight,
  Plus, Check, Sparkles, Filter, Layers, PhoneCall, Shield, Search,
  Square, CheckSquare, Settings2, Play, Users, Flame, Send,
  FileSpreadsheet, CreditCard, Upload, ArrowDownToLine, DollarSign,
  Signal, Wifi, Battery, QrCode, Wrench, Briefcase, SlidersHorizontal, CheckCircle,
  ShoppingBag, Edit3, Download, Link2, Copy
} from 'lucide-react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import useWorkspaceStore from '../store/workspaceStore';
import { DndContext, closestCorners, PointerSensor, KeyboardSensor, useSensor, useSensors, useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import PhoneContactsImportModal from '../components/PhoneContactsImportModal';
import { useVoiceInput } from '../utils/useVoiceInput';

const BUCKET_DEFINITIONS = [
  { id: 'fresh_pool', title: '🟢 Fresh Pool (Uncalled)', color: 'border-emerald-500', desc: 'Raw untouched leads waiting to be called' },
  { id: 'today_queue', title: '⚡ Today\'s Active Queue', color: 'border-blue-500', desc: 'Today\'s batch of calls to make' },
  { id: 'scheduled_followup', title: '⏰ Scheduled Follow-ups', color: 'border-amber-500', desc: 'Time-locked urgent follow-up calls' },
  { id: 'busy_retry', title: '🔄 Busy / No Answer', color: 'border-purple-500', desc: 'Unreachable leads pending 2nd attempt' },
  { id: 'lost_archive', title: '❌ Lost / Wrong Number', color: 'border-rose-500', desc: 'Closed or unresponsive leads' },
];

const PREBUILT_SCRIPTS = [
  {
    id: 'payment_reminder',
    title: '💳 Payment & Due Invoice Reminder',
    agent: 'Neha (Account Manager)',
    tag: 'Tally / Busy / Vyapar Sync',
    pitch: 'Namaste! Accounts se Neha baat kar rahi hoon. Bill par hamara agreed payment commitment tha, jisko abhi overdue hue time ho chuka hai aur payment pending hai. Kya main instant UPI QR link WhatsApp par drop kar doon?',
    action: 'Sends direct UPI / Payment link on WhatsApp'
  },
  {
    id: 'real_estate',
    title: '🏡 Real Estate Site Visit Confirmation',
    agent: 'Priya (Hindi / Hinglish)',
    tag: 'High Conversion',
    pitch: 'Namaste! Main DealClose Real Estate se baat kar rahi hoon. Kya aap iss Sunday 11 AM Site Visit par aakar sample flat dekhna pasand karenge? Special pre-launch discount available hai.',
    action: 'Auto sends WhatsApp location pin & brochure'
  },
  {
    id: 'retail_fashion',
    title: '🛍️ VIP Festive Exclusive Discount',
    agent: 'Aman (Hinglish Male)',
    tag: 'Retail & E-commerce',
    pitch: 'Hello! Aapke account par Flat 25% OFF ka exclusive festive voucher activate hua hai. Valid till this Sunday only! Kya main coupon WhatsApp par share kar doon?',
    action: 'Sends coupon code & catalog link'
  },
  {
    id: 'gym_fitness',
    title: '💪 Free VIP Workout Pass & Demo',
    agent: 'Rohit (Fitness Coach)',
    tag: 'Gym & Wellness',
    pitch: 'Hey! Aapka 3-Day Free VIP Gym Trial Pass confirm ho chuka hai. Aap morning 7 AM ya evening 6 PM kab aana pasand karenge?',
    action: 'Sends VIP QR Pass to WhatsApp'
  },
  {
    id: 'service_feedback',
    title: '⭐ 5-Star Customer Feedback & Review',
    agent: 'Priya (Happiness Lead)',
    tag: 'Reputation & Growth',
    pitch: 'Hello! Hamare service experience ke feedback ke liye call kiya hai. Agar aapko pasand aaya ho toh 10 second nikal kar Google par review zaroor dein!',
    action: 'Sends Google Review link on WhatsApp'
  },
  {
    id: 'custom',
    title: '✍️ Custom Pitch / Own Business Script',
    agent: 'Priya (AI Voice Bot)',
    tag: 'Fully Customizable',
    pitch: '',
    action: 'AI speaks your exact custom script and answers questions'
  }
];

function SortableLeadCard({ lead, onCall, onLogCall, onAiCall, isSelected, onToggleSelect, onTogglePayment }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: lead._id || lead.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  const isOverdue = useMemo(() => {
    if (!lead.followUpDate) return false;
    return new Date(lead.followUpDate).getTime() < new Date().getTime();
  }, [lead.followUpDate]);

  const hasDueInfo = (lead.dueAmount && lead.dueAmount > 0) || lead.invoiceNumber;
  const isPaid = lead.paymentStatus === 'paid';

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`bg-[#141414] hover:bg-[#191919] border ${
        isSelected ? 'border-indigo-500 ring-1 ring-indigo-500/50 bg-[#161622]' : 'border-gray-800 hover:border-gray-700'
      } p-3.5 rounded-2xl shadow-md transition-all cursor-grab active:cursor-grabbing space-y-2.5 select-none`}
    >
      <div className="flex justify-between items-start gap-2">
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect(lead._id || lead.id);
            }}
            className="mt-0.5 text-gray-400 hover:text-indigo-400 transition-colors"
          >
            {isSelected ? (
              <CheckSquare size={16} className="text-indigo-400 fill-indigo-500/20" />
            ) : (
              <Square size={16} />
            )}
          </button>
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="font-bold text-white text-sm leading-snug">{lead.name || 'Lead'}</h4>
              {lead.contactType === 'plumber' && (
                <span className="bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-1.5 py-0.2 rounded text-[9px] font-bold">🔧 Plumber</span>
              )}
              {lead.contactType === 'electrician' && (
                <span className="bg-yellow-500/20 text-yellow-300 border border-yellow-500/30 px-1.5 py-0.2 rounded text-[9px] font-bold">⚡ Electrician</span>
              )}
              {lead.contactType === 'contractor' && (
                <span className="bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.2 rounded text-[9px] font-bold">🏗️ Contractor</span>
              )}
              {lead.contactType === 'udhar' && (
                <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.2 rounded text-[9px] font-bold">💳 Udhar</span>
              )}
              {lead.contactType === 'supplier' && (
                <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 px-1.5 py-0.2 rounded text-[9px] font-bold">🏭 Vendor</span>
              )}
              {lead.contactType === 'quotation' && (
                <span className="bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-1.5 py-0.2 rounded text-[9px] font-bold">📋 Quotation</span>
              )}
            </div>
            <p className="text-xs text-gray-400 font-mono mt-0.5">{lead.phoneNumber || lead.phone || 'No Phone'}</p>
            {lead.contactType === 'quotation' && (lead.quotationNumber || lead.dealValue > 0 || lead.demandDetails) && (
              <p className="text-[10px] text-indigo-300 mt-0.5 line-clamp-1">
                {lead.quotationNumber ? `#${lead.quotationNumber} • ` : ''}
                {lead.dealValue > 0 ? `₹${Number(lead.dealValue).toLocaleString('en-IN')} • ` : ''}
                {lead.demandDetails || ''}
              </p>
            )}
          </div>
        </div>

        {isPaid ? (
          <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-md text-[10px] font-black uppercase flex items-center gap-1">
            <CheckCircle2 size={10} /> PAID
          </span>
        ) : lead.status === 'hot' || lead.status === 'vip' ? (
          <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-md text-[10px] font-black uppercase flex items-center gap-1">
            <Flame size={10} /> HOT
          </span>
        ) : lead.lastCallerType ? (
          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${
            lead.lastCallerType === 'ai' ? 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
          }`}>
            {lead.lastCallerType === 'ai' ? <Bot size={11} /> : <User size={11} />}
            {lead.lastCallerType === 'ai' ? 'AI Call' : (lead.lastCallerName || 'Staff')}
          </span>
        ) : (
          <span className="bg-gray-800 text-gray-400 px-2 py-0.5 rounded-md text-[10px] font-medium">Uncalled</span>
        )}
      </div>

      {/* Accounting Dues / Bill Banner */}
      {hasDueInfo && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`p-2 rounded-xl text-xs flex items-center justify-between gap-1.5 border ${
            isPaid
              ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
              : 'bg-amber-950/40 border-amber-500/30 text-amber-200'
          }`}
        >
          <div className="flex flex-col">
            <span className="font-bold flex items-center gap-1">
              <CreditCard size={11} className={isPaid ? 'text-emerald-400' : 'text-amber-400'} />
              ₹{Number(lead.dueAmount || 0).toLocaleString('en-IN')}
              {lead.invoiceNumber && <span className="text-[10px] text-gray-400 font-mono">({lead.invoiceNumber})</span>}
            </span>
            <div className="flex items-center gap-1 text-[10px] mt-0.5">
              <span className="text-gray-400 bg-black/40 px-1.5 py-0.2 rounded border border-gray-800">
                🤝 {lead.commitmentDays || 7}d Term
              </span>
              {lead.overdueDays > 0 && !isPaid && (
                <span className="text-rose-400 font-bold">
                  ⚠️ {lead.overdueDays >= 30 ? (lead.overdueDays >= 60 ? `${Math.floor(lead.overdueDays / 30)} Months` : '1 Month') : `${lead.overdueDays}d`} Overdue
                </span>
              )}
            </div>
            {isPaid && (
              <span className="text-[10px] text-emerald-400 font-medium">🛡️ Calling Turned OFF</span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => onTogglePayment && onTogglePayment(lead, e)}
            className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all shadow-sm ${
              isPaid
                ? 'bg-emerald-800/80 hover:bg-emerald-700 text-white border border-emerald-500/40'
                : 'bg-amber-600 hover:bg-amber-500 text-white'
            }`}
            title={isPaid ? 'Payment received! Click to re-open' : 'Click to mark Paid & turn off calling'}
          >
            {isPaid ? '✅ Paid (Undo)' : 'Mark Paid'}
          </button>
        </div>
      )}

      {lead.followUpDate && (
        <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold ${
          isOverdue ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30 animate-pulse' : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
        }`}>
          <Clock size={12} />
          <span>{isOverdue ? '⚠️ Overdue:' : '⏰ Scheduled:'} {new Date(lead.followUpDate).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      )}

      {lead.lastCallSummary && (
        <div className="bg-[#0c0c0c] border border-gray-800/80 p-2 rounded-xl text-xs text-gray-300">
          <p className="text-[10px] text-gray-500 uppercase font-bold tracking-wider mb-0.5">Last Summary:</p>
          <p className="line-clamp-2 italic text-gray-300">&ldquo;{lead.lastCallSummary}&rdquo;</p>
        </div>
      )}

      <div className="flex items-center gap-2 pt-1 border-t border-gray-800/60" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={() => onAiCall(lead)}
          disabled={isPaid}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold transition-all shadow-md ${
            isPaid
              ? 'bg-gray-800 text-gray-500 cursor-not-allowed border border-gray-700'
              : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white'
          }`}
          title={isPaid ? 'Lead is Paid. AI calls disabled.' : 'Instant AI Voice Agent Call'}
        >
          <Bot size={13} /> {isPaid ? 'Settled' : 'AI Call'}
        </button>
        <button
          onClick={() => onCall(lead)}
          className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-emerald-700/80 hover:bg-emerald-600 text-white rounded-xl text-xs font-semibold transition-all border border-emerald-500/40"
          title="Staff Direct Call"
        >
          <Phone size={12} /> Manual
        </button>
        <button
          onClick={() => onLogCall(lead)}
          className="p-1.5 bg-[#202020] hover:bg-gray-800 text-gray-300 hover:text-white rounded-xl text-xs transition-all border border-gray-700"
          title="Log Notes"
        >
          <FileText size={13} />
        </button>
      </div>
      <PhoneContactsImportModal
        isOpen={showPhoneContactsModal}
        onClose={() => setShowPhoneContactsModal(false)}
        onImported={() => { fetchGatewayData(); fetchBuckets(); }}
      />
    </div>
  );
}

function CallingBucketColumn({ bucketDef, leads, onCall, onLogCall, onAiCall, selectedLeadIds, onToggleSelect, onTogglePayment }) {
  const { setNodeRef, isOver } = useDroppable({ id: bucketDef.id });

  return (
    <div
      ref={setNodeRef}
      className={`min-w-[290px] w-[290px] bg-[#101010] border rounded-3xl flex flex-col max-h-full transition-all ${
        isOver ? 'ring-2 ring-indigo-500 bg-[#161620]' : 'border-gray-800'
      }`}
    >
      <div className={`p-3.5 border-b border-gray-800 rounded-t-3xl border-t-4 ${bucketDef.color}`}>
        <div className="flex justify-between items-center mb-1">
          <h3 className="font-bold text-white text-xs md:text-sm">{bucketDef.title}</h3>
          <span className="text-xs font-bold bg-gray-800 text-gray-300 px-2 py-0.5 rounded-full border border-gray-700">
            {leads.length}
          </span>
        </div>
        <p className="text-[10px] text-gray-500">{bucketDef.desc}</p>
      </div>

      <div className="p-2.5 flex-1 overflow-y-auto min-h-[300px] space-y-2.5">
        <SortableContext id={bucketDef.id} items={leads.map(l => l._id || l.id)} strategy={verticalListSortingStrategy}>
          {leads.map(lead => (
            <SortableLeadCard
              key={lead._id || lead.id}
              lead={lead}
              onCall={onCall}
              onLogCall={onLogCall}
              onAiCall={onAiCall}
              isSelected={selectedLeadIds.includes(lead._id || lead.id)}
              onToggleSelect={onToggleSelect}
              onTogglePayment={onTogglePayment}
            />
          ))}
          {leads.length === 0 && (
            <div className="text-center text-xs text-gray-600 py-12 border border-dashed border-gray-800 rounded-2xl flex flex-col items-center gap-2">
              <Layers size={18} className="text-gray-700" />
              Drop leads here
            </div>
          )}
        </SortableContext>
      </div>
      <PhoneContactsImportModal
        isOpen={showPhoneContactsModal}
        onClose={() => setShowPhoneContactsModal(false)}
        onImported={() => { fetchGatewayData(); fetchBuckets(); }}
      />
    </div>
  );
}

export default function Calls() {
  const { user } = useAuth() || {};
  const { activeWorkspaceId, setActiveWorkspaceId } = useWorkspaceStore();
  const [workspaces, setWorkspaces] = useState([{ _id: 'main', name: user?.businessName || 'Main Business' }, ...(user?.workspaces || [])]);
  const [activeWorkspace, setActiveWorkspace] = useState(activeWorkspaceId || 'main');

  const [loading, setLoading] = useState(true);
  const [buckets, setBuckets] = useState({
    fresh_pool: [],
    today_queue: [],
    scheduled_followup: [],
    busy_retry: [],
    lost_archive: []
  });

  const [viewMode, setViewMode] = useState('batch_list');
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const tabParam = urlParams.get('tab');
      if (tabParam) return tabParam;
      const savedTab = localStorage.getItem('dealclose_calls_initial_tab');
      if (savedTab) {
        localStorage.removeItem('dealclose_calls_initial_tab');
        return savedTab;
      }
      return 'calling';
    } catch (e) {
      return 'calling';
    }
  });

  const [selectedLeadIds, setSelectedLeadIds] = useState([]);
  const [leadFilterTab, setLeadFilterTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedScriptId, setSelectedScriptId] = useState('payment_reminder');
  const [customPitchText, setCustomPitchText] = useState('');
  const [selectedVoiceAgent, setSelectedVoiceAgent] = useState(() => {
    try {
      return (typeof window !== 'undefined' && localStorage.getItem('dealclose_permanent_voice')) || 'Neha (Account Manager)';
    } catch (e) {
      return 'Neha (Account Manager)';
    }
  });

  const handleSetPermanentVoiceDesktop = (agentName) => {
    try {
      setSelectedVoiceAgent(agentName);
      if (typeof window !== 'undefined') {
        localStorage.setItem('dealclose_permanent_voice', agentName);
      }
      alert(`✅ Permanent AI Voice Set!\n\nAb har call me "${agentName}" hi bolega.`);
    } catch (e) {
      setSelectedVoiceAgent(agentName);
    }
  };

  const handlePlayVoicePreviewDesktop = (e, agentName) => {
    e.stopPropagation();
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        let text = "Namaste! Main DealClose AI assistant bol rahi hoon.";
        let pitch = 1.0;
        let rate = 0.95;
        
        const lower = agentName.toLowerCase();
        if (lower.includes('priya')) {
          text = "Namaste ji! Main Priya bol rahi hoon. Main aapke grahakon se bohot vinamra aur natural Hindi me baat karti hoon.";
          pitch = 1.15;
        } else if (lower.includes('aman')) {
          text = "Namaste bhaiya! Main Aman bol raha hoon. Dukan ke hardware samaan aur taaza wholesale rates main sambhalta hoon.";
          pitch = 0.88;
        } else if (lower.includes('neha')) {
          text = "Namaste! Main accounts department se Neha baat kar rahi hoon. Billing aur hisaab ke reminders main professionally handle karti hoon.";
          pitch = 1.05;
        } else if (lower.includes('vikram')) {
          text = "Namaste ji! Main Vikram bol raha hoon. Badi commercial supply aur property deals ke silsile me baat karta hoon.";
          pitch = 0.75;
        } else if (lower.includes('ananya')) {
          text = "Hello ji! Main Ananya bol rahi hoon. Naye offers aur festive schemes ke liye main dynamic aawaz me baat karti hoon.";
          pitch = 1.25;
        } else if (lower.includes('rahul')) {
          text = "Namaste sir! Main Rahul bol raha hoon. Client coordination aur customer satisfaction call main handle karta hoon.";
          pitch = 0.95;
        }
        
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'hi-IN';
        utterance.pitch = pitch;
        utterance.rate = rate;
        
        const voices = window.speechSynthesis.getVoices();
        const indVoice = voices.find(v => v.lang === 'hi-IN' || v.lang === 'hi_IN' || v.lang === 'en-IN');
        if (indVoice) utterance.voice = indVoice;
        
        window.speechSynthesis.speak(utterance);
      }
    } catch (err) {
      console.warn("Voice preview error:", err);
    }
  };
  const [showScriptStudioModal, setShowScriptStudioModal] = useState(false);
  const [isLaunchingCampaign, setIsLaunchingCampaign] = useState(false);

  const [liveCallingStatus, setLiveCallingStatus] = useState(null);

  const [callHistory, setCallHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Accounting Import & Settlement State
  const [showAccountingModal, setShowAccountingModal] = useState(false);
  const [accountingSoftware, setAccountingSoftware] = useState('Tally Prime');
  const [defaultCommitmentDays, setDefaultCommitmentDays] = useState(7);
  const [parsedBills, setParsedBills] = useState([]);
  const [isImportingBills, setIsImportingBills] = useState(false);
  const [importSummary, setImportSummary] = useState(null);
  const [activeSyncTab, setActiveSyncTab] = useState('vyaparbook'); // 'vyaparbook', 'single_link', or 'excel_file'
  const [accountingSyncUrl, setAccountingSyncUrl] = useState(user?.accountingSyncUrl || '');
  const [isSyncingUrl, setIsSyncingUrl] = useState(false);
  const [urlSyncStats, setUrlSyncStats] = useState(null);

  // 🤖 VyaparBook ERP (Red Accounting) States
  const [vyaparbookCampaign, setVyaparbookCampaign] = useState('full_erp');
  const [vyaparbookCompanyId, setVyaparbookCompanyId] = useState('6a8314470d93e58ad0920950');
  const [vyaparbookMinBalance, setVyaparbookMinBalance] = useState(1);
  const [isSyncingVyaparbook, setIsSyncingVyaparbook] = useState(false);
  const [vyaparbookSyncStats, setVyaparbookSyncStats] = useState(null);
  const [callDiagnostics, setCallDiagnostics] = useState(null);
  const [plivoDialing, setPlivoDialing] = useState(false);

  // 📱 SIM Gateway & Role Brain States
  const [gatewayDevices, setGatewayDevices] = useState([]);
  const [callingRoles, setCallingRoles] = useState([]);
  const [dueQueue, setDueQueue] = useState([]);
  const [loadingGateway, setLoadingGateway] = useState(false);
  const [pairingModalData, setPairingModalData] = useState(null);
  const [showPairingModal, setShowPairingModal] = useState(false);
  const [testDialPhone, setTestDialPhone] = useState('');
  const [testDialRole, setTestDialRole] = useState('plumber');
  const [testDialGoal, setTestDialGoal] = useState('');
  const [showPhoneContactsModal, setShowPhoneContactsModal] = useState(false);
  const [dispatchingCall, setDispatchingCall] = useState(false);
  const [dailyReport, setDailyReport] = useState(null);
  const [showSimSetup, setShowSimSetup] = useState(false);
  const [selectedGatewayRoleId, setSelectedGatewayRoleId] = useState('');
  const [gatewayCarrier, setGatewayCarrier] = useState('auto');
  const [selectedTranscriptDrawer, setSelectedTranscriptDrawer] = useState(null);
  const [aiCmdInput, setAiCmdInput] = useState('');
  const [aiCmdReply, setAiCmdReply] = useState('');
  const [aiCmdLoading, setAiCmdLoading] = useState(false);
  const { isListening: isAiCmdListening, startListening: startAiCmdVoice } = useVoiceInput((spoken) => {
    setAiCmdInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
  });

  const handleGatewayAiCommand = async (e, overrideMsg = '') => {
    if (e) e.preventDefault();
    const msg = String(overrideMsg || aiCmdInput).trim();
    if (!msg || aiCmdLoading) return;
    setAiCmdLoading(true);
    try {
      const res = await api.post('/ai/dashboard-assistant', {
        message: msg,
        preferredCarrier: gatewayCarrier,
        workspaceId: activeWorkspace
      });
      setAiCmdReply(res.data?.reply || res.data?.message || '✅ Command processed!');
      if (!overrideMsg) setAiCmdInput('');
      fetchCallHistory();
    } catch (err) {
      setAiCmdReply(`⚠️ ${err.response?.data?.message || 'AI Command failed'}`);
    } finally {
      setAiCmdLoading(false);
    }
  };
  const { isListening: isDialVoiceListening, startListening: startDialVoiceInput } = useVoiceInput((spoken) => {
    setTestDialGoal((prev) => (prev ? `${prev} ${spoken}` : spoken));
  });
  const { isListening: isRoleVoiceListening, startListening: startRoleVoiceInput } = useVoiceInput((spoken) => {
    setRoleFormData((prev) => ({ ...prev, goal: prev.goal ? `${prev.goal} ${spoken}` : spoken }));
  });
  const [nativeDefaultDialer, setNativeDefaultDialer] = useState(() => {
    try {
      return (typeof window !== 'undefined' && window.AndroidBridge?.isDefaultDialer?.()) || false;
    } catch (e) {
      return false;
    }
  });
  const [nativeSimSlot, setNativeSimSlot] = useState(() => {
    try {
      return (typeof window !== 'undefined' && window.AndroidBridge?.getAiSimSlot?.()) ?? -1;
    } catch (e) {
      return -1;
    }
  });

  // 📝 Diary Notes Parser & Shop Profile States
  const [showDiaryModal, setShowDiaryModal] = useState(false);
  const [diaryRawText, setDiaryRawText] = useState('');
  const [isParsingDiary, setIsParsingDiary] = useState(false);
  const [parsedDiaryContacts, setParsedDiaryContacts] = useState([]);
  const [isSavingParsed, setIsSavingParsed] = useState(false);
  const [showShopProfileModal, setShowShopProfileModal] = useState(false);
  const [shopProfileForm, setShopProfileForm] = useState({
    businessName: '',
    address: '',
    landmark: '',
    googleMapsUrl: '',
    upiId: '',
    whatsappNumber: ''
  });

  // 👥 Gateway Contacts, Notes & Purchase Billing States
  const [gatewayContacts, setGatewayContacts] = useState([]);
  const [gatewayAnalytics, setGatewayAnalytics] = useState(null);
  const [contactSearch, setContactSearch] = useState('');
  const [contactSubSegFilter, setContactSubSegFilter] = useState('all');
  const [selectedContactForNote, setSelectedContactForNote] = useState(null);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteForm, setNoteForm] = useState({
    natureNote: '',
    tatkalNote: '',
    pendingBalance: 0,
    subSegment: 'regular'
  });
  const [selectedContactForBill, setSelectedContactForBill] = useState(null);
  const [showBillModal, setShowBillModal] = useState(false);
  const [billForm, setBillForm] = useState({
    amount: '',
    items: '',
    invoiceNo: '',
    date: new Date().toISOString().split('T')[0]
  });
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [isSavingBill, setIsSavingBill] = useState(false);

  // 🎭 Calling Roles Management States
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [roleFormData, setRoleFormData] = useState({
    role_id: '',
    role_name: '',
    goal: '',
    offer: '',
    default_frequency_days: 7
  });
  const [isSavingRole, setIsSavingRole] = useState(false);

  const handleOpenNewRoleModal = () => {
    setRoleFormData({
      role_id: `role_${Date.now()}`,
      role_name: '',
      goal: '',
      offer: '',
      default_frequency_days: 7
    });
    setShowRoleModal(true);
  };

  const handleOpenEditRoleModal = (role) => {
    setRoleFormData({
      role_id: role.role_id,
      role_name: role.role_name,
      goal: role.goal || '',
      offer: role.offer || '',
      default_frequency_days: role.default_frequency_days || 7
    });
    setShowRoleModal(true);
  };

  const handleSaveRole = async (e) => {
    e.preventDefault();
    if (!roleFormData.role_name.trim()) {
      toast.error('Role ka naam zaroori hai');
      return;
    }
    setIsSavingRole(true);
    try {
      await api.post('/gateway/roles', {
        ...roleFormData,
        firm_name: workspaces.find(w => w._id === activeWorkspace)?.name || 'My Business'
      });
      toast.success(`Role "${roleFormData.role_name}" saved!`);
      setShowRoleModal(false);
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save role');
    } finally {
      setIsSavingRole(false);
    }
  };

  const handleDeleteRole = async (roleId, roleName) => {
    if (!window.confirm(`Kya aap "${roleName}" role ko delete karna chahte hain?`)) return;
    try {
      await api.delete(`/gateway/roles/${roleId}`);
      toast.success(`Role "${roleName}" deleted!`);
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete role');
    }
  };

  const [logModalLead, setLogModalLead] = useState(null);
  const [logFormData, setLogFormData] = useState({
    outcome: 'connected',
    summary: '',
    followUpDate: '',
    targetBucket: 'today_queue',
    callerIdentity: 'staff',
    customCallerName: '',
    customCallerPhone: '',
    durationMinutes: 2,
    durationSeconds: 30
  });
  const [submittingLog, setSubmittingLog] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  const handleRequestDefaultDialer = () => {
    try {
      if (typeof window !== 'undefined' && window.AndroidBridge?.requestDefaultDialerRole) {
        window.AndroidBridge.requestDefaultDialerRole();
        setTimeout(() => {
          try {
            setNativeDefaultDialer(window.AndroidBridge?.isDefaultDialer?.() || false);
          } catch (e) {}
        }, 1500);
      } else {
        toast('Android Settings > Apps > Default Apps > Phone App me DealClose AI select karein.');
      }
    } catch (e) {
      toast.error('Could not request default phone role');
    }
  };

  const handleSetNativeSimSlot = (slot) => {
    try {
      if (typeof window !== 'undefined' && window.AndroidBridge?.setAiSimSlot) {
        window.AndroidBridge.setAiSimSlot(slot);
      }
      setNativeSimSlot(slot);
      const label = slot === 0 ? 'SIM 1' : slot === 1 ? 'SIM 2' : 'All Active SIMs / Single SIM';
      toast.success(`Dedicated AI Call Slot set to: ${label}`);
    } catch (e) {
      toast.error('Could not set SIM slot');
    }
  };

  const allLeadsList = useMemo(() => {
    const list = [
      ...(buckets.fresh_pool || []),
      ...(buckets.today_queue || []),
      ...(buckets.scheduled_followup || []),
      ...(buckets.busy_retry || []),
      ...(buckets.lost_archive || [])
    ];
    const seen = new Set();
    return list.filter(item => {
      const id = item._id || item.id;
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [buckets]);

  const filteredLeads = useMemo(() => {
    return allLeadsList.filter(l => {
      if (leadFilterTab === 'hot' && l.status !== 'hot' && l.status !== 'vip') return false;
      if (leadFilterTab === 'fresh' && l.callingBucket && l.callingBucket !== 'fresh_pool') return false;
      if (leadFilterTab === 'today' && l.callingBucket !== 'today_queue') return false;
      if (leadFilterTab === 'followup' && l.callingBucket !== 'scheduled_followup') return false;
      if (leadFilterTab === 'dues' && (l.contactType === 'supplier' || !(l.dueAmount > 0 || l.invoiceNumber) || l.paymentStatus === 'paid')) return false;
      if (leadFilterTab === 'suppliers' && l.contactType !== 'supplier') return false;
      if (leadFilterTab === 'quotations' && l.contactType !== 'quotation') return false;
      if (leadFilterTab === 'paid' && l.paymentStatus !== 'paid') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const nameMatch = (l.name || '').toLowerCase().includes(q);
        const phoneMatch = (l.phoneNumber || l.phone || '').includes(q);
        const invMatch = (l.invoiceNumber || '').toLowerCase().includes(q);
        const quoteMatch = (l.quotationNumber || '').toLowerCase().includes(q);
        const demandMatch = (l.demandDetails || '').toLowerCase().includes(q);
        if (!nameMatch && !phoneMatch && !invMatch && !quoteMatch && !demandMatch) return false;
      }
      return true;
    });
  }, [allLeadsList, leadFilterTab, searchQuery]);

  const currentScriptObj = useMemo(() => {
    return PREBUILT_SCRIPTS.find(s => s.id === selectedScriptId) || PREBUILT_SCRIPTS[0];
  }, [selectedScriptId]);

  const fetchBuckets = async (isAutoSyncAttempted = false) => {
    setLoading(true);
    try {
      const res = await api.get('/calls/buckets', { params: { workspaceId: activeWorkspace } });
      if (res.data?.buckets) {
        setBuckets(res.data.buckets);

        // 🤖 Smart Auto-Sync: If queue is completely empty (0 leads),
        // automatically trigger VyaparBook ERP sync so when you open the app, it's ready to call!
        const totalLeads = Object.values(res.data.buckets).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
        if (totalLeads === 0 && !isAutoSyncAttempted) {
          console.log('⚡ [Auto-Sync] Queue is empty. Auto-fetching Udhar + Vendors + Quotations from VyaparBook ERP...');
          api.post('/vyaparbook/sync-campaign', { campaignType: 'full_erp', workspaceId: activeWorkspace })
            .then(syncRes => {
              if (syncRes.data?.stats?.total > 0) {
                toast.success(`⚡ Loaded ${syncRes.data.stats.udhar || 0} Udhar, ${syncRes.data.stats.suppliers || 0} Vendors & ${syncRes.data.stats.quotations || 0} Quotations from VyaparBook!`, { duration: 5000 });
                fetchBuckets(true);
              }
            })
            .catch(() => {});
        }
      }
    } catch (err) {
      console.error('Fetch Calling Buckets Error:', err);
      toast.error('Failed to load calling queues.');
    } finally {
      setLoading(false);
    }
  };

  const fetchCallHistory = async () => {
    setLoadingHistory(true);
    try {
      const [callsRes, reportRes] = await Promise.all([
        api.get('/calls', { params: { workspaceId: activeWorkspace } }).catch(() => ({ data: [] })),
        api.get('/gateway/daily-report').catch(() => ({ data: { report: null } }))
      ]);
      setCallHistory(callsRes.data || []);
      if (reportRes?.data?.report) {
        setDailyReport(reportRes.data.report);
      }
    } catch (err) {
      console.error('Fetch Call History Error:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    api.get('/users/profile').then(res => {
      const u = res.data.user || res.data;
      if (u) setWorkspaces([{ _id: 'main', name: u.businessName || 'Main Business' }, ...(u.workspaces || [])]);
    }).catch(console.error);

    // Dynamically load VyaparBook ERP configuration from Render Environment
    api.get('/vyaparbook/config').then(res => {
      if (res.data?.config?.companyId) {
        setVyaparbookCompanyId(res.data.config.companyId);
      }
    }).catch(() => {});

    fetchBuckets();
    fetchCallHistory();
    fetchGatewayData();
    api.get('/calls/diagnostics').then(res => {
      if (res.data?.diagnostics) setCallDiagnostics(res.data.diagnostics);
    }).catch(() => {});
  }, [activeWorkspace]);

  const fetchGatewayData = async () => {
    try {
      const [devRes, roleRes, queueRes, contactsRes, analyticsRes] = await Promise.all([
        api.get('/gateway/devices'),
        api.get('/gateway/roles'),
        api.post('/gateway/evaluate-queue'),
        api.get('/gateway/contacts'),
        api.get('/gateway/analytics')
      ]);
      if (devRes.data?.devices) setGatewayDevices(devRes.data.devices);
      if (roleRes.data?.roles) setCallingRoles(roleRes.data.roles);
      if (queueRes.data?.queuedCalls) setDueQueue(queueRes.data.queuedCalls);
      if (contactsRes.data?.contacts) setGatewayContacts(contactsRes.data.contacts);
      if (analyticsRes.data?.analytics) setGatewayAnalytics(analyticsRes.data.analytics);
    } catch (err) {
      console.warn('Gateway data fetch:', err.message);
    }
  };

  // Device Pause/Resume Toggle
  const handleToggleDevice = async (deviceId) => {
    try {
      const res = await api.post(`/gateway/devices/${deviceId}/toggle`);
      toast.success(res.data?.message || 'Device status updated');
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to toggle device');
    }
  };

  // Device Disconnect & Permission Revoke
  const handleDisconnectDevice = async (deviceId) => {
    if (!window.confirm('Kya aap is mobile device ko disconnect karna chahte hain? Remote calling permissions revoke ho jayengi.')) return;
    try {
      const res = await api.delete(`/gateway/devices/${deviceId}`);
      toast.success(res.data?.message || 'Device disconnected');
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to disconnect');
    }
  };

  // Open Contact Notes Modal
  const handleOpenNoteModal = (contact) => {
    setSelectedContactForNote(contact);
    setNoteForm({
      natureNote: contact.natureNote || '',
      tatkalNote: contact.tatkalNote || '',
      pendingBalance: contact.pendingBalance || 0,
      subSegment: contact.subSegment || 'regular'
    });
    setShowNoteModal(true);
  };

  // Save Contact Notes
  const handleSaveContactNotes = async () => {
    if (!selectedContactForNote) return;
    setIsSavingNotes(true);
    try {
      await api.put(`/gateway/contacts/${selectedContactForNote.contact_id}`, noteForm);
      toast.success('Notes & Profile updated! AI will now use this on next call.');
      setShowNoteModal(false);
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save notes');
    } finally {
      setIsSavingNotes(false);
    }
  };

  // Open Record Bill Modal
  const handleOpenBillModal = (contact) => {
    setSelectedContactForBill(contact);
    setBillForm({
      amount: '',
      items: '',
      invoiceNo: '',
      date: new Date().toISOString().split('T')[0]
    });
    setShowBillModal(true);
  };

  // Save Record Bill
  const handleSaveBill = async () => {
    if (!selectedContactForBill || !billForm.amount) {
      toast.error('Please enter purchase bill amount');
      return;
    }
    setIsSavingBill(true);
    try {
      const res = await api.post(`/gateway/contacts/${selectedContactForBill.contact_id}/purchase`, billForm);
      toast.success(res.data?.message || 'Purchase recorded successfully!');
      setShowBillModal(false);
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to record bill');
    } finally {
      setIsSavingBill(false);
    }
  };

  // Direct 1-Tap SIM Call
  const handleDirectSIMCall = async (contact) => {
    if (!contact.phone) return;
    const toastId = toast.loading(`Triggering Home SIM to dial ${contact.name} (${contact.phone})...`);
    try {
      const res = await api.post('/gateway/remote-dial', {
        phoneNumber: contact.phone,
        roleId: contact.role_id || 'plumber',
        contactId: contact.contact_id
      });
      if (res.data?.success) {
        toast.success(`📞 ${res.data.message}`, { id: toastId });
      } else {
        toast.error(res.data?.message || 'Failed to place call', { id: toastId });
      }
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not connect to Home Phone', { id: toastId });
    }
  };

  const handleGeneratePairingCode = async () => {
    setLoadingGateway(true);
    try {
      const res = await api.post('/gateway/generate-code');
      setPairingModalData(res.data);
      setShowPairingModal(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to generate code');
    } finally {
      setLoadingGateway(false);
    }
  };

  const handleParseDiaryNotes = async () => {
    if (!diaryRawText.trim()) {
      toast.error('Please paste or write some rough notes first!');
      return;
    }
    setIsParsingDiary(true);
    try {
      const res = await api.post('/gateway/parse-diary', { rawText: diaryRawText });
      if (res.data?.contacts && res.data.contacts.length > 0) {
        setParsedDiaryContacts(res.data.contacts);
        toast.success(`AI detected ${res.data.contacts.length} contacts! Review & verify below.`);
      } else {
        toast.error('Could not detect any phone numbers or contacts.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Parsing failed');
    } finally {
      setIsParsingDiary(false);
    }
  };

  const handleSaveVerifiedContacts = async () => {
    if (parsedDiaryContacts.length === 0) return;
    setIsSavingParsed(true);
    try {
      const res = await api.post('/gateway/contacts/import', {
        contacts: parsedDiaryContacts
      });
      toast.success(res.data.message || 'Contacts verified and saved to CRM!');
      setShowDiaryModal(false);
      setDiaryRawText('');
      setParsedDiaryContacts([]);
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save contacts');
    } finally {
      setIsSavingParsed(false);
    }
  };

  const handleSaveShopProfile = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/gateway/shop-profile', shopProfileForm);
      toast.success(res.data.message || 'Shop Profile updated for AI Neha!');
      setShowShopProfileModal(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update profile');
    }
  };

  const handleRemoteTestDial = async (targetPhone = '', roleId = '') => {
    const phone = targetPhone || testDialPhone;
    if (!phone) {
      toast.error('Please enter a phone number to test call');
      return;
    }
    setDispatchingCall(true);
    try {
      const res = await api.post('/gateway/remote-dial', {
        phone,
        roleId: roleId || testDialRole,
        customGoal: testDialGoal.trim()
      });
      toast.success(res.data.message || 'Remote SIM call triggered at home!');
      fetchGatewayData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Remote call failed. Check if phone is online at home.');
    } finally {
      setDispatchingCall(false);
    }
  };

  const handlePlivoTestDial = async (mode = 'platform') => {
    const phone = testDialPhone.trim();
    if (!phone || phone.replace(/\D/g, '').length < 10) {
      toast.error('Kripya 10-digit mobile number dalein Plivo test call ke liye!');
      return;
    }
    setPlivoDialing(true);
    try {
      const res = await api.post('/calls/plivo-dial', {
        phoneNumber: phone,
        mode,
        customGoal: testDialGoal.trim()
      });
      toast.success(res.data?.message || 'Plivo + OpenAI AI call connected!');
      fetchCallHistory();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Plivo call failed. Check PLIVO_AUTH_ID / PLIVO_AUTH_TOKEN.');
    } finally {
      setPlivoDialing(false);
    }
  };

  const handleDragEnd = async (event) => {
    const { active, over } = event;
    if (!over) return;

    const leadId = active.id;
    const fromBucket = active.data.current?.sortable?.containerId;
    const toBucket = over.data.current?.sortable?.containerId || over.id;

    if (!fromBucket || !toBucket || fromBucket === toBucket) return;

    setBuckets(prev => {
      const fromItems = [...(prev[fromBucket] || [])];
      const toItems = [...(prev[toBucket] || [])];

      const itemIdx = fromItems.findIndex(i => (i._id || i.id) === leadId);
      if (itemIdx === -1) return prev;

      const [movedLead] = fromItems.splice(itemIdx, 1);
      movedLead.callingBucket = toBucket;
      toItems.unshift(movedLead);

      return { ...prev, [fromBucket]: fromItems, [toBucket]: toItems };
    });

    try {
      await api.put('/calls/bucket-move', { leadId, targetBucket: toBucket });
      toast.success(`Lead moved to ${toBucket.replace(/_/g, ' ').toUpperCase()}`);
    } catch (err) {
      console.error('Bucket move failed:', err);
      toast.error('Failed to move lead. Reverting...');
      fetchBuckets();
    }
  };

  const handleToggleSelect = (leadId) => {
    setSelectedLeadIds(prev => 
      prev.includes(leadId) ? prev.filter(id => id !== leadId) : [...prev, leadId]
    );
  };

  const handleQuickSelectCount = (count) => {
    const targetIds = filteredLeads.filter(l => l.paymentStatus !== 'paid').slice(0, count).map(l => l._id || l.id);
    setSelectedLeadIds(targetIds);
    toast.success(`Selected ${targetIds.length} leads for calling! 🎯`);
  };

  const handleSelectAllFiltered = () => {
    const allIds = filteredLeads.filter(l => l.paymentStatus !== 'paid').map(l => l._id || l.id);
    setSelectedLeadIds(allIds);
    toast.success(`Selected ${allIds.length} active leads in view!`);
  };

  const handleClearSelection = () => {
    setSelectedLeadIds([]);
  };

  // 1-Click Payment Status Toggle (Settlement)
  const handleTogglePaymentStatus = async (lead, e) => {
    if (e) e.stopPropagation();
    const leadId = lead._id || lead.id;
    const currentStatus = lead.paymentStatus || 'pending';
    const targetStatus = currentStatus === 'paid' ? 'pending' : 'paid';

    // Optimistic UI update
    setBuckets(prev => {
      const updated = { ...prev };
      Object.keys(updated).forEach(bKey => {
        updated[bKey] = updated[bKey].map(l => {
          if ((l._id || l.id) === leadId) {
            return {
              ...l,
              paymentStatus: targetStatus,
              isCallEnabled: targetStatus !== 'paid'
            };
          }
          return l;
        });
      });
      return updated;
    });

    // Remove from selected list if marked paid
    if (targetStatus === 'paid') {
      setSelectedLeadIds(prev => prev.filter(id => id !== leadId));
    }

    try {
      await api.patch(`/calls/toggle-payment-status/${leadId}`, {
        status: targetStatus,
        isCallEnabled: targetStatus !== 'paid'
      });

      if (targetStatus === 'paid') {
        toast.success(`✅ Bill marked as PAID (पेमेंट जमा)! Calling turned OFF for ${lead.name || 'Party'}.`);
      } else {
        toast.success(`🔄 Bill re-opened as PENDING for ${lead.name || 'Party'}.`);
      }
    } catch (err) {
      console.error('Toggle Payment Status Error:', err);
      toast.error('Failed to update payment status');
      fetchBuckets();
    }
  };

  // Excel Upload Parser for Tally / Busy / Vyapar / Marg
  const handleAccountingExcelFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '' });

        if (!rawRows || rawRows.length === 0) {
          toast.error('Excel sheet is empty or invalid.');
          return;
        }

        const sample = rawRows[0];
        const keys = Object.keys(sample);
        const findKey = (reg) => keys.find(k => reg.test(k.trim().toLowerCase())) || '';

        const nameKey = findKey(/party|customer|client|ledger|buyer|account.*name|name/i);
        const phoneKey = findKey(/mobile|phone|contact|cell|tel/i);
        const invoiceKey = findKey(/invoice|inv|bill|vch|voucher|ref/i);
        const amountKey = findKey(/balance|pending|due|amount|net|closing|debit/i);
        const daysKey = findKey(/overdue|ageing/i);
        const commitKey = findKey(/commitment|credit.*day|credit.*period|terms|due.*day/i);
        const dateKey = findKey(/date|dt/i);

        const list = rawRows.map((row, idx) => {
          const name = (nameKey ? row[nameKey] : '') || row['Name'] || row['Party Name'] || `Party #${idx + 1}`;
          const phone = (phoneKey ? row[phoneKey] : '') || row['Mobile'] || row['Phone'] || '';
          const inv = (invoiceKey ? row[invoiceKey] : '') || row['Invoice No'] || row['Bill No'] || '';
          const rawAmt = (amountKey ? row[amountKey] : '') || row['Amount'] || row['Balance'] || 0;
          const cleanAmt = typeof rawAmt === 'string' ? parseFloat(rawAmt.replace(/[^0-9.-]+/g, '')) || 0 : Number(rawAmt) || 0;
          
          // 🤝 Shopkeeper-Customer Commitment Days (Default 7 Days if not specified)
          const rawCommit = (commitKey ? row[commitKey] : '') || row['Commitment Days'] || row['Credit Days'] || defaultCommitmentDays || 7;
          const cleanCommit = parseInt(String(rawCommit).replace(/\D/g, ''), 10) || defaultCommitmentDays || 7;
          
          let cleanDays = parseInt(String((daysKey ? row[daysKey] : '') || row['Overdue Days'] || 0).replace(/\D/g, ''), 10) || 0;
          const dateVal = (dateKey ? row[dateKey] : '') || '';
          const dateStr = dateVal instanceof Date ? dateVal.toISOString().split('T')[0] : String(dateVal);

          let dueDateStr = '';
          if (dateStr) {
            const d = new Date(dateStr);
            if (!isNaN(d.getTime())) {
              d.setDate(d.getDate() + cleanCommit);
              dueDateStr = d.toISOString().split('T')[0];

              if (!cleanDays) {
                const diffTime = Date.now() - d.getTime();
                const diff = Math.floor(diffTime / (1000 * 60 * 60 * 24));
                if (diff > 0) cleanDays = diff;
              }
            }
          }

          return {
            name: String(name).trim(),
            phoneNumber: String(phone).trim(),
            invoiceNumber: String(inv).trim(),
            dueAmount: cleanAmt,
            overdueDays: cleanDays,
            commitmentDays: cleanCommit,
            dueDate: dueDateStr,
            invoiceDate: dateStr,
            accountingSoftware
          };
        }).filter(item => item.name || item.phoneNumber || item.invoiceNumber);

        if (list.length === 0) {
          toast.error('Could not detect valid bills in this sheet.');
          return;
        }

        setParsedBills(list);
        toast.success(`Loaded ${list.length} bills from ${accountingSoftware} sheet!`);
      } catch (err) {
        console.error('File parsing error:', err);
        toast.error('Failed to parse file. Make sure it is an .xlsx or .csv format.');
      }
    };
    reader.readAsBinaryString(file);
  };

  // Submit Accounting Bills Sync to Backend
  const handleConfirmAccountingSync = async () => {
    if (parsedBills.length === 0) {
      toast.error('No bills loaded to import.');
      return;
    }

    setIsImportingBills(true);
    try {
      const res = await api.post('/calls/import-accounting-bills', {
        bills: parsedBills,
        accountingSoftware,
        workspaceId: activeWorkspace
      });

      toast.success(res.data.message || 'Accounting bills synced successfully!', { duration: 6000 });
      setImportSummary(res.data.summary);

      // Auto switch to Payment Reminder script & Neha voice bot
      setSelectedScriptId('payment_reminder');
      setSelectedVoiceAgent('Neha (Professional)');
      setLeadFilterTab('dues');

      await fetchBuckets();
      setShowAccountingModal(false);
      setParsedBills([]);
    } catch (err) {
      console.error('Accounting Sync Error:', err);
      toast.error(err.response?.data?.message || 'Sync failed');
    } finally {
      setIsImportingBills(false);
    }
  };

  // 🚀 Fetch & Categorize from ONE Single Link (Vyapar, Khatabook, Google Sheets, Tally Webhook)
  const handleSyncFromSingleLink = async () => {
    if (!accountingSyncUrl || !accountingSyncUrl.trim().startsWith('http')) {
      toast.error('Kripya valid Accounting Link (URL) enter karein (e.g. Google Sheets CSV ya Webhook)!');
      return;
    }

    setIsSyncingUrl(true);
    try {
      const res = await api.post('/accounting-sync/sync-url', {
        url: accountingSyncUrl.trim(),
        workspaceId: activeWorkspace
      });

      if (res.data.success) {
        toast.success(res.data.message || 'Contacts synced & categorized successfully!', { duration: 5000 });
        setUrlSyncStats(res.data.stats);
        await fetchBuckets();
      } else {
        toast.error(res.data.message || 'Sync failed');
      }
    } catch (err) {
      console.error('Accounting Single Link Sync Error:', err);
      toast.error(err.response?.data?.message || 'Failed to sync from link');
    } finally {
      setIsSyncingUrl(false);
    }
  };

  // 🤖 1-Click Sync from VyaparBook ERP (Red Accounting)
  const handleSyncVyaparbook = async () => {
    setIsSyncingVyaparbook(true);
    try {
      const res = await api.post('/vyaparbook/sync-campaign', {
        campaignType: vyaparbookCampaign,
        companyId: vyaparbookCompanyId,
        minBalance: vyaparbookMinBalance,
        workspaceId: activeWorkspace
      });

      if (res.data.success) {
        toast.success(res.data.message || 'VyaparBook ERP campaign synced!', { duration: 5000 });
        setVyaparbookSyncStats(res.data.stats);
        await fetchBuckets();
      } else {
        toast.error(res.data.message || 'Sync failed');
      }
    } catch (err) {
      console.error('VyaparBook Sync error:', err);
      toast.error(err.response?.data?.message || err.response?.data?.error || 'Failed to sync from VyaparBook ERP');
    } finally {
      setIsSyncingVyaparbook(false);
    }
  };

  const handleLaunchAiCampaign = async () => {
    if (selectedLeadIds.length === 0) {
      toast.error('Please select at least 1 lead to call!');
      return;
    }

    setShowScriptStudioModal(false);
    setIsLaunchingCampaign(true);
    setLiveCallingStatus({
      active: true,
      total: selectedLeadIds.length,
      current: 1,
      currentLeadName: 'Initializing AI Voice Line...',
      step: 'Connecting with Voice Gateway'
    });

    try {
      const res = await api.post('/calls/trigger-ai-campaign', {
        scriptType: selectedScriptId,
        customPitch: customPitchText,
        customAgent: selectedVoiceAgent,
        leadIds: selectedLeadIds,
        workspaceId: activeWorkspace
      });

      for (let i = 0; i < selectedLeadIds.length; i++) {
        const leadObj = allLeadsList.find(l => (l._id || l.id) === selectedLeadIds[i]);
        setLiveCallingStatus({
          active: true,
          total: selectedLeadIds.length,
          current: i + 1,
          currentLeadName: leadObj?.name || `Lead #${i+1}`,
          step: i % 2 === 0 ? '🎙️ Speaking with customer & pitching...' : '📝 AI Transcribing & auto-tagging CRM...'
        });
        await new Promise(r => setTimeout(r, 600));
      }

      setLiveCallingStatus({
        active: false,
        total: selectedLeadIds.length,
        current: selectedLeadIds.length,
        currentLeadName: 'Done!',
        step: 'All calls completed and logged to CRM!'
      });

      toast.success(res.data.message || `AI Voice calls placed to ${selectedLeadIds.length} leads!`, { duration: 5000 });
      setSelectedLeadIds([]);
      fetchBuckets();
      fetchCallHistory();
    } catch (err) {
      console.error('AI Campaign Error:', err);
      toast.error(err.response?.data?.message || 'Failed to trigger AI Calling');
      setLiveCallingStatus(null);
    } finally {
      setIsLaunchingCampaign(false);
    }
  };

  const handleSingleLeadAiCall = (lead) => {
    const leadId = lead._id || lead.id;
    if (lead.paymentStatus === 'paid') {
      toast.error('This bill is already settled/PAID. AI calling is disabled.');
      return;
    }
    setSelectedLeadIds([leadId]);
    setShowScriptStudioModal(true);
  };

  const handleOpenLogModal = (lead) => {
    setLogModalLead(lead);
    setLogFormData({
      outcome: 'connected',
      summary: '',
      followUpDate: '',
      targetBucket: lead.callingBucket || 'today_queue',
      callerIdentity: 'staff',
      customCallerName: user?.fullName || 'Staff Member',
      customCallerPhone: '',
      durationMinutes: 1,
      durationSeconds: 45
    });
  };

  const handleSaveCallLog = async (e) => {
    e.preventDefault();
    if (!logModalLead) return;

    setSubmittingLog(true);
    try {
      const durSec = (parseInt(logFormData.durationMinutes || 0) * 60) + parseInt(logFormData.durationSeconds || 0);

      const res = await api.post('/calls/log-manual', {
        leadId: logModalLead._id || logModalLead.id,
        outcome: logFormData.outcome,
        summary: logFormData.summary,
        followUpDate: logFormData.followUpDate || null,
        targetBucket: logFormData.targetBucket,
        callerType: logFormData.callerIdentity,
        callerIdentityLabel: logFormData.customCallerName,
        calledFromNumber: logFormData.customCallerPhone,
        durationSeconds: durSec
      });

      toast.success('Call notes saved & bucket updated!');
      setLogModalLead(null);
      fetchBuckets();
      fetchCallHistory();
    } catch (err) {
      console.error('Save log error:', err);
      toast.error(err.response?.data?.message || 'Failed to save call log');
    } finally {
      setSubmittingLog(false);
    }
  };

  return (
    <div className="space-y-4 md:space-y-6 flex flex-col h-[calc(100vh-80px)]">
      
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 shrink-0">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <Link to="/mobile" className="md:hidden p-1.5 rounded-xl bg-gray-800 text-gray-300 hover:text-white" title="Back to Mobile Home">
              <ArrowLeft size={16} />
            </Link>
            <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2">
              <PhoneCall className="text-emerald-400" size={24} /> AI Calling Hub
            </h1>
            <select
              value={activeWorkspace}
              onChange={(e) => {
                setActiveWorkspace(e.target.value);
                setActiveWorkspaceId(e.target.value);
              }}
              className="bg-[#111] border border-gray-800 text-white text-xs md:text-sm font-semibold rounded-xl px-2.5 py-1 outline-none focus:border-indigo-500 cursor-pointer shadow-sm"
            >
              {workspaces.map(ws => (
                <option key={ws._id} value={ws._id}>🏢 {ws.name}</option>
              ))}
            </select>
          </div>
          <p className="text-gray-400 text-xs md:text-sm hidden md:block">
            Sync accounting dues (Tally, Busy, Vyapar, Marg) &amp; run automated voice outreach with smart deduplication.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-between md:justify-end">
          
          {/* Accounting Single-Link & Excel Import Button */}
          <button
            onClick={() => setShowAccountingModal(true)}
            className="px-3.5 py-2 bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-md shadow-emerald-950/40"
            title="Sync Contacts via Single Link (Vyapar, Khatabook, Sheets, Tally)"
          >
            <Link2 size={15} /> <span>🔗 Single-Link Accounting Sync</span>
            <span className="bg-emerald-950/60 text-emerald-300 border border-emerald-400/30 text-[10px] px-1.5 py-0.2 rounded-md font-bold">Auto</span>
          </button>

          <div className="flex bg-[#121216] border border-gray-800 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('calling')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'calling' ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Bot size={13} /> Dialer &amp; Leads
            </button>
            <button
              onClick={() => setActiveTab('call_logs')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'call_logs' ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-400 hover:text-white'
              }`}
            >
              <History size={13} /> Call Logs ({callHistory.length})
            </button>
            <button
              onClick={() => setActiveTab('sim_gateway')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'sim_gateway' ? 'bg-emerald-600 text-white shadow-md' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Smartphone size={13} className="text-emerald-400" /> Home SIM &amp; Role Brain
            </button>
          </div>

          {activeTab === 'calling' && (
            <div className="flex bg-[#121216] border border-gray-800 p-1 rounded-xl">
              <button
                onClick={() => setViewMode('batch_list')}
                className={`p-1.5 md:px-2.5 md:py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                  viewMode === 'batch_list' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-white'
                }`}
                title="Mobile / Batch Selection View"
              >
                <Smartphone size={14} /> <span className="hidden md:inline">Quick List</span>
              </button>
              <button
                onClick={() => setViewMode('kanban')}
                className={`p-1.5 md:px-2.5 md:py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                  viewMode === 'kanban' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-white'
                }`}
                title="Kanban Board View"
              >
                <Layers size={14} /> <span className="hidden md:inline">Kanban</span>
              </button>
            </div>
          )}

          <button
            onClick={() => { fetchBuckets(); fetchCallHistory(); toast.success('Refreshed data!'); }}
            className="p-2 bg-[#111] border border-gray-800 hover:border-gray-700 text-gray-400 hover:text-white rounded-xl transition-all"
            title="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {activeTab === 'calling' && (
        <div className="space-y-4 flex-1 flex flex-col">
          
          {/* Active AI Script Banner */}
          <div className="bg-gradient-to-r from-blue-950/70 via-indigo-950/60 to-purple-950/70 border border-blue-500/30 rounded-2xl p-3.5 md:p-4 shadow-lg flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
                <Bot size={22} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm md:text-base font-bold text-white flex items-center gap-1.5">
                    {currentScriptObj.title}
                  </h3>
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-mono">
                    ● Agent: {selectedVoiceAgent.split(' (')[0]}
                  </span>
                  {selectedScriptId === 'payment_reminder' && (
                    <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full font-bold">
                      💳 Dues Recovery Mode
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-300 mt-0.5 line-clamp-1 italic">
                  &ldquo;{selectedScriptId === 'custom' && customPitchText ? customPitchText : currentScriptObj.pitch}&rdquo;
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto">
              <button
                onClick={() => setShowScriptStudioModal(true)}
                className="flex-1 md:flex-none px-3 py-2 bg-[#1a1a24] hover:bg-[#252535] border border-blue-400/40 text-blue-300 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-md"
              >
                <Settings2 size={14} /> Change Script / Voice
              </button>
            </div>
          </div>

          {/* Quick VyaparBook Sync Alert Banner when queues are empty */}
          {!loading && Object.values(buckets).every(b => (b || []).length === 0) && (
            <div className="bg-gradient-to-r from-rose-950/80 via-red-950/60 to-[#141218] border border-rose-500/40 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-lg">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    Calling Queue Ready To Load
                    <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] px-2 py-0.5 rounded-full font-mono font-bold">VyaparBook ERP Live</span>
                  </h4>
                  <p className="text-xs text-gray-300 mt-0.5">
                    Abhi calling queue empty hai. VyaparBook ERP se Udhar, Vendors aur Quotations load karke instant AI calling shuru karein!
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSyncVyaparbook}
                disabled={isSyncingVyaparbook}
                className="w-full sm:w-auto px-5 py-2.5 bg-gradient-to-r from-rose-600 to-amber-600 hover:opacity-95 text-white font-black text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <RefreshCw size={14} className={isSyncingVyaparbook ? 'animate-spin' : ''} />
                <span>{isSyncingVyaparbook ? 'Syncing VyaparBook...' : '⚡ 1-Click Load Udhar + Vendors + Quotations'}</span>
              </button>
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="bg-[#101014] border border-gray-800/80 p-3 rounded-2xl space-y-3 shadow-md">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
              
              <div className="flex items-center gap-1.5 overflow-x-auto w-full md:w-auto pb-1 md:pb-0 custom-scrollbar">
                {[
                  { id: 'all', label: `All (${allLeadsList.length})` },
                  { id: 'dues', label: `💳 Udhar Dues (${allLeadsList.filter(l => l.contactType !== 'supplier' && (l.dueAmount > 0 || l.invoiceNumber) && l.paymentStatus !== 'paid').length})` },
                  { id: 'suppliers', label: `🏭 Vendors (${allLeadsList.filter(l => l.contactType === 'supplier').length})` },
                  { id: 'quotations', label: `📋 Quotations (${allLeadsList.filter(l => l.contactType === 'quotation').length})` },
                  { id: 'today', label: `⚡ Today Queue (${buckets.today_queue?.length || 0})` },
                  { id: 'followup', label: `⏰ Follow-up (${buckets.scheduled_followup?.length || 0})` },
                  { id: 'paid', label: `✅ Paid (${allLeadsList.filter(l => l.paymentStatus === 'paid').length})` }
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setLeadFilterTab(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                      leadFilterTab === tab.id
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md'
                        : 'bg-[#18181f] text-gray-400 hover:text-white border border-gray-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-64">
                <Search size={14} className="absolute left-3 top-3 text-gray-500" />
                <input
                  type="text"
                  placeholder="Search name, phone, bill no..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-[#18181f] border border-gray-800 text-white text-xs rounded-xl pl-9 pr-3 py-2 outline-none focus:border-indigo-500"
                />
                {searchQuery && (
                  <button onClick={() => setSearchQuery('')} className="absolute right-2.5 top-2.5 text-gray-500 hover:text-white">
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-800/60">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-gray-400 mr-1 flex items-center gap-1">
                  <Zap size={12} className="text-amber-400" /> Select for Call:
                </span>
                <button
                  onClick={() => handleQuickSelectCount(5)}
                  className="px-2.5 py-1 bg-[#1a1a24] hover:bg-indigo-900/40 text-indigo-300 border border-indigo-500/30 rounded-lg text-xs font-bold transition-all"
                >
                  +5 Leads
                </button>
                <button
                  onClick={() => handleQuickSelectCount(10)}
                  className="px-2.5 py-1 bg-[#1a1a24] hover:bg-indigo-900/40 text-indigo-300 border border-indigo-500/30 rounded-lg text-xs font-bold transition-all"
                >
                  +10 Leads
                </button>
                <button
                  onClick={() => handleQuickSelectCount(25)}
                  className="px-2.5 py-1 bg-[#1a1a24] hover:bg-indigo-900/40 text-indigo-300 border border-indigo-500/30 rounded-lg text-xs font-bold transition-all"
                >
                  +25 Leads
                </button>
                <button
                  onClick={handleSelectAllFiltered}
                  className="px-2.5 py-1 bg-[#202028] hover:bg-gray-700 text-gray-300 rounded-lg text-xs font-semibold transition-all"
                >
                  Select Active
                </button>
                {selectedLeadIds.length > 0 && (
                  <button
                    onClick={handleClearSelection}
                    className="px-2.5 py-1 bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-500/30 rounded-lg text-xs font-bold transition-all"
                  >
                    Clear ({selectedLeadIds.length})
                  </button>
                )}
              </div>

              <div className="text-xs font-bold text-gray-300 flex items-center gap-2">
                <span className="text-indigo-400 font-mono">{selectedLeadIds.length}</span> of {filteredLeads.length} leads selected
              </div>
            </div>
          </div>

          {/* Leads Views: Quick List or Kanban */}
          {viewMode === 'batch_list' ? (
            <div className="space-y-2.5 flex-1 overflow-y-auto">
              {loading ? (
                <div className="flex justify-center items-center py-16 text-gray-500">
                  <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-indigo-500 mr-3"></div>
                  Loading Leads...
                </div>
              ) : filteredLeads.length === 0 ? (
                <div className="text-center py-16 bg-[#101014] border border-gray-800 rounded-3xl p-6 space-y-2">
                  <Users size={32} className="mx-auto text-gray-600 mb-2" />
                  <h4 className="text-sm font-bold text-white">No leads found in this view</h4>
                  <p className="text-xs text-gray-500">Try changing filter tabs, importing an Excel sheet, or clearing search query.</p>
                </div>
              ) : (
                filteredLeads.map((lead) => {
                  const leadId = lead._id || lead.id;
                  const isSelected = selectedLeadIds.includes(leadId);
                  const isPaid = lead.paymentStatus === 'paid';
                  const hasDue = (lead.dueAmount && lead.dueAmount > 0) || lead.invoiceNumber;

                  return (
                    <div
                      key={leadId}
                      onClick={() => !isPaid && handleToggleSelect(leadId)}
                      className={`p-3 md:p-4 rounded-2xl border transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isPaid
                          ? 'bg-[#0f1412] border-emerald-950/70 opacity-80'
                          : isSelected
                          ? 'bg-[#141424] border-indigo-500 shadow-md ring-1 ring-indigo-500/40'
                          : 'bg-[#101014] hover:bg-[#15151a] border-gray-800/80 hover:border-gray-700'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          disabled={isPaid}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isPaid) handleToggleSelect(leadId);
                          }}
                          className={`mt-1 transition-colors shrink-0 ${isPaid ? 'text-gray-600 cursor-not-allowed' : 'text-gray-400 hover:text-indigo-400'}`}
                        >
                          {isSelected ? (
                            <CheckSquare size={18} className="text-indigo-400 fill-indigo-500/20" />
                          ) : (
                            <Square size={18} />
                          )}
                        </button>
                        
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-bold text-white text-sm">{lead.name || 'Lead'}</h4>
                            <span className={`text-xs font-mono ${lead.phoneNumber === 'No Phone' ? 'text-rose-400 bg-rose-950/40 px-1.5 py-0.5 rounded' : 'text-gray-400'}`}>{lead.phoneNumber || lead.phone || 'No Phone'}</span>
                            {lead.contactType === 'supplier' && (
                              <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-md text-[10px] font-bold">🏭 Vendor</span>
                            )}
                            {lead.contactType === 'quotation' && (
                              <span className="bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-2 py-0.5 rounded-md text-[10px] font-bold">
                                📋 Quotation {lead.quotationNumber ? `#${lead.quotationNumber}` : ''} {lead.dealValue > 0 ? `• ₹${Number(lead.dealValue).toLocaleString('en-IN')}` : ''}
                              </span>
                            )}
                            
                            {isPaid ? (
                              <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-md text-[10px] font-black uppercase flex items-center gap-1">
                                <CheckCircle2 size={11} /> PAID (Calling Off)
                              </span>
                            ) : lead.status === 'hot' || lead.status === 'vip' ? (
                              <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-md text-[10px] font-black uppercase flex items-center gap-0.5">
                                <Flame size={10} /> HOT
                              </span>
                            ) : null}

                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                              lead.callingBucket === 'today_queue' ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30' :
                              lead.callingBucket === 'scheduled_followup' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' :
                              lead.callingBucket === 'busy_retry' ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30' :
                              'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            }`}>
                              {lead.callingBucket ? lead.callingBucket.replace(/_/g, ' ') : 'Fresh Pool'}
                            </span>
                          </div>

                          {/* Accounting Info Row */}
                          {hasDue && (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-amber-300 flex items-center gap-1 bg-amber-950/40 border border-amber-500/30 px-2 py-0.5 rounded-lg">
                                <CreditCard size={12} className="text-amber-400" /> ₹{Number(lead.dueAmount || 0).toLocaleString('en-IN')}
                              </span>
                              {lead.invoiceNumber && (
                                <span className="text-gray-400 bg-gray-900 border border-gray-800 px-2 py-0.5 rounded-lg font-mono text-[11px]">
                                  Inv: {lead.invoiceNumber}
                                </span>
                              )}
                              <span className="text-gray-400 bg-gray-900 border border-gray-800 px-2 py-0.5 rounded-lg text-[11px] font-medium">
                                🤝 {lead.commitmentDays || 7}d Commitment
                              </span>
                              {lead.overdueDays > 0 && !isPaid && (
                                <span className="text-rose-400 bg-rose-950/30 border border-rose-500/20 px-2 py-0.5 rounded-lg text-[11px] font-bold">
                                  ⚠️ {lead.overdueDays >= 30 ? (lead.overdueDays >= 60 ? `${Math.floor(lead.overdueDays / 30)} Months Overdue` : '1 Month Overdue') : `${lead.overdueDays} Days Overdue`}
                                </span>
                              )}
                              {lead.accountingSoftware && (
                                <span className="text-gray-500 text-[10px]">
                                  via {lead.accountingSoftware}
                                </span>
                              )}
                            </div>
                          )}

                          {lead.lastCallSummary ? (
                            <p className="text-xs text-gray-400 italic line-clamp-1">
                              &ldquo;{lead.lastCallSummary}&rdquo;
                            </p>
                          ) : lead.followUpDate ? (
                            <p className="text-xs text-amber-400 flex items-center gap-1 font-semibold">
                              <Clock size={11} /> Next Call: {new Date(lead.followUpDate).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </p>
                          ) : (
                            <p className="text-[11px] text-gray-500">Ready for automated voice campaign.</p>
                          )}
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0" onClick={(e) => e.stopPropagation()}>
                        {hasDue && (
                          <button
                            onClick={(e) => handleTogglePaymentStatus(lead, e)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1 ${
                              isPaid
                                ? 'bg-emerald-900/60 hover:bg-emerald-800 text-emerald-300 border border-emerald-500/40'
                                : 'bg-amber-600/90 hover:bg-amber-500 text-white'
                            }`}
                            title={isPaid ? 'Payment settled! Click to re-open' : 'Click when party pays bill (turns off calling)'}
                          >
                            <CheckCircle2 size={13} /> {isPaid ? 'Paid (Undo)' : 'पेमेंट जमा'}
                          </button>
                        )}

                        <button
                          onClick={() => handleSingleLeadAiCall(lead)}
                          disabled={isPaid}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1 ${
                            isPaid
                              ? 'bg-gray-800 text-gray-500 cursor-not-allowed border border-gray-700'
                              : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white'
                          }`}
                          title={isPaid ? 'Settled - Calls disabled' : 'Instant AI Call'}
                        >
                          <Bot size={13} /> AI Call
                        </button>

                        <button
                          onClick={() => {
                            const num = lead.phoneNumber || lead.phone;
                            if (num) window.location.href = `tel:${num}`;
                            handleOpenLogModal(lead);
                          }}
                          className="px-3 py-1.5 bg-emerald-700/80 hover:bg-emerald-600 text-white rounded-xl text-xs font-semibold transition-all border border-emerald-500/40 flex items-center gap-1"
                          title="Call via Phone & Log"
                        >
                          <Phone size={12} /> Direct
                        </button>
                        
                        <button
                          onClick={() => handleOpenLogModal(lead)}
                          className="p-1.5 bg-[#1e1e24] hover:bg-gray-700 text-gray-300 hover:text-white rounded-xl text-xs transition-all border border-gray-700"
                          title="Add Call Notes"
                        >
                          <FileText size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-x-auto pb-6">
              {loading ? (
                <div className="flex justify-center items-center h-64 text-gray-500">
                  <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-indigo-500 mr-3"></div>
                  Loading Calling Queues...
                </div>
              ) : (
                <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleDragEnd}>
                  <div className="flex gap-4 items-start min-w-max h-[calc(100vh-290px)]">
                    {BUCKET_DEFINITIONS.map(bDef => (
                      <CallingBucketColumn
                        key={bDef.id}
                        bucketDef={bDef}
                        leads={buckets[bDef.id] || []}
                        onCall={(lead) => {
                          const num = lead.phoneNumber || lead.phone;
                          if (num) window.location.href = `tel:${num}`;
                          handleOpenLogModal(lead);
                        }}
                        onLogCall={handleOpenLogModal}
                        onAiCall={handleSingleLeadAiCall}
                        selectedLeadIds={selectedLeadIds}
                        onToggleSelect={handleToggleSelect}
                        onTogglePayment={handleTogglePaymentStatus}
                      />
                    ))}
                  </div>
                </DndContext>
              )}
            </div>
          )}

          {/* Floating Action Bar */}
          {selectedLeadIds.length > 0 && (
            <div className="fixed bottom-3 left-3 right-3 md:left-64 md:right-8 z-40 bg-[#12121c]/95 backdrop-blur-md border border-indigo-500/50 p-3 rounded-2xl shadow-2xl shadow-indigo-950/60 flex items-center justify-between gap-3 animate-slide-up">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-black text-sm font-mono border border-indigo-500/30">
                  {selectedLeadIds.length}
                </div>
                <div>
                  <h4 className="text-xs md:text-sm font-bold text-white">
                    {selectedLeadIds.length} Parties Selected for Automated Call
                  </h4>
                  <p className="text-[10px] text-gray-400">
                    Voice Agent: <span className="text-blue-300 font-semibold">{selectedVoiceAgent.split(' (')[0]}</span> • Script: <span className="text-emerald-300 font-semibold">{currentScriptObj.title.split(' ')[1] || 'Payment'}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowScriptStudioModal(true)}
                  className="hidden sm:flex px-3 py-2 bg-[#202030] hover:bg-[#282840] text-gray-300 hover:text-white rounded-xl text-xs font-bold transition-all border border-gray-700"
                >
                  <Settings2 size={13} className="mr-1" /> Change Pitch
                </button>

                <button
                  onClick={handleLaunchAiCampaign}
                  disabled={isLaunchingCampaign}
                  className="px-4 md:px-6 py-2.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-500 hover:opacity-95 text-white font-black text-xs md:text-sm rounded-xl shadow-lg shadow-indigo-600/30 flex items-center gap-2 transition-all transform active:scale-95 disabled:opacity-50"
                >
                  <PhoneCall size={16} />
                  <span>Launch AI Voice Calling ({selectedLeadIds.length}) 🚀</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 📱 HOME SIM GATEWAY & ROLE BRAIN TAB */}
      {activeTab === 'sim_gateway' && (
        <div className="space-y-4 flex-1 overflow-y-auto">
          {/* Equal AI Minimal Status & Action Bar */}
          <div className="bg-[#111114] border border-white/10 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-emerald-400 shrink-0">
                <Smartphone size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-white tracking-tight">AI Calling &amp; SIM Gateway</h2>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    gatewayDevices.some(d => d.isOnline)
                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                      : 'bg-zinc-800 text-zinc-400 border-white/10'
                  }`}>
                    {gatewayDevices.some(d => d.isOnline) ? '● SIM Online' : '○ SIM Offline'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">Clean voice/chat command center — choose Home SIM or Cloud Server.</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowPhoneContactsModal(true)}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/10 font-semibold rounded-xl text-xs flex items-center gap-1.5 transition-all"
              >
                <Users size={13} /> <span>Phone Contacts</span>
              </button>
              <button
                onClick={() => setShowDiaryModal(true)}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-zinc-200 border border-white/10 font-semibold rounded-xl text-xs flex items-center gap-1.5 transition-all"
              >
                <FileText size={13} /> <span>Diary Notes</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSimSetup(prev => !prev)}
                className={`px-3 py-1.5 border font-semibold rounded-xl text-xs flex items-center gap-1.5 transition-all ${
                  showSimSetup
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-white/5 hover:bg-white/10 text-zinc-300 border-white/10'
                }`}
              >
                <Settings2 size={13} /> <span>{showSimSetup ? 'Hide Setup' : 'SIM Setup'}</span>
              </button>
            </div>
          </div>

          {/* Equal AI Hero Voice & Chat Command Card + Carrier Toggle */}
          <div className="bg-[#111114] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Bot size={16} className="text-emerald-400" /> AI Call Command Center
                </h3>
                <p className="text-xs text-zinc-400">Bolkar ya likhkar call/order dein — SIM ya Cloud Server me se koi ek chunein.</p>
              </div>
              <div className="inline-flex bg-[#09090B] border border-white/10 p-1 rounded-xl self-start">
                {[
                  { id: 'auto', label: 'Auto' },
                  { id: 'sim', label: 'Home SIM' },
                  { id: 'plivo', label: 'Cloud Server' }
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setGatewayCarrier(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                      gatewayCarrier === opt.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={(e) => handleGatewayAiCommand(e)} className="flex items-center gap-2">
              <button
                type="button"
                onClick={startAiCmdVoice}
                className={`p-2.5 rounded-xl border text-xs transition-all ${
                  isAiCmdListening
                    ? 'bg-rose-600 border-rose-500 text-white animate-pulse'
                    : 'bg-[#09090B] border-white/10 text-emerald-400 hover:bg-white/5'
                }`}
                title="Speak AI Call Command"
              >
                {isAiCmdListening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
              <input
                type="text"
                value={aiCmdInput}
                onChange={(e) => setAiCmdInput(e.target.value)}
                placeholder='Bolein ya likhein: "10 plumbers ko call lagao" ya "9876543210 ko call lagao"'
                className="flex-1 bg-[#09090B] border border-white/10 text-white rounded-xl px-4 py-2.5 text-xs outline-none focus:border-emerald-500/60"
              />
              <button
                type="submit"
                disabled={aiCmdLoading || !aiCmdInput.trim()}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl text-xs transition-all disabled:opacity-50"
              >
                {aiCmdLoading ? 'Working...' : 'Run'}
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '10 Plumbers ko Call', cmd: '10 plumbers ko call lagao' },
                { label: 'All Painters ko Call', cmd: 'sabhi painters ko call lagao' },
                { label: 'Mistri / Thekedar', cmd: 'sabhi contractors ko call lagao' }
              ].map(chip => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => handleGatewayAiCommand(null, chip.cmd)}
                  className="px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-zinc-300 transition"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {aiCmdReply && (
              <div className="bg-[#09090B] border border-white/10 rounded-xl p-3.5 text-xs text-zinc-200 whitespace-pre-line leading-relaxed">
                {aiCmdReply}
              </div>
            )}
          </div>

          {/* Collapsible SIM Setup, APK, Pairing & Device Cards */}
          {showSimSetup && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 bg-[#12141c] border border-gray-800 rounded-2xl p-3">
                <button
                  onClick={() => setShowShopProfileModal(true)}
                  className="px-3 py-2 bg-[#1b1b26] hover:bg-[#252535] text-gray-300 hover:text-white border border-gray-700 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all"
                >
                  <Settings2 size={14} /> <span>🏪 Shop Address / Info</span>
                </button>
                <a
                  href="https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 bg-[#201c12] hover:bg-[#2c2616] text-amber-300 hover:text-amber-200 border border-amber-500/40 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all"
                  title="Download Companion APK for your Android phone"
                >
                  <Download size={14} /> <span>📥 Download Latest Phone APK</span>
                </a>
                <button
                  onClick={handleGeneratePairingCode}
                  disabled={loadingGateway}
                  className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold rounded-xl text-xs shadow-md flex items-center gap-1.5 transition-all disabled:opacity-50"
                >
                  <QrCode size={14} /> <span>Pair Home Phone</span>
                </button>
              </div>

          {/* 📱 NATIVE ANDROID CALLING & INCOMING AI AUTO-ANSWER SETUP */}
          <div className="bg-[#12141c] border border-blue-500/40 rounded-3xl p-5 space-y-4 shadow-xl">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 flex items-center justify-center">
                  <Smartphone size={22} />
                </div>
                <div>
                  <h3 className="text-sm md:text-base font-black text-white flex items-center gap-2">
                    Android SIM Auto-Answer &amp; Default Phone App
                    {typeof window !== 'undefined' && window.AndroidBridge ? (
                      <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold">
                        Native APK Live
                      </span>
                    ) : (
                      <span className="bg-blue-500/20 text-blue-300 border border-blue-500/40 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold">
                        Webview / Gateway Mode
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-gray-300 mt-0.5">
                    Android security rule: Customer call phone par bajne ke bajaye AI dwara auto-answer hone ke liye DealClose AI ko <strong>Default Phone App</strong> set hona anivarya hai.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRequestDefaultDialer}
                  className={`px-4 py-2.5 rounded-xl font-bold text-xs shadow-md flex items-center gap-2 transition-all ${
                    nativeDefaultDialer
                      ? 'bg-emerald-600/30 border border-emerald-500 text-emerald-300'
                      : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:opacity-95 text-white animate-pulse'
                  }`}
                >
                  <PhoneCall size={14} />
                  <span>{nativeDefaultDialer ? '✅ Default Phone App: Active' : '📱 Make DealClose Default Phone App'}</span>
                </button>
              </div>
            </div>

            {/* AI SIM Slot Selector & Multi-Workspace Brain Status */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-gray-800">
              {/* Dedicated Slot Selector */}
              <div className="bg-[#0b0c12] border border-gray-800/80 p-3.5 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Radio size={14} className="text-emerald-400" /> Dedicated AI Calling SIM Slot:
                  </span>
                  <span className="text-[10px] font-mono text-emerald-300 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30">
                    {nativeSimSlot === 0 ? 'SIM 1 Only' : nativeSimSlot === 1 ? 'SIM 2 Only' : 'All SIMs / Single SIM'}
                  </span>
                </div>
                <p className="text-[11px] text-gray-400">
                  Single SIM phone me &quot;All SIMs&quot; rakhein. Dual SIM me personal calls SIM 1 aur business calls SIM 2 par rakh sakte hain.
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {[
                    { slot: -1, label: '🟢 All SIMs / Single SIM' },
                    { slot: 0, label: '🔵 SIM 1 Only' },
                    { slot: 1, label: '🟣 SIM 2 Only (AI)' },
                  ].map(item => (
                    <button
                      key={item.slot}
                      type="button"
                      onClick={() => handleSetNativeSimSlot(item.slot)}
                      className={`py-2 px-2 rounded-xl text-center text-xs font-bold transition-all border ${
                        nativeSimSlot === item.slot
                          ? 'bg-emerald-600/30 border-emerald-500 text-emerald-300 shadow-sm'
                          : 'bg-[#151722] border-gray-800 text-gray-400 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Active Workspace Persona Info */}
              <div className="bg-[#0b0c12] border border-gray-800/80 p-3.5 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Bot size={14} className="text-purple-400" /> Incoming AI Persona (Active Workspace):
                  </span>
                  <span className="text-[10px] font-mono text-purple-300 bg-purple-950/80 px-2 py-0.5 rounded-full border border-purple-500/30">
                    {workspaces.find(w => w._id === activeWorkspace)?.name || 'DealClose AI'}
                  </span>
                </div>
                <div className="text-[11px] text-gray-300 bg-[#141522] p-2.5 rounded-xl border border-gray-800 space-y-1">
                  {/property|estate|hub/i.test(workspaces.find(w => w._id === activeWorkspace)?.name || '') ? (
                    <div>
                      <div className="font-bold text-emerald-400">🏡 NewPropertyHub Advisor</div>
                      <div className="text-gray-400">Flats, plots, buy/sell/rent queries, sample flat visits, WhatsApp brochure sharing.</div>
                    </div>
                  ) : /ganesh|hardware|paint/i.test(workspaces.find(w => w._id === activeWorkspace)?.name || '') ? (
                    <div>
                      <div className="font-bold text-amber-400">🛠️ Ganesh Traders (Hardware, Paints &amp; Pumps)</div>
                      <div className="text-gray-400">Asian Paints, plumbing, submersible pumps, mistri discounts &amp; thekedar wholesale rates.</div>
                    </div>
                  ) : (
                    <div>
                      <div className="font-bold text-blue-400">🤖 DealClose AI Platform Specialist</div>
                      <div className="text-gray-400">WhatsApp Cloud API, Instagram DM automation, AI calling &amp; QR lead generation plans.</div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 📊 BUSINESS IMPACT & ROI STATS BAR */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-[#101016] border border-gray-800 p-3.5 rounded-2xl">
              <div className="text-[11px] text-gray-400 font-medium">Calls Placed</div>
              <div className="text-lg md:text-xl font-black text-white mt-1">
                {gatewayAnalytics?.totalCalls || 0}
              </div>
              <div className="text-[10px] text-emerald-400 mt-0.5">
                ● {gatewayAnalytics?.successfulCalls || 0} Connected
              </div>
            </div>

            <div className="bg-[#101016] border border-gray-800 p-3.5 rounded-2xl">
              <div className="text-[11px] text-gray-400 font-medium">SIM Calling Cost</div>
              <div className="text-lg md:text-xl font-black text-emerald-400 mt-1">
                ₹0 <span className="text-xs font-normal text-gray-400">(Free SIM)</span>
              </div>
              <div className="text-[10px] text-gray-400 mt-0.5">Jio/Airtel Unlimited</div>
            </div>

            <div className="bg-[#101016] border border-emerald-900/40 bg-emerald-950/20 p-3.5 rounded-2xl">
              <div className="text-[11px] text-emerald-300 font-medium">Money Saved vs Cloud</div>
              <div className="text-lg md:text-xl font-black text-emerald-300 mt-1">
                ₹{(gatewayAnalytics?.moneySavedVsCloud || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-emerald-400/80 mt-0.5">₹0.80/min Cloud Saved</div>
            </div>

            <div className="bg-[#101016] border border-indigo-900/40 bg-indigo-950/20 p-3.5 rounded-2xl">
              <div className="text-[11px] text-indigo-300 font-medium">New Business Generated</div>
              <div className="text-lg md:text-xl font-black text-indigo-300 mt-1">
                ₹{(gatewayAnalytics?.totalRevenueGenerated || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-indigo-400/80 mt-0.5">From Post-Call Orders</div>
            </div>

            <div className="bg-[#101016] border border-amber-900/40 bg-amber-950/20 p-3.5 rounded-2xl col-span-2 md:col-span-1">
              <div className="text-[11px] text-amber-300 font-medium">Pending Udhar / Dues</div>
              <div className="text-lg md:text-xl font-black text-amber-300 mt-1">
                ₹{(gatewayAnalytics?.totalPendingDue || 0).toLocaleString('en-IN')}
              </div>
              <div className="text-[10px] text-amber-400/80 mt-0.5">Follow-up reminders set</div>
            </div>
          </div>

          {/* Connected Device Health Cards & Permission Toggle */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {gatewayDevices.length === 0 ? (
              <div className="md:col-span-3 bg-[#111118] border border-dashed border-gray-800 p-6 rounded-2xl text-center space-y-2">
                <p className="text-sm font-bold text-white">No Phone Paired Yet</p>
                <p className="text-xs text-gray-400">Click &ldquo;Pair Home Phone&rdquo; above to connect your old Android mobile in 30 seconds.</p>
              </div>
            ) : (
              gatewayDevices.map(d => (
                <div key={d._id} className="bg-[#111118] border border-gray-800 p-4 rounded-2xl space-y-2.5">
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-bold text-white text-sm">{d.deviceName || 'Home Android Phone'}</h4>
                      <p className="text-xs text-gray-400 font-mono mt-0.5">{d.simCarrier} • {d.simPhoneNumber || 'SIM Number'}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        d.isOnline ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-gray-800 text-gray-500'
                      }`}>
                        {d.isOnline ? '🟢 Live' : 'Offline'}
                      </span>
                      <span className={`text-[9px] font-bold ${d.isActive !== false ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {d.isActive !== false ? 'Active' : 'Paused'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-gray-800 text-gray-400 font-mono">
                    <span className="flex items-center gap-1">
                      <Battery size={13} className={d.batteryLevel > 30 ? 'text-emerald-400' : 'text-rose-400'} />
                      {d.batteryLevel}% {d.isCharging ? '⚡' : ''}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-blue-300">
                      <Shield size={12} /> {d.isDefaultDialer ? 'Default Phone App: OK' : 'Mic: Protected'}
                    </span>
                  </div>

                  {/* Device Control Actions */}
                  <div className="flex items-center justify-between pt-1 gap-2 border-t border-gray-800/80">
                    <button
                      type="button"
                      onClick={() => handleToggleDevice(d.deviceId)}
                      className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-bold transition-all border ${
                        d.isActive !== false 
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20' 
                          : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                      }`}
                    >
                      {d.isActive !== false ? '⏸️ Pause Calling' : '▶️ Resume Calling'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDisconnectDevice(d.deviceId)}
                      className="py-1 px-2 rounded-lg text-[10px] font-bold bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 transition-all"
                      title="Revoke Permission & Disconnect"
                    >
                      Disconnect
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
            </div>
          )}

          {/* Quick Remote Dial Tester */}
          <div className="bg-[#111118] border border-gray-800 p-4 rounded-2xl space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <PhoneCall size={15} className="text-emerald-400" /> Remote SIM Calling Tester (Office to Home)
            </h3>
            <p className="text-xs text-gray-400">
              Yahan number daalein aur zaroori ho to bolkar ya likhkar koi bhi target (business ya personal) dein — ghar ke SIM se live AI call jayegi.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Bolkar ya likhkar target dein (e.g. Painter se kal site par aane ka confirm karo)"
                value={testDialGoal}
                onChange={(e) => setTestDialGoal(e.target.value)}
                className="flex-1 bg-[#181822] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={startDialVoiceInput}
                title="Bolkar target daalein"
                className={`p-2 rounded-xl border text-xs transition-all ${
                  isDialVoiceListening
                    ? 'bg-rose-600 border-rose-500 text-white animate-pulse'
                    : 'bg-[#181822] border-gray-700 text-emerald-400 hover:text-white'
                }`}
              >
                {isDialVoiceListening ? <MicOff size={15} /> : <Mic size={15} />}
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                placeholder="Enter 10-digit mobile number (e.g. 9876543210)"
                value={testDialPhone}
                onChange={(e) => setTestDialPhone(e.target.value)}
                className="flex-1 bg-[#181822] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-emerald-500 font-mono"
              />
              <select
                value={testDialRole}
                onChange={(e) => setTestDialRole(e.target.value)}
                className="bg-[#181822] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none"
              >
                {callingRoles.map(r => (
                  <option key={r.role_id} value={r.role_id}>{r.role_name}</option>
                ))}
              </select>
              <button
                onClick={() => handleRemoteTestDial()}
                disabled={dispatchingCall || plivoDialing}
                className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold rounded-xl text-xs transition-all shadow-md disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <Phone size={13} /> {dispatchingCall ? 'Triggering SIM...' : 'SIM Dial 🚀'}
              </button>
              <button
                type="button"
                onClick={() => handlePlivoTestDial('platform')}
                disabled={dispatchingCall || plivoDialing}
                className="px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:opacity-95 text-white font-bold rounded-xl text-xs transition-all shadow-md disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <PhoneCall size={13} /> {plivoDialing ? 'Dialing Plivo...' : 'Plivo + OpenAI Test ☁️'}
              </button>
            </div>

            {callDiagnostics && (
              <div className="mt-2 pt-3 border-t border-gray-800/80 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className={`p-2 rounded-xl border ${callDiagnostics.openaiReady ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300' : 'bg-rose-950/40 border-rose-500/30 text-rose-300'}`}>
                  <p className="font-bold">{callDiagnostics.openaiReady ? '✅ OpenAI Active' : '❌ OpenAI Missing'}</p>
                  <p className="text-[10px] opacity-80 truncate">{callDiagnostics.voiceEngine}</p>
                </div>
                <div className={`p-2 rounded-xl border ${callDiagnostics.plivoReady ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300' : 'bg-amber-950/40 border-amber-500/30 text-amber-300'}`}>
                  <p className="font-bold">{callDiagnostics.plivoReady ? '✅ Plivo Ready' : '⏳ Plivo Env Pending'}</p>
                  <p className="text-[10px] opacity-80 truncate">From: {callDiagnostics.plivoFromHint}</p>
                </div>
                <div className={`p-2 rounded-xl border ${callDiagnostics.simGatewayOnlineCount > 0 ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300' : 'bg-gray-900 border-gray-800 text-gray-400'}`}>
                  <p className="font-bold">📱 SIM Gateway: {callDiagnostics.simGatewayOnlineCount} Online</p>
                  <p className="text-[10px] opacity-80 truncate">{callDiagnostics.simDevices?.[0] || 'No SIM phone online'}</p>
                </div>
                <div className="p-2 rounded-xl border bg-indigo-950/30 border-indigo-500/30 text-indigo-200">
                  <p className="font-bold">📊 VyaparBook Synced</p>
                  <p className="text-[10px] opacity-90">{callDiagnostics.vyaparbookSynced?.udhar || 0} Udhar • {callDiagnostics.vyaparbookSynced?.vendors || 0} Vendors • {callDiagnostics.vyaparbookSynced?.quotations || 0} Quote</p>
                </div>
              </div>
            )}
          </div>

          {/* 👥 ROLE-BASED CONTACTS, 2 NOTES & PURCHASE BILLING CRM */}
          <div className="bg-[#111118] border border-gray-800 rounded-3xl p-4 md:p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm md:text-base font-bold text-white flex items-center gap-2">
                  <Users size={16} className="text-blue-400" /> Contacts &amp; Trade Profiles ({gatewayContacts.length})
                </h3>
                <p className="text-xs text-gray-400">
                  Fixed Nature Note + Tatkal Offer Note + Billing Tracking ke saath har mistri ka live record.
                </p>
              </div>

              {/* Subsegment Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: 'All Contacts' },
                  { id: 'regular', label: '🟢 Regular Repeat' },
                  { id: 'inactive', label: '🟡 Inactive (Chhode hue)' },
                  { id: 'new_cold', label: '🔵 New Cold' },
                  { id: 'payment_due', label: '🔴 Payment Due' }
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setContactSubSegFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all ${
                      contactSubSegFilter === tab.id
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-[#181824] text-gray-400 hover:text-white border border-gray-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search Input */}
            <div className="relative">
              <input
                type="text"
                placeholder="Search by name, phone, or trade role..."
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                className="w-full bg-[#161622] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-blue-500 pl-8"
              />
              <Search size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
            </div>

            {/* Contacts Table / Cards */}
            <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
              {gatewayContacts
                .filter(c => contactSubSegFilter === 'all' || c.subSegment === contactSubSegFilter)
                .filter(c => !contactSearch || 
                  c.name?.toLowerCase().includes(contactSearch.toLowerCase()) ||
                  c.phone?.includes(contactSearch) ||
                  c.role_id?.toLowerCase().includes(contactSearch.toLowerCase())
                )
                .map(c => {
                  const subBadge = {
                    regular: { label: 'Regular Repeat', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
                    inactive: { label: 'Inactive / Dormant', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
                    new_cold: { label: 'New Cold Mistri', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
                    payment_due: { label: 'Payment Due', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' }
                  }[c.subSegment || 'regular'];

                  const latestPurchase = c.purchases && c.purchases.length > 0
                    ? c.purchases[c.purchases.length - 1]
                    : null;

                  return (
                    <div key={c._id} className="bg-[#151520] border border-gray-800/80 hover:border-blue-500/40 p-3.5 rounded-2xl space-y-2 transition-all">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-blue-600/20 text-blue-400 font-bold flex items-center justify-center text-xs">
                            {c.name ? c.name[0]?.toUpperCase() : 'C'}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-white text-xs">{c.name}</span>
                              <span className="text-[11px] text-gray-400 font-mono">{c.phone}</span>
                              <span className="text-[10px] bg-purple-500/20 text-purple-300 px-1.5 py-0.5 rounded border border-purple-500/30 capitalize">
                                {c.role_id}
                              </span>
                              <span className={`text-[9px] px-1.5 py-0.5 rounded border ${subBadge.color}`}>
                                {subBadge.label}
                              </span>
                            </div>
                            {c.pendingBalance > 0 && (
                              <div className="text-[11px] text-rose-400 font-bold mt-0.5">
                                Pending Balance: ₹{c.pendingBalance.toLocaleString('en-IN')}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Direct Action Buttons on That Line */}
                        <div className="flex items-center gap-1.5 self-end sm:self-auto">
                          <button
                            type="button"
                            onClick={() => handleOpenBillModal(c)}
                            className="px-2.5 py-1.5 bg-[#1f1f2e] hover:bg-[#28283d] text-gray-300 hover:text-white rounded-xl text-[11px] font-bold border border-gray-700 flex items-center gap-1 transition-all"
                            title="Record purchase billing"
                          >
                            <ShoppingBag size={12} className="text-emerald-400" /> + Bill
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenNoteModal(c)}
                            className="px-2.5 py-1.5 bg-[#1f1f2e] hover:bg-[#28283d] text-gray-300 hover:text-white rounded-xl text-[11px] font-bold border border-gray-700 flex items-center gap-1 transition-all"
                            title="Edit Nature & Tatkal Notes"
                          >
                            <Edit3 size={12} className="text-indigo-400" /> Notes
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDirectSIMCall(c)}
                            className="px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white rounded-xl text-[11px] font-bold shadow flex items-center gap-1 transition-all"
                            title="Direct 1-tap call from Home SIM"
                          >
                            <Phone size={12} /> Call Now
                          </button>
                        </div>
                      </div>

                      {/* 2 Notes Preview & Billing History */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 border-t border-gray-800/60 text-[11px]">
                        {/* Nature Note */}
                        <div className="bg-black/30 p-2 rounded-xl border border-gray-800/50">
                          <span className="text-indigo-400 font-bold block text-[10px]">🧠 Fixed Nature Profile:</span>
                          <span className="text-gray-300 italic">
                            {c.natureNote ? c.natureNote : <span className="text-gray-500">No nature note yet</span>}
                          </span>
                        </div>

                        {/* Tatkal Note */}
                        <div className="bg-black/30 p-2 rounded-xl border border-gray-800/50">
                          <span className="text-amber-400 font-bold block text-[10px]">⚡ Tatkal Note (AI Hidayat):</span>
                          <span className="text-gray-300 italic">
                            {c.tatkalNote ? c.tatkalNote : <span className="text-gray-500">No instant offer set</span>}
                          </span>
                        </div>

                        {/* Recent Purchase History */}
                        <div className="bg-black/30 p-2 rounded-xl border border-gray-800/50">
                          <span className="text-emerald-400 font-bold block text-[10px]">🛍️ Recent Billing / Kharidari:</span>
                          <span className="text-gray-300">
                            {latestPurchase ? (
                              `${new Date(latestPurchase.date).toLocaleDateString('hi-IN', { day: 'numeric', month: 'short' })}: ₹${latestPurchase.amount} (${latestPurchase.items})`
                            ) : (
                              <span className="text-gray-500">No bills recorded</span>
                            )}
                            {c.totalPurchases > 0 && (
                              <span className="block text-[10px] text-gray-400 font-mono mt-0.5">
                                Total Purchases: ₹{c.totalPurchases.toLocaleString('en-IN')}
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}

              {gatewayContacts.length === 0 && (
                <div className="text-center py-8 text-gray-500 text-xs">
                  No contacts found. Click &ldquo;📝 Paste / Scan Diary Notes&rdquo; above to import your mistri and customer list!
                </div>
              )}
            </div>
          </div>

          {/* Role Brain Selector (Clean Dropdown instead of Cluttered Grid) */}
          <div className="bg-[#12121a] border border-gray-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Wrench size={15} className="text-indigo-400" /> Role-Based Calling Brain ({callingRoles.length} Roles)
                </h3>
                <p className="text-xs text-gray-400">Dropdown se kisi bhi role ko chunein aur uska goal/offer dekhein ya edit karein.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedGatewayRoleId || callingRoles[0]?.role_id || ''}
                  onChange={(e) => setSelectedGatewayRoleId(e.target.value)}
                  className="bg-[#181822] border border-gray-700 text-white rounded-xl px-3 py-1.5 text-xs font-bold outline-none focus:border-indigo-500"
                >
                  {callingRoles.map(r => (
                    <option key={r.role_id} value={r.role_id}>{r.role_name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleOpenNewRoleModal}
                  className="px-3 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:opacity-95 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-md transition-all"
                >
                  <Plus size={14} /> <span>+ Naya Role</span>
                </button>
              </div>
            </div>

            {(() => {
              const activeRole = callingRoles.find(r => r.role_id === (selectedGatewayRoleId || callingRoles[0]?.role_id));
              if (!activeRole) return null;
              return (
                <div className="bg-black/40 border border-gray-800/80 p-3.5 rounded-xl space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <h4 className="font-bold text-white text-sm">{activeRole.role_name}</h4>
                      <p className="text-[11px] text-gray-400">Firm: {activeRole.firm_name} • Cycle: Har {activeRole.default_frequency_days} Din • Window: {activeRole.call_window?.start || '10:00'}–{activeRole.call_window?.end || '19:00'}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenEditRoleModal(activeRole)}
                        className="px-2.5 py-1 text-gray-300 hover:text-white rounded-lg bg-gray-800/80 hover:bg-gray-700 text-xs font-bold flex items-center gap-1"
                      >
                        <Edit3 size={12} /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRole(activeRole.role_id, activeRole.role_name)}
                        className="p-1.5 text-rose-400 hover:text-rose-300 rounded-lg bg-rose-500/10 hover:bg-rose-500/20"
                        title="Delete Role"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                  <div className="text-xs space-y-1">
                    <p className="text-gray-300"><strong className="text-emerald-400">🎯 Goal:</strong> {activeRole.goal}</p>
                    {activeRole.offer && <p className="text-gray-300"><strong className="text-amber-400">🎁 Offer:</strong> {activeRole.offer}</p>}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* 🎭 CREATE / EDIT CALLING ROLE MODAL */}
      {showRoleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
          <div className="bg-[#111118] border border-gray-800 rounded-3xl p-6 w-full max-w-md shadow-2xl relative space-y-4">
            <button
              onClick={() => setShowRoleModal(false)}
              className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-500/20 text-blue-400 rounded-xl flex items-center justify-center">
                <Users size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  {roleFormData.role_id?.startsWith('role_') ? 'Naya Calling Role Banayein' : 'Role Update Karein'}
                </h3>
                <p className="text-xs text-gray-400">AI is role ke mutabik customized offer aur rate card bolegi</p>
              </div>
            </div>

            <form onSubmit={handleSaveRole} className="space-y-3 text-xs">
              <div>
                <label className="block text-gray-300 font-bold mb-1">
                  Role Name (e.g. Plumber, Thekedar, Buyer, Painter, Electrician):
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Painter / Mistri (पेंटर)"
                  value={roleFormData.role_name}
                  onChange={(e) => setRoleFormData({ ...roleFormData, role_name: e.target.value })}
                  className="w-full bg-[#181824] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-gray-300 font-bold">
                    🎯 Goal / AI ka Maksaad (Call me kya poochna hai):
                  </label>
                  <button
                    type="button"
                    onClick={startRoleVoiceInput}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold flex items-center gap-1 border ${
                      isRoleVoiceListening
                        ? 'bg-rose-600 border-rose-500 text-white animate-pulse'
                        : 'bg-[#181824] border-gray-700 text-emerald-400 hover:text-white'
                    }`}
                  >
                    {isRoleVoiceListening ? <MicOff size={11} /> : <Mic size={11} />} Bolkar Likhein
                  </button>
                </div>
                <textarea
                  rows={2}
                  required
                  placeholder="e.g. Nayi site par putty aur emulsion ki zaroorat poocho aur token booking lo"
                  value={roleFormData.goal}
                  onChange={(e) => setRoleFormData({ ...roleFormData, goal: e.target.value })}
                  className="w-full bg-[#181824] border border-gray-700 text-white rounded-xl p-2.5 text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-bold mb-1">
                  🎁 Offer / Discount / Pitch (AI kya offer dega):
                </label>
                <input
                  type="text"
                  placeholder="e.g. 5 bucket par 1 free token + same-day free delivery"
                  value={roleFormData.offer}
                  onChange={(e) => setRoleFormData({ ...roleFormData, offer: e.target.value })}
                  className="w-full bg-[#181824] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-bold mb-1">
                  ⏰ Follow-up Cycle (Kitne din baad dobaara call karein):
                </label>
                <select
                  value={roleFormData.default_frequency_days}
                  onChange={(e) => setRoleFormData({ ...roleFormData, default_frequency_days: Number(e.target.value) })}
                  className="w-full bg-[#181824] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-blue-500"
                >
                  <option value={2}>Har 2 Din (Urgent Leads)</option>
                  <option value={3}>Har 3 Din (Active Projects)</option>
                  <option value={7}>Har 7 Din (Weekly Repeat Mistris)</option>
                  <option value={15}>Har 15 Din (Fortnightly Regulars)</option>
                  <option value={30}>Har 30 Din (Monthly Check-in)</option>
                </select>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowRoleModal(false)}
                  className="flex-1 py-2.5 rounded-xl bg-gray-800 text-gray-300 hover:text-white font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingRole}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold shadow-md disabled:opacity-50"
                >
                  {isSavingRole ? 'Saving...' : 'Save Role 💾'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 📝 AI DIARY / NOTES PARSER & VERIFICATION MODAL */}
      {showDiaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
          <div className="bg-[#111118] border border-gray-800 rounded-3xl p-5 md:p-7 w-full max-w-3xl shadow-2xl relative my-8 space-y-4">
            <button
              onClick={() => { setShowDiaryModal(false); setParsedDiaryContacts([]); }}
              className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-blue-500/20 text-blue-400 rounded-2xl flex items-center justify-center">
                <FileText size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Smart AI Notes &amp; Diary Page Extractor</h3>
                <p className="text-xs text-gray-400">Copy-paste diary notes, WhatsApp lists, or rough mistri numbers. AI will auto-classify them!</p>
              </div>
            </div>

            {/* Input Textarea */}
            <div>
              <label className="block text-gray-300 text-xs font-bold mb-1.5">
                Paste rough text, WhatsApp chat, or diary copy here:
              </label>
              <textarea
                rows={4}
                value={diaryRawText}
                onChange={(e) => setDiaryRawText(e.target.value)}
                placeholder={`e.g.\nRamesh plumber 9826112345 1 inch pipe bilaspur site\nSuresh thekedar 9827098765 25000 baaki\nSonu painter 8819012345 naya hai dukan nahi janta\nMohan mistri 7000123456 pehle leta tha ab nahi aa raha`}
                className="w-full bg-[#161622] border border-gray-700 text-white rounded-xl p-3 text-xs outline-none focus:border-blue-500 leading-relaxed font-mono"
              />
              <button
                type="button"
                onClick={handleParseDiaryNotes}
                disabled={isParsingDiary}
                className="mt-2 px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:opacity-95 text-white font-bold rounded-xl text-xs shadow-md flex items-center gap-1.5 disabled:opacity-50"
              >
                <Sparkles size={13} /> {isParsingDiary ? 'AI Extracting & Classifying...' : '🤖 AI Auto-Extract & Classify Contacts'}
              </button>
            </div>

            {/* Verification & Edit Table */}
            {parsedDiaryContacts.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-gray-800">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <CheckCircle size={14} className="text-emerald-400" />
                    Verify Detected Contacts ({parsedDiaryContacts.length}):
                  </span>
                  <span className="text-[11px] text-gray-400">Review/Edit fields before saving to CRM</span>
                </div>

                <div className="max-h-60 overflow-y-auto border border-gray-800 rounded-xl overflow-hidden bg-black/40">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-[#181826] text-gray-400 uppercase font-mono text-[10px] sticky top-0">
                      <tr>
                        <th className="p-2">Name</th>
                        <th className="p-2">Phone</th>
                        <th className="p-2">Trade Role</th>
                        <th className="p-2">Relationship Stage</th>
                        <th className="p-2">Balance/Site</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800 text-gray-300">
                      {parsedDiaryContacts.map((c, idx) => (
                        <tr key={idx} className="hover:bg-white/5">
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={c.name}
                              onChange={(e) => {
                                const updated = [...parsedDiaryContacts];
                                updated[idx].name = e.target.value;
                                setParsedDiaryContacts(updated);
                              }}
                              className="bg-[#1a1a24] border border-gray-700 text-white rounded px-2 py-1 text-xs w-28"
                            />
                          </td>
                          <td className="p-1.5 font-mono text-blue-300">
                            <input
                              type="text"
                              value={c.phone}
                              onChange={(e) => {
                                const updated = [...parsedDiaryContacts];
                                updated[idx].phone = e.target.value;
                                setParsedDiaryContacts(updated);
                              }}
                              className="bg-[#1a1a24] border border-gray-700 text-white rounded px-2 py-1 text-xs font-mono w-28"
                            />
                          </td>
                          <td className="p-1.5">
                            <select
                              value={c.role_id}
                              onChange={(e) => {
                                const updated = [...parsedDiaryContacts];
                                updated[idx].role_id = e.target.value;
                                setParsedDiaryContacts(updated);
                              }}
                              className="bg-[#1a1a24] border border-gray-700 text-white rounded px-2 py-1 text-xs"
                            >
                              <option value="plumber">Plumber (प्लंबर)</option>
                              <option value="thekedar">Thekedar (ठेकेदार)</option>
                              <option value="painter">Painter (पेंटर)</option>
                              <option value="electrician">Electrician</option>
                              <option value="wholesale">Wholesale</option>
                            </select>
                          </td>
                          <td className="p-1.5">
                            <select
                              value={c.subSegment}
                              onChange={(e) => {
                                const updated = [...parsedDiaryContacts];
                                updated[idx].subSegment = e.target.value;
                                setParsedDiaryContacts(updated);
                              }}
                              className="bg-[#1a1a24] border border-gray-700 text-white rounded px-2 py-1 text-xs"
                            >
                              <option value="regular">🟢 Regular (Site Check)</option>
                              <option value="inactive">🟠 Inactive (Comeback Offer)</option>
                              <option value="new_cold">🔵 Naya (Shop Address/Intro)</option>
                              <option value="payment_due">🔴 Payment Dues (Hisaab)</option>
                            </select>
                          </td>
                          <td className="p-1.5 text-gray-400">
                            {c.pendingBalance > 0 ? (
                              <span className="text-amber-300 font-bold">₹{c.pendingBalance}</span>
                            ) : (
                              <span>{c.siteLocation || c.notes?.slice(0, 20) || '-'}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <button
                  type="button"
                  onClick={handleSaveVerifiedContacts}
                  disabled={isSavingParsed}
                  className="w-full py-3 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:opacity-95 text-white font-black text-sm rounded-xl shadow-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  <CheckCircle size={16} />
                  <span>{isSavingParsed ? 'Saving to Calling Queues...' : `✅ Confirm & Save ${parsedDiaryContacts.length} Contacts to CRM`}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 🏪 SHOP PROFILE MODAL (Address, Landmark, Google Maps Link for AI) */}
      {showShopProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
          <div className="bg-[#111118] border border-gray-800 rounded-3xl p-5 md:p-7 w-full max-w-lg shadow-2xl relative space-y-4">
            <button
              onClick={() => setShowShopProfileModal(false)}
              className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-emerald-500/20 text-emerald-400 rounded-2xl flex items-center justify-center">
                <Settings2 size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Shop Profile Knowledge Base</h3>
                <p className="text-xs text-gray-400">Jab AI naye plumbers/painters se baat karega toh ye address aur location link dega.</p>
              </div>
            </div>

            <form onSubmit={handleSaveShopProfile} className="space-y-3 text-xs">
              <div>
                <label className="block text-gray-300 font-semibold mb-1">Dukan Ka Naam (Shop Name):</label>
                <input
                  type="text"
                  placeholder="e.g. Gupta Sanitary &amp; Hardware Store"
                  value={shopProfileForm.businessName}
                  onChange={(e) => setShopProfileForm({ ...shopProfileForm, businessName: e.target.value })}
                  className="w-full bg-[#181822] border border-gray-700 text-white rounded-xl p-2.5 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">Dukan Ka Pura Address:</label>
                <input
                  type="text"
                  placeholder="e.g. Shop #12, Near Overbridge, Main Road, Bilaspur"
                  value={shopProfileForm.address}
                  onChange={(e) => setShopProfileForm({ ...shopProfileForm, address: e.target.value })}
                  className="w-full bg-[#181822] border border-gray-700 text-white rounded-xl p-2.5 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">Pehchan / Landmark (Nikat):</label>
                <input
                  type="text"
                  placeholder="e.g. Bank of Baroda ke samne"
                  value={shopProfileForm.landmark}
                  onChange={(e) => setShopProfileForm({ ...shopProfileForm, landmark: e.target.value })}
                  className="w-full bg-[#181822] border border-gray-700 text-white rounded-xl p-2.5 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">Google Maps Location Link:</label>
                <input
                  type="text"
                  placeholder="https://maps.app.goo.gl/..."
                  value={shopProfileForm.googleMapsUrl}
                  onChange={(e) => setShopProfileForm({ ...shopProfileForm, googleMapsUrl: e.target.value })}
                  className="w-full bg-[#181822] border border-gray-700 text-white rounded-xl p-2.5 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-gray-300 font-semibold mb-1">UPI ID (QR Payment ke liye):</label>
                <input
                  type="text"
                  placeholder="e.g. merchant@upi"
                  value={shopProfileForm.upiId}
                  onChange={(e) => setShopProfileForm({ ...shopProfileForm, upiId: e.target.value })}
                  className="w-full bg-[#181822] border border-gray-700 text-white rounded-xl p-2.5 outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold rounded-xl text-xs shadow-md mt-2"
              >
                Save Shop Profile
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PAIRING MODAL */}
      {showPairingModal && pairingModalData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
          <div className="bg-[#111118] border border-gray-800 rounded-3xl p-6 md:p-8 w-full max-w-md shadow-2xl relative text-center space-y-4">
            <button
              onClick={() => setShowPairingModal(false)}
              className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
            >
              <X size={20} />
            </button>

            <div className="w-14 h-14 bg-emerald-500/20 text-emerald-400 rounded-2xl flex items-center justify-center mx-auto">
              <QrCode size={28} />
            </div>

            <div>
              <h3 className="text-lg font-bold text-white">Pair Home Mobile SIM Gateway</h3>
              <p className="text-xs text-gray-400 mt-1">Open DealClose Companion APK on your phone and enter this code:</p>
            </div>

            <div className="bg-black/60 border border-emerald-500/40 p-4 rounded-2xl">
              <p className="text-3xl font-black text-emerald-400 font-mono tracking-widest">
                {pairingModalData.pairingCode}
              </p>
              <p className="text-[10px] text-gray-400 mt-1">Valid for 15 minutes</p>
            </div>

            <div className="text-left bg-[#161622] p-3 rounded-xl border border-gray-800 text-[11px] text-gray-300 space-y-1">
              <p className="font-bold text-white">Phone Setup Instructions:</p>
              <p>1. Purane phone me <strong>DealClose SIM Gateway APK</strong> install karein.</p>
              <p>2. <strong>&ldquo;Set as Default Phone App&rdquo;</strong> button daba kar Allow karein.</p>
              <p>3. Upar ka 6-digit code daal kar <strong>Activate</strong> dabayein.</p>
            </div>

            <div className="space-y-2">
              <a
                href="https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk"
                target="_blank"
                rel="noreferrer"
                className="w-full py-2 bg-amber-500/10 border border-amber-500/30 text-amber-300 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 hover:bg-amber-500/20"
              >
                <Download size={13} /> Download Latest APK (Purane Phone Me Kholein)
              </a>

              <button
                onClick={() => { setShowPairingModal(false); fetchGatewayData(); }}
                className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold rounded-xl text-xs"
              >
                Done &amp; Check Connection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Call History Tab */}
      {activeTab === 'call_logs' && (
        <div className="space-y-4 flex-1 overflow-y-auto">
          <div className="flex justify-between items-center bg-[#101014] border border-gray-800 p-3 rounded-2xl">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <History size={16} className="text-indigo-400" /> Today&apos;s Role Report, Baatcheet &amp; Call Logs
              </h3>
              <p className="text-xs text-gray-400">Aaj kis role ko kitne calls gaye, kya response mila, aur poori AI baatcheet.</p>
            </div>
            <button
              onClick={fetchCallHistory}
              className="px-3 py-1.5 bg-[#18181f] hover:bg-gray-800 text-gray-300 rounded-xl text-xs font-semibold transition-all border border-gray-700 flex items-center gap-1"
            >
              <RefreshCw size={12} /> Refresh
            </button>
          </div>

          {dailyReport && (
            <div className="bg-[#101014] border border-indigo-500/30 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs sm:text-sm font-bold text-indigo-300">
                  📊 Today&apos;s Role-Wise AI Call Report ({dailyReport.date}) — Total Calls Today: {dailyReport.totalTodayCalls || 0}
                </h4>
              </div>
              {Array.isArray(dailyReport.roleBreakdown) && dailyReport.roleBreakdown.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {dailyReport.roleBreakdown.map((r) => (
                    <div key={r.roleId} className="bg-[#16161d] border border-gray-800 rounded-xl p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase text-white">{r.roleId}</span>
                        <span className="text-xs font-bold text-indigo-300">{r.totalCalls} Calls</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Interested: {r.interested}</span>
                        <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300">Ordered: {r.ordered}</span>
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">Callback: {r.callback}</span>
                        <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">Not Int: {r.notInterested}</span>
                        <span className="px-2 py-0.5 rounded bg-gray-700 text-gray-300">No Ans: {r.noAnswer}</span>
                        {r.paymentPromised > 0 && <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">Udhar Date: {r.paymentPromised}</span>}
                        {r.wantsToJoin > 0 && <span className="px-2 py-0.5 rounded bg-teal-500/20 text-teal-300">Join: {r.wantsToJoin}</span>}
                        {r.notJoining > 0 && <span className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-300">No Join: {r.notJoining}</span>}
                        {r.issuesCount > 0 && <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-300">Issues: {r.issuesCount}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">Aaj abhi tak koi role-wise AI call log nahi hua hai.</p>
              )}

              {Array.isArray(dailyReport.recentTranscripts) && dailyReport.recentTranscripts.length > 0 && (
                <div className="pt-2 border-t border-gray-800 space-y-2">
                  <h5 className="text-xs font-bold text-emerald-300">💬 Recent AI Baatcheet / Transcripts:</h5>
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {dailyReport.recentTranscripts.map((t) => (
                      <div key={t.id} className="bg-[#0b0b0f] border border-gray-800 rounded-xl p-3 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-white">{t.contactName}</span>
                            <span className="text-[11px] text-gray-400">{t.contactPhone}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-bold uppercase">{t.roleId}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {t.smartTag && t.smartTag !== t.outcome && (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold uppercase">{String(t.smartTag).replace(/_/g, ' ')}</span>
                            )}
                            {t.paymentPromiseDate && (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold">Pay Date: {new Date(t.paymentPromiseDate).toLocaleDateString('en-IN')}</span>
                            )}
                            <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold uppercase">{t.outcome}</span>
                          </div>
                        </div>
                        <p className="text-xs text-gray-300 whitespace-pre-line leading-relaxed">
                          {t.transcript || 'Call summary / transcript abhi update ho raha hai.'}
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <button
                            type="button"
                            onClick={() => setSelectedTranscriptDrawer(t)}
                            className="text-[11px] font-semibold text-emerald-400 hover:underline"
                          >
                            View Full Baatcheet →
                          </button>
                          {t.recordingUrl && (
                            <span className="text-[10px] text-zinc-400">🎧 Audio Available</span>
                          )}
                        </div>
                        {t.recordingUrl && (
                          <audio controls src={t.recordingUrl} className="w-full h-8 mt-1" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {loadingHistory ? (
            <div className="flex justify-center items-center py-16 text-gray-500">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-indigo-500 mr-3"></div>
              Loading History...
            </div>
          ) : callHistory.length === 0 ? (
            <div className="text-center py-16 bg-[#101014] border border-gray-800 rounded-3xl p-6 space-y-2">
              <PhoneOff size={32} className="mx-auto text-gray-600 mb-2" />
              <h4 className="text-sm font-bold text-white">No calls logged yet</h4>
              <p className="text-xs text-gray-500">Launch an AI Voice Campaign or log a manual call to see recordings here.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {callHistory.map((call, idx) => (
                <div
                  key={call._id || idx}
                  className="bg-[#101014] border border-gray-800/80 p-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold text-sm shrink-0 mt-0.5">
                      {call.provider === 'ai_voice_agent' ? <Bot size={18} /> : <Phone size={16} />}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-white text-xs md:text-sm">{call.to || 'Customer'}</h4>
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-md font-mono">
                          {call.status ? call.status.toUpperCase() : 'COMPLETED'}
                        </span>
                        <span className="text-[10px] bg-gray-800 text-gray-400 px-2 py-0.5 rounded-md">
                          ⏱️ {call.duration ? `${call.duration}s` : '45s'}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 mt-1">
                        Provider: <span className="text-indigo-300 font-semibold">{call.provider ? call.provider.replace(/_/g, ' ') : 'AI Voice Agent'}</span> • {new Date(call.createdAt || Date.now()).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    <button
                      onClick={() => toast.success('Playing simulated call audio recording... 🎧')}
                      className="px-3 py-1.5 bg-[#181822] hover:bg-indigo-900/40 text-indigo-300 border border-indigo-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1"
                    >
                      <PlayCircle size={13} /> Listen Recording
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Clean Equal-AI Slide-Over Baatcheet / Transcript Drawer */}
      {selectedTranscriptDrawer && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md bg-[#111114] border-l border-white/10 h-full flex flex-col p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">{selectedTranscriptDrawer.contactName}</h3>
                <p className="text-xs text-zinc-400">{selectedTranscriptDrawer.contactPhone} • {selectedTranscriptDrawer.roleId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTranscriptDrawer(null)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold uppercase">
                {selectedTranscriptDrawer.outcome}
              </span>
              <span className="text-zinc-400">Duration: {selectedTranscriptDrawer.durationSeconds || 0}s</span>
            </div>
            <div className="flex-1 overflow-y-auto bg-[#09090B] border border-white/10 rounded-xl p-4 text-xs text-zinc-200 whitespace-pre-line leading-relaxed">
              {selectedTranscriptDrawer.transcript || 'Is call ki baatcheet / transcript text abhi generate ho raha hai.'}
            </div>
            {selectedTranscriptDrawer.recordingUrl && (
              <audio controls src={selectedTranscriptDrawer.recordingUrl} className="w-full h-9" />
            )}
          </div>
        </div>
      )}

      {/* 📥 ACCOUNTING EXCEL IMPORT MODAL (Tally, Busy, Vyapar, Marg) */}
      {showAccountingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-[#111118] border border-gray-800 rounded-3xl p-5 md:p-7 w-full max-w-2xl shadow-2xl relative my-8 space-y-4">
            <button
              onClick={() => { setShowAccountingModal(false); setParsedBills([]); }}
              className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-emerald-500/20 text-emerald-400 rounded-2xl flex items-center justify-center">
                <Link2 size={24} />
              </div>
              <div>
                <h2 className="text-lg md:text-xl font-bold text-white">Accounting &amp; Contact Sync Hub</h2>
                <p className="text-xs text-gray-400">Sync all your Plumbers, Electricians, Udhar Dues &amp; Customers from a single link or file.</p>
              </div>
            </div>

            {/* Sync Mode Switcher */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-[#0b0b12] border border-gray-800 rounded-2xl">
              <button
                type="button"
                onClick={() => setActiveSyncTab('vyaparbook')}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeSyncTab === 'vyaparbook'
                    ? 'bg-gradient-to-r from-rose-600 via-red-600 to-amber-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <span>🤖 VyaparBook ERP</span>
                <span className="bg-black/40 text-amber-300 text-[10px] px-1.5 py-0.2 rounded font-mono font-bold">API</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSyncTab('single_link')}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeSyncTab === 'single_link'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <Link2 size={13} /> <span>🔗 Single-Link Sync</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSyncTab('excel_file')}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeSyncTab === 'excel_file'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <FileSpreadsheet size={13} /> <span>📁 Excel / CSV</span>
              </button>
            </div>

            {/* TAB 0: VYAPARBOOK ERP (RED ACCOUNTING) DIRECT INTEGRATION */}
            {activeSyncTab === 'vyaparbook' && (
              <div className="space-y-4">
                <div className="bg-[#181014] border border-rose-500/40 rounded-2xl p-3.5 text-xs text-rose-200">
                  <div className="flex items-center justify-between mb-1">
                    <p className="font-bold text-white flex items-center gap-1.5">
                      <Sparkles size={14} className="text-amber-400" />
                      VyaparBook ERP (Red Accounting) Live Calling Engine:
                    </p>
                    <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] px-2 py-0.5 rounded-full font-bold">
                      Connected Live ✅
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-300 leading-relaxed">
                    VyaparBook se live contacts fetch honge, dial karne se 1 second pehle <strong>Pre-Call Eligibility Check</strong> hoga (taaki payment de chuke customer ko call na jaye), aur call khatam hote hi outcome <strong>VyaparBook me auto-save</strong> hoga!
                  </p>
                </div>

                {/* Campaign Selection */}
                <div>
                  <label className="block text-gray-300 text-xs font-bold mb-2">Select Campaign Type:</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[
                      { id: 'full_erp', label: '⚡ Full ERP (All 3)', hint: 'उधारी + वेंडर + कोटेशन एक साथ' },
                      { id: 'debtors', label: '💳 Debtor Recovery', hint: 'उधारी वसूली (Due Balance)' },
                      { id: 'quotations', label: '📋 Quotations Follow-up', hint: 'कोटेशन लीड्स फॉलो-अप' },
                      { id: 'suppliers', label: '🏭 Vendors / Suppliers', hint: 'सप्लायर पार्टी' },
                      { id: 'offers', label: '🎁 Repeat Sales & Offers', hint: 'पुराने ग्राहक ऑफर्स' },
                      { id: 'tradesmen', label: '🔧 Tradesmen / Mistri', hint: 'कारीगर व प्लंबर' },
                    ].map(camp => (
                      <button
                        key={camp.id}
                        type="button"
                        onClick={() => setVyaparbookCampaign(camp.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          vyaparbookCampaign === camp.id
                            ? 'bg-rose-950/50 border-rose-500 text-white shadow-sm ring-1 ring-rose-500/50'
                            : 'bg-[#14141e] border-gray-800 text-gray-400 hover:text-white'
                        }`}
                      >
                        <p className="text-xs font-bold text-white">{camp.label}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{camp.hint}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Parameters: Company ID & Min Balance */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#0e0e14] border border-gray-800 p-3 rounded-2xl">
                  <div>
                    <label className="block text-[11px] text-gray-400 font-bold mb-1">Company ID (Multi-tenant):</label>
                    <input
                      type="text"
                      value={vyaparbookCompanyId}
                      onChange={(e) => setVyaparbookCompanyId(e.target.value)}
                      placeholder="6a8314470d93e58ad0920950"
                      className="w-full bg-[#161622] border border-gray-700 focus:border-rose-500 rounded-xl px-3 py-1.5 text-xs text-white font-mono outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 font-bold mb-1">Min Overdue Balance (₹):</label>
                    <input
                      type="number"
                      value={vyaparbookMinBalance}
                      onChange={(e) => setVyaparbookMinBalance(Number(e.target.value))}
                      placeholder="1"
                      className="w-full bg-[#161622] border border-gray-700 focus:border-rose-500 rounded-xl px-3 py-1.5 text-xs text-white font-mono outline-none"
                    />
                  </div>
                </div>

                {/* Sync Action Button */}
                <button
                  type="button"
                  onClick={handleSyncVyaparbook}
                  disabled={isSyncingVyaparbook}
                  className="w-full py-3 bg-gradient-to-r from-rose-600 via-red-600 to-amber-600 hover:opacity-95 text-white font-black text-xs md:text-sm rounded-xl shadow-lg shadow-rose-950/50 flex items-center justify-center gap-2 transition-all transform active:scale-95 disabled:opacity-50"
                >
                  <RefreshCw size={15} className={isSyncingVyaparbook ? 'animate-spin' : ''} />
                  <span>{isSyncingVyaparbook ? 'Connecting to VyaparBook ERP...' : `🚀 Fetch & Sync ${vyaparbookCampaign.toUpperCase()} to Calling Queue`}</span>
                </button>

                {/* Live Stats Display if synced */}
                {vyaparbookSyncStats && (
                  <div className="bg-[#141216] border border-rose-500/40 rounded-2xl p-3.5 space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-white flex items-center gap-1.5">
                        <CheckCircle size={14} className="text-emerald-400" /> VyaparBook ERP Contacts Loaded:
                      </span>
                      <span className="text-amber-400 font-mono font-bold">{vyaparbookSyncStats.total} Records</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                      <div className="bg-[#1e151a] p-2 rounded-xl border border-amber-500/30 text-center">
                        <p className="text-[10px] text-amber-300 font-semibold">💳 Udhar / Debtors</p>
                        <p className="text-base font-black text-white">{vyaparbookSyncStats.udhar || 0}</p>
                      </div>
                      <div className="bg-[#1e151a] p-2 rounded-xl border border-rose-500/30 text-center">
                        <p className="text-[10px] text-rose-300 font-semibold">🏭 Vendors</p>
                        <p className="text-base font-black text-white">{vyaparbookSyncStats.suppliers || 0}</p>
                      </div>
                      <div className="bg-[#1e151a] p-2 rounded-xl border border-indigo-500/30 text-center">
                        <p className="text-[10px] text-indigo-300 font-semibold">📋 Quotations</p>
                        <p className="text-base font-black text-white">{vyaparbookSyncStats.quotations || 0}</p>
                      </div>
                      <div className="bg-[#1e151a] p-2 rounded-xl border border-emerald-500/30 text-center">
                        <p className="text-[10px] text-emerald-300 font-semibold">👥 Other / Mistri</p>
                        <p className="text-base font-black text-white">{(vyaparbookSyncStats.customers || 0) + (vyaparbookSyncStats.plumbers || 0) + (vyaparbookSyncStats.electricians || 0)}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Automated Gatekeeper & Call Log Explainer */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px] text-gray-400 pt-1">
                  <div className="p-2 bg-[#101016] border border-gray-800 rounded-xl flex items-start gap-1.5">
                    <Shield size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>1s Pre-Call Gate:</strong> Paid/promise date check 1s before dialing.</span>
                  </div>
                  <div className="p-2 bg-[#101016] border border-gray-800 rounded-xl flex items-start gap-1.5">
                    <Sparkles size={13} className="text-amber-400 shrink-0 mt-0.5" />
                    <span><strong>Hindi Context:</strong> Pre-composed snippet injected into AI voice prompt.</span>
                  </div>
                  <div className="p-2 bg-[#101016] border border-gray-800 rounded-xl flex items-start gap-1.5">
                    <Zap size={13} className="text-indigo-400 shrink-0 mt-0.5" />
                    <span><strong>Auto Call Log:</strong> Call khatam hote hi outcome VyaparBook me save.</span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 1: SINGLE LINK LIVE SYNC */}
            {activeSyncTab === 'single_link' && (
              <div className="space-y-4">
                <div className="bg-[#141824] border border-emerald-500/30 rounded-2xl p-3.5 text-xs text-emerald-200">
                  <p className="font-bold text-white flex items-center gap-1.5">
                    <Sparkles size={14} className="text-emerald-400" />
                    Ek Single Link Se Sabhi Category Auto-Categorize Honge:
                  </p>
                  <p className="text-[11px] text-gray-300 mt-1 leading-relaxed">
                    Aapke accounting sheet ya software ke ek hi link me sabhi contacts honge. DealClose AI automatically unhe detect karega:
                    <strong className="text-cyan-300"> 🔧 Plumber</strong>,
                    <strong className="text-yellow-300"> ⚡ Electrician</strong>,
                    <strong className="text-amber-300"> 💳 Udhar (Due &gt; ₹0)</strong>, aur
                    <strong className="text-emerald-300"> 👥 Normal Customers</strong>.
                    Udhar wale contacts automatic <strong>&ldquo;Today&apos;s Active Queue&rdquo;</strong> me add ho jayenge taaki AI payment reminder call lagaye!
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="block text-gray-300 text-xs font-bold">
                    Paste Your Accounting / Google Sheet Single Link:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={accountingSyncUrl}
                      onChange={(e) => setAccountingSyncUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/.../export?format=csv ya accounting API URL"
                      className="flex-1 bg-[#0e0e14] border border-gray-700 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-gray-500 outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleSyncFromSingleLink}
                      disabled={isSyncingUrl}
                      className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:opacity-95 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={isSyncingUrl ? 'animate-spin' : ''} />
                      <span>{isSyncingUrl ? 'Fetching & Categorizing...' : 'Sync Now ⚡'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-400">
                    💡 Tip: Google Sheets me <strong>File &rarr; Share &rarr; Publish to web &rarr; CSV</strong> chunein aur link yahan paste karein.
                  </p>
                </div>

                {/* Live Stats Display if synced */}
                {urlSyncStats && (
                  <div className="bg-[#121218] border border-emerald-500/40 rounded-2xl p-3.5 space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-white flex items-center gap-1.5">
                        <CheckCircle size={14} className="text-emerald-400" /> Contacts Synced &amp; Categorized:
                      </span>
                      <span className="text-emerald-400 font-mono font-bold">{urlSyncStats.total} Records</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                      <div className="bg-[#1a1a24] p-2 rounded-xl border border-cyan-500/30 text-center">
                        <p className="text-[10px] text-cyan-300 font-semibold">🔧 Plumbers</p>
                        <p className="text-base font-black text-white">{urlSyncStats.plumbers || 0}</p>
                      </div>
                      <div className="bg-[#1a1a24] p-2 rounded-xl border border-yellow-500/30 text-center">
                        <p className="text-[10px] text-yellow-300 font-semibold">⚡ Electricians</p>
                        <p className="text-base font-black text-white">{urlSyncStats.electricians || 0}</p>
                      </div>
                      <div className="bg-[#1a1a24] p-2 rounded-xl border border-amber-500/30 text-center">
                        <p className="text-[10px] text-amber-300 font-semibold">💳 Udhar Dues</p>
                        <p className="text-base font-black text-white">{urlSyncStats.udhar || 0}</p>
                      </div>
                      <div className="bg-[#1a1a24] p-2 rounded-xl border border-emerald-500/30 text-center">
                        <p className="text-[10px] text-emerald-300 font-semibold">👥 Customers</p>
                        <p className="text-base font-black text-white">{urlSyncStats.customers || 0}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Direct Accounting Webhook Info */}
                <div className="bg-[#0f1016] border border-gray-800 rounded-2xl p-3 text-xs space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-gray-300 flex items-center gap-1">
                      <Zap size={13} className="text-indigo-400" />
                      Direct Push Webhook (For Vyapar / Custom Accounting App):
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText('https://dealcloseai.in/api/webhooks/accounting-sync');
                        toast.success('Webhook URL copied to clipboard!');
                      }}
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1 bg-indigo-500/10 px-2 py-0.5 rounded-lg border border-indigo-500/30 font-bold"
                    >
                      <Copy size={11} /> Copy URL
                    </button>
                  </div>
                  <p className="text-[10px] text-gray-500 font-mono select-all bg-black/50 p-2 rounded-xl border border-gray-800/80">
                    https://dealcloseai.in/api/webhooks/accounting-sync
                  </p>
                </div>
              </div>
            )}

            {/* TAB 2: EXCEL / CSV UPLOAD */}
            {activeSyncTab === 'excel_file' && (
              <div className="space-y-4">
                {/* Software Selection Tabs */}
                <div>
                  <label className="block text-gray-400 text-xs font-bold mb-2">Select Your Accounting Software:</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[
                      { id: 'Tally Prime', label: '🔵 Tally Prime', hint: 'Receivables Export' },
                      { id: 'Busy Accounting', label: '🟠 Busy ERP', hint: 'Bill-by-Bill Dues' },
                      { id: 'Vyapar', label: '🟢 Vyapar App', hint: 'Unpaid Invoices' },
                      { id: 'Marg ERP', label: '🟣 Marg ERP', hint: 'Party Outstanding' },
                      { id: 'Custom Excel', label: '⚪ Any Excel/CSV', hint: 'Standard Columns' },
                    ].map(sw => (
                      <button
                        key={sw.id}
                        onClick={() => setAccountingSoftware(sw.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          accountingSoftware === sw.id
                            ? 'bg-emerald-600/20 border-emerald-500 text-white shadow-sm'
                            : 'bg-[#161620] border-gray-800 text-gray-400 hover:text-white'
                        }`}
                      >
                        <p className="text-xs font-bold text-white">{sw.label}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{sw.hint}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Smart Deduplication Explainer Banner */}
                <div className="bg-[#141824] border border-blue-500/30 rounded-2xl p-3 text-xs text-blue-200 flex items-start gap-2.5">
                  <Shield size={16} className="text-blue-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-white">Smart Deduplication &amp; Protection Active:</p>
                    <p className="text-[11px] text-gray-300 mt-0.5 leading-relaxed">
                      Agar aap har hafte sheet dubara upload karenge, toh <strong>purana bill duplicate nahi banega</strong> (Ramesh ka wahi pending bill update hoga). Aur jis bill ko aapne <strong>&ldquo;Paid&rdquo;</strong> mark kar diya hai, use galti se bhi dubara call nahi jayegi!
                    </p>
                  </div>
                </div>

                {/* Agreed Payment Commitment (Credit Period) Setting */}
                <div className="bg-[#14141e] border border-gray-800 p-3 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <label className="text-xs font-bold text-white flex items-center gap-1.5">
                      🤝 Default Payment Commitment (Credit Window):
                    </label>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      Kitne din ka commitment maanna hai? (Default: 7 Din)
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {[7, 15, 30, 45].map(days => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setDefaultCommitmentDays(days)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                          defaultCommitmentDays === days
                            ? 'bg-emerald-600 text-white shadow-md'
                            : 'bg-[#1b1b26] text-gray-400 hover:text-white border border-gray-700'
                        }`}
                      >
                        {days} Days {days === 7 && '(Standard)'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* File Dropzone */}
                <div className="border-2 border-dashed border-gray-700 hover:border-emerald-500/80 rounded-2xl p-6 text-center transition-all bg-[#0e0e14] relative">
                  <input
                    type="file"
                    accept=".xlsx, .xls, .csv"
                    onChange={handleAccountingExcelFile}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                  <Upload size={32} className="mx-auto text-emerald-400 mb-2" />
                  <p className="text-sm font-bold text-white">Choose or Drag {accountingSoftware} Excel File Here</p>
                  <p className="text-xs text-gray-400 mt-1">Supports .XLSX, .XLS, or .CSV (Headers: Party Name, Phone, Invoice No, Amount, Overdue Days)</p>
                </div>
              </div>
            )}

            {/* Parsed Preview Table */}
            {parsedBills.length > 0 && (
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-white">
                    ✅ Detected <span className="text-emerald-400 font-mono font-black">{parsedBills.length}</span> Bills Ready to Sync:
                  </span>
                  <span className="text-amber-300 font-bold font-mono">
                    Total Pending: ₹{parsedBills.reduce((acc, b) => acc + (b.dueAmount || 0), 0).toLocaleString('en-IN')}
                  </span>
                </div>

                <div className="max-h-48 overflow-y-auto border border-gray-800 rounded-xl overflow-hidden bg-black/40">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-[#181824] text-gray-400 uppercase font-mono text-[10px] sticky top-0">
                      <tr>
                        <th className="p-2">Party Name</th>
                        <th className="p-2">Phone</th>
                        <th className="p-2">Invoice #</th>
                        <th className="p-2">Due Amount</th>
                        <th className="p-2">Commitment</th>
                        <th className="p-2">Delay Beyond Commitment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800 text-gray-300">
                      {parsedBills.slice(0, 5).map((b, i) => (
                        <tr key={i} className="hover:bg-white/5">
                          <td className="p-2 font-medium text-white">{b.name}</td>
                          <td className="p-2 font-mono text-gray-400">{b.phoneNumber || '-'}</td>
                          <td className="p-2 font-mono text-blue-300">{b.invoiceNumber || '-'}</td>
                          <td className="p-2 font-bold text-amber-300">₹{Number(b.dueAmount || 0).toLocaleString('en-IN')}</td>
                          <td className="p-2 text-emerald-300 font-semibold">{b.commitmentDays || 7} Days</td>
                          <td className="p-2 text-rose-300 font-bold">
                            {b.overdueDays >= 30
                              ? (b.overdueDays >= 60 ? `${Math.floor(b.overdueDays / 30)} Months Overdue` : '1 Month Overdue')
                              : (b.overdueDays > 0 ? `${b.overdueDays} Days Overdue` : 'Within Commitment')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {parsedBills.length > 5 && (
                    <p className="p-2 text-[10px] text-gray-500 text-center bg-[#121216]">
                      ...and {parsedBills.length - 5} more bills
                    </p>
                  )}
                </div>

                <button
                  onClick={handleConfirmAccountingSync}
                  disabled={isImportingBills}
                  className="w-full py-3 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:opacity-95 text-white font-black text-sm rounded-xl shadow-lg shadow-emerald-950/50 flex items-center justify-center gap-2 transition-all transform active:scale-95 disabled:opacity-50"
                >
                  <ArrowDownToLine size={16} />
                  <span>{isImportingBills ? 'Syncing & Deduplicating...' : `🚀 Sync & Load ${parsedBills.length} Bills to Calling Queue`}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Script & Voice Studio Modal */}
      {showScriptStudioModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-[#111118] border border-gray-800 rounded-3xl p-5 md:p-7 w-full max-w-2xl shadow-2xl relative my-8">
            <button
              onClick={() => setShowScriptStudioModal(false)}
              className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 bg-indigo-500/20 text-indigo-400 rounded-2xl flex items-center justify-center">
                <Bot size={22} />
              </div>
              <div>
                <h2 className="text-lg md:text-xl font-bold text-white">AI Voice Agent &amp; Script Studio</h2>
                <p className="text-xs text-gray-400">Choose an industry pitch or write your custom voice campaign.</p>
              </div>
            </div>

            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <label className="block text-gray-400 text-xs font-bold">Select Voice Persona &amp; Accent:</label>
                <button
                  type="button"
                  onClick={() => handleSetPermanentVoiceDesktop(selectedVoiceAgent)}
                  className="text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-lg flex items-center gap-1 active:scale-95 transition-all"
                >
                  ⭐ Make Permanent Default
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: 'neha', name: 'Neha (Account Manager)', desc: 'Professional Hindi/English • Accounts & Recovery', tag: 'Formal' },
                  { id: 'priya', name: 'Priya (Indian Female)', desc: 'Natural Hindi / Hinglish • Warm & Friendly', tag: 'Popular' },
                  { id: 'aman', name: 'Aman (Indian Male)', desc: 'Dynamic Hinglish • Retail & Hardware Sales', tag: 'Retail' },
                  { id: 'rahul', name: 'Rahul (Corporate Male)', desc: 'Polite, clear & corporate follow-ups', tag: 'Gentle' },
                  { id: 'ananya', name: 'Ananya (Dynamic Female)', desc: 'High-energy promotions & event invites', tag: 'Energetic' },
                  { id: 'vikram', name: 'Vikram (Commercial Male)', desc: 'Authoritative deep voice for wholesale deals', tag: 'B2B Deals' }
                ].map(persona => {
                  const isSelected = selectedVoiceAgent.includes(persona.name.split(' ')[0]);
                  return (
                    <div
                      key={persona.id}
                      onClick={() => setSelectedVoiceAgent(persona.name)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                        isSelected
                          ? 'bg-indigo-600/25 border-indigo-500 text-white shadow-md ring-1 ring-indigo-500/40'
                          : 'bg-[#161620] border-gray-800 text-gray-400 hover:text-white'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold text-white">{persona.name}</p>
                          <span className="text-[8px] bg-white/10 px-1.5 py-0.2 rounded font-mono text-gray-300">
                            {persona.tag}
                          </span>
                        </div>
                        <p className="text-[10px] text-gray-400 mt-0.5">{persona.desc}</p>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between pt-1.5 border-t border-gray-800/80">
                        <button
                          type="button"
                          onClick={(e) => handlePlayVoicePreviewDesktop(e, persona.name)}
                          className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 bg-indigo-950/60 border border-indigo-500/30 px-2 py-0.5 rounded-md flex items-center gap-1 active:scale-95"
                        >
                          ▶️ Suniye
                        </button>
                        {isSelected && (
                          <span className="text-[10px] text-emerald-400 font-bold">● Active</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Voice Cloning Info */}
              <div className="mt-2 bg-gradient-to-r from-purple-950/30 to-indigo-950/30 border border-purple-500/30 p-2.5 rounded-xl flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-bold text-purple-200">🎙️ Custom Voice Cloning Support</p>
                  <p className="text-[10px] text-gray-400">Upload a 1-minute voice audio to make AI speak in your own personal voice.</p>
                </div>
                <span className="text-[9px] font-mono bg-purple-500/20 text-purple-300 border border-purple-500/40 px-2 py-1 rounded-md">
                  ElevenLabs / Cartesia Ready
                </span>
              </div>
            </div>

            <div className="space-y-2.5 max-h-[40vh] overflow-y-auto custom-scrollbar pr-1 mb-4">
              <label className="block text-gray-400 text-xs font-bold">Select Campaign Pitch &amp; Script:</label>
              
              {PREBUILT_SCRIPTS.map(script => (
                <div
                  key={script.id}
                  onClick={() => setSelectedScriptId(script.id)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer space-y-1.5 ${
                    selectedScriptId === script.id
                      ? 'bg-[#18182c] border-blue-500 shadow-md ring-1 ring-blue-500/40'
                      : 'bg-[#14141c] hover:bg-[#1a1a24] border-gray-800 text-gray-300'
                  }`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-xs md:text-sm text-white">{script.title}</span>
                    <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-full font-mono">
                      {script.tag}
                    </span>
                  </div>

                  {script.id !== 'custom' ? (
                    <p className="text-xs text-gray-300 bg-black/50 p-2.5 rounded-xl border border-gray-800/80 leading-relaxed italic">
                      &ldquo;{script.pitch}&rdquo;
                    </p>
                  ) : (
                    <div className="space-y-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                      <textarea
                        rows={3}
                        value={customPitchText}
                        onChange={(e) => setCustomPitchText(e.target.value)}
                        placeholder="Type your own custom voice pitch here in Hindi or Hinglish (e.g. Namaste! Main xyz company se baat kar raha hoon...)"
                        className="w-full bg-black/60 border border-gray-700 rounded-xl p-2.5 text-xs text-white outline-none focus:border-indigo-500 leading-relaxed"
                      />
                    </div>
                  )}

                  <p className="text-[10px] text-gray-400">⚡ Action: {script.action}</p>
                </div>
              ))}
            </div>

            <button
              onClick={() => {
                setShowScriptStudioModal(false);
                toast.success('AI Script & Voice Persona updated!');
              }}
              className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:opacity-95 text-white font-bold rounded-xl text-xs md:text-sm shadow-lg"
            >
              Save &amp; Apply Script
            </button>
          </div>
        </div>
      )}

      {/* Live AI Calling Simulator Banner Modal */}
      {liveCallingStatus && liveCallingStatus.active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
          <div className="bg-[#11111a] border border-blue-500/50 rounded-3xl p-6 md:p-8 w-full max-w-md shadow-2xl text-center space-y-4 animate-scale-up">
            <div className="w-16 h-16 rounded-full bg-blue-500/20 text-blue-400 border-2 border-blue-500 flex items-center justify-center mx-auto animate-pulse">
              <Bot size={32} />
            </div>

            <div>
              <span className="text-[10px] bg-blue-500/20 text-blue-300 font-mono px-2.5 py-1 rounded-full border border-blue-500/40 uppercase font-bold">
                AI Voice Calling In Progress
              </span>
              <h3 className="text-lg font-bold text-white mt-2">
                Calling Lead {liveCallingStatus.current} of {liveCallingStatus.total}
              </h3>
              <p className="text-sm font-semibold text-emerald-400 mt-1">
                {liveCallingStatus.currentLeadName}
              </p>
            </div>

            <div className="bg-black/60 border border-gray-800 p-3 rounded-2xl text-xs text-gray-300 flex items-center justify-center gap-2">
              <div className="animate-spin rounded-full h-4 w-4 border-2 border-indigo-500 border-t-transparent"></div>
              <span>{liveCallingStatus.step}</span>
            </div>

            <div className="w-full bg-gray-800 rounded-full h-2 overflow-hidden">
              <div
                className="bg-gradient-to-r from-blue-500 to-indigo-500 h-full transition-all duration-300"
                style={{ width: `${(liveCallingStatus.current / liveCallingStatus.total) * 100}%` }}
              ></div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Call Notes Log Modal */}
      {logModalLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-[#111] border border-gray-800 rounded-3xl p-6 md:p-8 w-full max-w-lg shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setLogModalLead(null)}
              className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
            >
              <X size={20} />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-emerald-500/10 text-emerald-400 rounded-2xl flex items-center justify-center">
                <PhoneCall size={20} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-white">Log Call Notes</h2>
                <p className="text-xs text-gray-400">Recording call details for {logModalLead.name} ({logModalLead.phoneNumber || logModalLead.phone})</p>
              </div>
            </div>

            <form onSubmit={handleSaveCallLog} className="space-y-3.5">
              <div>
                <label className="block text-gray-400 text-xs font-semibold mb-1">Call Outcome</label>
                <select
                  value={logFormData.outcome}
                  onChange={(e) => {
                    const outcome = e.target.value;
                    let targetBucket = 'today_queue';
                    if (outcome === 'callback_scheduled') targetBucket = 'scheduled_followup';
                    else if (outcome === 'busy' || outcome === 'no_answer') targetBucket = 'busy_retry';
                    else if (outcome === 'not_interested' || outcome === 'wrong_number') targetBucket = 'lost_archive';
                    setLogFormData({ ...logFormData, outcome, targetBucket });
                  }}
                  className="w-full bg-[#1a1a1a] border border-gray-700 rounded-xl p-2.5 text-white text-xs outline-none focus:border-indigo-500"
                >
                  <option value="connected">✅ Connected (Baat Hui &amp; Interested)</option>
                  <option value="callback_scheduled">⏰ Callback Scheduled (Specific Time)</option>
                  <option value="busy">🔄 Phone Busy / Line Busy</option>
                  <option value="no_answer">📵 No Answer (Ring Kat Gayi)</option>
                  <option value="not_interested">❌ Not Interested</option>
                  <option value="wrong_number">⚠️ Wrong Number / Invalid</option>
                </select>
              </div>

              <div>
                <label className="block text-gray-400 text-xs font-semibold mb-1">Call Summary</label>
                <textarea
                  required
                  rows={3}
                  value={logFormData.summary}
                  onChange={(e) => setLogFormData({ ...logFormData, summary: e.target.value })}
                  placeholder="e.g. Ramesh agreed to transfer balance of ₹25,000 via UPI tomorrow morning."
                  className="w-full bg-[#1a1a1a] border border-gray-700 rounded-xl p-2.5 text-white text-xs outline-none focus:border-indigo-500"
                />
              </div>

              {logFormData.outcome === 'callback_scheduled' && (
                <div>
                  <label className="block text-amber-400 text-xs font-semibold mb-1 flex items-center gap-1">
                    <Clock size={13} /> Next Callback Date &amp; Time
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={logFormData.followUpDate}
                    onChange={(e) => setLogFormData({ ...logFormData, followUpDate: e.target.value })}
                    className="w-full bg-[#1a1a1a] border border-amber-500/50 rounded-xl p-2.5 text-white text-xs outline-none focus:border-amber-400"
                  />
                </div>
              )}

              <div>
                <label className="block text-gray-400 text-xs font-semibold mb-1">Target Bucket</label>
                <select
                  value={logFormData.targetBucket}
                  onChange={(e) => setLogFormData({ ...logFormData, targetBucket: e.target.value })}
                  className="w-full bg-[#1a1a1a] border border-gray-700 rounded-xl p-2.5 text-white text-xs outline-none focus:border-indigo-500"
                >
                  <option value="today_queue">⚡ Today's Active Queue</option>
                  <option value="scheduled_followup">⏰ Scheduled Follow-ups</option>
                  <option value="busy_retry">🔄 Busy / No Answer (Re-try)</option>
                  <option value="lost_archive">❌ Lost / Wrong Number</option>
                  <option value="fresh_pool">🟢 Fresh Pool</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={submittingLog}
                className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-indigo-600 hover:opacity-95 text-white font-bold rounded-xl text-xs transition-all shadow-lg mt-2 disabled:opacity-50"
              >
                {submittingLog ? 'Saving...' : 'Save Notes & Update Bucket'}
              </button>
            </form>
          </div>
        </div>
      )}
      <PhoneContactsImportModal
        isOpen={showPhoneContactsModal}
        onClose={() => setShowPhoneContactsModal(false)}
        onImported={() => { fetchGatewayData(); fetchBuckets(); }}
      />
    </div>
  );
}
