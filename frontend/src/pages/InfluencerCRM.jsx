import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import toast from 'react-hot-toast';
import { Plus, Trash2, ExternalLink, X, ArrowLeft, Sparkles, Copy } from 'lucide-react';

export default function InfluencerCRM() {
  const [activeTab, setActiveTab] = useState('Brand');
  const [deals, setDeals] = useState([]);
  const [selectedDeals, setSelectedDeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userProfile, setUserProfile] = useState(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showMediaKitModal, setShowMediaKitModal] = useState(false);
  const [newDeal, setNewDeal] = useState({
    brandName: '',
    igHandle: '',
    budget: '',
    deliverables: '',
    negotiationSummary: '',
    type: 'Brand'
  });

  const loadDeals = async () => {
    setLoading(true);
    try {
      const res = await api.get('/users/profile');
      const u = res.data?.user || res.data?.data || res.data;
      setUserProfile(u || null);
      const savedDeals = Array.isArray(u?.digitalCardConfig?.creatorDeals)
        ? u.digitalCardConfig.creatorDeals
        : [];
      setDeals(savedDeals);
    } catch (err) {
      toast.error('Creator deals load karne me error aaya.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDeals();
  }, []);

  const persistDeals = async (nextDeals, successMsg) => {
    setDeals(nextDeals);
    setSaving(true);
    try {
      await api.put('/users/profile', {
        digitalCardConfig: {
          ...(userProfile?.digitalCardConfig || {}),
          creatorDeals: nextDeals
        }
      });
      if (successMsg) toast.success(successMsg);
    } catch (err) {
      toast.error('Database me save nahi ho paya.');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = (id, action) => {
    const nextStatus = action === 'accept' ? 'Accepted & Contract Sent' : 'Rejected';
    const updatedDeals = deals.map((deal) =>
      deal.id === id ? { ...deal, status: nextStatus } : deal
    );
    persistDeals(updatedDeals, `Deal ${action === 'accept' ? 'Accepted ✅' : 'Rejected'}`);
  };

  const handleDeleteDeal = (id) => {
    const updatedDeals = deals.filter((d) => d.id !== id);
    persistDeals(updatedDeals, 'Deal deleted.');
  };

  const handleAddDeal = async (e) => {
    e.preventDefault();
    if (!newDeal.brandName.trim()) return;
    const item = {
      id: `deal_${Date.now()}`,
      brandName: newDeal.brandName.trim(),
      igHandle: newDeal.igHandle.trim() || '@brand',
      budget: newDeal.budget.trim() || 'Barter / TBD',
      deliverables: newDeal.deliverables.trim() || '1 Instagram Reel + Story',
      negotiationSummary: newDeal.negotiationSummary.trim() || 'New collaboration inquiry.',
      status: 'Pending Approval',
      type: newDeal.type || activeTab,
      createdAt: new Date().toISOString()
    };
    setShowAddModal(false);
    setNewDeal({ brandName: '', igHandle: '', budget: '', deliverables: '', negotiationSummary: '', type: activeTab });
    await persistDeals([item, ...deals], 'New Brand / Collab deal saved! 🤝');
  };

  const toggleSelectDeal = (id) => {
    if (selectedDeals.includes(id)) {
      setSelectedDeals(selectedDeals.filter((dealId) => dealId !== id));
    } else {
      setSelectedDeals([...selectedDeals, id]);
    }
  };

  const selectAll = () => {
    const filtered = deals.filter((deal) => deal.type === activeTab && deal.status === 'Pending Approval');
    if (selectedDeals.length === filtered.length) {
      setSelectedDeals([]);
    } else {
      setSelectedDeals(filtered.map((d) => d.id));
    }
  };

  const handleBulkAction = (action) => {
    const confirmMsg =
      action === 'accept'
        ? `Are you sure you want to Accept ${selectedDeals.length} collaborations?`
        : `Send bulk rejection for ${selectedDeals.length} items?`;

    if (window.confirm(confirmMsg)) {
      const updatedDeals = deals.map((deal) => {
        if (selectedDeals.includes(deal.id)) {
          return { ...deal, status: action === 'accept' ? 'Accepted' : 'Rejected via Bulk' };
        }
        return deal;
      });
      setSelectedDeals([]);
      persistDeals(updatedDeals, 'Bulk action saved!');
    }
  };

  const filteredDeals = deals.filter((deal) => deal.type === activeTab);
  const pendingCount = deals.filter((d) => d.type === activeTab && d.status === 'Pending Approval').length;
  const mediaKitUrl = `${window.location.origin}/card/${userProfile?._id || 'me'}`;

  return (
    <div className="min-h-screen bg-[#07070c] text-gray-200 p-4 md:p-6 pb-20">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div className="flex items-center gap-3">
            <Link
              to="/mobile"
              className="p-2 rounded-xl bg-[#101018] border border-gray-800 text-gray-300 hover:text-white"
              title="Back to Mobile App"
            >
              <ArrowLeft size={16} />
            </Link>
            <div>
              <h1 className="text-xl md:text-2xl font-black text-white">Creator Collabs &amp; Brand Deals CRM</h1>
              <p className="text-xs text-gray-400">
                Manage sponsorships, barter deals &amp; deliverables ({deals.length} saved in MongoDB)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMediaKitModal(true)}
              className="px-3.5 py-2 bg-[#141420] border border-purple-500/40 text-purple-200 hover:text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <Sparkles size={14} /> Media Kit
            </button>
            <button
              type="button"
              onClick={() => {
                setNewDeal((prev) => ({ ...prev, type: activeTab }));
                setShowAddModal(true);
              }}
              className="px-3.5 py-2 bg-gradient-to-r from-amber-500 to-orange-500 text-black rounded-xl text-xs font-black flex items-center gap-1"
            >
              <Plus size={14} /> Add Deal
            </button>
          </div>
        </div>

        {/* Summary Banner */}
        <div className="bg-blue-950/30 border border-blue-500/30 text-blue-200 p-4 rounded-2xl flex justify-between items-center">
          <div>
            <h3 className="font-bold text-sm md:text-base">
              {pendingCount} pending {activeTab} request{pendingCount === 1 ? '' : 's'}
            </h3>
            <p className="text-xs text-blue-300/80">Accept, reject ya naye PR/Brand inquiries yahan track karein.</p>
          </div>
          {saving && <span className="text-xs font-mono text-amber-300">Saving...</span>}
        </div>

        <div className="flex space-x-4 border-b border-gray-800 pb-px text-sm">
          <button
            onClick={() => setActiveTab('Brand')}
            className={`pb-3 px-2 font-bold transition-all ${
              activeTab === 'Brand' ? 'text-amber-400 border-b-2 border-amber-400' : 'text-gray-400 hover:text-white'
            }`}
          >
            Paid Brand Deals 💰
          </button>
          <button
            onClick={() => setActiveTab('Collab')}
            className={`pb-3 px-2 font-bold transition-all ${
              activeTab === 'Collab' ? 'text-purple-400 border-b-2 border-purple-400' : 'text-gray-400 hover:text-white'
            }`}
          >
            Collaborations 🤝
          </button>
        </div>

        {activeTab === 'Collab' && pendingCount > 0 && (
          <div className="bg-[#101018] p-3 rounded-xl border border-gray-800 flex items-center gap-3 text-xs">
            <button onClick={selectAll} className="font-bold text-gray-300 hover:text-white px-2 py-1">
              {selectedDeals.length === pendingCount ? 'Deselect All' : 'Select All'}
            </button>
            <span className="text-gray-600">|</span>
            <span className="font-bold text-purple-300">{selectedDeals.length} Selected</span>
            <div className="ml-auto flex gap-2">
              <button
                onClick={() => handleBulkAction('reject')}
                disabled={selectedDeals.length === 0}
                className="px-3 py-1.5 bg-red-950/60 border border-red-500/40 text-red-300 font-bold rounded-lg disabled:opacity-40"
              >
                Bulk Reject
              </button>
              <button
                onClick={() => handleBulkAction('accept')}
                disabled={selectedDeals.length === 0}
                className="px-3 py-1.5 bg-emerald-600 text-white font-bold rounded-lg disabled:opacity-40"
              >
                Bulk Accept
              </button>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {loading ? (
            <div className="p-10 text-center text-xs text-gray-400">Loading creator deals...</div>
          ) : filteredDeals.length === 0 ? (
            <div className="bg-[#101018] border border-gray-800 rounded-2xl p-8 text-center space-y-3">
              <div className="text-sm font-bold text-white">Abhi koi {activeTab} deal saved nahi hai</div>
              <p className="text-xs text-gray-400">"+ Add Deal" par tap karke brand inquiry ya barter collab add karein.</p>
              <button
                type="button"
                onClick={() => {
                  setNewDeal((prev) => ({ ...prev, type: activeTab }));
                  setShowAddModal(true);
                }}
                className="px-4 py-2 bg-amber-500 text-black font-black text-xs rounded-xl"
              >
                + Add First {activeTab} Deal
              </button>
            </div>
          ) : (
            filteredDeals.map((deal) => (
              <div
                key={deal.id}
                className={`bg-[#101018] p-5 rounded-2xl border transition-colors ${
                  selectedDeals.includes(deal.id) ? 'border-purple-500 ring-1 ring-purple-500/40' : 'border-gray-800'
                }`}
              >
                <div className="flex justify-between items-start gap-3">
                  <div className="flex items-start gap-3">
                    {activeTab === 'Collab' && deal.status === 'Pending Approval' && (
                      <input
                        type="checkbox"
                        checked={selectedDeals.includes(deal.id)}
                        onChange={() => toggleSelectDeal(deal.id)}
                        className="mt-1.5 w-4 h-4 cursor-pointer accent-purple-500"
                      />
                    )}
                    <div>
                      <h2 className="text-lg font-bold text-white">
                        {deal.brandName} <span className="text-xs text-blue-400 ml-1">{deal.igHandle}</span>
                      </h2>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Status:{' '}
                        <span
                          className={`font-bold ${
                            deal.status?.includes('Accepted')
                              ? 'text-emerald-400'
                              : deal.status?.includes('Rejected')
                                ? 'text-rose-400'
                                : 'text-amber-400'
                          }`}
                        >
                          {deal.status}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-black text-emerald-400">{deal.budget}</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteDeal(deal.id)}
                      className="p-1.5 text-gray-500 hover:text-red-400"
                      title="Delete Deal"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="bg-black/50 border border-gray-800 p-3 rounded-xl">
                    <div className="text-[10px] font-bold text-gray-400 uppercase mb-1">Deliverables</div>
                    <p className="text-gray-200">{deal.deliverables}</p>
                  </div>
                  <div className="bg-blue-950/20 border border-blue-500/20 p-3 rounded-xl">
                    <div className="text-[10px] font-bold text-blue-300 uppercase mb-1">Negotiation Summary</div>
                    <p className="text-blue-100/90 leading-relaxed">{deal.negotiationSummary}</p>
                  </div>
                </div>

                {deal.status === 'Pending Approval' && (
                  <div className="mt-4 flex gap-3 text-xs">
                    <button
                      onClick={() => handleAction(deal.id, 'accept')}
                      className="flex-1 bg-emerald-600 text-white py-2.5 rounded-xl font-bold hover:bg-emerald-500 transition"
                    >
                      ✓ Accept Deal
                    </button>
                    <button
                      onClick={() => handleAction(deal.id, 'reject')}
                      className="flex-1 bg-red-950/60 border border-red-500/40 text-red-300 py-2.5 rounded-xl font-bold hover:bg-red-900/50 transition"
                    >
                      ✕ Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Add Brand / Collab Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#101018] border border-amber-500/40 rounded-3xl p-5 max-w-md w-full space-y-3 relative">
            <button onClick={() => setShowAddModal(false)} className="absolute top-4 right-4 text-gray-400 hover:text-white">
              <X size={16} />
            </button>
            <h3 className="text-sm font-black text-white">Add Creator / Brand Deal</h3>
            <form onSubmit={handleAddDeal} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewDeal({ ...newDeal, type: 'Brand' })}
                  className={`py-2 rounded-xl font-bold border ${
                    newDeal.type === 'Brand' ? 'bg-amber-500 text-black border-amber-400' : 'bg-black border-gray-800 text-gray-400'
                  }`}
                >
                  Paid Brand Deal
                </button>
                <button
                  type="button"
                  onClick={() => setNewDeal({ ...newDeal, type: 'Collab' })}
                  className={`py-2 rounded-xl font-bold border ${
                    newDeal.type === 'Collab' ? 'bg-purple-600 text-white border-purple-500' : 'bg-black border-gray-800 text-gray-400'
                  }`}
                >
                  Barter / Collab
                </button>
              </div>
              <input
                type="text"
                required
                placeholder="Brand / Creator Name (e.g. Boat Lifestyle)"
                value={newDeal.brandName}
                onChange={(e) => setNewDeal({ ...newDeal, brandName: e.target.value })}
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="IG Handle (@brand)"
                  value={newDeal.igHandle}
                  onChange={(e) => setNewDeal({ ...newDeal, igHandle: e.target.value })}
                  className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white"
                />
                <input
                  type="text"
                  placeholder="Budget (e.g. ₹15,000)"
                  value={newDeal.budget}
                  onChange={(e) => setNewDeal({ ...newDeal, budget: e.target.value })}
                  className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-emerald-300"
                />
              </div>
              <input
                type="text"
                placeholder="Deliverables (e.g. 1 Reel + 2 Stories)"
                value={newDeal.deliverables}
                onChange={(e) => setNewDeal({ ...newDeal, deliverables: e.target.value })}
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white"
              />
              <textarea
                rows={3}
                placeholder="Negotiation / Terms notes..."
                value={newDeal.negotiationSummary}
                onChange={(e) => setNewDeal({ ...newDeal, negotiationSummary: e.target.value })}
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white"
              />
              <button type="submit" className="w-full py-2.5 bg-amber-500 text-black font-black rounded-xl">
                Save Deal to MongoDB ✅
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Shareable Media Kit Modal */}
      {showMediaKitModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#101018] border border-purple-500/40 rounded-3xl p-5 max-w-sm w-full space-y-3 relative">
            <button onClick={() => setShowMediaKitModal(false)} className="absolute top-4 right-4 text-gray-400 hover:text-white">
              <X size={16} />
            </button>
            <h3 className="text-sm font-black text-white">Creator Media Kit &amp; Rate Card</h3>
            <p className="text-xs text-gray-400">
              Brands ko apna live Digital Card &amp; Portfolio link bhejein:
            </p>
            <div className="bg-black border border-gray-800 rounded-xl p-3 text-[11px] font-mono text-emerald-300 break-all">
              {mediaKitUrl}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(mediaKitUrl);
                  toast.success('Media Kit link copied!');
                }}
                className="py-2 rounded-xl bg-gray-900 border border-gray-700 text-white font-bold flex items-center justify-center gap-1"
              >
                <Copy size={13} /> Copy Link
              </button>
              <Link
                to={`/card/${userProfile?._id || 'me'}`}
                className="py-2 rounded-xl bg-purple-600 text-white font-bold flex items-center justify-center gap-1"
              >
                Open <ExternalLink size={13} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
