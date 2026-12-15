import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import ReactFlow, {
  ReactFlowProvider,
  addEdge,
  useNodesState,
  useEdgesState,
  Controls,
  Background,
  MarkerType,
  Handle,
  MiniMap,
  Position,
  useReactFlow } from 'reactflow';
import 'reactflow/dist/style.css';
import { 
  MessageSquare, Zap, Clock, GitBranch, Save, HelpCircle, X, Bot, Send, 
  FolderOpen, ChevronLeft, Menu, ListPlus, Camera, Edit, Trash2,
  Plus, ZoomIn, ZoomOut, Maximize2, Sparkles, ArrowLeft, Copy, Check, ExternalLink, FileCode,
  Shield, ShieldAlert, ShieldCheck, AlertTriangle, AlertCircle, CheckCircle2, Smartphone
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import useWorkspaceStore from '../store/workspaceStore';
import { TriggerNode, MessageNode, AskQuestionNode, DelayNode, ConditionNode, MenuNode } from '../components/flow/CustomNodes';
import FlowSimulatorModal from '../components/flow/FlowSimulatorModal';

const initialNodes = [
  {
    id: '1',
    type: 'trigger',
    data: { label: 'Trigger', triggerType: 'keyword', keyword: 'hi, hello' },
    position: { x: 250, y: 50 },
  },
];

const getId = () => `dndnode_${crypto.randomUUID()}`;

// 🚀 PRESETS FOR EXTERNAL AI PROMPT INJECTION (ChatGPT / Gemini)
export const INDUSTRY_PRESETS = [
  { id: 'clothing', label: '👗 Fashion & Clothing Boutique', defaultProducts: 'Sarees, Designer Kurtis, Western Tops, Jeans, Lehengas, Ethnic Wear' },
  { id: 'real_estate', label: '🏢 Real Estate & Properties', defaultProducts: '2BHK / 3BHK Luxury Flats, Commercial Shops, Residential Plots, Villas' },
  { id: 'ecommerce', label: '🛍️ E-Commerce & Retail Store', defaultProducts: 'Trending Gadgets, Home Essentials, Footwear, Accessories' },
  { id: 'healthcare', label: '🩺 Doctor, Clinic & Healthcare', defaultProducts: 'General Doctor Consultation, Dental Care, Lab Tests, Skin & Hair Clinic' },
  { id: 'restaurant', label: '🍽️ Restaurant, Cafe & Bakery', defaultProducts: 'Pizza, Burgers, North Indian Thali, Fresh Bakery, Table Booking' },
  { id: 'fitness', label: '🏋️ Gym, Yoga & Fitness Center', defaultProducts: 'Monthly Membership, Personal Training, Weight Loss Plans' },
  { id: 'education', label: '🎓 Coaching, Tuition & Courses', defaultProducts: 'IIT/NEET Prep, Spoken English, Digital Marketing Course, Admissions' },
  { id: 'salon', label: '💇 Salon, Spa & Beauty Parlour', defaultProducts: 'Haircut, Hair Spa, Facial, Bridal Makeup, Waxing' },
  { id: 'services', label: '💼 Agency, B2B & Consulting', defaultProducts: 'Digital Marketing, Web Development, CA/Tax Accounting Services' },
  { id: 'creator', label: '📸 Content Creator & Influencer', defaultProducts: 'Reel Shoutout, Story Promotion, Brand Collab, PR Review' },
];

export const GOAL_PRESETS = [
  { id: 'lead_capture', label: '💬 Fast Lead Capture & City Inquiry', desc: 'Ask customer Name, City, Phone number, and specific product requirement.' },
  { id: 'catalog_order', label: '🛍️ Catalog Browsing & COD Checkout', desc: 'Show product categories, share price list/catalog link, collect size and delivery address.' },
  { id: 'site_visit', label: '🏠 Property Inquiries & Site Visit Booking', desc: 'Ask budget (Under 50L / 1Cr), preferred location, and book a Sunday site visit.' },
  { id: 'discount_promo', label: '🎁 Instant 15% Discount Code & Menu', desc: 'Give welcome coupon code, show popular bestsellers, and transfer hot leads to staff.' },
  { id: 'support_menu', label: '🎧 Interactive Support & FAQs Menu', desc: '3-button menu for Order Status, Return/Exchange, and Talk to Human.' },
];

// 🚀 NEW: LocalStorage Logic for Chat History (12 hours limit & Max 5 recent chats)
const CHAT_STORAGE_KEY = 'dealclose_ai_chat_history';
const CHAT_EXPIRY_HOURS = 12;

const loadChatHistory = () => {
  const saved = sessionStorage.getItem(CHAT_STORAGE_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      const now = new Date().getTime();
      if (now - parsed.timestamp < CHAT_EXPIRY_HOURS * 60 * 60 * 1000) {
        return parsed.messages;
      } else {
        sessionStorage.removeItem(CHAT_STORAGE_KEY);
      }
    } catch (error) {
      console.error('Failed to parse chat history:', error);
    }
  }
  return [{ role: 'ai', content: 'Welcome to DealClose Flow Builder! ✨ I have analyzed your business profile. You don\'t need to build from scratch. Just tell me your goal (e.g. "I want to capture leads", "Create a Support Menu"), and I will auto-generate the complete flow for you!' }];
};

