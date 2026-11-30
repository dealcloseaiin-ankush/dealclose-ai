const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const agentSchema = new Schema({
  name: { type: String, required: true },
  phone: { type: String, required: true },
  role: { type: String, enum: ['sales', 'billing', 'support', 'delivery', 'general'], default: 'sales' },
  isOnline: { type: Boolean, default: true },
  priority: { type: Number, default: 1 } // 1 = Primary, 2 = Secondary
});

const routingConfigSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  workspaceId: { type: String, default: 'main' },
  
  // 1. Active Engine Mode
  activeMode: { 
    type: String, 
    enum: ['plivo_cloud', 'staff_sim_app', 'desktop_gsm_box'],
    default: 'plivo_cloud' 
  },

  // 2. Numbers & Caller IDs
  centralNumber: { type: String, default: '+917828289433' },
  verifiedCallerId: { type: String, default: '+917828289433' },
  plivoVirtualNumber: { type: String, default: '' },

  // 3. Routing Strategy
  routingStrategy: {
    type: String,
    enum: ['ai_first', 'simultaneous', 'round_robin', 'sequential'],
    default: 'ai_first'
  },

  // 4. Staff Agents Roster
  agents: [agentSchema],

  // 5. Office Hours
  officeHours: {
    enabled: { type: Boolean, default: true },
    startTime: { type: String, default: '08:00' },
    endTime: { type: String, default: '20:30' },
    afterHoursAction: { 
      type: String, 
      enum: ['ai_receptionist', 'voicemail', 'forward_owner'], 
      default: 'ai_receptionist' 
    }
  },

  // 6. Mode Specific Configs
  hardwareConfig: {
    gatewayIp: { type: String, default: '192.168.1.100' },
    gatewayPort: { type: Number, default: 5060 },
    simSlotCount: { type: Number, default: 4 },
    activeSimSlot: { type: Number, default: 1 }
  },

  staffSimAppConfig: {
    autoRecordCalls: { type: Boolean, default: true },
    cugPackEnabled: { type: Boolean, default: true }
  }
}, { timestamps: true });

routingConfigSchema.index({ userId: 1, workspaceId: 1 }, { unique: true });

module.exports = mongoose.model('RoutingConfig', routingConfigSchema);
