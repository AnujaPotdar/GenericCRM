import admin from 'firebase-admin';

export function initializeFirebase() {
  if (admin.apps.length > 0) {
    return admin;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (Boolean(clientEmail) !== Boolean(privateKey)) {
    throw new Error('FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY must be configured together.');
  }

  admin.initializeApp({
    projectId,
    ...(clientEmail && privateKey
      ? { credential: admin.credential.cert({ projectId, clientEmail, privateKey }) }
      : {})
  });

  return admin;
}

export function getFirestore() {
  return initializeFirebase().firestore();
}

export function serverTimestamp() {
  return initializeFirebase().firestore.FieldValue.serverTimestamp();
}
