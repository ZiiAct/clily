require('dotenv').config();
const admin = require('firebase-admin');
const path = require('path');

function getServiceAccount() {
  const saPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!saPath) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH belum diatur di .env');
  }
  return require(path.resolve(saPath));
}

if (!admin.apps.length) {
  const serviceAccount = getServiceAccount();
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

const db = admin.firestore();
const auth = admin.auth();

module.exports = { admin, db, auth };