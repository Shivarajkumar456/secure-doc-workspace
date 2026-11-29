import { Router } from 'express';
import User from '../models/User';
import { comparePassword, generateToken } from '../utils/crypto';
import { authenticateJWT } from '../middleware/auth';
import { IAuthRequest } from '../types';
import { logAction } from '../utils/audit';

const router = Router();

// User login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  try {
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const isMatch = await comparePassword(password, user.password as string);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = generateToken(user._id!.toString());

    await logAction('login', 'user', {
      actorId: user._id,
      actorEmail: user.email,
      resourceId: user._id,
      meta: { email: user.email, role: user.role },
    });

    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get current user profile (token refresh / role check)
router.get('/me', authenticateJWT, async (req: IAuthRequest, res) => {
  try {
    const user = await User.findById(req.userId).select('-password');
    if (!user) return res.sendStatus(404);
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
