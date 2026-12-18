import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Trophy, Sparkles, RefreshCw, Copy, Video, Megaphone, TrendingUp } from 'lucide-react';
import api from '../../services/api';

export default function WinningPostAdvisorPanel({ workspaceId = 'main', compact = false }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshingAi, setRefreshingAi] = useState(false);

  const loadAdvisor = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshingAi(true);
    else setLoading(true);
    try {
      const res = await api.get('/intelligence/winning-posts', {
        params: { workspaceId, ai: '1' }
      });
      setData(res.data);
    } catch (err) {
      console.error('Winning Post Advisor load error:', err);
      toast.error(err.response?.data?.message || 'Winning Post Advisor load nahi ho paya');
    } finally {
      setLoading(false);
      setRefreshingAi(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    loadAdvisor(false);
  }, [loadAdvisor]);

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-[#0e1018] border border-gray-800 text-center text-xs text-gray-400">
        Analyzing Top-Converting Posts, Reels &amp; Leads...
      </div>
    );
  }

  const summary = data?.summary || {};
  const winners = data?.topWinningPosts || [];
  const nextWeekPosts = data?.nextWeekPosts || [];
  const nextWeekMetaAds = data?.nextWeekMetaAds || [];

  const copyText = (text, label = 'Copied!') => {
    navigator.clipboard?.writeText(text || '');
    toast.success(label);
  };

  return (
    <div className={`space-y-4 ${compact ? 'text-xs' : ''}`}>
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-gradient-to-r from-amber-950/35 via-[#10131e] to-purple-950/35 border border-amber-500/30 rounded-2xl p-4">
        <div>
          <div className="flex items-center gap-2">
            <Trophy size={17} className="text-amber-400" />
            <h2 className={`${compact ? 'text-sm' : 'text-lg'} font-black text-white`}>
              Closed-Loop Winning Post &amp; Meta Ad Advisor
            </h2>
          </div>
          <p className="text-[11px] text-gray-400 mt-0.5">
            Track karta hai kaunsi IG Reel/Post sabse zyada <strong>Hot Leads &amp; Converted Bills</strong> laayi — aur agle hafte ke AI Reels + Local Ads banata hai.
          </p>
        </div>

        <button
          type="button"
          disabled={refreshingAi}
          onClick={() => loadAdvisor(true)}
          className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw size={12} className={refreshingAi ? 'animate-spin' : ''} />
          <span>{refreshingAi ? 'AI Thinking...' : '✨ Refresh AI Plan'}</span>
        </button>
      </div>

      {/* Attribution Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-[#0b0d14] border border-gray-800 rounded-2xl p-3">
          <div className="text-[10px] text-gray-400 font-bold">Tracked Posts / Reels</div>
          <div className="text-lg font-black text-white font-mono">{summary.totalTrackedPosts || 0}</div>
        </div>
        <div className="bg-[#0b0d14] border border-pink-500/30 rounded-2xl p-3">
          <div className="text-[10px] text-pink-300 font-bold">Post Auto-DMs</div>
          <div className="text-lg font-black text-white font-mono">{summary.totalPostDms || 0}</div>
        </div>
        <div className="bg-[#0b0d14] border border-rose-500/30 rounded-2xl p-3">
          <div className="text-[10px] text-rose-300 font-bold">Hot IG Leads</div>
          <div className="text-lg font-black text-white font-mono">{summary.totalPostHotLeads || 0}</div>
        </div>
        <div className="bg-[#0b0d14] border border-emerald-500/30 rounded-2xl p-3">
          <div className="text-[10px] text-emerald-300 font-bold">Attributed Sales</div>
          <div className="text-lg font-black text-emerald-300 font-mono">
            ₹{Number(summary.totalAttributedRevenue || 0).toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {/* AI Pattern Insight */}
      {data?.winningPatternSummary && (
        <div className="p-3.5 rounded-2xl bg-purple-950/30 border border-purple-500/35 text-xs text-purple-100 flex items-start gap-2.5">
          <Sparkles size={16} className="text-purple-300 shrink-0 mt-0.5" />
          <div>
            <span className="font-black text-purple-200 block mb-0.5">🧠 Why It Worked (AI Finding):</span>
            {data.winningPatternSummary}
          </div>
        </div>
      )}

      {/* Top Winning Posts Leaderboard */}
      {winners.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
            <TrendingUp size={14} /> Top Performing Posts &amp; Reels (By Leads &amp; Revenue)
          </div>
          <div className={`grid grid-cols-1 ${compact ? '' : 'md:grid-cols-3'} gap-2.5`}>
            {winners.slice(0, 3).map((wp, idx) => (
              <div key={wp.id} className="bg-[#0b0d14] border border-gray-800 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    #{idx + 1} Winner • {wp.mediaType}
                  </span>
                  <span className="text-[10px] font-mono text-emerald-300 font-bold">
                    Score {wp.winningScore}
                  </span>
                </div>
                <p className="text-[11px] text-gray-200 line-clamp-2 font-medium">{wp.caption}</p>
                <div className="grid grid-cols-4 gap-1 text-center bg-black/50 rounded-xl p-1.5 text-[10px]">
                  <div>
                    <div className="font-black text-white">{wp.dmsTriggered}</div>
                    <div className="text-gray-500">DMs</div>
                  </div>
                  <div>
                    <div className="font-black text-rose-300">{wp.hotLeads}</div>
                    <div className="text-gray-500">Hot</div>
                  </div>
                  <div>
                    <div className="font-black text-emerald-300">{wp.convertedBills}</div>
                    <div className="text-gray-500">Bills</div>
                  </div>
                  <div>
                    <div className="font-black text-amber-300">₹{wp.attributedRevenue}</div>
                    <div className="text-gray-500">Rev</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Next Week's AI Reel & Post Suggestions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-black text-white flex items-center gap-1.5">
            <Video size={14} className="text-pink-400" /> Next Week&apos;s Winning IG Reel &amp; Post Ideas
          </span>
          <Link to="/ai-video/dashboard" className="text-[11px] font-bold text-purple-300 hover:text-white">
            Open AI Video Studio →
          </Link>
        </div>
        <div className={`grid grid-cols-1 ${compact ? '' : 'md:grid-cols-3'} gap-2.5`}>
          {nextWeekPosts.map((idea, idx) => (
            <div key={idx} className="bg-[#0b0d14] border border-gray-800 rounded-2xl p-3 space-y-2 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold text-pink-300 bg-pink-950/50 border border-pink-500/30 px-2 py-0.5 rounded-full">
                    {idea.format}
                  </span>
                  <span className="text-[10px] font-mono text-amber-300">DM: “{idea.ctaKeyword}”</span>
                </div>
                <div className="font-black text-xs text-white">{idea.title}</div>
                <div className="text-[11px] text-cyan-200 font-semibold">Hook: {idea.hook}</div>
                <p className="text-[11px] text-gray-400 whitespace-pre-line">{idea.caption}</p>
              </div>
              <div className="pt-2 border-t border-gray-800/80 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => copyText(idea.caption, 'Reel Caption Copied!')}
                  className="px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Copy size={11} /> Copy Caption
                </button>
                <Link
                  to="/ai-video/dashboard"
                  className="px-2.5 py-1 rounded-lg bg-purple-600/25 border border-purple-500/40 text-purple-200 text-[10px] font-bold"
                >
                  Make Reel →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Next Week's Hyper-Local Meta Ad Suggestions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-black text-white flex items-center gap-1.5">
            <Megaphone size={14} className="text-blue-400" /> Recommended Local Meta Ads (Next Week)
          </span>
          <Link to="/campaigns" className="text-[11px] font-bold text-blue-300 hover:text-white">
            Launch Meta Ad →
          </Link>
        </div>
        <div className={`grid grid-cols-1 ${compact ? '' : 'md:grid-cols-2'} gap-2.5`}>
          {nextWeekMetaAds.map((ad, idx) => (
            <div key={idx} className="bg-[#0b0d14] border border-blue-500/30 rounded-2xl p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-white">{ad.headline}</span>
                <span className="text-[10px] font-bold text-blue-300 bg-blue-950/60 border border-blue-500/30 px-2 py-0.5 rounded-full">
                  📍 {ad.targetCity} ({ad.recommendedRadiusKm} km)
                </span>
              </div>
              <p className="text-[11px] text-gray-300">{ad.primaryText}</p>
              <div className="pt-1 flex items-center justify-between">
                <span className="text-[10px] text-emerald-300 font-bold">CTA: {ad.cta}</span>
                <button
                  type="button"
                  onClick={() => copyText(`${ad.headline}\n\n${ad.primaryText}`, 'Meta Ad Copy Copied!')}
                  className="px-2.5 py-1 rounded-lg bg-blue-600/25 border border-blue-500/40 text-blue-200 text-[10px] font-bold cursor-pointer"
                >
                  Copy Ad Text
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
