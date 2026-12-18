import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  Flame,
  Moon,
  Crown,
  Eye,
  Users,
  Gift,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  ExternalLink,
  Copy
} from 'lucide-react';
import api from '../../services/api';

const SEGMENT_META = {
  all: { label: 'All 360°', color: 'border-gray-700 text-gray-200 bg-gray-900', icon: Users },
  hot_lead: { label: '🔥 Hot Leads', color: 'border-rose-500/40 text-rose-300 bg-rose-950/40', icon: Flame },
  sleepy_winback: { label: '💤 Sleepy Win-Back', color: 'border-amber-500/40 text-amber-300 bg-amber-950/40', icon: Moon },
  repeat_vip: { label: '👑 Repeat VIP', color: 'border-emerald-500/40 text-emerald-300 bg-emerald-950/40', icon: Crown },
  window_shopper: { label: '👀 Curious', color: 'border-cyan-500/40 text-cyan-300 bg-cyan-950/40', icon: Eye }
};

export default function BuyerRadarPanel({ workspaceId = 'main', compact = false }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [segmentFilter, setSegmentFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [discountType, setDiscountType] = useState('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState(10);
  const [triggeringKey, setTriggeringKey] = useState('');
  const [lastTriggeredResult, setLastTriggeredResult] = useState(null);

  const loadRadar = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/intelligence/buyer-radar', { params: { workspaceId } });
      setData(res.data);
    } catch (err) {
      console.error('Buyer Radar load error:', err);
      toast.error(err.response?.data?.message || 'Buyer Radar load nahi ho paya');
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    loadRadar();
  }, [loadRadar]);

  const handleTriggerOffer = async (buyer) => {
    setTriggeringKey(buyer.key);
    try {
      const res = await api.post('/intelligence/trigger-action', {
        leadId: buyer.leadId,
        phone: buyer.phone,
        buyerName: buyer.name,
        discountType,
        discountValue: Number(discountValue || buyer.suggestedDiscount || 10),
        workspaceId
      });
      setLastTriggeredResult({ buyerName: buyer.name, ...res.data });
      if (res.data?.sentViaApi) {
        toast.success(res.data.message || `Coupon ${res.data.coupon?.code} bhej diya gaya!`);
      } else {
        toast.success(`Coupon ${res.data?.coupon?.code} ban gaya! WhatsApp par bhejein.`);
        if (res.data?.waMeUrl && typeof window !== 'undefined') {
          window.open(res.data.waMeUrl, '_blank', 'noopener,noreferrer');
        }
      }
      loadRadar();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Offer send fail hua');
    } finally {
      setTriggeringKey('');
    }
  };

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-[#0e1018] border border-gray-800 text-center text-xs text-gray-400">
        Loading Buyer 360° Intent Radar...
      </div>
    );
  }

  const summary = data?.summary || {
    total360Profiles: 0,
    hotLeads: 0,
    sleepyWinback: 0,
    repeatVip: 0,
    windowShoppers: 0,
    avgIntentScore: 0
  };
  const topKeywords = data?.topInterestKeywords || [];
  const allBuyers = data?.buyers || [];

  const filteredBuyers = allBuyers.filter((b) => {
    const matchSeg = segmentFilter === 'all' || b.segment === segmentFilter;
    const q = searchTerm.trim().toLowerCase();
    const matchQuery =
      !q ||
      (b.name || '').toLowerCase().includes(q) ||
      (b.phone || '').toLowerCase().includes(q) ||
      (b.interestTags || []).some((t) => t.toLowerCase().includes(q));
    return matchSeg && matchQuery;
  });

  const displayList = compact ? filteredBuyers.slice(0, 30) : filteredBuyers.slice(0, 60);

  return (
    <div className={`space-y-4 ${compact ? 'text-xs' : ''}`}>
      {/* Header + Quick Offer Config */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-gradient-to-r from-rose-950/30 via-[#10131e] to-amber-950/30 border border-rose-500/25 rounded-2xl p-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-amber-400" />
            <h2 className={`${compact ? 'text-sm' : 'text-lg'} font-black text-white`}>
              Customer 360° Intent Radar &amp; Auto-Winback
            </h2>
          </div>
          <p className="text-[11px] text-gray-400 mt-0.5">
            RFM Scoring ({summary.avgIntentScore}/100 avg intent) — aaj ke Hot Buyers &amp; Sleepy Customers ko 1-tap dynamic Coupon bhejein.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-[#090b10] border border-gray-700 rounded-xl px-2.5 py-1.5 text-[11px]">
            <Gift size={13} className="text-amber-400" />
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value)}
              className="bg-transparent text-white font-bold outline-none"
            >
              <option value="PERCENTAGE" className="bg-[#111]">% OFF</option>
              <option value="FLAT_AMOUNT" className="bg-[#111]">₹ OFF</option>
            </select>
            <input
              type="number"
              min="1"
              max="5000"
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="w-14 bg-black border border-gray-700 rounded-lg px-1.5 py-0.5 text-center text-emerald-300 font-bold outline-none"
            />
          </div>
          <button
            type="button"
            onClick={loadRadar}
            className="px-3 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
      </div>

      {/* Segment Filter Pills + Live Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {[
          { id: 'all', count: summary.total360Profiles },
          { id: 'hot_lead', count: summary.hotLeads },
          { id: 'sleepy_winback', count: summary.sleepyWinback },
          { id: 'repeat_vip', count: summary.repeatVip },
          { id: 'window_shopper', count: summary.windowShoppers }
        ].map((item) => {
          const meta = SEGMENT_META[item.id];
          const active = segmentFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSegmentFilter(item.id)}
              className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                active ? `${meta.color} ring-1 ring-white/30 shadow-md` : 'bg-[#0b0d14] border-gray-800 text-gray-400 hover:border-gray-700'
              }`}
            >
              <div className="text-[10px] font-bold truncate">{meta.label}</div>
              <div className="text-lg font-black text-white font-mono mt-0.5">{item.count}</div>
            </button>
          );
        })}
      </div>

      {/* Top Product Interest Keywords Detected Across Buyer Chats */}
      {topKeywords.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 bg-[#0b0d14] border border-gray-800 rounded-2xl px-3.5 py-2.5">
          <span className="text-[10px] font-black uppercase text-amber-300 mr-1">🔥 High-Demand Products:</span>
          {topKeywords.map((kw) => (
            <button
              key={kw.keyword}
              type="button"
              onClick={() => setSearchTerm(kw.keyword)}
              className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-200 hover:bg-amber-500/20"
            >
              {kw.keyword} ({kw.count})
            </button>
          ))}
        </div>
      )}

      {/* Coupon Created Preview Banner (when WhatsApp API is not connected) */}
      {lastTriggeredResult?.coupon && (
        <div className="p-3 rounded-2xl bg-emerald-950/35 border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-black text-emerald-300">🎟️ Coupon Ready for {lastTriggeredResult.buyerName}: </span>
            <span className="font-mono font-black text-white bg-black/50 px-2 py-0.5 rounded">
              {lastTriggeredResult.coupon.code}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(lastTriggeredResult.messageText || '');
                toast.success('Offer message copied!');
              }}
              className="px-2.5 py-1 rounded-lg bg-gray-800 text-gray-200 text-[11px] font-bold flex items-center gap-1"
            >
              <Copy size={12} /> Copy Text
            </button>
            {lastTriggeredResult.waMeUrl && (
              <a
                href={lastTriggeredResult.waMeUrl}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black text-[11px] font-black flex items-center gap-1"
              >
                <ExternalLink size={12} /> Open WhatsApp
              </a>
            )}
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative">
        <Search size={14} className="absolute left-3 top-2.5 text-gray-500" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search buyer name, phone, or interested product..."
          className="w-full bg-[#090b10] border border-gray-800 focus:border-rose-500 rounded-xl pl-9 pr-3 py-2 text-xs text-white outline-none"
        />
      </div>

      {/* Buyer 360 Cards */}
      {displayList.length === 0 ? (
        <div className="p-8 text-center rounded-2xl bg-[#0b0d14] border border-gray-800 text-xs text-gray-400">
          Is segment me abhi koi buyer record nahi hai. Jaise hi WhatsApp/IG chats ya bills aayenge, Customer 360° score auto-ban jayega!
        </div>
      ) : (
        <div className={`grid grid-cols-1 ${compact ? '' : 'lg:grid-cols-2'} gap-3`}>
          {displayList.map((buyer) => {
            const segMeta = SEGMENT_META[buyer.segment] || SEGMENT_META.window_shopper;
            return (
              <div
                key={buyer.key}
                className="bg-[#0b0d14] border border-gray-800 hover:border-gray-700 rounded-2xl p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-black text-sm text-white truncate">{buyer.name}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${segMeta.color}`}>
                        {segMeta.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-400 font-mono mt-0.5">
                      {buyer.phone} • {buyer.rfm?.recencyDays === 0 ? 'Today' : `${buyer.rfm?.recencyDays}d ago`}
                      {buyer.rfm?.monetaryValue > 0 ? ` • ₹${Number(buyer.rfm.monetaryValue).toLocaleString('en-IN')}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10px] text-gray-400 font-bold">Intent</div>
                    <div className={`text-base font-black font-mono ${buyer.intentScore >= 70 ? 'text-rose-400' : buyer.intentScore >= 45 ? 'text-amber-300' : 'text-gray-300'}`}>
                      {buyer.intentScore}/100
                    </div>
                  </div>
                </div>

                {/* Touchpoints & Interest Tags */}
                <div className="flex flex-wrap gap-1">
                  {(buyer.touchpoints || []).map((tp) => (
                    <span key={tp} className="text-[9px] font-bold px-2 py-0.5 rounded bg-blue-950/60 border border-blue-500/30 text-blue-300">
                      {tp}
                    </span>
                  ))}
                  {(buyer.interestTags || []).map((tg) => (
                    <span key={tg} className="text-[9px] font-bold px-2 py-0.5 rounded bg-purple-950/60 border border-purple-500/30 text-purple-200">
                      🏷️ {tg}
                    </span>
                  ))}
                </div>

                {buyer.lastMessagePreview && (
                  <p className="text-[11px] text-gray-400 italic line-clamp-1">“{buyer.lastMessagePreview}”</p>
                )}

                <div className="pt-2 border-t border-gray-800/80 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] text-emerald-300 font-semibold flex-1 min-w-[160px]">
                    💡 {buyer.nextBestAction}
                  </span>
                  {!buyer.isInstagramOnly && (
                    <button
                      type="button"
                      disabled={triggeringKey === buyer.key}
                      onClick={() => handleTriggerOffer(buyer)}
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 hover:opacity-95 text-black font-black text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Send size={12} />
                      <span>{triggeringKey === buyer.key ? 'Sending...' : `Send ${discountValue}${discountType === 'PERCENTAGE' ? '%' : '₹'} Coupon`}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
