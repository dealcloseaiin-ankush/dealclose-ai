# 🚀 DEALCLOSE AI - MULTI-AGENT CALL ROUTING & TELEPHONY ARCHITECTURE
## Phase 2 Implementation Specification & Technical Blueprint

---

## 📌 Executive Overview
This specification documents the three core call routing pipelines designed for DealClose AI. These pipelines cater to different business models, cost constraints, and calling volumes.

```
                      ┌────────────────────────────────────────────────────────┐
                      │             DealClose AI Routing Hub                   │
                      └───────────────────────────┬────────────────────────────┘
                                                  │
         ┌────────────────────────────────────────┼────────────────────────────────────────┐
         │                                        │                                        │
         ▼                                        ▼                                        ▼
┌───────────────────┐                  ┌───────────────────┐                  ┌───────────────────┐
│     Route 1       │                  │     Route 2       │                  │     Route 3       │
│  Staff SIM App    │                  │   Plivo Cloud     │                  │  Desktop GSM Box  │
│ (Zero Minute Cost)│                  │  (Multi-Agent)    │                  │  (Hardware VoIP)  │
└───────────────────┘                  └───────────────────┘                  └───────────────────┘
```

---

## 1. Route 1: Staff Mobile SIM Dialer (Zero Per-Minute Cost)

### Target Use Case
- Heavy outbound telecalling (e.g., 5–8 hours/day per agent).
- Sales staff, telecallers, and recovery executives making 100+ calls daily.

### Working Mechanics
1. **Unlimited SIM Pack:** Each staff member uses their corporate/personal Jio or Airtel SIM with an unlimited monthly recharge (₹239–₹299/month).
2. **DealClose Telecaller Android App:**
   - Staff logs into DealClose Android App.
   - Leads queue loads from CRM bucket (`today_queue`).
   - Clicking "Dial" initiates an Android native `Intent(Intent.ACTION_CALL)` directly through the phone's physical SIM card.
3. **Background Recording & Telemetry:**
   - Phone call audio is recorded locally by the app.
   - Upon call disconnect, the app automatically uploads:
     - `call_duration` (seconds)
     - `recording_file` (audio to cloud storage)
     - `call_outcome` (connected, busy, callback requested)
     - Automated CRM lead timeline entry.
4. **Cost:** **₹0 per minute** (covered by the fixed ₹299 monthly SIM recharge).

---

## 2. Route 2: Plivo Cloud Smart IVR & Multi-Agent Routing

### Target Use Case
- Incoming customer inquiries, website leads, and automated AI front-desk receptionist.
- Reselling AI Calling SaaS to clients at ₹3.50–₹4.00/minute.

### Working Mechanics
1. **Inbound Call Arrives:** Customer calls the business virtual number on Plivo.
2. **AI First Response (Receptionist):**
   - Plivo streams digital audio over WebSocket to DealClose AI (`plivoStreamHandler.js`).
   - AI answers: *"Namaste! Ganesh Traders me aapka swagat hai. Aapko Sales, Billing, ya Delivery me se kisse baat karni hai?"*
3. **Intent Detection & Employee Lookup:**
   - Customer says: *"Mujhe Accountant se baat karni hai."*
   - Deepgram STT transcribes $\to$ OpenAI identifies `intent: 'route_to_accountant'`.
   - Backend queries `WorkspaceEmployees` table for active agents with role `Accountant` (e.g., Ramesh, Mobile: `98XXXXXXXX`).
4. **Call Bridging / Forwarding:**
   - Backend returns Plivo XML:
     ```xml
     <Response>
         <Speak>Main aapki call hamare Accountant Ramesh ji ko transfer kar raha hoon, kripya line par bane rahein.</Speak>
         <Dial callerId="+91XXXXXXXXXX" action="/api/webhooks/plivo/transfer-callback">
             <Number>+9198XXXXXXXX</Number>
         </Dial>
     </Response>
     ```
   - Plivo immediately bridges the customer to Ramesh's personal phone.
5. **Fallback / Busy Handling (Hunt Group):**
   - If Ramesh is on another call or does not answer in 15 seconds, Plivo dials the second accountant or AI says: *"Accountant ji abhi busy hain, main unhe WhatsApp par aapka message bhej deta hoon."*
6. **Cost Structure:**
   - Inbound leg (₹0.38) + Outbound leg (₹0.38) = **₹0.76/minute**.
   - Selling price to SaaS clients: **₹3.50–₹4.00/minute** (Profit: ~₹2.80/min).

---

## 3. Route 3: Desktop GSM SIM Hardware Gateway (GoIP / Dinstar VoIP Box)

### Target Use Case
- Fixed office/shop setup where physical SIMs must be used for calling from PC headsets without depending on individual staff smartphones.

### Working Mechanics
1. **Hardware Appliance:**
   - 1-Port, 4-Port, or 8-Port 4G VoLTE VoIP GSM Gateway (Dinstar UC100 / GoIP-1 4G) placed in the shop/office connected to the LAN router.
   - Physical Jio/Airtel SIMs installed inside the box.
2. **SIP Trunk Integration:**
   - The Gateway box runs a local SIP server.
   - Connects to Asterisk / FreeSWITCH or directly to DealClose SIP Media Server.
3. **Staff Interface:**
   - Staff uses a computer browser / desktop softphone with a USB headset.
   - Clicks "Call" on the DealClose Web Dashboard.
   - Audio flows from PC browser (WebRTC) $\to$ Asterisk $\to$ Dinstar GSM Gateway $\to$ Cellular Carrier.
4. **Cost:**
   - Hardware: ₹8,000–₹12,000 (one-time).
   - Monthly: ₹299 per SIM card unlimited recharge.
   - Per minute: **₹0 per minute**.

---

## 4. Phase 2 Database & Configuration Schema

```javascript
// Employee Routing Schema (To be activated in Phase 2)
const employeeRoutingSchema = new Schema({
  workspaceId: { type: String, required: true },
  name: { type: String, required: true },
  role: { type: String, enum: ['sales', 'billing', 'support', 'delivery', 'general'] },
  phoneNumber: { type: String, required: true },
  priority: { type: Number, default: 1 }, // 1 = Primary, 2 = Backup
  isAvailable: { type: Boolean, default: true },
  routingMethod: { type: String, enum: ['plivo_transfer', 'app_dialer', 'hardware_sim'], default: 'plivo_transfer' }
});
```

---

*Authored for DealClose AI Architecture Roadmap (Phase 2).*
