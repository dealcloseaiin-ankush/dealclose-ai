import React, { useState, useEffect } from 'react';
import DataTable from '../components/ui/DataTable';
import api from '../services/api';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import { useAuth } from '../hooks/useAuth';
import { Search, Share2, Download, Smartphone, PhoneCall, Edit3 } from 'lucide-react';
import toast from 'react-hot-toast';
import PhoneContactsImportModal from '../components/PhoneContactsImportModal';

export default function Contacts() {
  const [activeTab, setActiveTab] = useState('phonebook');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPhoneImportOpen, setIsPhoneImportOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  const [contacts, setContacts] = useState([]);
  const [phoneContacts, setPhoneContacts] = useState([]);
  const [phoneRoleFilter, setPhoneRoleFilter] = useState('all');
  const [batchScheme, setBatchScheme] = useState('');
  const [batchCalling, setBatchCalling] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [smartSegments, setSmartSegments] = useState([]);
  
  const { user } = useAuth() || {};
  const [workspaces, setWorkspaces] = useState([{ _id: 'main', name: user?.businessName || 'Main Business' }, ...(user?.workspaces || [])]);
  const [activeWorkspace, setActiveWorkspace] = useState('main');
  const [searchTerm, setSearchTerm] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');

  const fetchData = async () => {
    try {
      const profileRes = await api.get('/users/profile').catch(() => null);
      const u = profileRes?.data?.user || profileRes?.data;
      if (u) setWorkspaces([{ _id: 'main', name: u.businessName || 'Main Business' }, ...(u.workspaces || [])]);

      const [pipelineRes, segmentsRes, gatewayRes] = await Promise.all([
        api.get('/crm/pipeline').catch(() => ({ data: { data: {} } })),
        api.get('/contacts/segments').catch(() => ({ data: [] })),
        api.get('/gateway/contacts?limit=500').catch(() => ({ data: { contacts: [] } }))
      ]);
      
      const allContacts = [];
      if (pipelineRes.data && pipelineRes.data.data) {
        Object.values(pipelineRes.data.data).forEach(arr => {
          if (Array.isArray(arr)) allContacts.push(...arr);
        });
      }
      setContacts(allContacts);
      setSmartSegments(Array.isArray(segmentsRes.data) ? segmentsRes.data : []);
      setPhoneContacts(Array.isArray(gatewayRes.data?.contacts) ? gatewayRes.data.contacts : []);
    } catch (error) {
      console.error("Failed to load contacts", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const filteredContacts = contacts.filter(c => {
    const ws = c.lastSelectedWorkspaceId || 'main';
    const matchesWs = activeWorkspace === 'main' ? (ws === 'main' || ws === 'default') : ws === activeWorkspace;
    const term = searchTerm.toLowerCase();
    const dateStr = c.createdAt ? new Date(c.createdAt).toLocaleDateString().toLowerCase() : '';
    const matchesSearch = searchTerm === '' || (c.name || '').toLowerCase().includes(term) || (c.phoneNumber || c.phone || '').includes(term) || (c.city || '').toLowerCase().includes(term) || dateStr.includes(term);
    const matchPlatform = platformFilter === 'all' || c.platform === platformFilter || (!c.platform && platformFilter === 'whatsapp');
    return matchesWs && matchesSearch && matchPlatform;
  });

  // 🚀 NEW: Bulk Export Functionality
  const handleBulkExport = () => {
    if (filteredContacts.length === 0) return toast.error("No contacts to export");
    const csvContent = "Name,Phone,City,Status,Source\n" + 
      filteredContacts.map(c => `"${c.name || 'Unknown'}","${c.phoneNumber || c.phone || ''}","${c.city || ''}","${c.status || ''}","${c.source || ''}"`).join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "DealClose_Contacts_Backup.csv");
    document.body.appendChild(link);
    link.click();
    toast.success("Contacts Exported Successfully! 🎉");
  };

  // Mobile/PC Native Share API for Enterprise Feel
  const handleNativeShare = async (row) => {
    const shareData = {
      title: 'Lead Details',
      text: `Name: ${row.name}\nPhone: ${row.phoneNumber || row.phone}\nCity: ${row.city || 'N/A'}\nStatus: ${row.status}`
    };
    if (navigator.share) {
      try { await navigator.share(shareData); } 
      catch (err) { console.log('Share error', err); }
    } else {
      navigator.clipboard.writeText(shareData.text);
      toast.success('Details Copied!');
    }
  };

  const filteredPhoneContacts = phoneContacts.filter(c => {
    const matchRole = phoneRoleFilter === 'all' || c.role_id === phoneRoleFilter;
    const q = searchTerm.toLowerCase();
    const matchQ = !q || (c.name || '').toLowerCase().includes(q) || (c.phone || '').includes(q) || (c.role_id || '').toLowerCase().includes(q) || (c.notes || '').toLowerCase().includes(q);
    return matchRole && matchQ;
  });

  const handleBatchAiCallFiltered = async () => {
    if (filteredPhoneContacts.length === 0) return toast.error('Koi contact select/filter nahi hai');
    setBatchCalling(true);
    try {
      const res = await api.post('/calls/trigger-ai-campaign', {
        contactIds: filteredPhoneContacts.map(c => c.contact_id).filter(Boolean),
        roleId: phoneRoleFilter,
        customPitch: batchScheme.trim(),
        workspaceId: activeWorkspace
      });
      toast.success(res.data?.message || `📞 ${filteredPhoneContacts.length} contacts ko AI call queue/dispatch ho gayi!`);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'AI Call trigger failed');
    } finally {
      setBatchCalling(false);
    }
  };

  const handleSaveContactScheme = async (e) => {
    e.preventDefault();
    if (!editingContact?.contact_id) return;
    try {
      await api.put(`/gateway/contacts/${editingContact.contact_id}`, { notes: editingContact.notes || '' });
      toast.success(`✅ ${editingContact.name} ki scheme save ho gayi!`);
      setEditingContact(null);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Scheme update failed');
    }
  };

  const columns = [
    { header: 'Name', accessor: 'name' },
    { header: 'WhatsApp Number', render: (row) => row.phoneNumber || row.phone },
    { header: 'City', render: (row) => row.city || <span className="text-gray-600">-</span> },
    { header: 'Source', accessor: 'source' },
    { 
      header: 'Status', 
      render: (row) => (
        <Badge variant={row.status === 'interested' ? 'success' : row.status === 'new' ? 'info' : 'danger'}>
          {row.status}
        </Badge>
      ) 
    },
    { 
      header: 'Actions', 
      render: (row) => (
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <button onClick={() => handleNativeShare(row)} className="text-blue-400 hover:text-blue-300 px-3 py-1.5 bg-blue-500/10 rounded-lg transition-colors flex items-center gap-2 text-xs font-bold" title="Share Lead">
            <Share2 size={14}/> Share
          </button>
        </div>
      ) 
    }
  ];

  if (loading) {
    return <div className="p-10 text-white flex justify-center mt-20"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div></div>;
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] p-6 md:p-10 bg-[#050505] text-gray-100 font-sans">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-4 mb-2">
            <h1 className="text-3xl font-extrabold text-white">Contacts & CRM</h1>
            <select 
              value={activeWorkspace} 
              onChange={(e) => setActiveWorkspace(e.target.value)} 
              className="bg-[#111] border border-gray-800 text-white text-sm font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-blue-500 cursor-pointer shadow-sm"
            >
              {workspaces.map(ws => (
                <option key={ws._id} value={ws._id}>🏢 {ws.name}</option>
              ))}
            </select>
            <select 
              value={platformFilter} 
              onChange={(e) => setPlatformFilter(e.target.value)} 
              className="bg-[#111] border border-gray-800 text-white text-sm font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-blue-500 cursor-pointer shadow-sm"
            >
              <option value="all">🌐 All Platforms</option>
              <option value="whatsapp">🟩 WhatsApp</option>
              <option value="instagram">🟪 Instagram</option>
            </select>
          </div>
          <p className="text-gray-400">Manage your address book and AI smart segments.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 w-4 h-4" />
            <input type="text" placeholder="Search contacts..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full bg-[#111] border border-gray-800 text-white text-sm rounded-lg pl-9 pr-3 py-2 outline-none focus:border-blue-500 shadow-sm" />
          </div>
          <Button onClick={handleBulkExport} variant="secondary" className="whitespace-nowrap flex items-center gap-2">
            <Download size={16} /> Backup All
          </Button>
          <Button onClick={() => setIsPhoneImportOpen(true)} variant="secondary" className="whitespace-nowrap flex items-center gap-2 !bg-emerald-600/20 !border-emerald-500/40 !text-emerald-300 hover:!bg-emerald-600/30">
            <Smartphone size={16} /> 1-Tap Phonebook Tagger
          </Button>
          <Button onClick={() => setIsModalOpen(true)} variant="primary" className="whitespace-nowrap">+ Add Contact</Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-6 mb-8 border-b border-gray-800 pb-px">
        <button onClick={() => setActiveTab('phonebook')} className={`pb-3 font-semibold transition-all ${activeTab === 'phonebook' ? 'text-emerald-400 border-b-2 border-emerald-400' : 'text-gray-500 hover:text-gray-300'}`}>
          Trade & Phonebook DB ({phoneContacts.length})
        </button>
        <button onClick={() => setActiveTab('all')} className={`pb-3 font-semibold transition-all ${activeTab === 'all' ? 'text-blue-400 border-b-2 border-blue-400' : 'text-gray-500 hover:text-gray-300'}`}>
          CRM Leads ({filteredContacts.length})
        </button>
        <button onClick={() => setActiveTab('segments')} className={`pb-3 font-semibold transition-all ${activeTab === 'segments' ? 'text-blue-400 border-b-2 border-blue-400' : 'text-gray-500 hover:text-gray-300'}`}>
          AI Smart Segments
        </button>
      </div>

      {activeTab === 'phonebook' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111] border border-gray-800 rounded-xl p-3">
            <div className="flex flex-wrap items-center gap-2">
              {['all', ...Array.from(new Set(phoneContacts.map(c => c.role_id).filter(Boolean)))].map(role => (
                <button
                  key={role}
                  onClick={() => setPhoneRoleFilter(role)}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition ${phoneRoleFilter === role ? 'bg-emerald-600/25 border-emerald-500 text-emerald-300' : 'bg-[#0a0a0a] border-gray-800 text-gray-400 hover:text-white'}`}
                >
                  {role === 'all' ? `All (${phoneContacts.length})` : `${role} (${phoneContacts.filter(c => c.role_id === role).length})`}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={batchScheme}
                onChange={(e) => setBatchScheme(e.target.value)}
                placeholder="Optional common scheme (ya har row me alag likhein)"
                className="bg-[#0a0a0a] border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white w-64 outline-none focus:border-emerald-500"
              />
              <Button
                onClick={handleBatchAiCallFiltered}
                disabled={batchCalling || filteredPhoneContacts.length === 0}
                variant="primary"
                className="!py-1.5 !px-3 text-xs flex items-center gap-1.5 !bg-emerald-600 hover:!bg-emerald-700"
              >
                <PhoneCall size={14} /> {batchCalling ? 'Calling...' : `AI Call All (${filteredPhoneContacts.length})`}
              </Button>
            </div>
          </div>
          <DataTable
            columns={[
              { header: 'Name', accessor: 'name' },
              { header: 'Mobile Number', render: (row) => row.phone },
              {
                header: 'Tag / Category',
                render: (row) => <Badge variant="info">{row.role_id || 'contact'}</Badge>
              },
              {
                header: 'Alag Scheme / Note',
                render: (row) => (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-300">{row.notes || <span className="text-gray-600">Common / Default</span>}</span>
                    <button
                      onClick={(e) => { e.stopPropagation(); setEditingContact({ contact_id: row.contact_id, name: row.name, notes: row.notes || '' }); }}
                      className="text-blue-400 hover:text-blue-300 p-1 rounded hover:bg-blue-500/10"
                      title="Is contact ki alag scheme / note likhein"
                    >
                      <Edit3 size={13} />
                    </button>
                  </div>
                )
              },
              {
                header: 'Status',
                render: (row) => <Badge variant={row.status === 'pending' ? 'warning' : 'success'}>{row.status || 'saved'}</Badge>
              }
            ]}
            data={filteredPhoneContacts}
            onRowClick={() => {}}
          />
        </div>
      ) : activeTab === 'all' ? (
        <DataTable columns={columns} data={filteredContacts} onRowClick={(row) => console.log('Clicked', row)} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {smartSegments.map(segment => (
            <div key={segment.id} className="bg-[#111] border border-gray-800 rounded-2xl p-6 shadow-xl relative overflow-hidden group hover:border-blue-500/50 transition-all">
              <div className="absolute top-0 right-0 w-24 h-24 bg-blue-500/10 rounded-full blur-2xl"></div>
              <div className="flex justify-between items-start mb-4">
                <h3 className="text-xl font-bold text-white">{segment.name}</h3>
                <Badge variant="primary">{segment.count} Users</Badge>
              </div>
              <p className="text-sm text-gray-400 mb-6"><strong>AI Filter:</strong> {segment.reason}</p>
              <Button variant="gradient" className="w-full">Create Campaign 🚀</Button>
            </div>
          ))}
        </div>
      )}

      <PhoneContactsImportModal
        isOpen={isPhoneImportOpen}
        onClose={() => setIsPhoneImportOpen(false)}
        onImported={fetchData}
      />

      <Modal isOpen={Boolean(editingContact)} onClose={() => setEditingContact(null)} title={`Scheme / Note: ${editingContact?.name || ''}`}>
        <form className="space-y-4" onSubmit={handleSaveContactScheme}>
          <div>
            <label className="block text-sm text-gray-400 mb-1">Is contact ke liye alag Scheme / AI Call Note likhein</label>
            <textarea
              rows={3}
              value={editingContact?.notes || ''}
              onChange={(e) => setEditingContact(prev => ({ ...prev, notes: e.target.value }))}
              className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-emerald-500 outline-none text-sm"
              placeholder="e.g. CPVC Pipe par 5% extra discount + free delivery offer batayein"
            />
          </div>
          <div className="flex gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditingContact(null)}>Cancel</Button>
            <Button type="submit" variant="primary" className="flex-1">Save Scheme</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add New Contact">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setIsModalOpen(false); }}>
          <div>
            <label className="block text-sm text-gray-400 mb-1">Full Name</label>
            <input type="text" required className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-blue-500 outline-none" placeholder="e.g., Rahul Sharma" />
          </div>
          <div>
            <label className="block text-sm text-gray-400 mb-1">WhatsApp Number</label>
            <input type="text" required className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-blue-500 outline-none" placeholder="+91..." />
          </div>
          <div>
            <label className="block text-sm text-gray-400 mb-1">Tags (Optional)</label>
            <input type="text" className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-blue-500 outline-none" placeholder="VIP, Wholesale, etc." />
          </div>
          <div className="pt-4 flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" className="flex-1">Save Contact</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}