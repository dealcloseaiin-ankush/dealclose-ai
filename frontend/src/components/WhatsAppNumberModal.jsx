import React, { useEffect, useState, useCallback } from 'react';
import { X, RefreshCw, Phone, Plus, CheckCircle2, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import MetaConnectButton from './MetaConnectButton';

export default function WhatsAppNumberModal({ isOpen, onClose, workspaceId = 'main', onUpdated }) {
  const [tab, setTab] = useState('switch'); // 'switch' | 'add'
  const [numbers, setNumbers] = useState([]);
  const [activePhoneId, setActivePhoneId] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [switchingId, setSwitchingId] = useState('');

  const [countryCode, setCountryCode] = useState('91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [verifiedName, setVerifiedName] = useState('');
  const [verificationMethod, setVerificationMethod] = useState('SMS');
  const [pendingPhoneId, setPendingPhoneId] = useState('');
  const [pendingDisplayPhone, setPendingDisplayPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const loadNumbers = useCallback(async () => {
    setLoadingList(true);
    try {
      const { data } = await api.get('/settings/whatsapp-numbers', {
        params: { workspaceId }
      });
      setNumbers(data.numbers || []);
      setActivePhoneId(data.activePhoneNumberId || '');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not load WABA phone numbers.');
    } finally {
      setLoadingList(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (isOpen) {
      setPendingPhoneId('');
      setOtpCode('');
      loadNumbers();
    }
  }, [isOpen, loadNumbers]);

  if (!isOpen) return null;

  const handleSwitch = async (numObj) => {
    setSwitchingId(numObj.id);
    try {
      const { data } = await api.post('/settings/whatsapp-switch-number', {
        phoneNumberId: numObj.id,
        displayPhone: numObj.display_phone_number,
        workspaceId
      });
      toast.success(data.message || 'WhatsApp number switched!');
      if (onUpdated) onUpdated(data.user);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to switch number.');
    } finally {
      setSwitchingId('');
    }
  };

  const handleRequestAddOtp = async (e) => {
    e.preventDefault();
    setSubmittingAdd(true);
    try {
      const { data } = await api.post('/settings/whatsapp-add-number', {
        countryCode,
        phoneNumber,
        verifiedName,
        verificationMethod,
        workspaceId
      });
      setPendingPhoneId(data.phoneNumberId);
      setPendingDisplayPhone(data.displayPhone);
      toast.success(data.message || 'OTP sent to your phone!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add number / send OTP.');
    } finally {
      setSubmittingAdd(false);
    }
  };

  const handleVerifyNewNumber = async (e) => {
    e.preventDefault();
    if (!otpCode.trim()) return toast.error('Please enter the 6-digit OTP.');
    setSubmittingAdd(true);
    try {
      const { data } = await api.post('/settings/whatsapp-verify-number', {
        phoneNumberId: pendingPhoneId,
        code: otpCode.trim(),
        displayPhone: pendingDisplayPhone,
        workspaceId
      });
      toast.success(data.message || 'New WhatsApp number verified & activated!');
      if (onUpdated) onUpdated(data.user);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'OTP verification failed.');
    } finally {
      setSubmittingAdd(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#111116] border border-emerald-500/40 rounded-3xl p-5 md:p-6 max-w-md w-full space-y-4 relative shadow-2xl max-h-[90vh] overflow-y-auto custom-scrollbar">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-400 hover:text-white p-1"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        <div>
          <h3 className="text-lg font-black text-white flex items-center gap-2">
            <Phone size={18} className="text-emerald-400" />
            <span>Change / Add WhatsApp Number</span>
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Switch between your WABA numbers or add &amp; verify a new number with OTP directly inside DealClose AI.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 bg-black/60 p-1 rounded-xl border border-gray-800">
          <button
            type="button"
            onClick={() => setTab('switch')}
            className={`py-2 rounded-lg text-xs font-bold transition-all ${tab === 'switch' ? 'bg-emerald-500 text-black' : 'text-gray-400 hover:text-white'}`}
          >
            Switch WABA Number
          </button>
          <button
            type="button"
            onClick={() => setTab('add')}
            className={`py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 ${tab === 'add' ? 'bg-emerald-500 text-black' : 'text-gray-400 hover:text-white'}`}
          >
            <Plus size={14} /> Add New (OTP)
          </button>
        </div>

        {tab === 'switch' ? (
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-gray-300">Connected WABA Numbers</span>
              <button
                type="button"
                onClick={loadNumbers}
                disabled={loadingList}
                className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
              >
                <RefreshCw size={12} className={loadingList ? 'animate-spin' : ''} /> Refresh
              </button>
            </div>

            {loadingList ? (
              <div className="text-center py-6 text-xs text-gray-400">Fetching numbers from Meta...</div>
            ) : numbers.length === 0 ? (
              <div className="p-4 bg-black/50 border border-gray-800 rounded-xl text-center text-xs text-gray-400">
                No phone numbers returned for this WABA. Use "Add New (OTP)" or reconnect via Meta Popup below.
              </div>
            ) : (
              <div className="space-y-2">
                {numbers.map((n) => {
                  const isActive = n.id === activePhoneId;
                  return (
                    <div
                      key={n.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${isActive ? 'bg-emerald-950/30 border-emerald-500/50' : 'bg-black/50 border-gray-800'}`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white font-mono truncate">{n.display_phone_number}</div>
                        <div className="text-[11px] text-gray-400 truncate">
                          {n.verified_name || 'WhatsApp Number'} • {n.quality_rating || 'GREEN'}
                        </div>
                      </div>
                      {isActive ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2 py-1 bg-emerald-500/20 text-emerald-300 text-[10px] font-black rounded-lg flex items-center gap-1">
                            <CheckCircle2 size={11} /> Active
                          </span>
                          <button
                            type="button"
                            disabled={!!switchingId}
                            onClick={() => handleSwitch(n)}
                            className="px-2.5 py-1 bg-blue-600/25 hover:bg-blue-600 border border-blue-500/40 text-blue-300 hover:text-white text-[10px] font-bold rounded-lg transition-all disabled:opacity-50"
                            title="Same number par Cloud API register & webhook re-sync karein"
                          >
                            {switchingId === n.id ? 'Syncing...' : '🔄 Reconnect'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!!switchingId}
                          onClick={() => handleSwitch(n)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg shrink-0 disabled:opacity-50"
                        >
                          {switchingId === n.id ? 'Switching...' : 'Use This'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-2 border-t border-gray-800 space-y-2">
              <p className="text-[11px] text-gray-400">
                Token expire ho gaya ho ya wahi / naya WABA Meta se dubara authorize karna ho:
              </p>
              <MetaConnectButton
                buttonText="🔄 Reconnect Same Number / Other WABA (Meta)"
                platform="whatsapp"
                workspaceId={workspaceId}
                onSuccess={() => {
                  if (onUpdated) onUpdated();
                  onClose();
                }}
              />
            </div>
          </div>
        ) : !pendingPhoneId ? (
          <form onSubmit={handleRequestAddOtp} className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-gray-400 mb-1">Code</label>
                <input
                  type="text"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, ''))}
                  className="w-full bg-black border border-gray-700 rounded-xl p-2.5 text-white font-mono"
                  placeholder="91"
                  required
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] text-gray-400 mb-1">New WhatsApp Mobile No *</label>
                <input
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ''))}
                  className="w-full bg-black border border-gray-700 rounded-xl p-2.5 text-white font-mono"
                  placeholder="9876543210"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-gray-400 mb-1">WhatsApp Display Name *</label>
              <input
                type="text"
                value={verifiedName}
                onChange={(e) => setVerifiedName(e.target.value)}
                className="w-full bg-black border border-gray-700 rounded-xl p-2.5 text-white"
                placeholder="e.g. Verma Hardware Store"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] text-gray-400 mb-1">OTP Method</label>
              <div className="grid grid-cols-2 gap-2">
                {['SMS', 'VOICE'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setVerificationMethod(m)}
                    className={`py-2 rounded-xl border font-bold ${verificationMethod === m ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300' : 'border-gray-700 text-gray-400'}`}
                  >
                    {m === 'SMS' ? '📩 SMS OTP' : '📞 Voice Call OTP'}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-amber-300/90 bg-amber-950/30 border border-amber-500/30 p-2 rounded-xl">
              Note: Naye number par normal WhatsApp mobile app pehle uninstall/delete hona chahiye tabhi Cloud API OTP verify hoga.
            </p>

            <button
              type="submit"
              disabled={submittingAdd}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-black font-black rounded-xl disabled:opacity-50"
            >
              {submittingAdd ? 'Sending OTP...' : 'Add Number & Send OTP →'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyNewNumber} className="space-y-3 text-xs">
            <div className="p-3 bg-emerald-950/30 border border-emerald-500/40 rounded-xl text-emerald-300 flex items-center gap-2">
              <ShieldCheck size={16} />
              <span>OTP sent to <strong>{pendingDisplayPhone}</strong></span>
            </div>
            <div>
              <label className="block text-[11px] text-gray-400 mb-1">Enter 6-Digit Verification OTP *</label>
              <input
                type="text"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                className="w-full bg-black border border-emerald-500 rounded-xl p-3 text-white text-center font-mono font-black tracking-widest text-base"
                placeholder="123456"
                required
              />
            </div>
            <button
              type="submit"
              disabled={submittingAdd}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 text-black font-black rounded-xl disabled:opacity-50"
            >
              {submittingAdd ? 'Verifying & Activating...' : 'Verify OTP & Activate Number ✅'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
