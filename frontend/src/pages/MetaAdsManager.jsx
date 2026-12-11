import React, { useState, useEffect, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import api from '../services/api';
import { toast } from 'react-hot-toast';
import { DollarSign, Users, Loader, PlusCircle, Sparkles, RefreshCw, TrendingUp, ArrowLeft } from 'lucide-react';
import MetaConnectButton from '../components/MetaConnectButton';

const MetaAdsManager = () => {
  const location = useLocation();
  const [workspaceId, setWorkspaceId] = useState(() => {
    const q = new URLSearchParams(location.search).get('ws');
    return q || localStorage.getItem('dealclose_active_workspace') || 'main';
  });
  const [workspaces, setWorkspaces] = useState([{ id: 'main', name: 'DealClose AI (Main)' }]);
  const [adAccounts, setAdAccounts] = useState([]);
  const [availablePages, setAvailablePages] = useState([]);
  const [selectedAdAccountId, setSelectedAdAccountId] = useState('');
  const [selectedPageId, setSelectedPageId] = useState('');
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [loadingAudience, setLoadingAudience] = useState(false);
  const [savingSelection, setSavingSelection] = useState(false);
  const [analytics, setAnalytics] = useState({ adSpend: 0, leads: 0, costPerLead: 0, roiPercent: 0, roas: 0 });

  // Form state for creating a new audience
  const [audienceName, setAudienceName] = useState('');
  const [leadStatus, setLeadStatus] = useState('converted');

  const fetchMetaAdsData = useCallback(async () => {
    try {
      setLoadingAccounts(true);
      const wsQuery = encodeURIComponent(workspaceId || 'main');
      const [accRes, analyticsRes] = await Promise.all([
        api.get(`/meta-ads/accounts?workspaceId=${wsQuery}`),
        api.get(`/meta-ads/analytics?workspaceId=${wsQuery}`).catch(() => ({ data: {} })),
      ]);
      if (accRes.data?.success) {
        setAdAccounts(accRes.data.accounts || []);
        if (Array.isArray(accRes.data.workspaces) && accRes.data.workspaces.length > 0) {
          setWorkspaces(accRes.data.workspaces);
        }
        setSelectedAdAccountId(accRes.data.config?.adAccountId || accRes.data.accounts?.[0]?.id || '');
        setSelectedPageId(accRes.data.config?.pageId || '');
      }
      if (analyticsRes.data?.success && analyticsRes.data?.analytics) {
        setAnalytics(analyticsRes.data.analytics);
      } else {
        setAnalytics({ adSpend: 0, leads: 0, costPerLead: 0, roiPercent: 0, roas: 0 });
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to fetch Ad Accounts.');
    } finally {
      setLoadingAccounts(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    fetchMetaAdsData();
  }, [fetchMetaAdsData]);

  const handleSaveSelection = async () => {
    setSavingSelection(true);
    try {
      const matchedAcc = adAccounts.find((a) => a.id === selectedAdAccountId || a.account_id === selectedAdAccountId);
      const matchedPage = availablePages.find((p) => p.id === selectedPageId);
      const { data } = await api.post('/users/settings/meta-ads-select', {
        adAccountId: selectedAdAccountId,
        adAccountName: matchedAcc?.name,
        currency: matchedAcc?.currency || 'INR',
        pageId: selectedPageId,
        pageName: matchedPage?.name,
      });
      if (data?.success) {
        toast.success('Ad Account & Page selection saved!');
        fetchMetaAdsData();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save selection.');
    } finally {
      setSavingSelection(false);
    }
  };

  const handleCreateAudience = async (e) => {
    e.preventDefault();
    if (!audienceName.trim()) {
      toast.error('Please give your audience a name.');
      return;
    }
    setLoadingAudience(true);
    try {
      const { data } = await api.post('/meta-ads/create-audience', {
        audienceName,
        description: `Audience of ${leadStatus} leads from DealClose CRM`,
        leadStatus,
      });
      if (data.success) {
        toast.success(`Audience "${data.audienceName}" created with ${data.userCount} users! It will be available in your Meta Ads Manager shortly.`);
        setAudienceName('');
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to create audience.');
    } finally {
      setLoadingAudience(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 bg-gray-50 min-h-screen">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Link to="/mobile" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-900 text-white text-xs font-bold">
              <ArrowLeft size={13} /> Back to App
            </Link>
            <select
              value={workspaceId}
              onChange={(e) => setWorkspaceId(e.target.value)}
              className="px-3 py-1 rounded-lg border border-indigo-300 bg-white text-gray-900 text-xs font-bold shadow-sm"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  🏢 {ws.name} {ws.hasAdAccount ? '• Ads Linked ✅' : ''}
                </option>
              ))}
            </select>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Meta Ads &amp; ROI Center</h1>
          <p className="text-sm text-gray-600 mt-1">Har Business / Store ID ka alag Meta Ad Account, AI Ad Creator &amp; Cost Per Lead (ROI) dekhein — chahe abhi ad chalu ho ya na ho.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/campaigns"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
          >
            <Sparkles size={16} /> Open AI Ads Studio &amp; ROI
          </Link>
          <div className="w-64">
            <MetaConnectButton
              platform="meta-ads"
              workspaceId={workspaceId}
              buttonText={adAccounts.length > 0 ? 'Reconnect Meta Ads' : 'Connect Meta Ads via Facebook'}
              onSuccess={(data) => {
                if (data?.availableAdAccounts) setAdAccounts(data.availableAdAccounts);
                if (data?.availablePages) setAvailablePages(data.availablePages);
                toast.success(data?.message || 'Meta Ads Connected!');
                fetchMetaAdsData();
              }}
            />
          </div>
        </div>
      </div>

      {/* Live Summary KPI Strip (Always visible per selected Business ID) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-200">
          <p className="text-xs text-gray-500 font-semibold uppercase">30d Ad Spend</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">₹{Number(analytics?.adSpend || 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-200">
          <p className="text-xs text-gray-500 font-semibold uppercase">Meta Ad Leads</p>
          <p className="text-2xl font-bold text-green-600 mt-1">{analytics?.leads || 0}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-200">
          <p className="text-xs text-gray-500 font-semibold uppercase">Cost Per Lead (CPL)</p>
          <p className="text-2xl font-bold text-amber-600 mt-1">₹{analytics?.costPerLead || 0}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-200">
          <p className="text-xs text-gray-500 font-semibold uppercase flex items-center gap-1"><TrendingUp size={13} /> ROI / ROAS</p>
          <p className="text-2xl font-bold text-indigo-600 mt-1">{analytics?.roiPercent || 0}% ({analytics?.roas || 0}x)</p>
        </div>
      </div>

      {/* Ad Accounts Section */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-800">Your Ad Accounts</h2>
          <button type="button" onClick={fetchMetaAdsData} className="text-xs text-blue-600 hover:underline flex items-center gap-1">
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
        {loadingAccounts ? (
          <div className="text-center p-4">
            <Loader className="animate-spin inline-block" />
            <p>Fetching Ad Accounts...</p>
          </div>
        ) : adAccounts.length > 0 ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-4">
              {adAccounts.map(account => (
                <div
                  key={account.id || account.account_id}
                  onClick={() => setSelectedAdAccountId(account.id || `act_${account.account_id}`)}
                  className={`bg-white p-6 rounded-lg shadow-md cursor-pointer border-2 transition-all ${
                    selectedAdAccountId === account.id || selectedAdAccountId === `act_${account.account_id}`
                      ? 'border-blue-600'
                      : 'border-transparent hover:border-gray-300'
                  }`}
                >
                  <h3 className="font-bold text-gray-900">{account.name}</h3>
                  <p className="text-sm text-gray-500">ID: {account.id || `act_${account.account_id}`}</p>
                  <div className="mt-4 flex items-center text-2xl font-bold text-green-600">
                    <DollarSign size={24} className="mr-2" />
                    {/* Balance is returned in minor currency units (e.g., paise), so divide by 100 */}
                    <span>{(parseFloat(account.balance || 0) / 100).toLocaleString('en-IN', { style: 'currency', currency: account.currency || 'INR' })}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-200 flex flex-col sm:flex-row gap-3 items-end">
              {availablePages.length > 0 && (
                <div className="flex-1 w-full">
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Active Facebook Page for Ads</label>
                  <select value={selectedPageId} onChange={(e) => setSelectedPageId(e.target.value)} className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm">
                    <option value="">Select Facebook Page...</option>
                    {availablePages.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.id})</option>
                    ))}
                  </select>
                </div>
              )}
              <button
                type="button"
                onClick={handleSaveSelection}
                disabled={savingSelection}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-md disabled:opacity-50"
              >
                {savingSelection ? 'Saving...' : 'Use Selected Ad Account'}
              </button>
            </div>
          </>
        ) : (
          <div className="text-center p-6 bg-white rounded-lg shadow-md">
            <p className="text-gray-600">No Ad Accounts found. Click <b>Connect Meta Ads via Facebook</b> above (requires `ads_read` & `ads_management` permissions in Meta App Review) or set Ad Account ID in Settings.</p>
          </div>
        )}
      </div>

      {/* Custom Audience Creator Section */}
      <div className="bg-white p-6 rounded-lg shadow-md">
        <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center">
          <Users className="mr-2" /> Create Custom Audience from CRM
        </h2>
        <p className="text-sm text-gray-600 mb-4">
          Turn your CRM leads into powerful retargeting audiences on Facebook & Instagram.
        </p>
        <form onSubmit={handleCreateAudience} className="space-y-4">
          <div>
            <label htmlFor="audienceName" className="block text-sm font-medium text-gray-700">Audience Name</label>
            <input
              type="text"
              id="audienceName"
              value={audienceName}
              onChange={(e) => setAudienceName(e.target.value)}
              placeholder="e.g., Converted Customers - Q2"
              className="mt-1 block w-full px-3 py-2 bg-white border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
              required
            />
          </div>
          <div>
            <label htmlFor="leadStatus" className="block text-sm font-medium text-gray-700">Select CRM Lead Status</label>
            <select
              id="leadStatus"
              value={leadStatus}
              onChange={(e) => setLeadStatus(e.target.value)}
              className="mt-1 block w-full pl-3 pr-10 py-2 text-base border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 sm:text-sm rounded-md"
            >
              <option value="converted">Converted / Won Leads</option>
              <option value="hot">Hot Leads</option>
              <option value="warm">Warm / Interested Leads</option>
              <option value="new">New Leads</option>
              <option value="lost">Lost Leads</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={loadingAudience}
            className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50"
          >
            {loadingAudience ? <Loader className="animate-spin mr-2" /> : <PlusCircle className="mr-2" />}
            Create Audience on Meta
          </button>
        </form>
      </div>
    </div>
  );
};

export default MetaAdsManager;