import { initializeFirebase } from '../config/firebase.js';

export async function authenticate(req, res, next) {
  const authorization = req.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'A Bearer token is required.' } });
  }

  try {
    const admin = initializeFirebase();
    const token = authorization.slice('Bearer '.length);
    req.auth = await admin.auth().verifyIdToken(token, true);
    return next();
  } catch {
    return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'The Firebase ID token is invalid or expired.' } });
  }
}
