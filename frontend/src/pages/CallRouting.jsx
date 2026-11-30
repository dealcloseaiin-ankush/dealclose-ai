import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  PhoneCall, Users, Shield, Radio, Smartphone, Server, CheckCircle2,
  Clock, Plus, Trash2, Edit3, Play, Pause, AlertCircle, RefreshCw,
  Sliders, ChevronRight, Zap, Bot, ArrowRight, PhoneForwarded, Settings,
  Check, Volume2
} from 'lucide-react';
import api from '../services/api';

export default function CallRouting() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState({
    activeMode: 'plivo_cloud',
    centralNumber: '+917828289433',
    verifiedCallerId: '+917828289433',
    plivoVirtualNumber: '',
    routingStrategy: 'ai_first',
    agents: [],
    officeHours: {
      enabled: true,
      startTime: '08:00',
      endTime: '20:30',
      afterHoursAction: 'ai_receptionist'
    },
    hardwareConfig: {
      gatewayIp: '192.168.1.100',
      gatewayPort: 5060,
      simSlotCount: 4,
      activeSimSlot: 1
    },
    staffSimAppConfig: {
      autoRecordCalls: true,
      cugPackEnabled: true
    }
  });

  // Modal State for Adding Agent
  const [showAddModal, setShowAddModal] = useState(false);
  const [newAgent, setNewAgent] = useState({
    name: '',
    phone: '',
    role: 'sales',
    priority: 1
  });

  // Audio Playback Preview State
  const [activeAudio, setActiveAudio] = useState(null);

  useEffect(() => {
    fetchConfig();
  }, []);

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const res = await api.get('/routing/config');
      if (res.data?.config) {
        setConfig(res.data.config);
      }
    } catch (err) {
      console.warn('Config fetch warning:', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveConfig = async (updatedFields) => {
    try {
      setSaving(true);
      const newConfig = { ...config, ...updatedFields };
      setConfig(newConfig);
      await api.put('/routing/config', newConfig);
      toast.success('Routing settings saved successfully! ✅');
    } catch (err) {
      toast.error('Failed to save settings: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddAgent = async (e) => {
    e.preventDefault();
    if (!newAgent.name || !newAgent.phone) {
      return toast.error('Please enter name and phone number');
    }
    try {
      const res = await api.post('/routing/agents', newAgent);
      if (res.data?.config) {
        setConfig(res.data.config);
      }
      toast.success(`${newAgent.name} added to routing roster!`);
      setShowAddModal(false);
      setNewAgent({ name: '', phone: '', role: 'sales', priority: 1 });
    } catch (err) {
      toast.error('Failed to add agent: ' + err.message);
    }
  };

  const handleToggleAgentStatus = async (agentId, currentStatus) => {
    try {
      const res = await api.patch(`/routing/agents/${agentId}`, { isOnline: !currentStatus });
      if (res.data?.config) {
        setConfig(res.data.config);
      }
      toast.success(`Agent marked as ${!currentStatus ? 'Online 🟢' : 'Offline 🔴'}`);
    } catch (err) {
      toast.error('Failed to update agent status');
    }
  };

  const handleDeleteAgent = async (agentId) => {
    if (!window.confirm('Are you sure you want to remove this staff member from routing?')) return;
    try {
      const res = await api.delete(`/routing/agents/${agentId}`);
      if (res.data?.config) {
        setConfig(res.data.config);
      }
      toast.success('Staff member removed.');
    } catch (err) {
      toast.error('Failed to remove agent');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#07090E] text-white flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-purple-400">
          <RefreshCw className="w-6 h-6 animate-spin" />
          <span>Loading Call Routing Engine...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#07090E] text-white p-4 md:p-8">
      {/* Header */}
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-6">
          <div>
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-purple-600/20 text-purple-400 border border-purple-500/30">
                <PhoneForwarded className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
                  Call Routing & Team IVR Hub
                  <span className="text-xs bg-purple-500/20 text-purple-300 px-2.5 py-0.5 rounded-full border border-purple-500/30 font-medium">
                    Phase 2 Active
                  </span>
                </h1>
                <p className="text-sm text-gray-400">
                  Manage incoming call distribution, team rosters, and choose your active telephony engine.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-[#0D121F] border border-gray-800 rounded-xl px-4 py-2">
              <span className="text-xs text-gray-400 block">Central Business Line</span>
              <span className="text-sm font-semibold text-emerald-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                {config.centralNumber || '+91 7828289433'}
              </span>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* 🌟 THE 3 ROUTING ENGINES / FUNCTION MODES                      */}
        {/* ============================================================== */}
        <div className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-400 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-purple-400" />
            Select Telephony Engine Mode (3 Integrated Options)
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Mode 1: Plivo Cloud Smart Routing */}
            <div
              onClick={() => handleSaveConfig({ activeMode: 'plivo_cloud' })}
              className={`cursor-pointer rounded-2xl p-5 border transition-all ${
                config.activeMode === 'plivo_cloud'
                  ? 'bg-purple-950/20 border-purple-500 shadow-lg shadow-purple-500/10'
                  : 'bg-[#0D121F] border-gray-800/80 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="p-2.5 rounded-xl bg-purple-500/20 text-purple-400">
                  <Server className="w-5 h-5" />
                </div>
                {config.activeMode === 'plivo_cloud' ? (
                  <span className="text-xs font-semibold bg-purple-500/30 text-purple-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Check className="w-3 h-3" /> ACTIVE
                  </span>
                ) : (
                  <span className="text-xs text-gray-500">Click to Activate</span>
                )}
              </div>
              <h3 className="font-semibold text-base text-white">Mode 1: Plivo Cloud Smart IVR</h3>
              <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                Cloud Telephony bridge. Customer talks to AI receptionist first, then auto-bridges to staff personal mobile phones.
              </p>
              <div className="mt-4 pt-3 border-t border-gray-800/80 flex items-center justify-between text-xs">
                <span className="text-emerald-400 font-medium">₹0.38 - ₹0.76 / min</span>
                <span className="text-gray-400">Auto Recording Included</span>
              </div>
            </div>

            {/* Mode 2: Staff Mobile App SIM Dialer */}
            <div
              onClick={() => handleSaveConfig({ activeMode: 'staff_sim_app' })}
              className={`cursor-pointer rounded-2xl p-5 border transition-all ${
                config.activeMode === 'staff_sim_app'
                  ? 'bg-blue-950/20 border-blue-500 shadow-lg shadow-blue-500/10'
                  : 'bg-[#0D121F] border-gray-800/80 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="p-2.5 rounded-xl bg-blue-500/20 text-blue-400">
                  <Smartphone className="w-5 h-5" />
                </div>
                {config.activeMode === 'staff_sim_app' ? (
                  <span className="text-xs font-semibold bg-blue-500/30 text-blue-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Check className="w-3 h-3" /> ACTIVE
                  </span>
                ) : (
                  <span className="text-xs text-gray-500">Click to Activate</span>
                )}
              </div>
              <h3 className="font-semibold text-base text-white">Mode 2: Staff Mobile SIM App</h3>
              <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                Heavy telecalling model. Staff uses their unlimited ₹299 Jio/Airtel SIM with DealClose app for 100% free calling + auto-recording.
              </p>
              <div className="mt-4 pt-3 border-t border-gray-800/80 flex items-center justify-between text-xs">
                <span className="text-emerald-400 font-medium">₹0.00 / min (Zero Cost)</span>
                <span className="text-gray-400">Uses Mobile SIM Plan</span>
              </div>
            </div>

            {/* Mode 3: Desktop GSM SIM Hardware Gateway */}
            <div
              onClick={() => handleSaveConfig({ activeMode: 'desktop_gsm_box' })}
              className={`cursor-pointer rounded-2xl p-5 border transition-all ${
                config.activeMode === 'desktop_gsm_box'
                  ? 'bg-amber-950/20 border-amber-500 shadow-lg shadow-amber-500/10'
                  : 'bg-[#0D121F] border-gray-800/80 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400">
                  <Radio className="w-5 h-5" />
                </div>
                {config.activeMode === 'desktop_gsm_box' ? (
                  <span className="text-xs font-semibold bg-amber-500/30 text-amber-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Check className="w-3 h-3" /> ACTIVE
                  </span>
                ) : (
                  <span className="text-xs text-gray-500">Click to Activate</span>
                )}
              </div>
              <h3 className="font-semibold text-base text-white">Mode 3: Desktop GSM Gateway Box</h3>
              <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                Office 4G VoLTE box (GoIP / Dinstar). Staff calls from PC web browser using office SIM cards without mobile phones.
              </p>
              <div className="mt-4 pt-3 border-t border-gray-800/80 flex items-center justify-between text-xs">
                <span className="text-emerald-400 font-medium">Hardware SIP Gateway</span>
                <span className="text-gray-400">Asterisk / FreeSWITCH</span>
              </div>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* ⚙️ ROUTING STRATEGY & OFFICE TIMINGS                          */}
        {/* ============================================================== */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Strategy Selection */}
          <div className="bg-[#0D121F] border border-gray-800 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-white flex items-center gap-2">
              <Bot className="w-4 h-4 text-purple-400" />
              Incoming Call Distribution Strategy
            </h3>

            <div className="space-y-2.5">
              {[
                {
                  id: 'ai_first',
                  title: 'AI Receptionist First (Recommended)',
                  desc: 'AI answers instantly, understands customer intent, and only transfers to staff if needed.'
                },
                {
                  id: 'simultaneous',
                  title: 'Simultaneous Ring',
                  desc: 'Rings all online staff mobile phones at the same time. The first agent to answer gets the lead.'
                },
                {
                  id: 'round_robin',
                  title: 'Round Robin Distribution',
                  desc: 'Distributes incoming calls evenly in a loop (Call 1 to Agent 1, Call 2 to Agent 2).'
                },
                {
                  id: 'sequential',
                  title: 'Priority & Fallback (Hunt Group)',
                  desc: 'Rings senior staff first; if busy or no answer in 15 seconds, falls back to junior agents.'
                }
              ].map(strat => (
                <label
                  key={strat.id}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                    config.routingStrategy === strat.id
                      ? 'bg-purple-950/20 border-purple-500/60'
                      : 'bg-[#090D17] border-gray-800 hover:border-gray-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="routingStrategy"
                    value={strat.id}
                    checked={config.routingStrategy === strat.id}
                    onChange={() => handleSaveConfig({ routingStrategy: strat.id })}
                    className="mt-1 text-purple-600 focus:ring-purple-500"
                  />
                  <div>
                    <span className="text-sm font-medium text-white block">{strat.title}</span>
                    <span className="text-xs text-gray-400 mt-0.5 block leading-normal">{strat.desc}</span>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Office Hours & Fallback */}
          <div className="bg-[#0D121F] border border-gray-800 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-blue-400" />
                  Office Hours & After-Hours AI Guard
                </h3>
                <span className="text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-md">
                  Active Rule
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Morning Start Time</label>
                  <input
                    type="time"
                    value={config.officeHours?.startTime || '08:00'}
                    onChange={(e) =>
                      handleSaveConfig({
                        officeHours: { ...config.officeHours, startTime: e.target.value }
                      })
                    }
                    className="w-full bg-[#090D17] border border-gray-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Evening End Time</label>
                  <input
                    type="time"
                    value={config.officeHours?.endTime || '20:30'}
                    onChange={(e) =>
                      handleSaveConfig({
                        officeHours: { ...config.officeHours, endTime: e.target.value }
                      })
                    }
                    className="w-full bg-[#090D17] border border-gray-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div className="bg-[#090D17] p-3.5 rounded-xl border border-gray-800/80 space-y-2">
                <span className="text-xs font-medium text-gray-300 block">Night / After-Hours Behavior:</span>
                <p className="text-xs text-gray-400 leading-relaxed">
                  After 8:30 PM, customer calls will not ring employee phones. DealClose AI answers politely:
                  <em className="text-purple-300 block mt-1">
                    "Hamari dukan abhi band hai. Kripya apna order ya samasya batayein, main subah 8 baje WhatsApp par confirm karta hoon."
                  </em>
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-gray-800 text-xs text-gray-400 flex items-center justify-between">
              <span>Verified Shop Caller ID:</span>
              <span className="text-emerald-400 font-semibold">{config.verifiedCallerId}</span>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* 👥 STAFF & DEPARTMENT ROSTER TABLE                             */}
        {/* ============================================================== */}
        <div className="bg-[#0D121F] border border-gray-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-purple-400" />
                Staff Agents & Department Routing Roster
              </h3>
              <p className="text-xs text-gray-400">
                Calls will be automatically transferred to these numbers according to customer intent.
              </p>
            </div>
            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-xl flex items-center gap-2 transition"
            >
              <Plus className="w-4 h-4" /> Add Staff Member
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-800 text-gray-400">
                  <th className="py-3 px-4 font-medium">Agent Name</th>
                  <th className="py-3 px-4 font-medium">Department Role</th>
                  <th className="py-3 px-4 font-medium">Mobile Number</th>
                  <th className="py-3 px-4 font-medium">Priority Rank</th>
                  <th className="py-3 px-4 font-medium">Duty Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/60">
                {config.agents?.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-8 text-center text-gray-500">
                      No staff members added yet. Click "+ Add Staff Member" to set up your team.
                    </td>
                  </tr>
                ) : (
                  config.agents.map((agent) => (
                    <tr key={agent._id} className="hover:bg-white/[0.02] transition">
                      <td className="py-3.5 px-4 font-medium text-white flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-purple-500/20 text-purple-300 flex items-center justify-center font-bold text-xs uppercase">
                          {agent.name.charAt(0)}
                        </div>
                        {agent.name}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="capitalize px-2.5 py-0.5 rounded-full text-xs bg-gray-800 text-gray-300 border border-gray-700 font-medium">
                          {agent.role}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-gray-300">{agent.phone}</td>
                      <td className="py-3.5 px-4 text-gray-400">
                        {agent.priority === 1 ? 'Priority 1 (Primary)' : 'Priority 2 (Fallback)'}
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          onClick={() => handleToggleAgentStatus(agent._id, agent.isOnline)}
                          className={`px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                            agent.isOnline
                              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                              : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${agent.isOnline ? 'bg-emerald-400' : 'bg-rose-400'}`}></span>
                          {agent.isOnline ? 'Online (Accepting Calls)' : 'Offline / On Leave'}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => handleDeleteAgent(agent._id)}
                          className="p-1.5 text-gray-400 hover:text-rose-400 transition"
                          title="Remove Agent"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ============================================================== */}
      {/* ➕ MODAL: ADD NEW AGENT                                         */}
      {/* ============================================================== */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#0D121F] border border-gray-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <h3 className="font-semibold text-white text-base">Add Staff Member to Routing</h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-gray-400 hover:text-white transition"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddAgent} className="space-y-4 text-xs">
              <div>
                <label className="text-gray-300 block mb-1 font-medium">Staff Member Name</label>
                <input
                  type="text"
                  placeholder="e.g. Ramesh Kumar (Accountant)"
                  value={newAgent.name}
                  onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })}
                  className="w-full bg-[#07090E] border border-gray-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-purple-500 text-sm"
                  required
                />
              </div>

              <div>
                <label className="text-gray-300 block mb-1 font-medium">Mobile Number (With Country Code)</label>
                <input
                  type="text"
                  placeholder="+9198XXXXXXXX"
                  value={newAgent.phone}
                  onChange={(e) => setNewAgent({ ...newAgent, phone: e.target.value })}
                  className="w-full bg-[#07090E] border border-gray-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-purple-500 text-sm font-mono"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Department Role</label>
                  <select
                    value={newAgent.role}
                    onChange={(e) => setNewAgent({ ...newAgent, role: e.target.value })}
                    className="w-full bg-[#07090E] border border-gray-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-purple-500 text-sm capitalize"
                  >
                    <option value="sales">Sales</option>
                    <option value="billing">Accounts & Billing</option>
                    <option value="delivery">Delivery & Logistics</option>
                    <option value="support">Customer Support</option>
                    <option value="general">General Reception</option>
                  </select>
                </div>

                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Routing Priority</label>
                  <select
                    value={newAgent.priority}
                    onChange={(e) => setNewAgent({ ...newAgent, priority: parseInt(e.target.value, 10) })}
                    className="w-full bg-[#07090E] border border-gray-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-purple-500 text-sm"
                  >
                    <option value="1">Priority 1 (Primary)</option>
                    <option value="2">Priority 2 (Secondary)</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-gray-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-gray-400 hover:text-white transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-xl transition shadow-lg shadow-purple-600/20"
                >
                  Save Staff Member
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
