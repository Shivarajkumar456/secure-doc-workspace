import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../utils/crypto';
import User from '../models/User';
import { IAuthRequest } from '../types';

export const authenticateJWT = async (req: IAuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (authHeader) {
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);

    if (decoded) {
      try {
        // Always fetch fresh role from DB so role changes take effect immediately
        const user = await User.findById(decoded.userId).select('_id role email name');
        if (!user) {
          return res.sendStatus(403);
        }
        req.userId = user._id;
        req.userRole = user.role;
        req.userEmail = user.email;
        next();
      } catch (error) {
        console.error('Error fetching user in auth middleware:', error);
        return res.sendStatus(500);
      }
    } else {
      return res.sendStatus(403);
    }
  } else {
    return res.sendStatus(401);
  }
};

export const authorizeRoles = (roles: Array<'admin' | 'editor' | 'viewer'>) => {
  return (req: IAuthRequest, res: Response, next: NextFunction) => {
    if (!req.userRole || !roles.includes(req.userRole)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    next();
  };
};
