import React, { useState, useMemo, useEffect } from 'react';
import toast from 'react-hot-toast';
import { X, Smartphone, Upload, Sparkles, CheckSquare, Square, Search, Users, Loader2, Plus } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { getContactTapTagsForBusiness } from '../utils/businessPresets';

/**
 * Parses a .vcf (vCard) OR Google Contacts .csv file into { name, phone } objects.
 */
function parseContactFileText(text = '', fileName = '') {
  if (/\.csv$/i.test(fileName) || (!/BEGIN:VCARD/i.test(text) && text.includes(','))) {
    const lines = String(text).split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map(h => h.trim().replace(/^["']|["']$/g, '').toLowerCase());
    const nameIdx = headers.findIndex(h => /^(name|first name|given name|full name|display name)$/i.test(h)) ?? 0;
    const lastIdx = headers.findIndex(h => /^(last name|family name)$/i.test(h));
    const telIndices = headers.map((h, i) => (/phone|mobile|tel|number|contact/i.test(h) ? i : -1)).filter(i => i >= 0);
    const out = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map(v => v.trim().replace(/^["']|["']$/g, ''));
      const first = nameIdx >= 0 ? (cols[nameIdx] || '') : (cols[0] || '');
      const last = lastIdx >= 0 ? (cols[lastIdx] || '') : '';
      const name = `${first} ${last}`.trim();
      for (const ti of (telIndices.length ? telIndices : [1])) {
        const digits = String(cols[ti] || '').replace(/\D/g, '');
        if (digits.length >= 10) {
          out.push({ name: name || 'Contact', phone: digits.slice(-10) });
          break;
        }
      }
    }
    return out;
  }

  const cards = String(text).split(/BEGIN:VCARD/i).slice(1);
  const parsed = [];
  for (const card of cards) {
    const fnMatch = card.match(/^FN[^:]*:(.+)$/im);
    const nMatch = card.match(/^N[^:]*:([^;\r\n]*);?([^;\r\n]*)/im);
    const telMatches = [...card.matchAll(/^TEL[^:]*:([^\r\n]+)$/gim)];
    let name = fnMatch?.[1]?.trim() || '';
    if (!name && nMatch) {
      name = `${nMatch[2] || ''} ${nMatch[1] || ''}`.trim();
    }
    for (const m of telMatches) {
      const digits = (m[1] || '').replace(/\D/g, '');
      if (digits.length >= 10) {
        parsed.push({ name: name || 'Contact', phone: digits.slice(-10) });
      }
    }
  }
  return parsed;
}

export default function PhoneContactsImportModal({ isOpen, onClose, onImported }) {
  const { user } = useAuth() || {};
  const [customTags, setCustomTags] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('dc_custom_tap_tags') || '[]');
    } catch (_) {
      return [];
    }
  });
  const [newTagInput, setNewTagInput] = useState('');
  const { tags: tapRoles, defaultKeywords } = useMemo(
    () => getContactTapTagsForBusiness(user?.category || user?.brandKit?.category || '', customTags),
    [user?.category, user?.brandKit?.category, customTags]
  );

  const [customKeywords, setCustomKeywords] = useState(defaultKeywords);
  const [customGoalNote, setCustomGoalNote] = useState('');
  const [alsoAddToCrm, setAlsoAddToCrm] = useState(false);
  const [scannedContacts, setScannedContacts] = useState([]);
  const [selectedPhones, setSelectedPhones] = useState(new Set());
  const [roleFilter, setRoleFilter] = useState('all');

  useEffect(() => {
    setCustomKeywords(defaultKeywords);
  }, [defaultKeywords]);

  const handleAddCustomTag = () => {
    const clean = newTagInput.trim();
    if (!clean) return;
    const next = [...new Set([...customTags, clean])];
    setCustomTags(next);
    try { localStorage.setItem('dc_custom_tap_tags', JSON.stringify(next)); } catch (_) {}
    setNewTagInput('');
    toast.success(`Custom Tag "${clean}" add ho gaya!`);
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [scanSummary, setScanSummary] = useState(null);

  const hasAndroidContactsBridge =
    typeof window !== 'undefined' && typeof window.AndroidBridge?.getPhoneContactsJson === 'function';
  const hasBrowserContactPicker =
    typeof navigator !== 'undefined' && Boolean(navigator.contacts?.select);

  const runAiFilterOnContacts = async (rawList) => {
    if (!rawList || rawList.length === 0) {
      toast.error('Koi valid mobile number wala contact nahi mila.');
      return;
    }
    setIsScanning(true);
    try {
      const res = await api.post('/gateway/ai-filter-contacts', {
        contacts: rawList,
        customKeywords
      });
      const list = res.data?.contacts || [];
      setScannedContacts(list);
      setScanSummary({
        total: res.data?.totalScanned || list.length,
        matched: res.data?.matchedCount || 0
      });
      const autoChecked = new Set(list.filter(c => c.isTradeMatch).map(c => c.phone));
      setSelectedPhones(autoChecked);
      setRoleFilter('all');
      toast.success(
        `${list.length} contacts scan hue! AI ne ${autoChecked.size} Painter/Plumber/Mistri contacts chhant liye.`
      );
    } catch (err) {
      toast.error(err.response?.data?.message || 'AI contact filter failed');
    } finally {
      setIsScanning(false);
    }
  };

  const handleReadAndroidContacts = () => {
    if (!hasAndroidContactsBridge) {
      toast.error('Ye button DealClose Android App ke andar phonebook padhta hai.');
      return;
    }
    try {
      const rawJson = window.AndroidBridge.getPhoneContactsJson();
      const parsed = JSON.parse(rawJson || '{}');
      if (parsed.needsPermission) {
        window.__onContactsPermissionResult = (granted) => {
          if (granted) {
            handleReadAndroidContacts();
          } else {
            toast.error('Phonebook padhne ke liye Contacts permission zaroori hai.');
          }
        };
        window.AndroidBridge.requestContactsPermission();
        return;
      }
      if (parsed.success && Array.isArray(parsed.contacts)) {
        runAiFilterOnContacts(parsed.contacts);
      } else {
        toast.error(parsed.error || 'Contacts read nahi ho paaye.');
      }
    } catch (err) {
      toast.error('Phone contacts read karne me error aaya.');
    }
  };

  const handleBrowserContactPicker = async () => {
    if (!hasBrowserContactPicker) return;
    try {
      const picked = await navigator.contacts.select(['name', 'tel'], { multiple: true });
      const rawList = [];
      for (const p of picked) {
        const name = Array.isArray(p.name) ? p.name[0] : p.name || '';
        const tels = Array.isArray(p.tel) ? p.tel : [p.tel];
        for (const t of tels) {
          if (t) rawList.push({ name, phone: t });
        }
      }
      await runAiFilterOnContacts(rawList);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        toast.error('Browser contact picker cancelled ya supported nahi hai.');
      }
    }
  };

  const handleVcfFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseContactFileText(text, file.name);
      await runAiFilterOnContacts(parsed);
    } catch (err) {
      toast.error('Contact file (.vcf / .csv) read nahi ho paayi.');
    } finally {
      e.target.value = '';
    }
  };

  const visibleContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scannedContacts.filter(c => {
      if (roleFilter === 'matched' && !c.isTradeMatch) return false;
      if (roleFilter !== 'all' && roleFilter !== 'matched' && c.role_id !== roleFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        (c.roleLabel || '').toLowerCase().includes(q)
      );
    });
  }, [scannedContacts, roleFilter, searchQuery]);

  const toggleOne = (phone) => {
    setSelectedPhones(prev => {
      const next = new Set(prev);
      if (next.has(phone)) next.delete(phone);
      else next.add(phone);
      return next;
    });
  };

  const selectVisibleAll = () => {
    setSelectedPhones(prev => {
      const next = new Set(prev);
      visibleContacts.forEach(c => next.add(c.phone));
      return next;
    });
  };

  const clearVisibleAll = () => {
    setSelectedPhones(prev => {
      const next = new Set(prev);
      visibleContacts.forEach(c => next.delete(c.phone));
      return next;
    });
  };

  const handleOneTapRole = (phone, newRole) => {
    const isAlreadyThisRoleAndSelected =
      selectedPhones.has(phone) &&
      scannedContacts.find(c => c.phone === phone)?.role_id === newRole;

    setScannedContacts(prev =>
      prev.map(c => (c.phone === phone ? { ...c, role_id: newRole } : c))
    );
    setSelectedPhones(prev => {
      const next = new Set(prev);
      if (isAlreadyThisRoleAndSelected) next.delete(phone);
      else next.add(phone);
      return next;
    });
  };

  const handleSaveSelectedToCrm = async () => {
    const chosen = scannedContacts.filter(c => selectedPhones.has(c.phone));
    if (chosen.length === 0) {
      toast.error('Kam se kam 1 contact par tap karke tag karein.');
      return;
    }
    setIsSaving(true);
    try {
      const res = await api.post('/gateway/contacts/import', {
        contacts: chosen.map(c => ({
          name: c.name,
          phone: c.phone,
          role_id: c.role_id || 'customer',
          notes: customGoalNote.trim()
        })),
        saveToCrm: alsoAddToCrm,
        customNote: customGoalNote.trim()
      });
      toast.success(res.data?.message || `${chosen.length} contacts Contacts Database me save ho gaye!`);
      onImported?.();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Contacts CRM me save nahi ho paaye.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-4 overflow-y-auto">
      <div className="bg-[#111118] border border-gray-800 rounded-3xl p-5 md:p-6 w-full max-w-3xl shadow-2xl relative my-6 space-y-4">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-500 hover:text-white p-1 rounded-lg"
        >
          <X size={20} />
        </button>

        <div className="flex items-center gap-3 pr-8">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Users size={20} />
          </div>
          <div>
            <h3 className="text-base md:text-lg font-bold text-white">
              1-Tap Phonebook → Contacts &amp; Calling Database
            </h3>
            <p className="text-xs text-gray-400">
              Apne business ke hisaab se tap karke contacts save karein — CRM sirf active buyers ke liye saaf rahega!
            </p>
          </div>
        </div>

        {/* Custom AI Filter Keywords + Dynamic +Add Tag */}
        <div className="bg-[#161622] border border-gray-800 rounded-2xl p-3 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-bold text-indigo-300 flex items-center gap-1.5 mb-1">
                <Sparkles size={13} /> AI Filter Keywords (Spelling mistakes bhi chalegi):
              </label>
              <input
                type="text"
                value={customKeywords}
                onChange={(e) => setCustomKeywords(e.target.value)}
                placeholder="painter, plumber, broker, doctor..."
                className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-emerald-300 block mb-1">
                ➕ Apne Business Ka Naya Tap Tag Banayein:
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddCustomTag(); } }}
                  placeholder="Jaise: VIP Party, Architect, Dealer"
                  className="flex-1 bg-[#0d0d14] border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTag}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> Add
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Source Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            disabled={isScanning}
            onClick={handleReadAndroidContacts}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all ${
              hasAndroidContactsBridge
                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-500 shadow-md'
                : 'bg-[#181824] text-gray-400 border-gray-800 hover:text-white'
            }`}
          >
            {isScanning ? <Loader2 size={14} className="animate-spin" /> : <Smartphone size={14} />}
            <span>Phone Contacts Auto-Scan (APK)</span>
          </button>

          {hasBrowserContactPicker && (
            <button
              type="button"
              disabled={isScanning}
              onClick={handleBrowserContactPicker}
              className="px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/40"
            >
              <CheckSquare size={14} />
              <span>Multi-Select From Phone</span>
            </button>
          )}

          <label className="px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 cursor-pointer">
            <Upload size={14} />
            <span>Upload .VCF / Google .CSV</span>
            <input type="file" accept=".vcf,.csv,text/vcard,text/x-vcard,text/csv" className="hidden" onChange={handleVcfFileUpload} />
          </label>
        </div>

        {/* Filter & Multi-Select List */}
        {scannedContacts.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: `All (${scanSummary?.total || scannedContacts.length})` },
                  { id: 'matched', label: `AI Suggested (${scanSummary?.matched || 0})` },
                  ...tapRoles.map(r => ({ id: r.id, label: r.label }))
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRoleFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-xl font-bold transition-all ${
                      roleFilter === tab.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#181824] text-gray-400 border border-gray-800 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={selectVisibleAll}
                  className="text-[11px] font-bold text-emerald-400 hover:underline"
                >
                  Select Visible ({visibleContacts.length})
                </button>
                <span className="text-gray-600">|</span>
                <button
                  type="button"
                  onClick={clearVisibleAll}
                  className="text-[11px] font-bold text-gray-400 hover:underline"
                >
                  Clear Visible
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="relative">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Naam ya number search (spelling galat bhi ho to)..."
                  className="w-full bg-[#161622] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-emerald-500 pl-8"
                />
                <Search size={14} className="absolute left-2.5 top-2.5 text-gray-400" />
              </div>
              <input
                type="text"
                value={customGoalNote}
                onChange={(e) => setCustomGoalNote(e.target.value)}
                placeholder="Optional CRM Note (e.g. Asian Paints Gift / Bore Rate)"
                className="w-full bg-[#161622] border border-gray-700 text-white rounded-xl px-3 py-2 text-xs outline-none focus:border-emerald-500"
              />
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {visibleContacts.map(c => {
                const checked = selectedPhones.has(c.phone);
                return (
                  <div
                    key={c.phone}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border text-xs transition-all ${
                      checked
                        ? 'bg-emerald-950/30 border-emerald-500/50'
                        : 'bg-[#151520] border-gray-800/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleOne(c.phone)}
                      className="flex items-center gap-2.5 text-left min-w-0"
                    >
                      {checked ? (
                        <CheckSquare size={16} className="text-emerald-400 shrink-0" />
                      ) : (
                        <Square size={16} className="text-gray-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{c.name}</div>
                        <div className="text-[11px] text-gray-400 font-mono">{c.phone}</div>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-1 shrink-0">
                      {tapRoles.map(r => {
                        const isActive = checked && c.role_id === r.id;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => handleOneTapRole(c.phone, r.id)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                              isActive
                                ? r.activeCls
                                : 'bg-[#0d0d14] border-gray-700/80 text-gray-300 hover:border-gray-500 hover:text-white'
                            }`}
                          >
                            {r.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {visibleContacts.length === 0 && (
                <div className="text-center text-xs text-gray-500 py-6">
                  Is filter me koi contact nahi mila. &ldquo;All&rdquo; tab check karein ya search badlein.
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-gray-800">
              <div className="space-y-1">
                <span className="text-xs text-gray-300 font-bold block">
                  Selected: <span className="text-emerald-400">{selectedPhones.size}</span> contacts
                </span>
                <label className="flex items-center gap-2 text-[11px] text-gray-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={alsoAddToCrm}
                    onChange={(e) => setAlsoAddToCrm(e.target.checked)}
                    className="rounded border-gray-700 text-emerald-500 focus:ring-emerald-500"
                  />
                  <span>Inhe Sales CRM (/crm) me bhi daalein (Sirf Active Buyers ke liye)</span>
                </label>
              </div>
              <button
                type="button"
                disabled={isSaving || selectedPhones.size === 0}
                onClick={handleSaveSelectedToCrm}
                className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold rounded-xl text-xs shadow-lg disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Users size={14} />}
                <span>
                  {alsoAddToCrm ? `Contacts + CRM Me Save (${selectedPhones.size})` : `Contacts Database Me Save (${selectedPhones.size})`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
