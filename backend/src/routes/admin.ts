import { Router } from 'express';
import User from '../models/User';
import Group from '../models/Group';
import AuditLog from '../models/AuditLog';
import { authorizeRoles } from '../middleware/auth';
import { IAuthRequest } from '../types';
import { logAction } from '../utils/audit';

const router = Router();

// All admin routes require admin role
router.use(authorizeRoles(['admin']));

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

router.get('/users', async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: 1 });
    res.json(users);
  } catch (error) {
    console.error('Error listing users:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/users/:id/role', async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const { role } = req.body;

  if (!['admin', 'editor', 'viewer'].includes(role)) {
    return res.status(400).json({ message: 'Invalid role.' });
  }

  try {
    const user = await User.findById(id).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const oldRole = user.role;
    user.role = role;
    await user.save();

    await logAction('role_change', 'user', {
      actorId: req.userId,
      actorEmail: req.userEmail,
      resourceId: user._id,
      meta: { targetEmail: user.email, oldRole, newRole: role },
    });

    res.json(user);
  } catch (error) {
    console.error('Error changing user role:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

router.get('/groups', async (req, res) => {
  try {
    const groups = await Group.find().populate('members', 'name email role').sort({ createdAt: 1 });
    res.json(groups);
  } catch (error) {
    console.error('Error listing groups:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/groups', async (req: IAuthRequest, res) => {
  const { name } = req.body;
  if (!name?.trim()) {
    return res.status(400).json({ message: 'Group name is required.' });
  }

  try {
    const existingGroup = await Group.findOne({ name: name.trim() });
    if (existingGroup) {
      return res.status(409).json({ message: 'Group with this name already exists.' });
    }
    const group = await Group.create({ name: name.trim(), members: [] });

    await logAction('group_create', 'group', {
      actorId: req.userId,
      actorEmail: req.userEmail,
      resourceId: group._id,
      meta: { name: group.name },
    });

    res.status(201).json(group);
  } catch (error) {
    console.error('Error creating group:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/groups/:id', async (req: IAuthRequest, res) => {
  const { id } = req.params;

  try {
    const group = await Group.findByIdAndDelete(id);
    if (!group) {
      return res.status(404).json({ message: 'Group not found.' });
    }

    await logAction('group_delete', 'group', {
      actorId: req.userId,
      actorEmail: req.userEmail,
      resourceId: group._id,
      meta: { name: group.name },
    });

    res.status(200).json({ message: 'Group deleted.' });
  } catch (error) {
    console.error('Error deleting group:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/groups/:id/members', async (req: IAuthRequest, res) => {
  const { id } = req.params;
  const { userId } = req.body;

  try {
    const group = await Group.findById(id);
    if (!group) return res.status(404).json({ message: 'Group not found.' });

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    if (group.members.some(m => m.equals(user._id!))) {
      return res.status(409).json({ message: 'User already a member of this group.' });
    }

    group.members.push(user._id!);
    await group.save();

    await logAction('group_add_member', 'group', {
      actorId: req.userId,
      actorEmail: req.userEmail,
      resourceId: group._id,
      meta: { groupName: group.name, userId: user._id, userEmail: user.email },
    });

    const populated = await Group.findById(group._id).populate('members', 'name email role');
    res.status(200).json(populated);
  } catch (error) {
    console.error('Error adding user to group:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.delete('/groups/:id/members/:userId', async (req: IAuthRequest, res) => {
  const { id, userId } = req.params;

  try {
    const group = await Group.findById(id);
    if (!group) return res.status(404).json({ message: 'Group not found.' });

    const initialLength = group.members.length;
    group.members = group.members.filter(memberId => memberId.toString() !== userId);

    if (group.members.length === initialLength) {
      return res.status(404).json({ message: 'User not found in this group.' });
    }

    await group.save();

    const user = await User.findById(userId).select('name email');
    await logAction('group_remove_member', 'group', {
      actorId: req.userId,
      actorEmail: req.userEmail,
      resourceId: group._id,
      meta: { groupName: group.name, userId, userEmail: user?.email },
    });

    const populated = await Group.findById(group._id).populate('members', 'name email role');
    res.status(200).json(populated);
  } catch (error) {
    console.error('Error removing user from group:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------------------------------------------------------------
// Audit logs (admin only)
// ---------------------------------------------------------------------------

router.get('/audit-logs', async (req, res) => {
  try {
    const { page = '1', limit = '50', action, resourceType } = req.query;
    const filter: Record<string, unknown> = {};
    if (action) filter.action = action;
    if (resourceType) filter.resourceType = resourceType;

    const pageNum = Math.max(1, parseInt(page as string));
    const limitNum = Math.min(100, parseInt(limit as string));

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .populate('actorId', 'name email')
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({ logs, total, page: pageNum, limit: limitNum });
  } catch (error) {
    console.error('Error fetching audit logs:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
