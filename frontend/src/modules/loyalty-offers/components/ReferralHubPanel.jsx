import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  Gift,
  Share2,
  Copy,
  CheckCircle,
  Clock,
  Users,
  Save,
  RefreshCw,
  Send
} from 'lucide-react';
import loyaltyOffersApi from '../services/loyaltyOffersApi';

export default function ReferralHubPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [configForm, setConfigForm] = useState({
    enabled: true,
    discountType: 'FLAT_AMOUNT',
    discountValue: 100,
    rewardTrigger: 'ON_FIRST_REDEEM',
    headline: 'Dost ko Layein — Dono Ko Same Reward Milega!'
  });

  const loadReferrals = async () => {
    setLoading(true);
    try {
      const res = await loyaltyOffersApi.getReferrals();
      if (res.success) {
        setData(res);
        if (res.config) setConfigForm(res.config);
      }
    } catch (err) {
      console.error('Referrals load error:', err);
      toast.error('Referral details load nahi ho paaye');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReferrals();
  }, []);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await loyaltyOffersApi.updateReferralConfig(configForm);
      if (res.success) {
        toast.success(res.message || 'Referral settings saved!');
        loadReferrals();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save fail hua');
    } finally {
      setSaving(false);
    }
  };

  const copyText = (text, msg = 'Link copied!') => {
    navigator.clipboard?.writeText(text || '');
    toast.success(msg);
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-sm text-gray-500">
        Loading Double-Sided Referral Engine...
      </div>
    );
  }

  const stats = data?.stats || { totalReferrals: 0, bothRewarded: 0, pendingRedeem: 0 };
  const referrals = data?.referrals || [];
  const shareableCustomers = data?.shareableCustomers || [];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Explainer: Both Get Same Incentive */}
      <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 rounded-2xl p-5 sm:p-6 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 bg-white/20 px-3 py-1 rounded-full text-xs font-bold">
            <Gift className="w-3.5 h-3.5" /> Double-Sided Referral (Dono Ko Same Incentive)
          </div>
          <h2 className="text-xl font-black">रेफर एंड अर्न कंट्रोल सेंटर</h2>
          <p className="text-xs text-white/90 max-w-xl">
            Har customer ko unka personal referral link dein. Jab wo dost ko bhejte hain aur dost join/redeem karta hai, to <strong>naye aur purane dono customers ko same reward coupon</strong> milta hai — aur referrer ko turant notification bhi jata hai!
          </p>
        </div>
        <button
          type="button"
          onClick={loadReferrals}
          className="px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* Live Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white border border-gray-200 rounded-2xl p-4">
          <div className="text-xs font-bold text-gray-500">Total Friend Joins</div>
          <div className="text-2xl font-black text-gray-900 mt-1">{stats.totalReferrals}</div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-2xl p-4">
          <div className="text-xs font-bold text-emerald-700">✅ Both Rewarded</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{stats.bothRewarded}</div>
        </div>
        <div className="bg-white border border-amber-200 rounded-2xl p-4">
          <div className="text-xs font-bold text-amber-700">⏳ Joined (Pending Redeem)</div>
          <div className="text-2xl font-black text-amber-700 mt-1">{stats.pendingRedeem}</div>
        </div>
      </div>

      {/* Step 1: Configure Equal Incentive */}
      <form onSubmit={handleSaveConfig} className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-gray-900">1. सेटिंग्स: दोनों ग्राहकों को कितना बराबर इनाम दें?</h3>
          <label className="flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={configForm.enabled}
              onChange={(e) => setConfigForm({ ...configForm, enabled: e.target.checked })}
              className="rounded text-amber-500"
            />
            Referral Active
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-bold text-gray-600 block mb-1">Same Reward Type</label>
            <select
              value={configForm.discountType}
              onChange={(e) => setConfigForm({ ...configForm, discountType: e.target.value })}
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-gray-900 font-semibold"
            >
              <option value="FLAT_AMOUNT">₹ Flat Cash Discount (Dono ko)</option>
              <option value="PERCENTAGE">% Percentage Discount (Dono ko)</option>
            </select>
          </div>
          <div>
            <label className="font-bold text-gray-600 block mb-1">
              Incentive Value ({configForm.discountType === 'PERCENTAGE' ? '%' : '₹'})
            </label>
            <input
              type="number"
              min="1"
              value={configForm.discountValue}
              onChange={(e) => setConfigForm({ ...configForm, discountValue: Number(e.target.value) })}
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-gray-900 font-bold"
            />
          </div>
          <div>
            <label className="font-bold text-gray-600 block mb-1">Purane Customer ko Kab Mile?</label>
            <select
              value={configForm.rewardTrigger}
              onChange={(e) => setConfigForm({ ...configForm, rewardTrigger: e.target.value })}
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-gray-900 font-semibold"
            >
              <option value="ON_FIRST_REDEEM">Dost ke 1st Coupon Redeem par (Safe)</option>
              <option value="INSTANT_ON_JOIN">Link se Join hote hi Turant (Instant)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <input
            type="text"
            value={configForm.headline}
            onChange={(e) => setConfigForm({ ...configForm, headline: e.target.value })}
            placeholder="Headline e.g. Dost ko Layein — Dono ₹100 Paayein!"
            className="flex-1 border border-gray-300 rounded-xl px-3 py-2 text-xs text-gray-900"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 bg-gray-900 hover:bg-black text-white text-xs font-black rounded-xl flex items-center justify-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Referral Rule'}
          </button>
        </div>
      </form>

      {/* Step 2: Clear Share Bar — Kahan Se Customer ko Bhejein */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-3 shadow-sm">
        <div>
          <h3 className="text-sm font-black text-gray-900 flex items-center gap-2">
            <Share2 className="w-4 h-4 text-amber-500" />
            <span>2. ग्राहकों को उनका पर्सनल रेफरल लिंक कहाँ से भेजें?</span>
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Har customer ke paas unke Digital Pass (`/pass/phone`) me bhi ye link automatic dikhta hai — ya aap seedhe yahan se 1-tap WhatsApp par bhej sakte hain:
          </p>
        </div>

        {shareableCustomers.length === 0 ? (
          <div className="p-4 rounded-xl bg-gray-50 text-xs text-gray-500 text-center">
            Abhi koi loyalty customer registered nahi hai. Pehle <strong>स्टैम्प कार्ड्स</strong> ya <strong>पास डिस्पैच</strong> se customer add karein.
          </div>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {shareableCustomers.slice(0, 20).map((c) => (
              <div key={c.id} className="p-3 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-gray-50/70">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-900">{c.name} <span className="font-mono text-gray-500">({c.phone})</span></div>
                  <div className="text-[11px] text-amber-700 font-mono truncate">Code: {c.referralCode} • {c.referralLink}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => copyText(c.referralLink, `${c.name} ka referral link copy ho gaya!`)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy Link
                  </button>
                  <a
                    href={c.whatsappInviteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1"
                  >
                    <Send className="w-3 h-3" /> WhatsApp Bhejein
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Step 3: Live Tracking — Kisne Kiske Link Se Start Kiya */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-3 shadow-sm">
        <h3 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <Users className="w-4 h-4 text-emerald-600" />
          <span>3. लाइव रेफरल ट्रैकर (किसने किसके लिंक से जॉइन किया)</span>
        </h3>

        {referrals.length === 0 ? (
          <div className="p-6 text-center text-xs text-gray-500 bg-gray-50 rounded-xl">
            Jaise hi koi naya dost kisi customer ke referral link se register karega, uska naam, coupon code aur reward status yahan turant dikhega!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-gray-500 bg-gray-50 border-b border-gray-200 uppercase text-[10px]">
                <tr>
                  <th className="p-2.5">Purana Customer (Referrer)</th>
                  <th className="p-2.5">Naya Dost (Joined Via Link)</th>
                  <th className="p-2.5">Friend Coupon</th>
                  <th className="p-2.5">Referrer Reward Coupon</th>
                  <th className="p-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {referrals.map((r) => (
                  <tr key={r._id}>
                    <td className="p-2.5 font-bold text-gray-900">
                      {r.referrerName}
                      <span className="block text-[10px] text-gray-500 font-mono">{r.referrerPhone}</span>
                    </td>
                    <td className="p-2.5 font-bold text-gray-800">
                      {r.refereeName}
                      <span className="block text-[10px] text-gray-500 font-mono">{r.refereePhone}</span>
                    </td>
                    <td className="p-2.5 font-mono text-purple-700 font-bold">{r.welcomeCouponCode || '—'}</td>
                    <td className="p-2.5 font-mono text-emerald-700 font-bold">{r.referrerRewardCouponCode || 'Pending 1st Redeem'}</td>
                    <td className="p-2.5">
                      {r.status === 'BOTH_REWARDED' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                          <CheckCircle className="w-3 h-3" /> Both Rewarded
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                          <Clock className="w-3 h-3" /> Joined (Pending Visit)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
