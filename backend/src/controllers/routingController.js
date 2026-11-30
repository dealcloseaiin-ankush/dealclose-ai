const RoutingConfig = require('../models/routingModel');

/**
 * 🚀 ROUTING CONTROLLER
 * Handles Multi-Agent Routing, Engine Modes (Plivo, Staff SIM, Desktop GSM),
 * and Agent Roster Management.
 */

// 1. Get or Initialize Routing Configuration
exports.getRoutingConfig = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query?.workspaceId || 'main';

    let config = await RoutingConfig.findOne({ userId, workspaceId });
    if (!config) {
      config = await RoutingConfig.create({
        userId,
        workspaceId,
        agents: [
          { name: 'Ramesh (Accountant)', phone: '+919828000001', role: 'billing', isOnline: true, priority: 1 },
          { name: 'Suresh (Sales Lead)', phone: '+919711000002', role: 'sales', isOnline: true, priority: 1 },
          { name: 'Dinesh (Logistics & Delivery)', phone: '+919406000003', role: 'delivery', isOnline: true, priority: 2 }
        ]
      });
    }

    res.status(200).json({ success: true, config });
  } catch (err) {
    console.error('getRoutingConfig error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// 2. Update Master Routing Configuration (Modes, Strategy, Office Hours)
exports.updateRoutingConfig = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query?.workspaceId || req.body?.workspaceId || 'main';

    const updated = await RoutingConfig.findOneAndUpdate(
      { userId, workspaceId },
      { $set: req.body },
      { new: true, upsert: true }
    );

    res.status(200).json({ success: true, message: 'Routing configuration updated', config: updated });
  } catch (err) {
    console.error('updateRoutingConfig error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// 3. Add Agent to Roster
exports.addAgent = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { name, phone, role, priority, workspaceId = 'main' } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ success: false, message: 'Name and phone are required' });
    }

    const config = await RoutingConfig.findOneAndUpdate(
      { userId, workspaceId },
      {
        $push: {
          agents: { name, phone, role: role || 'sales', priority: priority || 1, isOnline: true }
        }
      },
      { new: true, upsert: true }
    );

    res.status(200).json({ success: true, message: 'Agent added to routing roster', config });
  } catch (err) {
    console.error('addAgent error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// 4. Update Agent (Status toggle, phone, role)
exports.updateAgent = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { agentId } = req.params;
    const { isOnline, role, priority, phone, name, workspaceId = 'main' } = req.body;

    const config = await RoutingConfig.findOne({ userId, workspaceId });
    if (!config) return res.status(404).json({ success: false, message: 'Config not found' });

    const agent = config.agents.id(agentId);
    if (!agent) return res.status(404).json({ success: false, message: 'Agent not found' });

    if (typeof isOnline === 'boolean') agent.isOnline = isOnline;
    if (role) agent.role = role;
    if (priority) agent.priority = priority;
    if (phone) agent.phone = phone;
    if (name) agent.name = name;

    await config.save();
    res.status(200).json({ success: true, message: 'Agent updated successfully', config });
  } catch (err) {
    console.error('updateAgent error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// 5. Delete Agent
exports.deleteAgent = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { agentId } = req.params;
    const workspaceId = req.query?.workspaceId || 'main';

    const config = await RoutingConfig.findOneAndUpdate(
      { userId, workspaceId },
      { $pull: { agents: { _id: agentId } } },
      { new: true }
    );

    res.status(200).json({ success: true, message: 'Agent removed from roster', config });
  } catch (err) {
    console.error('deleteAgent error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};
