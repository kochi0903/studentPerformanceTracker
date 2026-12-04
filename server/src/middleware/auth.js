import { getFirebaseAuth } from '../config/firebase.js';
import User from '../models/User.js';

export function createAuthMiddleware({ verifyToken, userModel } = {}) {
  const resolveVerifier = verifyToken || ((token) => getFirebaseAuth().verifyIdToken(token));
  const model = userModel || User;

  return async function verifyFirebaseToken(req, res, next) {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Missing or malformed Authorization header' });
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        return res.status(401).json({ error: 'Missing authentication token' });
      }

      let decoded;
      try {
        decoded = await resolveVerifier(token);
      } catch {
        return res.status(401).json({ error: 'Invalid or expired authentication token' });
      }

      if (!decoded || !decoded.uid || !decoded.email) {
        return res.status(401).json({ error: 'Token missing required uid or email claim' });
      }

      const normalizedEmail = decoded.email.toLowerCase().trim();

      let user = await model.findOne({
        $or: [{ firebaseUid: decoded.uid }, { email: normalizedEmail }],
      });

      if (user) {
        if (!user.firebaseUid) {
          user.firebaseUid = decoded.uid;
          if (!user.name && decoded.name) {
            user.name = decoded.name;
          }
          await user.save();
        }

        if (!user.isActive) {
          return res.status(403).json({ error: 'Account is deactivated' });
        }
      } else {
        user = await model.create({
          firebaseUid: decoded.uid,
          email: normalizedEmail,
          name: decoded.name || normalizedEmail.split('@')[0],
          role: 'trainer',
          assignedBatchIds: [],
          isActive: true,
        });
      }

      req.user = user;
      req.firebaseToken = decoded;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export const verifyFirebaseToken = createAuthMiddleware();