function FlowBuilder() {
  // 🚀 ReactFlow hooks
  const { fitView, zoomIn, zoomOut, zoomTo, setViewport } = useReactFlow();
  const reactFlowWrapper = useRef(null);
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [reactFlowInstance, setReactFlowInstance] = useState(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(window.innerWidth >= 768);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  
  // 🚀 NEW: Workspace/Business Selector States (Synced with Global Store)
  const { activeWorkspaceId, setActiveWorkspaceId } = useWorkspaceStore();
  const [workspaces, setWorkspaces] = useState([]);
  const [selectedWorkspace, setSelectedWorkspace] = useState(() => {
    const wsParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('workspaceId') : null;
    return wsParam || activeWorkspaceId || 'main';
  });
  const [mainBusinessName, setMainBusinessName] = useState('DealClose AI (Main)');
  const [platform, setPlatform] = useState('whatsapp'); // 🚀 NEW: State for platform
  const [flowName, setFlowName] = useState('');
  const [templates, setTemplates] = useState([]);
  
  // 🚀 NEW: Flow List Modal & Dropdown States
  const [isFlowListOpen, setIsFlowListOpen] = useState(false);
  const [savedFlows, setSavedFlows] = useState([]);
  const [loadedFlowId, setLoadedFlowId] = useState('');
  const skipNextWorkspaceEffect = useRef(false);

  // 🛡️ Flow Doctor / Security & Conflict Inspector States
  const [isHealthModalOpen, setIsHealthModalOpen] = useState(false);
  const [healthReport, setHealthReport] = useState({ score: 100, issues: [], passes: [] });
  const [liveDiagnostics, setLiveDiagnostics] = useState(null);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);

  // 📱 Interactive Flow Simulator / Phone Sandbox State
  const [isSimulatorOpen, setIsSimulatorOpen] = useState(false);

  // 🚀 NEW: External AI Script Importer / ChatGPT Flow Architect States
  const [isScriptModalOpen, setIsScriptModalOpen] = useState(false);
  const [scriptModalTab, setScriptModalTab] = useState('prompt'); // 'prompt' | 'paste' | 'chat'
  const [scriptIndustry, setScriptIndustry] = useState('clothing');
  const [scriptGoal, setScriptGoal] = useState('lead_capture');
  const [scriptBizName, setScriptBizName] = useState('');
  const [scriptProducts, setScriptProducts] = useState('');
  const [pastedJson, setPastedJson] = useState('');
  const [isCopyingPrompt, setIsCopyingPrompt] = useState(false);

  // 🚀 NEW: AI Flow Builder Assistant States (Open by default so user can chat immediately)
  const [isAiChatOpen, setIsAiChatOpen] = useState(true);
  const [aiInput, setAiInput] = useState('');
  const [aiMessages, setAiMessages] = useState(loadChatHistory);
  const [isAiTyping, setIsAiTyping] = useState(false);
  const aiChatEndRef = useRef(null);

  // 🚀 NEW: Draggable Chat Widget States
  const [chatOffset, setChatOffset] = useState({ x: 0, y: 0 });
  const dragStart = useRef({ x: 0, y: 0 });
  const isDragging = useRef(false);

  useEffect(() => {
    // Auto-save chat history & strictly keep only max 5-6 recent chats
    if (aiMessages.length > 6) {
      setAiMessages([aiMessages[0], ...aiMessages.slice(-5)]);
      return;
    }
    sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify({
      timestamp: new Date().getTime(),
      messages: aiMessages
    }));
  }, [aiMessages]);

  useEffect(() => {
    aiChatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiMessages]);

  // 🚀 Drag Handlers for Chat Box (Desktop Mouse & Mobile Touch Dragging)
  const handleChatDragStart = (e) => {
    isDragging.current = true;
    dragStart.current = { x: e.clientX - chatOffset.x, y: e.clientY - chatOffset.y };
    document.addEventListener('mousemove', handleChatDragMove);
    document.addEventListener('mouseup', handleChatDragEnd);
  };

  const handleChatDragMove = (e) => {
    if (isDragging.current) {
      setChatOffset({ x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y });
    }
  };

  const handleChatDragEnd = () => {
    isDragging.current = false;
    document.removeEventListener('mousemove', handleChatDragMove);
    document.removeEventListener('mouseup', handleChatDragEnd);
  };

  const handleChatTouchStart = (e) => {
    if (e.touches && e.touches[0]) {
      isDragging.current = true;
      dragStart.current = { x: e.touches[0].clientX - chatOffset.x, y: e.touches[0].clientY - chatOffset.y };
      document.addEventListener('touchmove', handleChatTouchMove, { passive: false });
      document.addEventListener('touchend', handleChatTouchEnd);
    }
  };

  const handleChatTouchMove = (e) => {
    if (isDragging.current && e.touches && e.touches[0]) {
      setChatOffset({ x: e.touches[0].clientX - dragStart.current.x, y: e.touches[0].clientY - dragStart.current.y });
    }
  };

  const handleChatTouchEnd = () => {
    isDragging.current = false;
    document.removeEventListener('touchmove', handleChatTouchMove);
    document.removeEventListener('touchend', handleChatTouchEnd);
  };

  const isInitialMount = useRef(true);

  useEffect(() => {
    // Fetch workspaces so users can assign flows to different businesses
    api.get('/users/profile').then(res => {
      const userData = res.data.user || res.data;
      if (userData && userData.workspaces) {
        const normalizedWs = (userData.workspaces || []).map(w => {
          const idVal = (w._id ? w._id.toString() : w.id ? w.id.toString() : '') || '';
          return {
            ...w,
            _id: idVal,
            id: idVal
          };
        });
        setWorkspaces(normalizedWs);
      }

      if (userData) {
        const bName = (userData.businessName && userData.businessName !== 'Main Business') ? userData.businessName : 'DealClose AI (Main)';
        setMainBusinessName(bName);
        setScriptBizName(bName);
        if (userData.brandKit?.category) {
          const matched = INDUSTRY_PRESETS.find(i => (userData.brandKit.category || '').toLowerCase().includes(i.id));
          if (matched) {
            setScriptIndustry(matched.id);
            setScriptProducts(matched.defaultProducts);
          }
        }
        if (userData.brandKit?.products && Array.isArray(userData.brandKit.products) && userData.brandKit.products.length > 0) {
          setScriptProducts(userData.brandKit.products.join(', '));
        }
      }
    }).catch(console.error);

    // Check URL parameters for flowId, workspaceId, platform
    const urlParams = new URLSearchParams(window.location.search);
    const flowIdParam = urlParams.get('flowId');
    const wsParam = urlParams.get('workspaceId');
    const platformParam = urlParams.get('platform');

    if (wsParam) setSelectedWorkspace(wsParam);
    if (platformParam) setPlatform(platformParam);

    if (flowIdParam) {
      api.get(`/whatsapp/flows?flowId=${flowIdParam}`)
        .then(res => {
          const fullFlow = res.data?.data?.[0];
          if (fullFlow && fullFlow.flowData) {
            const flowPlatform = fullFlow.platform || platformParam || 'whatsapp';
            const normalizedNodes = (fullFlow.flowData.nodes || []).map((node) => ({
              ...node,
              data: { ...(node.data || {}), platform: flowPlatform },
            }));
            setNodes(normalizedNodes);
            setEdges(fullFlow.flowData.edges || []);
            setFlowName(fullFlow.name || '');
            setLoadedFlowId(fullFlow._id);
            if (fullFlow.platform) setPlatform(fullFlow.platform);
            if (fullFlow.workspaceId) setSelectedWorkspace(fullFlow.workspaceId);
            toast.success(`Loaded Flow: ${fullFlow.name}`);
            setTimeout(() => fitView({ padding: 0.2, duration: 400 }), 150);
          }
        })
        .catch(err => console.error("Error loading flow by flowId:", err));
    } else {
      // Auto-load latest saved flow for active workspace
      const initialWs = wsParam || activeWorkspaceId || 'main';
      api.get('/whatsapp/flows', {
        params: { workspaceId: initialWs, platform: platformParam || 'all' }
      })
        .then(res => {
          const flows = res.data?.data || [];
          if (flows.length > 0) {
            const target = flows.find(f => f.name !== 'Flow-343') || flows[0];
            if (target) {
              api.get(`/whatsapp/flows?flowId=${target._id}`).then(fRes => {
                const full = fRes.data?.data?.[0];
                if (full && full.flowData && full.flowData.nodes && full.flowData.nodes.length > 0) {
                  const flowPlatform = full.platform || 'whatsapp';
                  setPlatform(flowPlatform);
                  const normalizedNodes = (full.flowData.nodes || []).map((node) => ({
                    ...node,
                    data: { ...(node.data || {}), platform: flowPlatform },
                  }));
                  setNodes(normalizedNodes);
                  setEdges(full.flowData.edges || []);
                  setFlowName(full.name || '');
                  setLoadedFlowId(full._id);
                  setTimeout(() => fitView({ padding: 0.2, duration: 400 }), 150);
                }
              });
            }
          }
        })
        .catch(err => console.error("Error auto-loading flow:", err));
    }
  }, []);

  // When workspace or platform is changed manually after initial load, fetch the flows or update
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (skipNextWorkspaceEffect.current) {
      skipNextWorkspaceEffect.current = false;
      return;
    }
    api.get('/whatsapp/flows', {
      params: { workspaceId: selectedWorkspace, platform }
    }).then(res => {
      const flows = res.data?.data || [];
      if (flows.length > 0) {
        const target = flows.find(f => f.name !== 'Flow-343') || flows[0];
        if (target) {
          api.get(`/whatsapp/flows?flowId=${target._id}`).then(fRes => {
            const full = fRes.data?.data?.[0];
            if (full && full.flowData && full.flowData.nodes && full.flowData.nodes.length > 0) {
              const flowPlatform = full.platform || platform;
              const normalizedNodes = (full.flowData.nodes || []).map((node) => ({
                ...node,
                data: { ...(node.data || {}), platform: flowPlatform },
              }));
              setNodes(normalizedNodes);
              setEdges(full.flowData.edges || []);
              setFlowName(full.name || '');
              setLoadedFlowId(full._id);
              setTimeout(() => fitView({ padding: 0.2, duration: 400 }), 150);
            }
          });
        }
      } else {
        setLoadedFlowId('');
      }
    }).catch(() => {});
  }, [selectedWorkspace, platform]);

  useEffect(() => {
    api.get('/whatsapp/templates', { params: { workspaceId: selectedWorkspace } })
      .then(res => {
        if (Array.isArray(res.data)) {
          setTemplates(res.data);
        }
      })
      .catch((e) => console.error('Template fetch error:', e));
  }, [selectedWorkspace]);

  useEffect(() => {
    if (!reactFlowInstance) return;
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
      reactFlowInstance.fitView({ padding: 0.2, duration: 300 });
    }, 300);

    return () => clearTimeout(timer);
  }, [isPaletteOpen, reactFlowInstance]);

  const onConnect = useCallback((params) => setEdges((eds) => addEdge({ ...params, markerEnd: { type: MarkerType.ArrowClosed, color: '#9ca3af' }, style: { stroke: '#9ca3af', strokeWidth: 2 } }, eds)), [setEdges]);

  const onDragOver = useCallback((event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event) => {
      event.preventDefault();
      const label = event.dataTransfer.getData('application/label');
      if (!label) return;

      let type = 'default';
      if (label.includes('Message')) type = 'message';
      else if (label.includes('Wait') || label.includes('Delay')) type = 'delay';
      else if (label.includes('Condition')) type = 'condition';
      else if (label.includes('Question')) type = 'askQuestion';
      else if (label.includes('Menu')) type = 'menu';

      const position = reactFlowInstance.project({
        x: event.clientX - reactFlowWrapper.current.getBoundingClientRect().left,
        y: event.clientY - reactFlowWrapper.current.getBoundingClientRect().top,
      }); 
      
      const newNode = {
        id: getId(),
        type,
        position,
        data: { label, platform },
      };

      setNodes((nds) => nds.concat(newNode));
    },
    [reactFlowInstance, platform, setNodes]
  );

  // 🚀 NEW: Handle Click-to-add for Mobile and Desktop
  const onNodeClickAdd = useCallback((label) => {
    let type = 'default';
    if (label.includes('Message')) type = 'message';
    else if (label.includes('Wait') || label.includes('Delay')) type = 'delay';
    else if (label.includes('Condition')) type = 'condition';
    else if (label.includes('Question')) type = 'askQuestion';
    else if (label.includes('Menu')) type = 'menu';

    // Calculate a nice position based on existing nodes
    const lastNode = nodes[nodes.length - 1];
    const newX = lastNode ? lastNode.position.x : 250;
    const newY = lastNode ? lastNode.position.y + 180 : 250;

    const newNode = {
      id: getId(),
      type,
      position: { x: newX, y: newY },
      data: { label, platform },
    };
    setNodes((nds) => nds.concat(newNode));
    setIsMobileDrawerOpen(false);
    toast.success(`Added ${label.replace(/[^a-zA-Z ]/g, '')} block! ⚡`);
  }, [platform, setNodes, nodes]); 

  // 🚀 MASTER PROMPT GENERATOR FOR EXTERNAL AI (ChatGPT / Gemini / Claude)
  const generatedMasterPrompt = useMemo(() => {
    const biz = scriptBizName.trim() || mainBusinessName || 'My Business';
    const industryObj = INDUSTRY_PRESETS.find(i => i.id === scriptIndustry) || INDUSTRY_PRESETS[0];
    const goalObj = GOAL_PRESETS.find(g => g.id === scriptGoal) || GOAL_PRESETS[0];
    const products = scriptProducts.trim() || industryObj.defaultProducts;
    const channel = platform === 'instagram' ? 'Instagram DM' : 'WhatsApp';

    return `You are an Elite Conversational AI Automation Flow Architect.
Design a high-converting, friendly chatbot automation flow for my business:

🏢 BUSINESS PROFILE:
- Business Name: "${biz}"
- Industry / Category: "${industryObj.label}"
- Products / Services: "${products}"
- Target Platform: "${channel}"
- Main Conversion Goal: "${goalObj.label}" (${goalObj.desc})

📋 COMPATIBLE NODE TYPES & RULES:
1. "trigger": Keyword trigger (e.g. {"type": "trigger", "data": {"triggerType": "keyword", "keyword": "hi, hello, price, info, order"}})
2. "menu": Interactive 2-3 button options menu (e.g. {"type": "menu", "data": {"message": "Welcome to ${biz}! 👋 How can we help?", "opt1": "View Catalog 📦", "opt2": "Track Order 🚚", "opt3": "Talk to Sales 📞"}}). SourceHandle MUST be "opt_0", "opt_1", "opt_2".
3. "askQuestion": Collect lead info like Name, City, Budget, Size (e.g. {"type": "askQuestion", "data": {"question": "Please share your City & Delivery Pincode:", "replyType": "open"}}). SourceHandle MUST be "replied".
4. "message": Final confirmation, coupon code or catalog link (e.g. {"type": "message", "data": {"message": "Thank you! Our team has received your details and will DM you shortly."}}).
5. "delay": Wait timer before follow-up (e.g. {"type": "delay", "data": {"delay": "15", "unit": "Minutes"}}).

⚡ OUTPUT REQUIREMENT:
Return ONLY the JSON structure below wrapped in \`\`\`json ... \`\`\` codeblock so I can import it directly into DealClose Flow Builder:
{
  "flowName": "${biz} - ${goalObj.label}",
  "nodes": [
    { "id": "1", "type": "trigger", "data": { "triggerType": "keyword", "keyword": "hi, hello, catalog, price" } },
    { "id": "2", "type": "menu", "data": { "message": "Hi! Welcome to ${biz} 👋 How can we help you today?", "opt1": "View Catalog 📦", "opt2": "Order Status 🚚", "opt3": "Talk to Human 📞" } },
    { "id": "3", "type": "message", "data": { "message": "Here is our latest collection: [Store Link]. Let us know what you like!" } },
    { "id": "4", "type": "askQuestion", "data": { "question": "Please share your Order ID or registered mobile number:", "replyType": "open" } },
    { "id": "5", "type": "message", "data": { "message": "A support executive will contact you right away! 📞" } },
    { "id": "6", "type": "message", "data": { "message": "Thanks! Tracking your shipment now..." } }
  ],
  "edges": [
    { "id": "e1-2", "source": "1", "target": "2" },
    { "id": "e2-3", "source": "2", "target": "3", "sourceHandle": "opt_0" },
    { "id": "e2-4", "source": "2", "target": "4", "sourceHandle": "opt_1" },
    { "id": "e2-5", "source": "2", "target": "5", "sourceHandle": "opt_2" },
    { "id": "e4-6", "source": "4", "target": "6", "sourceHandle": "replied" }
  ]
}

Please generate the customized flow for "${biz}" now.`;
  }, [scriptBizName, mainBusinessName, scriptIndustry, scriptGoal, scriptProducts, platform]);

  const handleCopyPrompt = () => {
    navigator.clipboard.writeText(generatedMasterPrompt);
    setIsCopyingPrompt(true);
    toast.success("Master Prompt Copied! 📋 Paste it into ChatGPT or Gemini.");
    setTimeout(() => setIsCopyingPrompt(false), 2500);
  };

  // 🚀 1-CLICK SCRIPT PARSER & CANVAS BUILDER
  const handleBuildFromPastedScript = () => {
    if (!pastedJson.trim()) {
      toast.error("Please paste the flow JSON / script generated by ChatGPT or Gemini first.");
      return;
    }

    try {
      let rawText = pastedJson.trim();
      if (rawText.includes('```')) {
        const matches = rawText.match(/```(?:json)?([\s\S]*?)```/);
        if (matches && matches[1]) {
          rawText = matches[1].trim();
        }
      }

      const firstBrace = rawText.indexOf('{');
      const lastBrace = rawText.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        rawText = rawText.substring(firstBrace, lastBrace + 1);
      }

      const parsed = JSON.parse(rawText);

      let parsedNodes = [];
      let parsedEdges = [];
      let parsedName = '';

      if (Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
        parsedName = parsed.flowName || parsed.name || flowName;
        let yOffset = 50;
        parsedNodes = parsed.nodes.map((n, idx) => {
          const type = n.type || 'message';
          const pos = (n.position && n.position.x !== undefined && n.position.y !== undefined) 
            ? n.position 
            : { x: 250, y: yOffset };
          yOffset += 240;
          return {
            id: String(n.id || `node_${idx + 1}`),
            type: type === 'ask_question' ? 'askQuestion' : type,
            position: pos,
            data: {
              ...(n.data || {}),
              platform: platform || 'whatsapp'
            }
          };
        });

        parsedEdges = (parsed.edges || []).map((e, idx) => ({
          id: e.id || `edge_${idx + 1}`,
          source: String(e.source),
          target: String(e.target),
          sourceHandle: e.sourceHandle || undefined
        }));
      } else if (Array.isArray(parsed.steps) || Array.isArray(parsed.flow)) {
        const steps = parsed.steps || parsed.flow;
        parsedName = parsed.flowName || 'Imported Flow';
        let yOffset = 50;
        parsedNodes.push({
          id: '1',
          type: 'trigger',
          position: { x: 250, y: yOffset },
          data: { triggerType: 'keyword', keyword: parsed.trigger || 'hi, hello', platform }
        });
        yOffset += 220;

        steps.forEach((st, idx) => {
          const nodeId = String(idx + 2);
          let nType = 'message';
          let nData = { platform };
          if (st.type === 'menu' || st.options) {
            nType = 'menu';
            nData.message = st.message || st.text || 'Choose an option:';
            if (Array.isArray(st.options)) {
              if (st.options[0]) nData.opt1 = st.options[0];
              if (st.options[1]) nData.opt2 = st.options[1];
              if (st.options[2]) nData.opt3 = st.options[2];
            }
          } else if (st.type === 'askQuestion' || st.question) {
            nType = 'askQuestion';
            nData.question = st.question || st.message;
            nData.replyType = 'open';
          } else if (st.type === 'delay' || st.delay) {
            nType = 'delay';
            nData.delay = String(st.delay || '15');
            nData.unit = st.unit || 'Minutes';
          } else {
            nType = 'message';
            nData.message = st.message || st.text || String(st);
          }

          parsedNodes.push({
            id: nodeId,
            type: nType,
            position: { x: 250, y: yOffset },
            data: nData
          });

          parsedEdges.push({
            id: `e_${idx + 1}_${nodeId}`,
            source: String(idx + 1),
            target: nodeId
          });

          yOffset += 240;
        });
      } else {
        throw new Error("JSON must contain 'nodes' & 'edges' or a 'steps' array.");
      }

      if (parsedNodes.length === 0) {
        throw new Error("No valid flow blocks found in the JSON.");
      }

      if (parsedName) setFlowName(parsedName);
      setNodes(parsedNodes);
      setEdges(parsedEdges);
      setIsScriptModalOpen(false);
      setPastedJson('');
      toast.success(`🎉 Successfully created ${parsedNodes.length} blocks on Flow Canvas!`);
      setTimeout(() => fitView({ padding: 0.25, duration: 400 }), 100);
    } catch (err) {
      console.error("Failed to parse flow script:", err);
      toast.error(`Import Error: ${err.message || "Invalid JSON script format."}`);
    }
  };

  // 🚀 NEW: Handle AI Prompt to Auto-Generate Flow
  const handleAiSubmit = async (e) => {
    e.preventDefault();
    if (!aiInput.trim()) return;

    const userMsg = aiInput.trim();
    setAiMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setAiInput('');
    setIsAiTyping(true);

    try {
      const simplifyNodes = nodes.map(n => ({ id: n.id, type: n.type, data: { ...n.data, platform }, position: n.position }));
      const simplifyEdges = edges.map(e => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle }));
      const recentChat = aiMessages.slice(-6).map(m => `${m.role === 'ai' ? 'AI' : 'User'}: ${m.content}`).join('\n');
      
      const enrichedPrompt = `Chat History:\n${recentChat}\n\nCurrent Canvas Nodes:\n${JSON.stringify(simplifyNodes)}\n\nCurrent Canvas Edges:\n${JSON.stringify(simplifyEdges)}\n\nUser Request: ${userMsg}\n\nIMPORTANT INSTRUCTIONS:\n1. If modifying the flow, return the FULL updated nodes and edges arrays (do not delete existing ones unless asked).\n2. Put actual conversational text inside data.message or data.question.\n3. If just chatting, return nodes: [] and edges: [].`;

      const activeWs = workspaces.find(w => (w._id || w.id) === selectedWorkspace);
      const activeBizName = (selectedWorkspace === 'main' || !selectedWorkspace) 
        ? mainBusinessName 
        : (activeWs?.name || mainBusinessName);
      const res = await api.post('/ai/generate-flow', { 
        prompt: enrichedPrompt, 
        businessName: activeBizName, 
        workspaceId: selectedWorkspace, 
        platform 
      });
      if (res.data.nodes && res.data.edges) {
        if (res.data.nodes.length > 0) {
          setNodes(res.data.nodes);
          setEdges(res.data.edges);
        }
        setAiMessages(prev => [...prev, { role: 'ai', content: res.data.reply || "Here is your generated flow! You can drag and connect the blocks to customize it further." }]);
      } else {
        setAiMessages(prev => [...prev, { role: 'ai', content: res.data.reply || "I couldn't generate the flow." }]);
      }
      if (res.data.nodes && res.data.nodes.length > 0) {
        setTimeout(() => fitView({ padding: 0.2, duration: 400 }), 50);
      }
      setIsAiTyping(false);
    } catch (err) {
      console.error("AI Flow Generation API failed or not ready:", err);
      const errorMsg = err.response?.data?.reply || err.response?.data?.message || "Oops! Mera AI engine abhi connect nahi ho paya. Please check backend API Routes & Gemini API Keys.";
      setAiMessages(prev => [...prev, { role: 'ai', content: errorMsg }]);
      setIsAiTyping(false);
    }
  };

  const nodeTypes = useMemo(() => ({
    trigger: TriggerNode,
    message: (props) => <MessageNode {...props} templates={templates} />,
    delay: DelayNode,
    condition: ConditionNode,
    askQuestion: AskQuestionNode,
    menu: MenuNode
  }), [templates]);

  // 🛡️ Comprehensive Flow Security & Conflict Inspector
  const inspectFlowHealth = useCallback((customNodes = nodes, customEdges = edges) => {
    const issues = [];
    const passes = [];
    let score = 100;

    const currentNodes = customNodes || [];
    const currentEdges = customEdges || [];

    // 1. Trigger Node Check
    const triggerNodes = currentNodes.filter(n => n.type === 'trigger');
    if (triggerNodes.length === 0) {
      score -= 30;
      issues.push({
        severity: 'critical',
        type: 'missing_trigger',
        title: 'Start Trigger Missing 🚨',
        desc: 'Flow start hone ke liye koi "Start Trigger" block nahi hai.',
        fix: 'Sidebar se "Start Trigger" block drag karein aur use flow ke pehle message se connect karein.'
      });
    } else {
      passes.push({
        title: 'Start Trigger Configured ✅',
        desc: `${triggerNodes.length} Start Trigger block(s) canvas par maujood hain.`
      });

      // Check each trigger's keywords & cross-flow conflict
      triggerNodes.forEach((trig, idx) => {
        const kwRaw = trig.data?.keyword || trig.data?.keywords || '';
        const currentKeywords = kwRaw.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);

        if (currentKeywords.length === 0) {
          score -= 10;
          issues.push({
            severity: 'warning',
            type: 'empty_keyword',
            title: `Trigger ${idx + 1}: Khali Keywords ⚠️`,
            desc: 'Trigger me koi specific keywords nahi dale hain. Isse ye har incoming message par bina soche start ho sakta hai.',
            fix: 'Trigger block me specific keywords dalein jaise: "price, offer, booking, flat".'
          });
        } else {
          // Cross-flow conflict check against savedFlows
          savedFlows.forEach(otherFlow => {
            const isSameWorkspace = (otherFlow.workspaceId || 'main') === (selectedWorkspace || 'main');
            const isSamePlatform = (otherFlow.platform || 'whatsapp') === (platform || 'whatsapp');
            const isDifferentFlow = otherFlow._id !== loadedFlowId && otherFlow.name !== flowName;

            if (isSameWorkspace && isSamePlatform && isDifferentFlow && otherFlow.flowData?.nodes) {
              const otherTriggers = otherFlow.flowData.nodes.filter(n => n.type === 'trigger');
              otherTriggers.forEach(ot => {
                const otKwRaw = ot.data?.keyword || ot.data?.keywords || '';
                const otKeywords = otKwRaw.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
                const overlap = currentKeywords.filter(k => otKeywords.includes(k));

                if (overlap.length > 0) {
                  score -= 25;
                  issues.push({
                    severity: 'critical',
                    type: 'keyword_conflict',
                    title: `Keyword Clash Warning 🚨 ("${overlap.join(', ')}")`,
                    desc: `Keyword "${overlap.join(', ')}" aapke doosre flow "${otherFlow.name}" me bhi use ho raha hai! Same channel aur business me clash hone se customer ko galat flow ka reply chala jayega.`,
                    fix: `Is flow me alag keywords dalein ya "${otherFlow.name}" se ye keywords hata dein.`
                  });
                }
              });
            }
          });
        }

        // Check if trigger is connected to next block
        const hasOutgoing = currentEdges.some(e => e.source === trig.id);
        if (!hasOutgoing) {
          score -= 20;
          issues.push({
            severity: 'error',
            type: 'broken_trigger',
            title: `Trigger Kisi Block Se Connect Nahi Hai ⚠️`,
            desc: 'Start Trigger se koi arrow aage nahi ja raha hai. Customer aayega toh flow wahi ruk jayega.',
            fix: 'Trigger ke bottom dot ko agle message ya menu block ke top dot se connect karein.'
          });
        }
      });
    }

    // 2. Disconnected / Orphan Nodes Check
    const nonTriggerNodes = currentNodes.filter(n => n.type !== 'trigger');
    let orphanCount = 0;
    nonTriggerNodes.forEach(node => {
      const hasIncoming = currentEdges.some(e => e.target === node.id);
      if (!hasIncoming) {
        orphanCount++;
        score -= 10;
        issues.push({
          severity: 'warning',
          type: 'orphan_node',
          title: `Tuta Hua Block: "${node.data?.label || node.data?.message?.slice(0, 25) || node.type}" ⚠️`,
          desc: 'Ye block canvas par chhota hua hai lekin kisi pichle step se linked nahi hai.',
          fix: 'Ise pichle step ke arrow se jodein ya delete icon dabakar hata dein.'
        });
      }
    });

    if (orphanCount === 0 && nonTriggerNodes.length > 0) {
      passes.push({
        title: 'All Blocks Connected Seamlessly ✅',
        desc: 'Saare blocks aapas me sahi arrows ke sath jude huye hain.'
      });
    }

    // 3. Empty Message / Question Content Check
    let emptyContentCount = 0;
    currentNodes.forEach(node => {
      if (node.type === 'message' || node.type === 'sendMessage') {
        const msgText = node.data?.message || node.data?.label || '';
        const tplName = node.data?.template && node.data.template !== 'custom' ? node.data.template : '';
        if (!msgText.trim() && !tplName) {
          emptyContentCount++;
          score -= 10;
          issues.push({
            severity: 'warning',
            type: 'empty_content',
            title: 'Message Block Khali Hai ⚠️',
            desc: 'Send Message block me na koi Meta Template select hai aur na hi reply text likha hai.',
            fix: 'Message block par click karke Meta Template chunein ya reply text likhein.'
          });
        }
      }
      if (node.type === 'askQuestion') {
        const qText = node.data?.question || node.data?.label || '';
        if (!qText.trim()) {
          emptyContentCount++;
          score -= 10;
          issues.push({
            severity: 'warning',
            type: 'empty_content',
            title: 'Question Block Khali Hai ⚠️',
            desc: 'Ask Question block me koi sawal nahi likha hai.',
            fix: 'Sawal likhein jaise: "Aapka naam kya hai?".'
          });
        }
      }
      if (node.type === 'menu') {
        const opt1 = node.data?.opt1;
        const opt2 = node.data?.opt2;
        const opt3 = node.data?.opt3;
        const outgoingEdges = currentEdges.filter(e => e.source === node.id);
        const usedHandles = outgoingEdges.map(e => e.sourceHandle);

        if (opt1 && !usedHandles.includes('opt_0')) {
          score -= 5;
          issues.push({
            severity: 'info',
            type: 'unlinked_branch',
            title: `Menu Button 1 ("${opt1}") Aage Connect Nahi Hai ℹ️`,
            desc: 'Button 1 par customer click karega toh aage koi agla step linked nahi hai.',
            fix: 'Menu ke Button 1 ke dot se agle message block ko jodein.'
          });
        }
        if (opt2 && !usedHandles.includes('opt_1')) {
          score -= 5;
          issues.push({
            severity: 'info',
            type: 'unlinked_branch',
            title: `Menu Button 2 ("${opt2}") Aage Connect Nahi Hai ℹ️`,
            desc: 'Button 2 par customer click karega toh aage koi step linked nahi hai.',
            fix: 'Menu ke Button 2 ke dot se agle message block ko jodein.'
          });
        }
        if (opt3 && !usedHandles.includes('opt_2')) {
          score -= 5;
          issues.push({
            severity: 'info',
            type: 'unlinked_branch',
            title: `Menu Button 3 ("${opt3}") Aage Connect Nahi Hai ℹ️`,
            desc: 'Button 3 par customer click karega toh aage koi step linked nahi hai.',
            fix: 'Menu ke Button 3 ke dot se agle message block ko jodein.'
          });
        }
      }
    });

    if (emptyContentCount === 0 && currentNodes.length > 0) {
      passes.push({
        title: 'Valid Message Text & Copy ✅',
        desc: 'Sabhi blocks me proper conversational messages bhare huye hain.'
      });
    }

    const finalScore = Math.max(0, Math.min(100, score));
    const report = { score: finalScore, issues, passes };
    setHealthReport(report);
    return report;
  }, [nodes, edges, savedFlows, loadedFlowId, flowName, selectedWorkspace, platform]);

  const executeSaveToBackend = async () => {
    setIsSaving(true);
    try {
      const flowData = reactFlowInstance.toObject();
      const finalName = flowName.trim() === '' ? `Flow-${Math.floor(Math.random() * 1000)}` : flowName;
      const saveRes = await api.post('/whatsapp/flows', {
        ...(loadedFlowId ? { flowId: loadedFlowId } : {}),
        name: finalName,
        flowData,
        workspaceId: selectedWorkspace,
        platform
      });
      if (saveRes.data?.flow?._id) {
        setLoadedFlowId(saveRes.data.flow._id);
        fetchLiveDiagnostics(saveRes.data.flow._id, selectedWorkspace, platform);
      } else {
        fetchLiveDiagnostics(loadedFlowId, selectedWorkspace, platform);
      }
      await fetchSavedFlows();
      
      if (saveRes.data?.conflicts && saveRes.data.conflicts.length > 0) {
        toast((t) => (
          <div className="flex flex-col gap-1">
            <span className="font-bold text-amber-400">⚠️ Keyword Conflict Detected</span>
            <span className="text-xs text-gray-200">{saveRes.data.conflicts[0].message}</span>
          </div>
        ), { duration: 7000, icon: '⚠️' });
      } else {
        toast.success((t) => (
          <div className="flex items-center justify-between gap-3">
            <span className="font-bold text-xs">🎉 Flow "{finalName}" saved!</span>
            <button 
              onClick={() => { toast.dismiss(t.id); setIsSimulatorOpen(true); }}
              className="px-2.5 py-1 bg-emerald-800 hover:bg-emerald-700 text-white font-black text-[11px] rounded-lg shadow-sm shrink-0 border border-emerald-400/40 cursor-pointer active:scale-95"
            >
              Test Flow 📱
            </button>
          </div>
        ), { duration: 6000 });
      }
    } catch (error) {
      console.error("Failed to save flow:", error);
      toast.error(error.response?.data?.message || "Failed to save automation flow.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async () => {
    if (!reactFlowInstance) {
      toast.error("Flow builder is still loading. Please wait.");
      return;
    }

    // 🛡️ Auto-Run Flow Doctor Security Check before saving
    const report = inspectFlowHealth();
    const hasCriticalIssues = report.issues.some(i => i.severity === 'critical' || i.severity === 'error');

    if (hasCriticalIssues) {
      setIsHealthModalOpen(true);
      toast.error("Flow Security Warning: Galtiyan ya Keyword Conflict mila hai! Please review inspector.");
      return;
    }

    await executeSaveToBackend();
  };

  const fetchLiveDiagnostics = useCallback(async (fId = loadedFlowId, wsId = selectedWorkspace, plat = platform) => {
    setLoadingDiagnostics(true);
    try {
      const res = await api.get('/whatsapp/flows/diagnostics', {
        params: {
          ...(fId ? { flowId: fId } : {}),
          workspaceId: wsId || 'main',
          platform: plat || 'whatsapp'
        }
      });
      if (res.data?.data) {
        setLiveDiagnostics(res.data.data);
      }
    } catch (err) {
      console.error('Flow diagnostics error:', err);
    } finally {
      setLoadingDiagnostics(false);
    }
  }, [loadedFlowId, selectedWorkspace, platform]);

  useEffect(() => {
    fetchLiveDiagnostics(loadedFlowId, selectedWorkspace, platform);
  }, [loadedFlowId, selectedWorkspace, platform, fetchLiveDiagnostics]);

  // 🚀 Fetch and Load Flows Logic
  const fetchSavedFlows = useCallback(async () => {
    try {
      const res = await api.get('/whatsapp/flows', {
        params: { platform: 'all', workspaceId: 'all' }
      });
      setSavedFlows(res.data.data || []);
    } catch (err) {
      console.error("Fetch flows error:", err);
      toast.error("Failed to fetch flows.");
    }
  }, []);

  useEffect(() => {
    fetchSavedFlows();
  }, [fetchSavedFlows]);

  const loadFlow = async (flow) => {
    try {
      skipNextWorkspaceEffect.current = true;
      const res = await api.get(`/whatsapp/flows?flowId=${flow._id}`);
      const fullFlow = res.data.data[0];

      if (!fullFlow || !fullFlow.flowData) return toast.error("Could not load flow details.");

      const flowPlatform = fullFlow.platform || platform;
      const normalizedNodes = (fullFlow.flowData.nodes || []).map((node) => ({
        ...node,
        data: { ...(node.data || {}), platform: flowPlatform },
      }));

      setNodes(normalizedNodes);
      setEdges(fullFlow.flowData.edges || []);
      setFlowName(fullFlow.name || '');
      setPlatform(flowPlatform);
      setSelectedWorkspace(fullFlow.workspaceId || 'main');
      setLoadedFlowId(fullFlow._id);
      setIsFlowListOpen(false);
      setIsMobileDrawerOpen(false);
      toast.success(`Loaded Flow: ${fullFlow.name}`);
      setTimeout(() => fitView({ padding: 0.2, duration: 400 }), 50);
    } catch {
      toast.error("Failed to load flow data.");
    }
  };

  // 🚀 Pre-built Templates (1-Click Deploy)
  const loadTemplate = (type) => {
    let newNodes = [];
    let newEdges = [];
    let targetPlatform = 'whatsapp';
    let targetName = 'New Flow';
    
    if (type === 'ig_business_promo') {
      targetPlatform = 'instagram';
      targetName = 'Instagram Business Offer & DM Flow';
      newNodes = [
        { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, price, offer, discount, buy, catalog, link' }, position: { x: 250, y: 50 } },
        { id: '2', type: 'menu', data: { message: `Welcome to ${mainBusinessName}! 🎉 How can we help you on Instagram today?`, opt1: 'Get 15% OFF Coupon 🎁', opt2: 'Browse Catalog / Services 🛍️', opt3: 'Talk to Support 💬' }, position: { x: 250, y: 200 } },
        { id: '3', type: 'message', data: { message: '🎉 Here is your special 15% discount coupon: *WELCOME15*! Use it on our website during checkout.' }, position: { x: 50, y: 480 } },
        { id: '4', type: 'message', data: { message: '🌐 Browse our complete collection and pricing here: [Your Store Link]. Let us know what you love!' }, position: { x: 380, y: 480 } },
        { id: '5', type: 'askQuestion', data: { question: 'Please share your query or order details, and our support team will assist you shortly.', replyType: 'open' }, position: { x: 700, y: 480 } },
        { id: '6', type: 'message', data: { message: 'Thank you! Our support agent has received your request and will DM you soon. 🙏' }, position: { x: 700, y: 720 } }
      ];
      newEdges = [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3', sourceHandle: 'opt_0' },
        { id: 'e2-4', source: '2', target: '4', sourceHandle: 'opt_1' },
        { id: 'e2-5', source: '2', target: '5', sourceHandle: 'opt_2' },
        { id: 'e5-6', source: '5', target: '6', sourceHandle: 'replied' }
      ];
    } else if (type === 'real_estate_inquiry') {
      targetPlatform = platform || 'whatsapp';
      targetName = 'Real Estate Property Finder';
      newNodes = [
        { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, property, buy, rent, flat, plot, site visit' }, position: { x: 250, y: 50 } },
        { id: '2', type: 'askQuestion', data: { question: `Welcome to ${mainBusinessName}! 🏢 Are you looking to Buy or Rent a property?`, replyType: 'open' }, position: { x: 250, y: 200 } },
        { id: '3', type: 'askQuestion', data: { question: 'Great! Please share your preferred City and Budget.', replyType: 'open' }, position: { x: 250, y: 440 } },
        { id: '4', type: 'message', data: { message: 'Thanks {{name}}! We have noted your preferences. Our property expert will contact you with top verified properties! ⏳' }, position: { x: 250, y: 680 } }
      ];
      newEdges = [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' },
        { id: 'e3-4', source: '3', target: '4', sourceHandle: 'replied' }
      ];
    } else if (type === 'ecommerce_store') {
      targetPlatform = 'whatsapp';
      targetName = 'E-Commerce Catalog & Support';
      newNodes = [
        { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, catalog, buy, order, track, store' }, position: { x: 250, y: 50 } },
        { id: '2', type: 'menu', data: { message: `Welcome to ${mainBusinessName}! 🛍️ What would you like to do?`, opt1: 'View Catalog 📦', opt2: 'Track Order 🚚', opt3: 'Talk to Sales 📞' }, position: { x: 250, y: 200 } },
        { id: '3', type: 'message', data: { message: 'Here is our latest collection: [Store Link]. Let us know what you like!' }, position: { x: 50, y: 480 } },
        { id: '4', type: 'askQuestion', data: { question: 'Please share your Order ID or registered mobile number to track status.', replyType: 'open' }, position: { x: 380, y: 480 } },
        { id: '5', type: 'message', data: { message: 'A sales representative will connect with you in 2 minutes! 📞' }, position: { x: 700, y: 480 } },
        { id: '6', type: 'message', data: { message: 'Thanks! Fetching your live shipment tracking details now...' }, position: { x: 380, y: 720 } }
      ];
      newEdges = [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3', sourceHandle: 'opt_0' },
        { id: 'e2-4', source: '2', target: '4', sourceHandle: 'opt_1' },
        { id: 'e2-5', source: '2', target: '5', sourceHandle: 'opt_2' },
        { id: 'e4-6', source: '4', target: '6', sourceHandle: 'replied' }
      ];
    } else if (type === 'influencer_collab') {
      targetPlatform = 'instagram';
      targetName = 'Creator Brand Collab & PR Flow';
      newNodes = [
        { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'collab, sponsor, brand, pr, ad, promotion, fan, rate' }, position: { x: 250, y: 50 } },
        { id: '2', type: 'menu', data: { message: 'Hi! 👋 Thanks for reaching out. What are you looking for?', opt1: 'Collab / PR 🤝', opt2: 'Brand Promotion 🚀', opt3: 'Just a Fan ❤️' }, position: { x: 250, y: 200 } },
        { id: '3', type: 'askQuestion', data: { question: 'Awesome! Please share your Brand Name, Budget, and Campaign Details.', replyType: 'open' }, position: { x: 50, y: 520 } },
        { id: '4', type: 'askQuestion', data: { question: 'Great! What kind of promotion? (Reel/Story) Will you provide the script? And what is the budget?', replyType: 'open' }, position: { x: 380, y: 520 } },
        { id: '5', type: 'message', data: { message: 'Aww! Thank you so much for the love and support! Means the world to me. ❤️✨' }, position: { x: 700, y: 520 } },
        { id: '6', type: 'message', data: { message: 'Thank you! ✅ I have saved your details. My team will review and share the Media Kit shortly!' }, position: { x: 220, y: 800 } }
      ];
      newEdges = [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3', sourceHandle: 'opt_0' },
        { id: 'e2-4', source: '2', target: '4', sourceHandle: 'opt_1' },
        { id: 'e2-5', source: '2', target: '5', sourceHandle: 'opt_2' },
        { id: 'e3-6', source: '3', target: '6', sourceHandle: 'replied' },
        { id: 'e4-6', source: '4', target: '6', sourceHandle: 'replied' }
      ];
    } else {
      // default: lead_gen
      targetPlatform = 'whatsapp';
      targetName = 'WhatsApp Business Lead Flow';
      newNodes = [
        { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, price, wholesale, b2b, catalog, info' }, position: { x: 250, y: 50 } },
        { id: '2', type: 'askQuestion', data: { question: `Welcome to ${mainBusinessName}! 🏢 To serve you better, please reply with your Full Name and City.`, replyType: 'open' }, position: { x: 250, y: 200 } },
        { id: '3', type: 'askQuestion', data: { question: 'Thanks! What products/services are you looking for today?', replyType: 'open' }, position: { x: 250, y: 440 } },
        { id: '4', type: 'message', data: { message: 'Great! Our sales team has been notified and will contact you shortly!' }, position: { x: 250, y: 680 } }
      ];
      newEdges = [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' },
        { id: 'e3-4', source: '3', target: '4', sourceHandle: 'replied' }
      ];
    }

    setPlatform(targetPlatform);
    setFlowName(targetName);
    setNodes(newNodes);
    setEdges(newEdges);
    setIsMobileDrawerOpen(false);
    toast.success(`Loaded ${targetName} (${targetPlatform === 'instagram' ? 'Instagram' : 'WhatsApp'})!`);
    setTimeout(() => fitView({ padding: 0.2, duration: 400 }), 50);
  };

  const handleDeleteFlow = async (flowId, fName) => {
    if (!window.confirm(`Are you sure you want to permanently delete the flow "${fName}"?`)) return;
    try {
      await api.delete(`/whatsapp/flows/${flowId}`);
      toast.success(`Flow "${fName}" deleted.`);
      setSavedFlows(prev => prev.filter(f => f._id !== flowId));
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to delete flow.");
    }
  };

  const handleToggleSavedFlow = async (flowId) => {
    try {
      const res = await api.patch(`/whatsapp/flows/${flowId}/toggle`);
      const nextState = res.data?.isActive !== false;
      setSavedFlows(prev => prev.map(f => f._id === flowId ? { ...f, isActive: nextState } : f));
      toast.success(nextState ? 'Flow ACTIVE ✅' : 'Flow PAUSED ⏸️');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to toggle flow status.');
    }
  };

  const handleRenameFlow = async (flowId, currentName) => {
    const newName = prompt("Enter the new name for the flow:", currentName);
    if (!newName || newName.trim() === "" || newName.trim() === currentName) return;

    try {
      const res = await api.patch(`/whatsapp/flows/${flowId}/rename`, { newName: newName.trim() });
      toast.success("Flow renamed successfully!");
      setSavedFlows(prev => prev.map(f => f._id === flowId ? res.data.flow : f));
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to rename flow.");
    }
  };

  const handleBackToMobile = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = '/mobile';
    }
  };

  const handleAutoAlignNodes = () => {
    setNodes(prevNodes => {
      let currentY = 50;
      return prevNodes.map((node) => {
        const updated = {
          ...node,
          position: { x: 250, y: currentY }
        };
        currentY += 240;
        return updated;
      });
    });
    setTimeout(() => {
      fitView({ padding: 0.25, duration: 300 });
    }, 100);
    toast.success('Flow nodes neatly aligned! ✨');
  };

  const workspaceExists = (id) => id === 'main' || workspaces.some(ws => ws._id === id);

  return (
    <>
    {/* Help Guide Modal */}
    {isGuideOpen && (
      <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-[#111111] border border-gray-800 rounded-2xl p-6 md:p-8 w-full max-w-lg shadow-2xl relative">
          <button onClick={() => setIsGuideOpen(false)} className="absolute top-4 right-4 text-gray-500 hover:text-white">
            <X size={22} />
          </button>
          <h2 className="text-xl md:text-2xl font-bold text-white mb-2 flex items-center gap-2">
            <HelpCircle className="text-blue-500" /> How to use Flow Builder
          </h2>
          <p className="text-gray-400 text-xs md:text-sm mb-6">Build automation rules without coding by simply connecting blocks.</p>
          
          <div className="space-y-3 mb-6">
            <div className="bg-[#1a1a1a] p-3.5 rounded-xl border border-gray-800">
              <p className="text-emerald-400 font-bold text-sm mb-0.5">1. Start with a Trigger</p>
              <p className="text-xs text-gray-300">The first block decides WHEN the flow will run (e.g., "When Keyword is HI").</p>
            </div>
            <div className="bg-[#1a1a1a] p-3.5 rounded-xl border border-gray-800">
              <p className="text-blue-400 font-bold text-sm mb-0.5">2. Add Actions</p>
              <p className="text-xs text-gray-300">Tap "[+ Add Step]" or drag items like "Send Message" onto the canvas.</p>
            </div>
            <div className="bg-[#1a1a1a] p-3.5 rounded-xl border border-gray-800">
              <p className="text-orange-400 font-bold text-sm mb-0.5">3. Connect the Dots</p>
              <p className="text-xs text-gray-300">Touch/drag from the bottom dot of one block to the top dot of another block to link them.</p>
            </div>
          </div>
          <button onClick={() => setIsGuideOpen(false)} className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-colors text-sm">Got it, let's build! 🚀</button>
        </div>
      </div>
    )}

    {/* Saved Flows List Modal */}
    {isFlowListOpen && (
      <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-[#111111] border border-gray-800 rounded-2xl p-6 md:p-8 w-full max-w-2xl shadow-2xl relative max-h-[80vh] flex flex-col">
          <button onClick={() => setIsFlowListOpen(false)} className="absolute top-4 right-4 text-gray-500 hover:text-white">
            <X size={22} />
          </button>
          <h2 className="text-xl md:text-2xl font-bold text-white mb-4 flex items-center gap-2">
            <FolderOpen className="text-indigo-500" /> My Saved Automations
          </h2>
          <div className="overflow-y-auto flex-1 space-y-3 pr-1">
            {savedFlows.length === 0 ? (
              <p className="text-gray-500 text-center py-10 text-sm">No saved flows found. Build and save one first!</p>
            ) : (
              savedFlows.map(flow => (
                <div key={flow._id} className="bg-[#1a1a1a] border border-gray-700 p-3.5 rounded-xl flex justify-between items-center hover:border-indigo-500 transition-colors">
                  <div className="flex-1 pr-2">
                    <h3 className="font-bold text-white text-sm md:text-base">{flow.name}</h3>
                    <p className="text-[11px] text-gray-400">
                      Workspace: {flow.workspaceId === 'main' || !flow.workspaceId ? mainBusinessName : (workspaces.find(w => (w._id || w.id) === flow.workspaceId)?.name || 'Sub-business')}
                    </p>
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded mt-1 inline-block ${flow.platform === 'instagram' ? 'bg-pink-500/20 text-pink-400' : 'bg-green-500/20 text-green-400'}`}>
                      {flow.platform === 'instagram' ? 'Instagram' : 'WhatsApp'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleToggleSavedFlow(flow._id)}
                      className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition-colors ${flow.isActive !== false ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40' : 'bg-gray-800 text-gray-400 border-gray-700'}`}
                      title="Toggle Active / Paused"
                    >
                      {flow.isActive !== false ? 'ACTIVE ✅' : 'PAUSED ⏸️'}
                    </button>
                    <button onClick={() => handleRenameFlow(flow._id, flow.name)} className="p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg transition-colors" title="Rename"><Edit size={15} /></button>
                    <button onClick={() => handleDeleteFlow(flow._id, flow.name)} className="p-2 text-gray-400 hover:text-rose-400 hover:bg-gray-700 rounded-lg transition-colors" title="Delete"><Trash2 size={15} /></button>
                    <button onClick={() => loadFlow(flow)} className="bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 rounded-lg font-bold text-xs transition-colors">
                      Load
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    )}

    {/* 🚀 EXTERNAL AI FLOW SCRIPT GENERATOR & 1-CLICK IMPORTER MODAL */}
    {isScriptModalOpen && (
      <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 md:p-6 animate-fade-in">
        <div className="bg-[#111116] border border-gray-800 rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
          
          {/* Modal Header */}
          <div className="bg-gradient-to-r from-blue-900/40 via-indigo-900/30 to-purple-900/40 border-b border-gray-800 p-4 md:p-5 flex justify-between items-center shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/20 text-white shrink-0">
                <Sparkles size={20} />
              </div>
              <div>
                <h2 className="text-base md:text-lg font-black text-white flex items-center gap-2">
                  AI Flow Script Architect ⚡
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30 hidden sm:inline">
                    ChatGPT & Gemini Compatible
                  </span>
                </h2>
                <p className="text-xs text-gray-400">Generate personalized prompts, discuss with external AI, and import the flow canvas in 1-click!</p>
              </div>
            </div>
            <button 
              onClick={() => setIsScriptModalOpen(false)}
              className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-gray-800/80 transition-colors"
            >
              <X size={20} />
            </button>
          </div>

          {/* Modal Tabs */}
          <div className="flex border-b border-gray-800 bg-[#0d0d12] shrink-0">
            <button
              onClick={() => setScriptModalTab('prompt')}
              className={`flex-1 py-3 px-3 text-xs md:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
                scriptModalTab === 'prompt'
                  ? 'border-blue-500 text-blue-400 bg-blue-500/10'
                  : 'border-transparent text-gray-400 hover:text-gray-200'
              }`}
            >
              <Copy size={15} />
              <span>1. Master Prompt</span>
            </button>
            <button
              onClick={() => setScriptModalTab('paste')}
              className={`flex-1 py-3 px-3 text-xs md:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
                scriptModalTab === 'paste'
                  ? 'border-emerald-500 text-emerald-400 bg-emerald-500/10'
                  : 'border-transparent text-gray-400 hover:text-gray-200'
              }`}
            >
              <FileCode size={15} />
              <span>2. Paste & Build Canvas</span>
            </button>
          </div>

          {/* Modal Tab Content */}
          <div className="p-4 md:p-6 overflow-y-auto flex-1 space-y-4">
            
            {/* TAB 1: MASTER PROMPT GENERATOR */}
            {scriptModalTab === 'prompt' && (
              <div className="space-y-4 animate-fade-in">
                
                {/* Auto-injected Business Details Selector */}
                <div className="bg-[#171720] border border-gray-800 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
                      🏢 Customize Prompt for Your Business:
                    </h3>
                    <span className="text-[11px] text-gray-400">
                      Channel: <strong className={platform === 'instagram' ? 'text-pink-400' : 'text-green-400'}>{platform === 'instagram' ? 'Instagram' : 'WhatsApp'}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-gray-400 block mb-1">Business Name</label>
                      <input
                        type="text"
                        value={scriptBizName}
                        onChange={(e) => setScriptBizName(e.target.value)}
                        placeholder="e.g. Royal Fashion Boutique"
                        className="w-full bg-black/60 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-gray-400 block mb-1">Industry / Category</label>
                      <select
                        value={scriptIndustry}
                        onChange={(e) => {
                          const val = e.target.value;
                          setScriptIndustry(val);
                          const preset = INDUSTRY_PRESETS.find(i => i.id === val);
                          if (preset && (!scriptProducts || INDUSTRY_PRESETS.some(p => p.defaultProducts === scriptProducts))) {
                            setScriptProducts(preset.defaultProducts);
                          }
                        }}
                        className="w-full bg-black/60 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-blue-500 cursor-pointer"
                      >
                        {INDUSTRY_PRESETS.map((ind) => (
                          <option key={ind.id} value={ind.id}>{ind.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="text-[11px] font-bold text-gray-400 block mb-1">Products / Services Offered</label>
                      <input
                        type="text"
                        value={scriptProducts}
                        onChange={(e) => setScriptProducts(e.target.value)}
                        placeholder="e.g. Sarees, Kurtis, Lehengas, Western Wear"
                        className="w-full bg-black/60 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-blue-500"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="text-[11px] font-bold text-gray-400 block mb-1">Automation Flow Goal</label>
                      <select
                        value={scriptGoal}
                        onChange={(e) => setScriptGoal(e.target.value)}
                        className="w-full bg-black/60 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-blue-500 cursor-pointer"
                      >
                        {GOAL_PRESETS.map((g) => (
                          <option key={g.id} value={g.id}>{g.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Master Prompt Output Box */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-gray-300">Generated Master AI Prompt:</label>
                    <button
                      onClick={handleCopyPrompt}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black transition-all active:scale-95 shadow-md shadow-blue-600/30"
                    >
                      {isCopyingPrompt ? <Check size={14} className="text-emerald-300" /> : <Copy size={14} />}
                      <span>{isCopyingPrompt ? 'Copied to Clipboard! ✨' : 'Copy Master Prompt 📋'}</span>
                    </button>
                  </div>

                  <div className="bg-[#0b0b0f] border border-gray-800 rounded-2xl p-3 font-mono text-[11px] text-gray-300 max-h-52 overflow-y-auto whitespace-pre-wrap select-all">
                    {generatedMasterPrompt}
                  </div>
                </div>

                {/* Quick Launch Buttons for External AI Tools */}
                <div className="bg-[#14141c] border border-gray-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-gray-300 font-semibold">
                    <span>Open External AI:</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href="https://chatgpt.com"
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 rounded-xl text-xs font-bold transition-colors"
                    >
                      <span>ChatGPT</span>
                      <ExternalLink size={12} />
                    </a>
                    <a
                      href="https://gemini.google.com"
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 rounded-xl text-xs font-bold transition-colors"
                    >
                      <span>Gemini AI</span>
                      <ExternalLink size={12} />
                    </a>
                    <button
                      onClick={() => setScriptModalTab('paste')}
                      className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-colors"
                    >
                      <span>Next: Paste Script ➔</span>
                    </button>
                  </div>
                </div>

              </div>
            )}

            {/* TAB 2: PASTE SCRIPT & 1-CLICK BUILD */}
            {scriptModalTab === 'paste' && (
              <div className="space-y-4 animate-fade-in">
                <div>
                  <label className="text-xs font-bold text-gray-300 block mb-1.5">
                    Paste ChatGPT / Gemini Response or Flow JSON:
                  </label>
                  <textarea
                    value={pastedJson}
                    onChange={(e) => setPastedJson(e.target.value)}
                    rows={9}
                    placeholder={`Paste output from ChatGPT or Gemini here...\n\nExample:\n{\n  "flowName": "Clothing Store Flow",\n  "nodes": [...],\n  "edges": [...]\n}`}
                    className="w-full bg-[#0b0b0f] border border-gray-700 rounded-2xl p-3.5 font-mono text-xs text-white outline-none focus:border-emerald-500 leading-relaxed"
                  />
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                  <div className="text-[11px] text-gray-400">
                    💡 <em>Tip: You can paste the whole AI response or just the JSON block. Our parser handles everything automatically!</em>
                  </div>
                  <button
                    onClick={handleBuildFromPastedScript}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs md:text-sm rounded-2xl shadow-xl shadow-emerald-600/30 active:scale-95 transition-all shrink-0"
                  >
                    <Sparkles size={16} />
                    <span>Build Flow Canvas in 1-Click 🚀</span>
                  </button>
                </div>
              </div>
            )}

          </div>

        </div>
      </div>
    )}

    {/* 🛡️ FLOW DOCTOR / CONFLICT & SECURITY INSPECTOR MODAL */}
    {isHealthModalOpen && (
      <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 md:p-6 animate-fade-in">
        <div className="bg-[#111116] border border-gray-800 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
          {/* Header */}
          <div className="bg-gradient-to-r from-emerald-950/40 via-gray-900 to-indigo-950/40 border-b border-gray-800 p-4 md:p-5 flex justify-between items-center shrink-0">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shadow-lg text-white shrink-0 ${
                healthReport.score === 100 ? 'bg-emerald-600 shadow-emerald-600/30' : healthReport.score >= 70 ? 'bg-amber-600 shadow-amber-600/30' : 'bg-rose-600 shadow-rose-600/30'
              }`}>
                {healthReport.score === 100 ? <ShieldCheck size={22} /> : healthReport.score >= 70 ? <AlertTriangle size={22} /> : <ShieldAlert size={22} />}
              </div>
              <div>
                <h2 className="text-base md:text-lg font-black text-white flex items-center gap-2">
                  Flow Doctor & Security Inspector 🛡️
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    healthReport.score === 100 
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' 
                      : healthReport.score >= 70 
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' 
                        : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  }`}>
                    {healthReport.score}% Health Score
                  </span>
                </h2>
                <p className="text-xs text-gray-400">Deep conflict scanner, cross-flow keyword verification & node integrity check</p>
              </div>
            </div>
            <button 
              onClick={() => setIsHealthModalOpen(false)}
              className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-gray-800/80 transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>

          {/* Health Score Meter & Status Banner */}
          <div className="p-4 md:p-5 border-b border-gray-800/80 bg-[#0d0d12] space-y-2.5 shrink-0">
            <div className="flex justify-between items-center text-xs font-bold">
              <span className="text-gray-300">Flow Execution Health:</span>
              <span className={healthReport.score === 100 ? 'text-emerald-400' : healthReport.score >= 70 ? 'text-amber-400' : 'text-rose-400'}>
                {healthReport.score === 100 
                  ? '100% Conflict-Free & Production Ready ✅' 
                  : `${healthReport.issues.length} Issue(s) Detected - Needs Attention ⚠️`}
              </span>
            </div>
            <div className="w-full bg-gray-800 h-2.5 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all duration-500 rounded-full ${
                  healthReport.score === 100 ? 'bg-gradient-to-r from-emerald-500 to-teal-400' : healthReport.score >= 70 ? 'bg-gradient-to-r from-amber-500 to-yellow-400' : 'bg-gradient-to-r from-rose-500 to-red-400'
                }`}
                style={{ width: `${healthReport.score}%` }}
              />
            </div>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              {healthReport.score === 100
                ? 'Aapka flow perfectly connected hai aur kisi bhi doosre flow ke triggers ke sath conflict nahi kar raha hai.'
                : 'Agar kisi flow me keyword clashes ya disconnected blocks hote hain toh customer ka message atak sakta hai. Niche diye fixes follow karein:'}
            </p>
          </div>

          {/* Report Body: Issues & Passes */}
          <div className="p-4 md:p-5 overflow-y-auto flex-1 space-y-4">
            {/* Live Branch & Webhook Link Check Panel */}
            <div className="bg-[#0d0d14] border border-gray-800 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-blue-400 flex items-center gap-1.5">
                    🔌 Live Branch &amp; Channel Link Status
                  </h3>
                  <p className="text-[11px] text-gray-400">
                    {liveDiagnostics
                      ? `${liveDiagnostics.branchName} (${liveDiagnostics.platform === 'instagram' ? 'Instagram' : 'WhatsApp'})`
                      : 'Backend se live link & webhook status check ho raha hai...'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {liveDiagnostics && (
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                      liveDiagnostics.isLiveReady
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    }`}>
                      {liveDiagnostics.isLiveReady ? 'LINKED & LIVE ✅' : 'ACTION NEEDED ⚠️'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => fetchLiveDiagnostics(loadedFlowId, selectedWorkspace, platform)}
                    disabled={loadingDiagnostics}
                    className="px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-[11px] font-bold text-gray-200 disabled:opacity-50"
                  >
                    {loadingDiagnostics ? 'Checking...' : 'Re-Check 🔄'}
                  </button>
                </div>
              </div>

              {liveDiagnostics?.checks && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {liveDiagnostics.checks.map((chk) => (
                    <div
                      key={chk.key}
                      className={`rounded-xl p-2.5 border text-[11px] flex items-start gap-2 ${
                        chk.ok ? 'bg-emerald-950/15 border-emerald-500/25' : 'bg-rose-950/20 border-rose-500/40'
                      }`}
                    >
                      <span className="shrink-0 mt-0.5">{chk.ok ? '✅' : '❌'}</span>
                      <div className="min-w-0">
                        <div className="font-bold text-white">{chk.label}</div>
                        <div className="text-[10px] text-gray-300 leading-snug mt-0.5">{chk.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {liveDiagnostics?.ownerPhoneTip && (
                <div className="bg-indigo-950/30 border border-indigo-500/30 rounded-xl p-2.5 text-[11px] text-indigo-200 leading-relaxed">
                  💡 {liveDiagnostics.ownerPhoneTip}
                </div>
              )}
            </div>

            {/* Issues List */}
            {healthReport.issues.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
                  <AlertCircle size={14} /> Issues & Conflicts Found ({healthReport.issues.length}):
                </h3>
                <div className="space-y-2.5">
                  {healthReport.issues.map((iss, idx) => (
                    <div 
                      key={idx} 
                      className={`p-3.5 rounded-2xl border ${
                        iss.severity === 'critical' 
                          ? 'bg-rose-950/20 border-rose-500/50' 
                          : iss.severity === 'error' 
                            ? 'bg-amber-950/20 border-amber-500/50' 
                            : 'bg-gray-900/60 border-gray-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <span className="font-bold text-xs md:text-sm text-white flex items-center gap-1.5">
                          {iss.severity === 'critical' ? '🚨' : iss.severity === 'error' ? '⚠️' : 'ℹ️'} {iss.title}
                        </span>
                        <span className={`text-[10px] uppercase font-black px-2 py-0.5 rounded-md shrink-0 ${
                          iss.severity === 'critical' ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' : iss.severity === 'error' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                        }`}>
                          {iss.severity}
                        </span>
                      </div>
                      <p className="text-xs text-gray-300 leading-relaxed mb-2">
                        {iss.desc}
                      </p>
                      <div className="bg-[#0e0e14] border border-gray-800/80 rounded-xl p-2 flex items-start gap-2">
                        <span className="text-xs">💡</span>
                        <p className="text-[11px] text-emerald-300 font-medium">
                          <strong>Solution:</strong> {iss.fix}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Passes Checklist */}
            {healthReport.passes.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 size={14} /> Verified Health Passes ({healthReport.passes.length}):
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {healthReport.passes.map((pass, idx) => (
                    <div key={idx} className="bg-emerald-950/10 border border-emerald-500/25 rounded-xl p-2.5 flex items-start gap-2">
                      <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-emerald-300">{pass.title}</p>
                        <p className="text-[10px] text-gray-400 leading-tight mt-0.5">{pass.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="p-4 bg-[#0e0e14] border-t border-gray-800 flex items-center justify-between gap-3 shrink-0">
            <button
              onClick={() => setIsHealthModalOpen(false)}
              className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white rounded-xl font-bold text-xs transition-all cursor-pointer"
            >
              Fix on Canvas ✏️
            </button>

            <div className="flex items-center gap-2">
              {healthReport.score < 100 && (
                <button
                  onClick={async () => {
                    setIsHealthModalOpen(false);
                    await executeSaveToBackend();
                  }}
                  disabled={isSaving}
                  className="px-3.5 py-2 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 rounded-xl font-bold text-xs transition-all cursor-pointer"
                  title="Save despite warnings"
                >
                  Save Anyway ⚠️
                </button>
              )}

              <button
                onClick={async () => {
                  setIsHealthModalOpen(false);
                  await executeSaveToBackend();
                }}
                disabled={isSaving}
                className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl font-black text-xs transition-all shadow-md shadow-emerald-600/30 cursor-pointer"
              >
                {healthReport.score === 100 ? 'Looks Perfect! Save & Deploy 🚀' : 'Confirm & Save Flow 💾'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )}

    {/* 📱 PURE CLIENT-SIDE FLOW SIMULATOR (PHONE SANDBOX) */}
    <FlowSimulatorModal
      isOpen={isSimulatorOpen}
      onClose={() => setIsSimulatorOpen(false)}
      nodes={nodes}
      edges={edges}
      platform={platform}
      flowName={flowName}
      businessName={workspaces.find(w => (w._id || w.id) === selectedWorkspace)?.name || mainBusinessName}
    />

    {/* 🚀 MOBILE SLIDE-UP BOTTOM DRAWER FOR ADDING NODES */}
    {isMobileDrawerOpen && (
      <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end justify-center md:hidden animate-fade-in" onClick={() => setIsMobileDrawerOpen(false)}>
        <div className="bg-[#111116] border-t border-gray-800 rounded-t-3xl p-5 w-full max-h-[75vh] overflow-y-auto space-y-4 shadow-2xl" onClick={e => e.stopPropagation()}>
          <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mb-1 cursor-pointer" onClick={() => setIsMobileDrawerOpen(false)} />
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-black text-white">Add Step to Flow ⚡</h3>
              <p className="text-xs text-gray-400">Tap any block to insert it into canvas</p>
            </div>
            <button onClick={() => setIsMobileDrawerOpen(false)} className="text-gray-400 p-1">
              <X size={20} />
            </button>
          </div>

          {/* 🚀 Mobile AI Script Generator Button */}
          <button 
            onClick={() => { setIsMobileDrawerOpen(false); setIsScriptModalOpen(true); }}
            className="w-full bg-gradient-to-r from-purple-900/50 via-indigo-900/50 to-blue-900/50 border border-purple-500/50 p-3 rounded-2xl flex items-center justify-between text-left active:scale-95 transition-all shadow-md shadow-purple-900/20"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0">
                <Sparkles size={18} />
              </div>
              <div>
                <div className="font-bold text-xs text-white">External AI Flow Architect ✨</div>
                <div className="text-[10px] text-purple-200/80">Copy prompt for ChatGPT & paste JSON to build</div>
              </div>
            </div>
            <span className="text-[10px] font-bold bg-purple-600 text-white px-2 py-1 rounded-lg">Open ➔</span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button 
              onClick={() => onNodeClickAdd('💬 Send Message')} 
              className="bg-[#1a1a24] border border-blue-500/40 hover:border-blue-500 p-3 rounded-2xl flex items-center gap-2.5 text-left active:scale-95 transition-all shadow-sm"
            >
              <div className="w-8 h-8 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                <MessageSquare size={18} />
              </div>
              <div>
                <div className="font-bold text-xs text-white">Send Message</div>
                <div className="text-[10px] text-gray-400">Bot text or template</div>
              </div>
            </button>

            <button 
              onClick={() => onNodeClickAdd('⚡ Ask Question')} 
              className="bg-[#1a1a24] border border-purple-500/40 hover:border-purple-500 p-3 rounded-2xl flex items-center gap-2.5 text-left active:scale-95 transition-all shadow-sm"
            >
              <div className="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0">
                <Zap size={18} />
              </div>
              <div>
                <div className="font-bold text-xs text-white">Ask Question</div>
                <div className="text-[10px] text-gray-400">Capture Name/City/Choice</div>
              </div>
            </button>

            <button 
              onClick={() => onNodeClickAdd('📋 Interactive Menu')} 
              className="bg-[#1a1a24] border border-teal-500/40 hover:border-teal-500 p-3 rounded-2xl flex items-center gap-2.5 text-left active:scale-95 transition-all shadow-sm"
            >
              <div className="w-8 h-8 rounded-xl bg-teal-500/20 text-teal-400 flex items-center justify-center shrink-0">
                <ListPlus size={18} />
              </div>
              <div>
                <div className="font-bold text-xs text-white">Menu Buttons</div>
                <div className="text-[10px] text-gray-400">Up to 3 Quick Options</div>
              </div>
            </button>

            <button 
              onClick={() => onNodeClickAdd('🔄 Condition (If/Else)')} 
              className="bg-[#1a1a24] border border-orange-500/40 hover:border-orange-500 p-3 rounded-2xl flex items-center gap-2.5 text-left active:scale-95 transition-all shadow-sm"
            >
              <div className="w-8 h-8 rounded-xl bg-orange-500/20 text-orange-400 flex items-center justify-center shrink-0">
                <GitBranch size={18} />
              </div>
              <div>
                <div className="font-bold text-xs text-white">If / Else Condition</div>
                <div className="text-[10px] text-gray-400">Branching Logic</div>
              </div>
            </button>

            <button 
              onClick={() => onNodeClickAdd('⏳ Wait 15 Mins')} 
              className="bg-[#1a1a24] border border-gray-700 hover:border-gray-500 p-3 rounded-2xl flex items-center gap-2.5 text-left active:scale-95 transition-all shadow-sm col-span-2"
            >
              <div className="w-8 h-8 rounded-xl bg-gray-800 text-gray-300 flex items-center justify-center shrink-0">
                <Clock size={18} />
              </div>
              <div>
                <div className="font-bold text-xs text-white">Add Delay / Wait Timer</div>
                <div className="text-[10px] text-gray-400">Wait 15 mins, 2 hours or 1 day before next step</div>
              </div>
            </button>
          </div>

          <div className="pt-2 border-t border-gray-800 space-y-2">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">🏢 Business Flow Templates:</span>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => loadTemplate('lead_gen')} className="bg-emerald-500/10 border border-emerald-500/30 p-2.5 rounded-xl text-left hover:bg-emerald-500/20">
                <p className="text-emerald-400 font-bold text-xs">💬 WA Lead Gen</p>
                <p className="text-[9px] text-gray-400">Capture name & city</p>
              </button>
              <button onClick={() => loadTemplate('ig_business_promo')} className="bg-pink-500/10 border border-pink-500/30 p-2.5 rounded-xl text-left hover:bg-pink-500/20">
                <p className="text-pink-400 font-bold text-xs">🎁 IG Offer & DM</p>
                <p className="text-[9px] text-gray-400">Coupon & catalog</p>
              </button>
              <button onClick={() => loadTemplate('real_estate_inquiry')} className="bg-blue-500/10 border border-blue-500/30 p-2.5 rounded-xl text-left hover:bg-blue-500/20">
                <p className="text-blue-400 font-bold text-xs">🏠 Real Estate</p>
                <p className="text-[9px] text-gray-400">Buy/Rent & budget</p>
              </button>
              <button onClick={() => loadTemplate('ecommerce_store')} className="bg-purple-500/10 border border-purple-500/30 p-2.5 rounded-xl text-left hover:bg-purple-500/20">
                <p className="text-purple-400 font-bold text-xs">🛍️ E-Commerce</p>
                <p className="text-[9px] text-gray-400">Orders & support</p>
              </button>
            </div>

            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block pt-1">📸 Creator / Influencer:</span>
            <button onClick={() => loadTemplate('influencer_collab')} className="w-full bg-amber-500/10 border border-amber-500/30 p-2.5 rounded-xl text-left hover:bg-amber-500/20">
              <p className="text-amber-400 font-bold text-xs">🤝 Creator Collab & PR</p>
              <p className="text-[9px] text-gray-400">Sponsorship, brand budget & media kit</p>
            </button>
          </div>
        </div>
      </div>
    )}

    {/* MAIN BUILDER LAYOUT */}
    <div className="flex flex-col h-[100dvh] bg-[#050505] text-gray-100 font-sans select-none overflow-hidden">
      
      {/* 🚀 TWO-ROW CLEAN RESPONSIVE HEADER */}
      <header className="bg-[#0f0f13] border-b border-gray-800 px-3 py-2 z-40 flex flex-col gap-2 shrink-0">
        {/* ROW 1: Navigation, Flow Title, Platform & Save Button */}
        <div className="flex items-center gap-2 w-full">
          <button 
            onClick={handleBackToMobile}
            className="p-2 rounded-xl bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white transition-colors shrink-0"
            title="Back to Mobile App"
          >
            <ArrowLeft size={16} />
          </button>

          <input 
            type="text" 
            value={flowName} 
            onChange={(e) => setFlowName(e.target.value)} 
            placeholder="Enter Flow Name..." 
            className="flex-1 bg-black/60 border border-gray-700 text-white text-xs md:text-sm rounded-xl px-2.5 py-1.5 outline-none focus:border-blue-500 font-semibold min-w-0"
          />

          <select 
            value={platform} 
            onChange={(e) => setPlatform(e.target.value)} 
            className="bg-black/60 border border-gray-700 text-white text-xs rounded-xl px-2 py-1.5 outline-none focus:border-blue-500 cursor-pointer font-semibold shrink-0"
          >
            <option value="whatsapp">🟩 WhatsApp</option>
            <option value="instagram">🟪 Instagram</option>
          </select>

          <button 
            onClick={handleSave} 
            disabled={isSaving} 
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl font-black text-xs transition-all shadow-md shadow-emerald-600/30 disabled:opacity-50 shrink-0"
          >
            <Save size={14} />
            <span>{isSaving ? 'Saving...' : 'Save Flow 💾'}</span>
          </button>
        </div>

        {/* ROW 2: Saved Flows Dropdown, Workspace Selector, Manage List & AI buttons */}
        <div className="flex items-center justify-between gap-1.5 w-full pt-1 border-t border-gray-800/60 overflow-x-auto no-scrollbar py-0.5">
          <div className="flex items-center gap-1.5 shrink-0">
            {/* 📁 SAVED FLOWS DROPDOWN (Direct 1-click switcher showing flow count) */}
            <div className="flex items-center bg-gray-900 border border-indigo-500/60 hover:border-indigo-400 rounded-xl px-2 py-1 shadow-sm transition-colors">
              <FolderOpen size={13} className="text-indigo-400 mr-1.5 shrink-0" />
              <select
                value={loadedFlowId}
                onChange={(e) => {
                  const targetId = e.target.value;
                  if (!targetId) return;
                  const f = savedFlows.find(x => x._id === targetId);
                  if (f) {
                    setLoadedFlowId(f._id);
                    loadFlow(f);
                  }
                }}
                className="bg-transparent text-white text-xs font-bold outline-none cursor-pointer max-w-[170px] sm:max-w-[220px] truncate"
                title="Select from all saved flows"
              >
                <option value="" className="bg-gray-900 text-gray-300">
                  📁 Flows ({savedFlows.length} Built) ▾
                </option>
                {savedFlows.map(flow => {
                  const wsObj = workspaces.find(w => (w._id || w.id) === flow.workspaceId);
                  const wsLabel = flow.workspaceId && flow.workspaceId !== 'main' ? (wsObj?.name || 'Sub') : 'DealClose';
                  return (
                    <option key={flow._id} value={flow._id} className="bg-gray-900 text-white">
                      {flow.platform === 'instagram' ? '🟪 IG' : '🟩 WA'} • {flow.name} ({wsLabel})
                    </option>
                  );
                })}
              </select>
            </div>

            {/* 🏢 WORKSPACE SELECTOR DROPDOWN (dealcloseai.in / newpropertyhub.in) */}
            <div className="flex items-center bg-gray-900 border border-amber-500/60 hover:border-amber-400 rounded-xl px-2 py-1 shadow-sm transition-colors">
              <span className="text-[12px] font-bold text-amber-400 mr-1 shrink-0">🏢</span>
              <select 
                value={selectedWorkspace} 
                onChange={(e) => {
                  const nextWs = e.target.value;
                  setSelectedWorkspace(nextWs);
                  if (nextWs) setActiveWorkspaceId(nextWs);
                }} 
                className="bg-transparent text-white text-xs font-bold outline-none cursor-pointer min-w-[130px] max-w-[190px] truncate"
                title="Active Workspace / Business"
              >
                <option value="main" className="bg-gray-900 text-white">🏢 {mainBusinessName}</option>
                {workspaces.map(ws => (
                  <option key={ws._id || ws.id} value={ws._id || ws.id} className="bg-gray-900 text-white">
                    🏢 {ws.name}
                  </option>
                ))}
              </select>
            </div>

            <button 
              onClick={() => { setIsFlowListOpen(true); fetchSavedFlows(); }} 
              className="flex items-center gap-1 px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-gray-200 hover:text-white rounded-xl font-bold text-xs transition-colors border border-gray-700 shrink-0"
              title="Manage, Rename or Delete flows"
            >
              <span>Manage List</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button 
              onClick={() => setIsSimulatorOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 border border-blue-500/40 rounded-xl font-bold text-xs transition-all shadow-sm shrink-0 cursor-pointer active:scale-95"
              title="Test & Simulate Customer Flow Live (Pure Sandbox)"
            >
              <Smartphone size={14} className="text-blue-400" />
              <span>Test Flow 📱</span>
            </button>

            <button 
              onClick={() => { inspectFlowHealth(); fetchLiveDiagnostics(loadedFlowId, selectedWorkspace, platform); setIsHealthModalOpen(true); }}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/40 rounded-xl font-bold text-xs transition-all shadow-sm shrink-0 cursor-pointer active:scale-95"
              title="Flow Doctor: Live Link, Branch & Conflict Inspector"
            >
              <ShieldCheck size={14} className="text-emerald-400" />
              <span>Flow Check &amp; Doctor</span>
              {liveDiagnostics && (
                <span className={`w-2 h-2 rounded-full ${liveDiagnostics.isLiveReady ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
              )}
            </button>

            <button 
              onClick={() => setIsScriptModalOpen(true)} 
              className="flex md:hidden items-center gap-1 px-2.5 py-1 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl font-black text-xs transition-all shadow-md shadow-purple-600/20 active:scale-95 shrink-0"
              title="Generate Prompt for ChatGPT/Gemini & Import Script"
            >
              <Sparkles size={13} />
              <span>AI Script ✨</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 relative overflow-hidden">
        {/* Desktop Node Palette Sidebar */}
        {isPaletteOpen && (
          <div className="hidden md:flex w-64 bg-[#111] border-r border-gray-800 p-5 flex-col gap-3 z-10 shrink-0 overflow-y-auto">
            <div className="flex justify-between items-start mb-2">
              <div>
                <h2 className="text-lg font-bold text-white">Flow Blocks</h2>
                <p className="text-[11px] text-gray-400">Click or Drag to add</p>
              </div>
              <button onClick={() => setIsPaletteOpen(false)} className="text-gray-400 hover:text-white bg-gray-800/50 p-1.5 rounded-lg">
                <ChevronLeft size={16} />
              </button>
            </div>

            {/* 🚀 EXTERNAL AI GENERATOR & IMPORTER CARD */}
            <div 
              onClick={() => setIsScriptModalOpen(true)}
              className="bg-gradient-to-r from-purple-900/40 via-indigo-900/40 to-blue-900/40 border border-purple-500/50 hover:border-purple-400 p-3 rounded-2xl cursor-pointer transition-all hover:scale-[1.02] shadow-lg shadow-purple-900/20 group"
            >
              <div className="flex items-center gap-2 mb-1">
                <Sparkles size={16} className="text-purple-400 animate-pulse" />
                <span className="font-black text-xs text-white">External AI Architect ⚡</span>
              </div>
              <p className="text-[10px] text-purple-200/80 leading-relaxed">
                Copy custom prompt for ChatGPT / Gemini and import flow script in 1-click!
              </p>
            </div>
            
            <div onClick={() => onNodeClickAdd('💬 Send Message')} className="bg-[#1a1a1a] border border-gray-700 p-3 rounded-xl cursor-pointer hover:border-blue-500 transition-colors flex items-center gap-3" onDragStart={(e) => e.dataTransfer.setData('application/label', '💬 Send Message')} draggable>
              <MessageSquare size={16} className="text-blue-400" /> <span className="font-semibold text-xs text-white">Send Message</span>
            </div>
            <div onClick={() => onNodeClickAdd('⚡ Ask Question')} className="bg-[#1a1a1a] border border-gray-700 p-3 rounded-xl cursor-pointer hover:border-purple-500 transition-colors flex items-center gap-3" onDragStart={(e) => e.dataTransfer.setData('application/label', '⚡ Ask Question')} draggable>
              <Zap size={16} className="text-purple-400" /> <span className="font-semibold text-xs text-white">Ask Question</span>
            </div>
            <div onClick={() => onNodeClickAdd('📋 Interactive Menu')} className="bg-[#1a1a1a] border border-gray-700 p-3 rounded-xl cursor-pointer hover:border-teal-500 transition-colors flex items-center gap-3" onDragStart={(e) => e.dataTransfer.setData('application/label', '📋 Interactive Menu')} draggable>
              <ListPlus size={16} className="text-teal-400" /> <span className="font-semibold text-xs text-white">Interactive Menu</span>
            </div>
            <div onClick={() => onNodeClickAdd('🔄 Condition (If/Else)')} className="bg-[#1a1a1a] border border-gray-700 p-3 rounded-xl cursor-pointer hover:border-orange-500 transition-colors flex items-center gap-3" onDragStart={(e) => e.dataTransfer.setData('application/label', '🔄 Condition (If/Else)')} draggable>
              <GitBranch size={16} className="text-orange-400" /> <span className="font-semibold text-xs text-white">Condition</span>
            </div>
            <div onClick={() => onNodeClickAdd('⏳ Wait 15 Mins')} className="bg-[#1a1a1a] border border-gray-700 p-3 rounded-xl cursor-pointer hover:border-gray-400 transition-colors flex items-center gap-3" onDragStart={(e) => e.dataTransfer.setData('application/label', '⏳ Wait 15 Mins')} draggable>
              <Clock size={16} className="text-gray-400" /> <span className="font-semibold text-xs text-white">Add Delay</span>
            </div>

            {/* Pre-built Templates */}
            <div className="mt-4 border-t border-gray-800 pt-4">
              <h3 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">🏢 Business Templates</h3>
              <div className="space-y-1.5">
                <div onClick={() => loadTemplate('lead_gen')} className="bg-emerald-500/10 border border-emerald-500/30 p-2.5 rounded-xl cursor-pointer hover:bg-emerald-500/20 transition-colors">
                  <p className="text-emerald-400 font-bold text-xs">💬 WhatsApp Lead Gen</p>
                  <p className="text-[10px] text-gray-400">Capture name & city</p>
                </div>
                <div onClick={() => loadTemplate('ig_business_promo')} className="bg-pink-500/10 border border-pink-500/30 p-2.5 rounded-xl cursor-pointer hover:bg-pink-500/20 transition-colors">
                  <p className="text-pink-400 font-bold text-xs">🎁 IG Offer & DM</p>
                  <p className="text-[10px] text-gray-400">Coupon & catalog</p>
                </div>
                <div onClick={() => loadTemplate('real_estate_inquiry')} className="bg-blue-500/10 border border-blue-500/30 p-2.5 rounded-xl cursor-pointer hover:bg-blue-500/20 transition-colors">
                  <p className="text-blue-400 font-bold text-xs">🏠 Real Estate Finder</p>
                  <p className="text-[10px] text-gray-400">Buy/Rent & budget</p>
                </div>
                <div onClick={() => loadTemplate('ecommerce_store')} className="bg-purple-500/10 border border-purple-500/30 p-2.5 rounded-xl cursor-pointer hover:bg-purple-500/20 transition-colors">
                  <p className="text-purple-400 font-bold text-xs">🛍️ E-Commerce Store</p>
                  <p className="text-[10px] text-gray-400">Order tracking & menu</p>
                </div>
              </div>

              <h3 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mt-4 mb-2">📸 Creator / Influencer</h3>
              <div onClick={() => loadTemplate('influencer_collab')} className="bg-amber-500/10 border border-amber-500/30 p-2.5 rounded-xl cursor-pointer hover:bg-amber-500/20 transition-colors">
                <p className="text-amber-400 font-bold text-xs">🤝 Creator Collab & PR</p>
                <p className="text-[10px] text-gray-400">Auto-negotiate PR deals</p>
              </div>
            </div>
          </div>
        )}

        {/* Flow Canvas Area */}
        <div className="flex-1 relative h-full w-full" ref={reactFlowWrapper}>
          
          {/* Desktop sidebar open button if closed */}
          {!isPaletteOpen && (
            <div className="hidden md:block absolute top-4 left-4 z-30">
              <button onClick={() => setIsPaletteOpen(true)} className="p-2 bg-[#1a1a1a] border border-gray-700 text-gray-300 hover:text-white rounded-xl shadow-lg">
                <Menu size={18} />
              </button>
            </div>
          )}

          {/* 🚀 FLOATING DESKTOP CANVAS NAVIGATION TOOLBAR (TOP RIGHT) */}
          <div className="hidden md:flex absolute top-4 right-4 z-40 items-center gap-1.5 bg-[#111116]/95 backdrop-blur-md border border-gray-700/80 p-1.5 rounded-2xl shadow-2xl">
            <button
              onClick={() => zoomIn({ duration: 250 })}
              className="p-2 bg-gray-800/80 hover:bg-gray-700 text-gray-200 hover:text-white rounded-xl transition-all active:scale-95"
              title="Zoom In (+)"
            >
              <ZoomIn size={16} />
            </button>
            <button
              onClick={() => zoomOut({ duration: 250 })}
              className="p-2 bg-gray-800/80 hover:bg-gray-700 text-gray-200 hover:text-white rounded-xl transition-all active:scale-95"
              title="Zoom Out (-)"
            >
              <ZoomOut size={16} />
            </button>
            <button
              onClick={() => zoomTo(1.0, { duration: 300 })}
              className="px-2.5 py-1.5 bg-gray-800/80 hover:bg-gray-700 text-gray-200 hover:text-white text-xs font-bold rounded-xl transition-all active:scale-95"
              title="Reset Zoom to 100%"
            >
              100%
            </button>
            <button
              onClick={() => fitView({ padding: 0.25, duration: 350 })}
              className="p-2 bg-gray-800/80 hover:bg-gray-700 text-gray-200 hover:text-white rounded-xl transition-all active:scale-95"
              title="Fit Whole Flow on Screen"
            >
              <Maximize2 size={16} />
            </button>
            <div className="h-4 w-px bg-gray-700 mx-0.5" />
            <button
              onClick={handleAutoAlignNodes}
              className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600/80 hover:bg-indigo-600 text-white font-bold text-xs rounded-xl shadow-md transition-all active:scale-95"
              title="Neatly Auto-Align All Flow Nodes"
            >
              <Sparkles size={14} />
              <span>Auto Align</span>
            </button>
          </div>

          {/* 🚀 FLOATING MOBILE CONTROLS & BOTTOM BAR */}
          <div className="md:hidden absolute bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 bg-[#111116]/95 backdrop-blur-md border border-gray-700/80 px-2.5 py-1.5 rounded-2xl shadow-2xl">
            <button 
              onClick={() => setIsMobileDrawerOpen(true)} 
              className="flex items-center gap-1 px-3 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 active:scale-95 text-white font-black text-xs rounded-xl shadow-md"
            >
              <Plus size={16} />
              <span>Add</span>
            </button>

            <div className="h-5 w-px bg-gray-700 mx-0.5" />

            <button 
              onClick={() => fitView({ padding: 0.25, duration: 300 })} 
              className="p-2 bg-gray-800 active:bg-gray-700 text-gray-200 rounded-xl" 
              title="Fit to Screen"
            >
              <Maximize2 size={15} />
            </button>

            <button 
              onClick={() => zoomIn({ duration: 200 })} 
              className="p-2 bg-gray-800 active:bg-gray-700 text-gray-200 rounded-xl" 
              title="Zoom In"
            >
              <ZoomIn size={15} />
            </button>

            <button 
              onClick={() => zoomOut({ duration: 200 })} 
              className="p-2 bg-gray-800 active:bg-gray-700 text-gray-200 rounded-xl" 
              title="Zoom Out"
            >
              <ZoomOut size={15} />
            </button>

            <button 
              onClick={handleAutoAlignNodes}
              className="p-2 bg-indigo-600 active:bg-indigo-500 text-white rounded-xl shadow-sm" 
              title="Auto Align Flow"
            >
              <Sparkles size={15} />
            </button>

            <button 
              onClick={() => setIsSimulatorOpen(true)}
              className="p-2 bg-blue-600 active:bg-blue-500 text-white rounded-xl shadow-md" 
              title="Test Flow Simulator"
            >
              <Smartphone size={15} />
            </button>

            <button 
              onClick={() => setIsAiChatOpen(!isAiChatOpen)} 
              className="p-2 bg-gradient-to-r from-purple-600 to-pink-600 active:scale-95 text-white rounded-xl shadow-md" 
              title="AI Generator"
            >
              <Bot size={15} />
            </button>
          </div>

          {/* 🚀 DRAGGABLE FLOATING AI FLOW BUILDER CHATBOX */}
          <div 
            className="fixed bottom-20 md:bottom-8 right-4 md:right-8 z-[999] flex flex-col items-end pointer-events-auto"
            style={{ transform: `translate(${chatOffset.x}px, ${chatOffset.y}px)`, transition: isDragging.current ? 'none' : 'transform 0.1s' }}
          >
            {isAiChatOpen && (
              <div className="bg-[#111116] border border-blue-500/50 rounded-2xl shadow-2xl w-80 sm:w-96 mb-3 overflow-hidden flex flex-col animate-fade-in backdrop-blur-xl">
                {/* Drag Header */}
                <div 
                  className="bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 p-3 md:p-4 flex justify-between items-center cursor-move select-none shadow-md"
                  onMouseDown={handleChatDragStart}
                  onTouchStart={handleChatTouchStart}
                  title="Click & Drag to move chatbox anywhere"
                >
                  <div className="flex items-center gap-2.5 text-white pointer-events-none">
                    <Bot size={20} className="animate-pulse" />
                    <div>
                      <h3 className="font-black leading-tight text-xs md:text-sm">AI Flow Builder 🤖</h3>
                      <p className="text-[10px] text-blue-100/90 font-medium">Drag me anywhere • Chat to build flow</p>
                    </div>
                  </div>
                  <button 
                    onMouseDown={(e) => e.stopPropagation()} 
                    onTouchStart={(e) => e.stopPropagation()}
                    onClick={() => setIsAiChatOpen(false)} 
                    className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
                    title="Minimize Chat"
                  >
                    <X size={18} />
                  </button>
                </div>
                
                {/* Chat Messages */}
                <div className="h-60 sm:h-72 p-3 overflow-y-auto flex flex-col gap-2.5 bg-[#0a0a0f]/95">
                  {aiMessages.map((msg, idx) => (
                    <div key={idx} className={`max-w-[88%] p-3 rounded-2xl text-xs sm:text-sm leading-relaxed ${msg.role === 'ai' ? 'bg-[#1a1a24] text-gray-200 self-start rounded-tl-sm border border-gray-800 shadow-sm' : 'bg-blue-600 text-white self-end rounded-tr-sm shadow-sm'}`}>
                      {msg.content}
                    </div>
                  ))}
                  {isAiTyping && (
                    <div className="bg-[#1a1a24] text-gray-300 self-start p-3 rounded-2xl rounded-tl-sm border border-gray-800 text-xs flex items-center gap-2">
                      <Bot size={14} className="text-blue-400 animate-spin" />
                      <span>AI flow bana raha hai...</span>
                    </div>
                  )}
                  <div ref={aiChatEndRef} />
                </div>
                
                {/* Input Form */}
                <form onSubmit={handleAiSubmit} className="p-2.5 bg-[#111118] border-t border-gray-800 flex gap-2">
                  <input 
                    type="text" 
                    value={aiInput} 
                    onChange={(e) => setAiInput(e.target.value)} 
                    placeholder="Type 'build lead capture flow' or ask in Hindi..." 
                    className="flex-1 bg-[#1a1a24] border border-gray-700 text-white text-xs rounded-xl px-3 py-2 focus:border-blue-500 outline-none placeholder-gray-500 font-medium" 
                    disabled={isAiTyping} 
                  />
                  <button 
                    type="submit" 
                    disabled={isAiTyping || !aiInput.trim()} 
                    className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-2.5 rounded-xl hover:from-blue-500 hover:to-indigo-500 transition-all disabled:opacity-50 shadow-md shadow-blue-600/30 cursor-pointer"
                    title="Send message"
                  >
                    <Send size={15} />
                  </button>
                </form>
              </div>
            )}
            
            {/* Floating Toggle Pill Button (Always visible on Desktop & Mobile) */}
            <button 
              onClick={() => setIsAiChatOpen(!isAiChatOpen)} 
              className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white rounded-full shadow-[0_0_25px_rgba(59,130,246,0.5)] hover:scale-105 active:scale-95 transition-all font-bold text-xs border border-blue-400/40 cursor-pointer shrink-0"
              title={isAiChatOpen ? "Minimize AI Chat" : "Open AI Flow Builder Chat"}
            >
              {isAiChatOpen ? <X size={18} /> : <Bot size={18} className="animate-pulse" />}
              <span>{isAiChatOpen ? "Minimize AI" : "AI Flow Chat 🤖"}</span>
            </button>
          </div>

          <ReactFlow 
            nodes={nodes} 
            edges={edges} 
            onNodesChange={onNodesChange} 
            onEdgesChange={onEdgesChange} 
            onConnect={onConnect} 
            onInit={setReactFlowInstance} 
            onDrop={onDrop} 
            onDragOver={onDragOver} 
            nodeTypes={nodeTypes} 
            fitView 
            nodesDraggable={true}
            nodesConnectable={true}
            elementsSelectable={true}
            selectNodesOnDrag={false}
            panOnDrag={true}
            panOnScroll={false}
            zoomOnScroll={true}
            zoomOnPinch={true}
            zoomOnDoubleClick={false}
            minZoom={0.05}
            maxZoom={3.5}
            translateExtent={[[-8000, -8000], [8000, 8000]]}
            nodeExtent={[[-8000, -8000], [8000, 8000]]}
            snapToGrid={false}
            fitViewOptions={{ padding: 0.25, duration: 300 }}
          >
            <Background color="#2a2a35" gap={20} size={1.2} />
            <MiniMap 
              className="hidden md:block" 
              style={{ backgroundColor: '#0e0e14', border: '1px solid #2a2a35', borderRadius: '14px' }} 
              nodeColor={(n) => n.type === 'trigger' ? '#10b981' : (n.type === 'message' ? '#3b82f6' : '#8b5cf6')} 
              maskColor="rgba(0,0,0,0.6)" 
            />
          </ReactFlow>
        </div>
      </div>
    </div>
    </>
  );
}

export default function FlowBuilderWithProvider() {
  return (
    <ReactFlowProvider>
      <FlowBuilder />
    </ReactFlowProvider>
  );
}