import { createHash } from 'node:crypto';
import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { getFirestore, serverTimestamp } from '../config/firebase.js';

const router = Router();

router.post('/invitations/accept', authenticate, asyncHandler(async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const email = typeof req.auth.email === 'string' ? req.auth.email.trim().toLowerCase() : '';
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    return res.status(400).json({ error: { code: 'INVALID_INVITATION_TOKEN', message: 'Invitation link is invalid.' } });
  }
  if (!email) {
    return res.status(403).json({ error: { code: 'INVITATION_EMAIL_REQUIRED', message: 'Sign in with the email address this invitation was sent to.' } });
  }

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const db = getFirestore();
  const invitationRef = db.collection('platformInvitations').doc(tokenHash);
  const result = await db.runTransaction(async (transaction) => {
    const invitationSnapshot = await transaction.get(invitationRef);
    if (!invitationSnapshot.exists) {
      const error = new Error('Invitation link is invalid or has expired.');
      error.status = 404;
      error.code = 'INVITATION_NOT_FOUND';
      throw error;
    }

    const invitation = invitationSnapshot.data();
    if (invitation.email !== email) {
      const error = new Error('Sign in with the email address this invitation was sent to.');
      error.status = 403;
      error.code = 'INVITATION_EMAIL_MISMATCH';
      throw error;
    }
    if (invitation.status === 'accepted' && invitation.acceptedBy === req.auth.uid) {
      return { tenantId: invitation.tenantId };
    }
    if (invitation.status !== 'pending' || !invitation.expiresAt || invitation.expiresAt.toDate() <= new Date()) {
      const error = new Error('Invitation link is no longer active. Ask your platform administrator for a new invitation.');
      error.status = 410;
      error.code = 'INVITATION_EXPIRED';
      throw error;
    }

    const tenantRef = db.collection('platformTenants').doc(invitation.tenantId);
    const memberRef = db.collection('tenants').doc(invitation.tenantId).collection('members').doc(req.auth.uid);
    const membershipRef = db.collection('platformUsers').doc(req.auth.uid).collection('memberships').doc(invitation.tenantId);
    const tenantSnapshot = await transaction.get(tenantRef);
    if (!tenantSnapshot.exists || tenantSnapshot.data()?.status !== 'active') {
      const error = new Error('This client workspace is no longer active.');
      error.status = 404;
      error.code = 'INVITATION_WORKSPACE_UNAVAILABLE';
      throw error;
    }
    if (tenantSnapshot.data()?.ownerUid && tenantSnapshot.data().ownerUid !== req.auth.uid) {
      const error = new Error('This workspace invitation has already been accepted.');
      error.status = 409;
      error.code = 'INVITATION_ALREADY_ACCEPTED';
      throw error;
    }

    const timestamp = serverTimestamp();
    const membership = {
      tenantId: invitation.tenantId,
      roleIds: ['owner'],
      status: 'active',
      createdAt: timestamp,
      updatedAt: timestamp
    };
    transaction.set(memberRef, {
      uid: req.auth.uid,
      roleIds: ['owner'],
      status: 'active',
      joinedAt: timestamp,
      updatedAt: timestamp
    }, { merge: true });
    transaction.set(membershipRef, membership, { merge: true });
    transaction.set(tenantRef, {
      ownerUid: req.auth.uid,
      setupStatus: 'active',
      updatedAt: timestamp
    }, { merge: true });
    transaction.set(invitationRef, {
      status: 'accepted',
      acceptedBy: req.auth.uid,
      acceptedAt: timestamp
    }, { merge: true });

    return { tenantId: invitation.tenantId };
  });

  return res.json({ tenantId: result.tenantId, status: 'accepted' });
}));

export default router;
