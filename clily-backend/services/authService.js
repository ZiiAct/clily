require('dotenv').config();
const { db, auth } = require('../config/firebase');

const usersCollection = db.collection('users');

function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase();
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function findUserByUsername(username) {
  const normalized = normalizeUsername(username);
  if (!normalized) return null;

  const snapshot = await usersCollection
    .where('username', '==', normalized)
    .limit(1)
    .get();

  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return { uid: doc.id, ...doc.data() };
}

async function registerUser({ username, email, password }) {
  const normalizedUsername = normalizeUsername(username);
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedUsername || !normalizedEmail || !password) {
    throw createHttpError('username, email, dan password wajib diisi', 400);
  }

  if (String(password).length < 6) {
    throw createHttpError('Password minimal 6 karakter', 400);
  }

  const existingUser = await findUserByUsername(normalizedUsername);
  if (existingUser) {
    throw createHttpError('Username sudah digunakan', 409);
  }

  let userRecord;
  try {
    userRecord = await auth.createUser({
      email: normalizedEmail,
      password,
      displayName: normalizedUsername,
    });
  } catch (error) {
    if (error.code === 'auth/email-already-exists') {
      throw createHttpError('Email sudah terdaftar', 409);
    }
    if (error.code === 'auth/invalid-email') {
      throw createHttpError('Format email tidak valid', 400);
    }
    throw error;
  }

  const profile = {
    username: normalizedUsername,
    email: normalizedEmail,
    role: 'user',
    createdAt: new Date().toISOString(),
  };

  try {
    await usersCollection.doc(userRecord.uid).set(profile);
  } catch (firestoreError) {
    await auth.deleteUser(userRecord.uid).catch(() => {});
    throw firestoreError;
  }

  return {
    uid: userRecord.uid,
    ...profile,
  };
}

async function loginWithUsername({ username, password }) {
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername || !password) {
    throw createHttpError('username dan password wajib diisi', 400);
  }

  if (!process.env.FIREBASE_WEB_API_KEY) {
    throw createHttpError('FIREBASE_WEB_API_KEY belum diatur di .env', 500);
  }

  const userDoc = await findUserByUsername(normalizedUsername);
  if (!userDoc || !userDoc.email) {
    throw createHttpError('Username atau password salah', 401);
  }

  const endpoint = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${process.env.FIREBASE_WEB_API_KEY}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: userDoc.email,
      password,
      returnSecureToken: true,
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw createHttpError('Username atau password salah', 401);
  }

  return {
    uid: userDoc.uid,
    username: userDoc.username,
    email: userDoc.email,
    role: userDoc.role || 'user',
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresIn: data.expiresIn,
  };
}

module.exports = {
  findUserByUsername,
  registerUser,
  loginWithUsername,
};