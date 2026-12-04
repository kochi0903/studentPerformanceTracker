import { Router } from 'express';
import { verifyFirebaseToken } from '../middleware/auth.js';

export function createAuthRouter(authMiddleware = verifyFirebaseToken) {
  const router = Router();

  router.get('/me', authMiddleware, (req, res) => {
    const user = req.user;
    res.status(200).json({
      user: {
        id: user._id || user.id,
        firebaseUid: user.firebaseUid,
        name: user.name,
        email: user.email,
        role: user.role,
        assignedBatchIds: user.assignedBatchIds,
        isActive: user.isActive,
      },
    });
  });

  return router;
}

export default createAuthRouter();
