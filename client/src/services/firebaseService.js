import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile as fbUpdateProfile,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  getAdditionalUserInfo,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit as fsLimit,
  increment,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider, trackEvent } from '../firebase';
import {
  SEED_CATEGORIES,
  SEED_QUIZZES,
  SEED_QUESTIONS_BY_QUIZ,
} from '../data/quizCatalog';

const FS_SESSION_KEY = 'quizmaster-fs-session';

const DEMO_ACCOUNTS = {
  'demo@quizmaster.com': { password: 'demo123', name: 'Demo User', role: 'user' },
  'admin@quizmaster.com': { password: 'admin123', name: 'Admin', role: 'admin' },
};

function isAuthDisabledError(err) {
  const code = err?.code || '';
  return code === 'auth/configuration-not-found' || code === 'auth/operation-not-allowed';
}

export function formatFirebaseError(err) {
  const code = err?.code || '';
  const map = {
    'auth/configuration-not-found':
      'Firebase Authentication is not enabled yet in Firebase Console.',
    'auth/operation-not-allowed':
      'This sign-in method is not enabled in Firebase Console Authentication settings.',
    'auth/email-already-in-use': 'User already exists with this email.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/user-not-found': 'Invalid email or password.',
    'auth/wrong-password': 'Invalid email or password.',
    'auth/invalid-credential': 'Invalid email or password.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
    'auth/popup-closed-by-user': 'Sign-in popup was closed before completing.',
    'auth/requires-recent-login': 'Please sign out and sign back in to complete this action.',
  };
  return map[code] || err?.message || 'An unexpected error occurred';
}

function createApiError(status, message) {
  const err = new Error(message);
  err.response = { status, data: { success: false, message } };
  return err;
}

function sanitizeUser(userObj) {
  if (!userObj) return null;
  const { passwordHash, passwordSalt, ...safe } = userObj;
  return safe;
}

function generateSalt() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function getStoredSession() {
  try {
    const raw = localStorage.getItem(FS_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setStoredSession(session) {
  try {
    localStorage.setItem(FS_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

function clearStoredSession() {
  try {
    localStorage.removeItem(FS_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function restoreFirestoreSessionUser() {
  const session = getStoredSession();
  if (!session?.uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', session.uid));
    if (!snap.exists()) {
      clearStoredSession();
      return null;
    }
    return sanitizeUser({ _id: snap.id, ...snap.data() });
  } catch {
    return null;
  }
}

async function requireCurrentUser() {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  if (auth.currentUser) {
    return auth.currentUser;
  }
  const session = getStoredSession();
  if (session?.uid) {
    return {
      uid: session.uid,
      email: session.email || '',
      displayName: session.name || '',
      isFirestoreSession: true,
    };
  }
  throw createApiError(401, 'Not authorized, please sign in');
}

async function recordLoginAudit({ uid, email, name, method, isNewUser }) {
  try {
    await addDoc(collection(db, 'loginLogs'), {
      uid,
      email,
      name,
      method,
      loginAt: serverTimestamp(),
      createdAt: new Date().toISOString(),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    });
  } catch (logErr) {
    console.warn('Login audit log skipped:', logErr.message);
  }
  trackEvent(isNewUser ? 'sign_up' : 'login', { method });
}

export async function syncUserProfile(firebaseUser, options = {}) {
  const { name, recordLogin = false, isNewUser = false, method = 'email' } = options;
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').toLowerCase();
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);

  const nowIso = new Date().toISOString();
  const resolvedName =
    name ||
    firebaseUser.displayName ||
    (snap.exists() ? snap.data().name : '') ||
    email.split('@')[0] ||
    'User';
  const defaultRole = email === 'admin@quizmaster.com' ? 'admin' : 'user';

  let profile;
  if (!snap.exists()) {
    profile = {
      _id: uid,
      uid,
      name: resolvedName,
      email,
      role: defaultRole,
      avatar: firebaseUser.photoURL || '',
      bio: '',
      streak: 0,
      longestStreak: 0,
      lastQuizDate: null,
      totalScore: 0,
      quizzesCompleted: 0,
      achievements: [],
      authProvider: firebaseUser.isFirestoreSession ? 'firestore' : 'firebase_auth',
      loginCount: recordLogin ? 1 : 0,
      lastLoginAt: recordLogin ? nowIso : null,
      createdAt: nowIso,
    };
    await setDoc(userRef, profile);
  } else {
    const existing = snap.data();
    const updates = {};
    if (name && name !== existing.name) updates.name = name;
    if (email && email !== existing.email) updates.email = email;
    if (!existing.avatar && firebaseUser.photoURL) updates.avatar = firebaseUser.photoURL;
    if (recordLogin) {
      updates.lastLoginAt = nowIso;
      updates.loginCount = increment(1);
    }
    if (Object.keys(updates).length > 0) {
      await updateDoc(userRef, updates);
    }
    profile = {
      _id: uid,
      ...existing,
      ...updates,
      loginCount: recordLogin ? (existing.loginCount || 0) + 1 : existing.loginCount || 0,
    };
  }

  await setDoc(
    doc(db, 'leaderboard', uid),
    {
      _id: uid,
      name: profile.name,
      avatar: profile.avatar || '',
      role: profile.role || 'user',
      quizzesCompleted: profile.quizzesCompleted || 0,
      totalScore: profile.totalScore || 0,
      streak: profile.streak || 0,
    },
    { merge: true }
  );

  if (recordLogin) {
    await recordLoginAudit({
      uid,
      email,
      name: profile.name,
      method,
      isNewUser,
    });
  }

  return sanitizeUser(profile);
}

// ---------------- Firestore Direct Auth Fallback ----------------

async function findFirestoreUserByEmail(email) {
  const snap = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { _id: d.id, ...d.data() };
}

async function createFirestoreUser({ name, email, password, role }) {
  const uid = `fs_${crypto.randomUUID()}`;
  const salt = generateSalt();
  const passwordHash = await hashPassword(password, salt);
  const nowIso = new Date().toISOString();

  const profile = {
    _id: uid,
    uid,
    name: name.trim(),
    email,
    role: role || (email === 'admin@quizmaster.com' ? 'admin' : 'user'),
    avatar: '',
    bio: '',
    streak: 0,
    longestStreak: 0,
    lastQuizDate: null,
    totalScore: 0,
    quizzesCompleted: 0,
    achievements: [],
    authProvider: 'firestore',
    passwordSalt: salt,
    passwordHash,
    loginCount: 1,
    lastLoginAt: nowIso,
    createdAt: nowIso,
  };

  await setDoc(doc(db, 'users', uid), profile);
  await setDoc(
    doc(db, 'leaderboard', uid),
    {
      _id: uid,
      name: profile.name,
      avatar: '',
      role: profile.role,
      quizzesCompleted: 0,
      totalScore: 0,
      streak: 0,
    },
    { merge: true }
  );

  await recordLoginAudit({
    uid,
    email,
    name: profile.name,
    method: 'firestore_email',
    isNewUser: true,
  });

  setStoredSession({ uid, email, name: profile.name });
  return sanitizeUser(profile);
}

async function firestoreLogin(email, password) {
  const normalizedEmail = email.trim().toLowerCase();
  let existing = await findFirestoreUserByEmail(normalizedEmail);

  if (!existing) {
    const demo = DEMO_ACCOUNTS[normalizedEmail];
    if (demo && demo.password === password) {
      const user = await createFirestoreUser({
        name: demo.name,
        email: normalizedEmail,
        password,
        role: demo.role,
      });
      return { success: true, user };
    }
    throw new Error('No account found with this email. Please click "Create Account" to register.');
  }

  if (existing.passwordHash && existing.passwordSalt) {
    const candidateHash = await hashPassword(password, existing.passwordSalt);
    if (candidateHash !== existing.passwordHash) {
      throw new Error('Invalid email or password.');
    }
  } else {
    // Existing profile without stored hash (e.g. created previously) — set hash on first login
    const salt = generateSalt();
    const passwordHash = await hashPassword(password, salt);
    await updateDoc(doc(db, 'users', existing._id), { passwordSalt: salt, passwordHash });
  }

  const nowIso = new Date().toISOString();
  await updateDoc(doc(db, 'users', existing._id), {
    lastLoginAt: nowIso,
    loginCount: increment(1),
  });

  await setDoc(
    doc(db, 'leaderboard', existing._id),
    {
      _id: existing._id,
      name: existing.name,
      avatar: existing.avatar || '',
      role: existing.role || 'user',
      quizzesCompleted: existing.quizzesCompleted || 0,
      totalScore: existing.totalScore || 0,
      streak: existing.streak || 0,
    },
    { merge: true }
  );

  await recordLoginAudit({
    uid: existing._id,
    email: normalizedEmail,
    name: existing.name,
    method: 'firestore_email',
    isNewUser: false,
  });

  setStoredSession({ uid: existing._id, email: normalizedEmail, name: existing.name });
  return {
    success: true,
    user: sanitizeUser({
      ...existing,
      lastLoginAt: nowIso,
      loginCount: (existing.loginCount || 0) + 1,
    }),
  };
}

async function firestoreRegister(name, email, password) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await findFirestoreUserByEmail(normalizedEmail);
  if (existing) {
    throw new Error('User already exists with this email.');
  }
  const user = await createFirestoreUser({
    name,
    email: normalizedEmail,
    password,
  });
  return { success: true, user };
}

// ---------------- Auth Entrypoints ----------------

export async function loginWithEmail(email, password) {
  const normalizedEmail = email.trim().toLowerCase();
  let cred;
  let isNewUser = false;

  try {
    cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
  } catch (err) {
    if (isAuthDisabledError(err)) {
      return await firestoreLogin(normalizedEmail, password);
    }

    const demo = DEMO_ACCOUNTS[normalizedEmail];
    const canProvisionDemo =
      demo &&
      demo.password === password &&
      (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential');

    if (!canProvisionDemo) {
      throw new Error(formatFirebaseError(err));
    }

    try {
      cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
      await fbUpdateProfile(cred.user, { displayName: demo.name });
      isNewUser = true;
    } catch (createErr) {
      if (isAuthDisabledError(createErr)) {
        return await firestoreLogin(normalizedEmail, password);
      }
      throw new Error(formatFirebaseError(createErr));
    }
  }

  clearStoredSession();
  const user = await syncUserProfile(cred.user, {
    recordLogin: true,
    isNewUser,
    method: 'email',
  });
  return { success: true, user };
}

export async function registerWithEmail(name, email, password) {
  const normalizedEmail = email.trim().toLowerCase();
  const trimmedName = name.trim();
  try {
    const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
    await fbUpdateProfile(cred.user, { displayName: trimmedName });
    clearStoredSession();
    const user = await syncUserProfile(cred.user, {
      name: trimmedName,
      recordLogin: true,
      isNewUser: true,
      method: 'email',
    });
    return { success: true, user };
  } catch (err) {
    if (isAuthDisabledError(err)) {
      return await firestoreRegister(trimmedName, normalizedEmail, password);
    }
    throw new Error(formatFirebaseError(err));
  }
}

export async function loginWithGoogle() {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    clearStoredSession();
    const info = getAdditionalUserInfo(cred);
    const user = await syncUserProfile(cred.user, {
      recordLogin: true,
      isNewUser: Boolean(info?.isNewUser),
      method: 'google',
    });
    return { success: true, user };
  } catch (err) {
    if (isAuthDisabledError(err)) {
      throw new Error(
        'Google Sign-In requires enabling the Google provider in Firebase Console Authentication. Please use Email & Password or Create Account below.'
      );
    }
    throw new Error(formatFirebaseError(err));
  }
}

export async function logoutFirebase() {
  clearStoredSession();
  try {
    await signOut(auth);
  } catch {
    // Ignore if Firebase Auth is not initialized
  }
}

export async function sendPasswordReset(email) {
  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
    return {
      success: true,
      message: 'Password reset instructions have been sent to your email.',
    };
  } catch (err) {
    if (isAuthDisabledError(err)) {
      throw createApiError(
        400,
        'Password reset emails require enabling Email/Password in Firebase Console Authentication.'
      );
    }
    throw createApiError(400, formatFirebaseError(err));
  }
}

async function updateCurrentUserProfile(data) {
  const currentUser = await requireCurrentUser();
  const { name, bio, avatar } = data;

  if (!currentUser.isFirestoreSession && auth.currentUser && name && name !== auth.currentUser.displayName) {
    await fbUpdateProfile(auth.currentUser, { displayName: name.trim() });
  }

  const updates = {};
  if (name) updates.name = name.trim();
  if (bio !== undefined) updates.bio = bio;
  if (avatar !== undefined) updates.avatar = avatar;

  const userRef = doc(db, 'users', currentUser.uid);
  await updateDoc(userRef, updates);
  const snap = await getDoc(userRef);
  const user = sanitizeUser({ _id: currentUser.uid, ...snap.data() });

  if (currentUser.isFirestoreSession) {
    setStoredSession({ uid: currentUser.uid, email: user.email, name: user.name });
  }

  await setDoc(
    doc(db, 'leaderboard', currentUser.uid),
    { name: user.name, avatar: user.avatar || '' },
    { merge: true }
  );

  return { success: true, user };
}

async function changeCurrentUserPassword({ currentPassword, newPassword }) {
  const currentUser = await requireCurrentUser();
  if (currentUser.isFirestoreSession) {
    const userRef = doc(db, 'users', currentUser.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) throw createApiError(404, 'User not found');
    const data = snap.data();
    if (data.passwordHash && data.passwordSalt) {
      const checkHash = await hashPassword(currentPassword, data.passwordSalt);
      if (checkHash !== data.passwordHash) {
        throw createApiError(401, 'Current password is incorrect');
      }
    }
    const newSalt = generateSalt();
    const newHash = await hashPassword(newPassword, newSalt);
    await updateDoc(userRef, { passwordSalt: newSalt, passwordHash: newHash });
    return { success: true, message: 'Password updated successfully' };
  }

  const fbUser = auth.currentUser;
  if (!fbUser?.email) {
    throw createApiError(400, 'Password change is only available for email/password accounts.');
  }
  try {
    const credential = EmailAuthProvider.credential(fbUser.email, currentPassword);
    await reauthenticateWithCredential(fbUser, credential);
    await updatePassword(fbUser, newPassword);
    return { success: true, message: 'Password updated successfully' };
  } catch (err) {
    throw createApiError(400, formatFirebaseError(err));
  }
}

// ---------------- Catalog Merging (Seed + Firestore Overrides) ----------------

async function fetchCollectionDocs(name) {
  try {
    const snap = await getDocs(collection(db, name));
    return snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

async function getMergedCatalog() {
  const [fsCategories, fsQuizzes, fsQuizStats] = await Promise.all([
    fetchCollectionDocs('categories'),
    fetchCollectionDocs('quizzes'),
    fetchCollectionDocs('quizStats'),
  ]);

  const catMap = new Map(SEED_CATEGORIES.map((c) => [c._id, { ...c }]));
  for (const fc of fsCategories) {
    catMap.set(fc._id, { ...(catMap.get(fc._id) || {}), ...fc });
  }

  const statsMap = new Map(fsQuizStats.map((s) => [s._id, s]));
  const quizMap = new Map(SEED_QUIZZES.map((q) => [q._id, { ...q }]));

  for (const fq of fsQuizzes) {
    const base = quizMap.get(fq._id) || {};
    const catObj =
      typeof fq.category === 'string'
        ? catMap.get(fq.category) || { _id: fq.category, name: 'General', slug: 'general' }
        : fq.category || base.category;
    quizMap.set(fq._id, { ...base, ...fq, category: catObj });
  }

  const activeQuizzes = [];
  for (const q of quizMap.values()) {
    if (q.isActive === false) continue;
    const st = statsMap.get(q._id);
    activeQuizzes.push({
      ...q,
      totalAttempts: st?.totalAttempts ?? q.totalAttempts ?? 0,
      avgScore: st?.avgScore ?? q.avgScore ?? 0,
    });
  }

  const countByCat = {};
  for (const q of activeQuizzes) {
    const cId = q.category?._id;
    if (cId) countByCat[cId] = (countByCat[cId] || 0) + 1;
  }

  const activeCategories = Array.from(catMap.values())
    .filter((c) => c.isActive !== false)
    .map((c) => ({ ...c, quizCount: countByCat[c._id] || 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { categories: activeCategories, quizzes: activeQuizzes, catMap, quizMap };
}

async function getMergedQuestions(quizId) {
  const baseQuestions = (SEED_QUESTIONS_BY_QUIZ[quizId] || []).map((q) => ({ ...q }));
  const qMap = new Map(baseQuestions.map((q) => [q._id, q]));

  try {
    const snap = await getDocs(query(collection(db, 'questions'), where('quiz', '==', quizId)));
    for (const d of snap.docs) {
      const data = { _id: d.id, ...d.data() };
      if (data.isDeleted) {
        qMap.delete(d.id);
      } else {
        qMap.set(d.id, { ...(qMap.get(d.id) || {}), ...data });
      }
    }
  } catch {
    // Fallback to seed questions if Firestore read fails
  }

  return Array.from(qMap.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

function getDailyQuizIndex(total) {
  const dateStr = new Date().toISOString().slice(0, 10);
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash * 31 + dateStr.charCodeAt(i)) >>> 0;
  }
  return hash % total;
}

// ---------------- Attempts & Gamification ----------------

async function submitAttempt({ quizId, answers, timeTaken = 0 }) {
  const fbUser = await requireCurrentUser();
  const { quizzes } = await getMergedCatalog();
  const quiz = quizzes.find((q) => q._id === quizId);
  if (!quiz) throw createApiError(404, 'Quiz not found');

  const questions = await getMergedQuestions(quizId);

  let correctAnswers = 0;
  let incorrectAnswers = 0;
  let unanswered = 0;

  const processedAnswers = questions.map((question, index) => {
    const userAnswer = answers[index];
    const selectedAnswer =
      userAnswer !== undefined && userAnswer !== null && userAnswer !== -1 ? userAnswer : -1;

    if (selectedAnswer === -1) {
      unanswered++;
      return { question: question._id, selectedAnswer: -1, isCorrect: false };
    }
    const isCorrect = selectedAnswer === question.correctAnswer;
    if (isCorrect) correctAnswers++;
    else incorrectAnswers++;

    return { question: question._id, selectedAnswer, isCorrect };
  });

  const totalQuestions = questions.length;
  const score = correctAnswers;
  const percentage = totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 100) : 0;
  const totalTime = (quiz.duration || 10) * 60;
  const status = timeTaken >= totalTime ? 'timed_out' : 'completed';
  const nowIso = new Date().toISOString();

  const attemptPayload = {
    uid: fbUser.uid,
    user: fbUser.uid,
    quizId,
    quiz: {
      _id: quiz._id,
      title: quiz.title,
      duration: quiz.duration,
      difficulty: quiz.difficulty,
      category: quiz.category || null,
    },
    answers: processedAnswers,
    score,
    totalQuestions,
    correctAnswers,
    incorrectAnswers,
    unanswered,
    percentage,
    timeTaken,
    totalTime,
    status,
    createdAt: nowIso,
  };

  const attemptRef = await addDoc(collection(db, 'attempts'), attemptPayload);

  const statRef = doc(db, 'quizStats', quizId);
  const statSnap = await getDoc(statRef);
  const prevAttempts = statSnap.exists() ? statSnap.data().totalAttempts || 0 : 0;
  const prevAvg = statSnap.exists() ? statSnap.data().avgScore || 0 : 0;
  const nextAttempts = prevAttempts + 1;
  const nextAvg = Math.round((prevAvg * prevAttempts + percentage) / nextAttempts);
  await setDoc(statRef, { totalAttempts: nextAttempts, avgScore: nextAvg }, { merge: true });

  const userRef = doc(db, 'users', fbUser.uid);
  const userSnap = await getDoc(userRef);
  const userData = userSnap.exists() ? userSnap.data() : await syncUserProfile(fbUser);

  const quizzesCompleted = (userData.quizzesCompleted || 0) + 1;
  const totalScore = (userData.totalScore || 0) + score;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const lastQuiz = userData.lastQuizDate ? new Date(userData.lastQuizDate) : null;
  let streak = userData.streak || 0;
  if (lastQuiz) {
    lastQuiz.setHours(0, 0, 0, 0);
    const diffDays = Math.floor((today - lastQuiz) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) streak += 1;
    else if (diffDays > 1) streak = 1;
  } else {
    streak = 1;
  }
  const longestStreak = Math.max(userData.longestStreak || 0, streak);

  const achievements = Array.isArray(userData.achievements) ? [...userData.achievements] : [];
  const achievementChecks = [
    { name: 'First Quiz', icon: '🎯', condition: quizzesCompleted >= 1, description: 'Completed your first quiz' },
    { name: 'Quiz Warrior', icon: '⚔️', condition: quizzesCompleted >= 10, description: 'Completed 10 quizzes' },
    { name: 'Quiz Master', icon: '👑', condition: quizzesCompleted >= 50, description: 'Completed 50 quizzes' },
    { name: 'Perfect Score', icon: '💯', condition: percentage === 100, description: 'Got 100% on a quiz' },
    { name: 'Streak Starter', icon: '🔥', condition: streak >= 3, description: '3-day quiz streak' },
    { name: 'On Fire', icon: '🔥', condition: streak >= 7, description: '7-day quiz streak' },
    { name: 'Speed Demon', icon: '⚡', condition: timeTaken < (quiz.duration || 10) * 30, description: 'Finished in under half the time' },
    { name: 'High Scorer', icon: '🌟', condition: percentage >= 80, description: 'Scored 80% or higher' },
  ];

  for (const check of achievementChecks) {
    if (check.condition && !achievements.some((a) => a.name === check.name)) {
      achievements.push({
        name: check.name,
        icon: check.icon,
        description: check.description,
        earnedAt: nowIso,
      });
    }
  }

  await setDoc(
    userRef,
    {
      quizzesCompleted,
      totalScore,
      streak,
      longestStreak,
      lastQuizDate: nowIso,
      achievements,
    },
    { merge: true }
  );

  await setDoc(
    doc(db, 'leaderboard', fbUser.uid),
    {
      name: userData.name || fbUser.displayName || 'User',
      avatar: userData.avatar || '',
      role: userData.role || 'user',
      quizzesCompleted,
      totalScore,
      streak,
    },
    { merge: true }
  );

  trackEvent('quiz_completed', { quiz_id: quizId, score, percentage });

  return {
    success: true,
    attempt: {
      _id: attemptRef.id,
      score,
      totalQuestions,
      correctAnswers,
      incorrectAnswers,
      unanswered,
      percentage,
      timeTaken,
      status,
    },
  };
}

async function getMyAttempts() {
  const fbUser = await requireCurrentUser();
  const snap = await getDocs(query(collection(db, 'attempts'), where('uid', '==', fbUser.uid)));
  const attempts = snap.docs
    .map((d) => ({ _id: d.id, ...d.data() }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return { success: true, attempts };
}

async function getAttemptById(attemptId) {
  await requireCurrentUser();
  const snap = await getDoc(doc(db, 'attempts', attemptId));
  if (!snap.exists()) throw createApiError(404, 'Attempt not found');
  return { success: true, attempt: { _id: snap.id, ...snap.data() } };
}

async function getAttemptReview(attemptId) {
  const { attempt } = await getAttemptById(attemptId);
  const quizId = attempt.quizId || attempt.quiz?._id;
  const questions = await getMergedQuestions(quizId);

  const review = questions.map((question, index) => {
    const userAnswer = attempt.answers?.[index];
    return {
      questionText: question.questionText,
      options: question.options,
      correctAnswer: question.correctAnswer,
      selectedAnswer: userAnswer ? userAnswer.selectedAnswer : -1,
      isCorrect: userAnswer ? userAnswer.isCorrect : false,
      explanation: question.explanation,
    };
  });

  return { success: true, attempt, review };
}

async function getUserStats() {
  const fbUser = await requireCurrentUser();
  const [userSnap, { attempts }] = await Promise.all([
    getDoc(doc(db, 'users', fbUser.uid)),
    getMyAttempts(),
  ]);

  const user = userSnap.exists() ? userSnap.data() : {};
  const totalAttempts = attempts.length;
  const avgScore =
    totalAttempts > 0
      ? Math.round(attempts.reduce((sum, a) => sum + (a.percentage || 0), 0) / totalAttempts)
      : 0;
  const highestScore =
    totalAttempts > 0 ? Math.max(...attempts.map((a) => a.percentage || 0)) : 0;

  const categoryStats = {};
  for (const attempt of attempts) {
    const catName = attempt.quiz?.category?.name;
    if (catName) {
      if (!categoryStats[catName]) {
        categoryStats[catName] = { attempts: 0, totalScore: 0, name: catName };
      }
      categoryStats[catName].attempts += 1;
      categoryStats[catName].totalScore += attempt.percentage || 0;
    }
  }

  const categoryBreakdown = Object.values(categoryStats).map((cat) => ({
    name: cat.name,
    attempts: cat.attempts,
    avgScore: Math.round(cat.totalScore / cat.attempts),
  }));

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const recentActivity = attempts.filter((a) => new Date(a.createdAt) >= sevenDaysAgo).slice(0, 10);
  const performanceData = attempts
    .slice(0, 10)
    .reverse()
    .map((a, i) => ({
      attempt: i + 1,
      score: a.percentage,
      date: a.createdAt,
      quizTitle: a.quiz?.title || 'Unknown',
    }));

  return {
    success: true,
    stats: {
      totalAttempts,
      avgScore,
      highestScore,
      streak: user.streak || 0,
      longestStreak: user.longestStreak || 0,
      quizzesCompleted: user.quizzesCompleted || 0,
      totalScore: user.totalScore || 0,
      achievements: user.achievements || [],
      categoryBreakdown,
      recentActivity,
      performanceData,
    },
  };
}

// ---------------- Bookmarks & Leaderboard ----------------

async function getBookmarks() {
  const fbUser = await requireCurrentUser();
  const [snap, { quizzes }] = await Promise.all([
    getDocs(query(collection(db, 'bookmarks'), where('uid', '==', fbUser.uid))),
    getMergedCatalog(),
  ]);
  const quizMap = new Map(quizzes.map((q) => [q._id, q]));
  const bookmarks = snap.docs
    .map((d) => {
      const data = d.data();
      return {
        _id: d.id,
        quiz: quizMap.get(data.quizId) || null,
        createdAt: data.createdAt,
      };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return { success: true, bookmarks };
}

async function addBookmark(quizId) {
  const fbUser = await requireCurrentUser();
  const id = `${fbUser.uid}_${quizId}`;
  const docData = { uid: fbUser.uid, quizId, createdAt: new Date().toISOString() };
  await setDoc(doc(db, 'bookmarks', id), docData);
  return { success: true, bookmark: { _id: id, ...docData } };
}

async function removeBookmark(quizId) {
  const fbUser = await requireCurrentUser();
  await deleteDoc(doc(db, 'bookmarks', `${fbUser.uid}_${quizId}`));
  return { success: true, message: 'Bookmark removed' };
}

async function getLeaderboard() {
  const entries = await fetchCollectionDocs('leaderboard');
  const filtered = entries
    .filter((u) => u.role !== 'admin' && (u.quizzesCompleted || 0) > 0)
    .sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0))
    .slice(0, 50)
    .map((u, idx) => ({
      rank: idx + 1,
      _id: u._id,
      name: u.name,
      avatar: u.avatar || '',
      quizzesCompleted: u.quizzesCompleted || 0,
      totalScore: u.totalScore || 0,
      avgScore: u.quizzesCompleted > 0 ? Math.round(u.totalScore / u.quizzesCompleted) : 0,
      streak: u.streak || 0,
    }));

  return { success: true, leaderboard: filtered };
}

// ---------------- Admin Operations ----------------

async function requireAdmin() {
  const fbUser = await requireCurrentUser();
  const snap = await getDoc(doc(db, 'users', fbUser.uid));
  const role = snap.exists() ? snap.data().role : 'user';
  if (role !== 'admin' && fbUser.email?.toLowerCase() !== 'admin@quizmaster.com') {
    throw createApiError(403, 'Access denied. Admin only.');
  }
  return fbUser;
}

async function createCategory({ name, slug, description, icon = 'BookOpen', color = 'from-violet-500 to-purple-600' }) {
  await requireAdmin();
  const catId = `cat_${slug}`;
  const category = {
    _id: catId,
    name,
    slug,
    description,
    icon,
    color,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  await setDoc(doc(db, 'categories', catId), category);
  return { success: true, category };
}

async function createQuiz({ title, description, category, difficulty, duration, questions = [], tags = [] }) {
  const fbUser = await requireAdmin();
  const { catMap } = await getMergedCatalog();
  const catObj = catMap.get(category) || { _id: category, name: 'General', slug: 'general' };
  const quizRef = doc(collection(db, 'quizzes'));
  const quizId = quizRef.id;

  const quiz = {
    _id: quizId,
    title,
    description,
    category: {
      _id: catObj._id,
      name: catObj.name,
      slug: catObj.slug,
      icon: catObj.icon || 'BookOpen',
      color: catObj.color || 'from-violet-500 to-purple-600',
    },
    difficulty,
    duration,
    questionCount: questions.length,
    createdBy: fbUser.uid,
    tags,
    totalAttempts: 0,
    avgScore: 0,
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  await setDoc(quizRef, quiz);

  await Promise.all(
    questions.map((q, index) =>
      addDoc(collection(db, 'questions'), {
        quiz: quizId,
        questionText: q.questionText,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation || '',
        order: index,
      })
    )
  );

  return { success: true, quiz };
}

async function deleteQuiz(quizId) {
  await requireAdmin();
  await setDoc(doc(db, 'quizzes', quizId), { isActive: false }, { merge: true });
  return { success: true, message: 'Quiz deleted successfully' };
}

async function updateQuestion(questionId, data) {
  await requireAdmin();
  await setDoc(doc(db, 'questions', questionId), data, { merge: true });
  return { success: true, question: { _id: questionId, ...data } };
}

async function deleteQuestion(questionId) {
  await requireAdmin();
  await setDoc(doc(db, 'questions', questionId), { isDeleted: true }, { merge: true });
  return { success: true, message: 'Question deleted' };
}

async function getAdminStats() {
  await requireAdmin();
  const [{ categories, quizzes }, users, attemptsSnap] = await Promise.all([
    getMergedCatalog(),
    fetchCollectionDocs('users'),
    getDocs(query(collection(db, 'attempts'), orderBy('createdAt', 'desc'), fsLimit(10))),
  ]);

  const userMap = new Map(users.map((u) => [u._id, u]));
  const recentAttempts = attemptsSnap.docs.map((d) => {
    const data = d.data();
    const u = userMap.get(data.uid);
    return {
      _id: d.id,
      ...data,
      user: u ? { name: u.name, email: u.email } : { name: 'User' },
    };
  });

  const totalQuestions = quizzes.reduce((sum, q) => sum + (q.questionCount || 0), 0);
  const allAttemptsSnap = await getDocs(collection(db, 'attempts'));

  return {
    success: true,
    stats: {
      totalUsers: users.filter((u) => u.role !== 'admin').length,
      totalQuizzes: quizzes.length,
      totalQuestions,
      totalAttempts: allAttemptsSnap.size,
      totalCategories: categories.length,
      recentAttempts,
      topQuizzes: [...quizzes].sort((a, b) => (b.totalAttempts || 0) - (a.totalAttempts || 0)).slice(0, 5),
    },
  };
}

async function getAdminUsers() {
  await requireAdmin();
  const users = (await fetchCollectionDocs('users')).map(sanitizeUser);
  users.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  return { success: true, users };
}

async function deleteAdminUser(userId) {
  await requireAdmin();
  await Promise.all([
    deleteDoc(doc(db, 'users', userId)),
    deleteDoc(doc(db, 'leaderboard', userId)),
  ]);
  return { success: true, message: 'User deleted successfully' };
}

// ---------------- Unified Router for api.js ----------------

export async function dispatchFirebaseRequest(method, rawUrl, body = {}) {
  const [pathname, queryString] = rawUrl.split('?');
  const params = new URLSearchParams(queryString || '');
  const m = method.toUpperCase();

  // Auth routes
  if (m === 'GET' && pathname === '/auth/me') {
    const fbUser = await requireCurrentUser();
    const user = await syncUserProfile(fbUser);
    return { data: { success: true, user } };
  }
  if (m === 'POST' && pathname === '/auth/login') {
    return { data: await loginWithEmail(body.email, body.password) };
  }
  if (m === 'POST' && pathname === '/auth/register') {
    return { data: await registerWithEmail(body.name, body.email, body.password) };
  }
  if (m === 'PUT' && pathname === '/auth/profile') {
    return { data: await updateCurrentUserProfile(body) };
  }
  if (m === 'PUT' && pathname === '/auth/change-password') {
    return { data: await changeCurrentUserPassword(body) };
  }
  if (m === 'POST' && pathname === '/auth/forgot-password') {
    return { data: await sendPasswordReset(body.email) };
  }

  // Categories
  if (m === 'GET' && pathname === '/categories') {
    const { categories } = await getMergedCatalog();
    return { data: { success: true, categories } };
  }
  if (m === 'POST' && pathname === '/categories') {
    return { data: await createCategory(body) };
  }
  if (m === 'GET' && pathname.startsWith('/categories/')) {
    const slug = pathname.replace('/categories/', '');
    const { categories, quizzes } = await getMergedCatalog();
    const category = categories.find((c) => c.slug === slug);
    if (!category) throw createApiError(404, 'Category not found');
    const catQuizzes = quizzes.filter((q) => q.category?._id === category._id);
    return { data: { success: true, category, quizzes: catQuizzes } };
  }

  // Quizzes
  if (m === 'GET' && pathname === '/quizzes/featured') {
    const { quizzes } = await getMergedCatalog();
    const featured = [...quizzes]
      .sort((a, b) => (b.totalAttempts || 0) - (a.totalAttempts || 0))
      .slice(0, 6);
    return { data: { success: true, quizzes: featured } };
  }
  if (m === 'GET' && pathname === '/quizzes/daily-challenge') {
    const { quizzes } = await getMergedCatalog();
    if (quizzes.length === 0) throw createApiError(404, 'No quizzes available');
    const quiz = quizzes[getDailyQuizIndex(quizzes.length)];
    const questions = await getMergedQuestions(quiz._id);
    return { data: { success: true, quiz, questions } };
  }
  if (m === 'GET' && pathname === '/quizzes/random') {
    const { quizzes } = await getMergedCatalog();
    const difficulty = params.get('difficulty');
    const pool = difficulty ? quizzes.filter((q) => q.difficulty === difficulty) : quizzes;
    if (pool.length === 0) throw createApiError(404, 'No quizzes available');
    const quiz = pool[Math.floor(Math.random() * pool.length)];
    const questions = await getMergedQuestions(quiz._id);
    return { data: { success: true, quiz, questions } };
  }
  if (m === 'GET' && pathname === '/quizzes/stats/overview') {
    const { categories, quizzes } = await getMergedCatalog();
    const totalQuestions = quizzes.reduce((sum, q) => sum + (q.questionCount || 0), 0);
    return {
      data: {
        success: true,
        stats: {
          totalQuizzes: quizzes.length,
          totalQuestions,
          totalCategories: categories.length,
        },
      },
    };
  }
  if (m === 'GET' && pathname === '/quizzes') {
    const { quizzes } = await getMergedCatalog();
    const categorySlug = params.get('category');
    const difficulty = params.get('difficulty');
    const search = (params.get('search') || '').trim().toLowerCase();
    const limit = parseInt(params.get('limit') || '20', 10);
    const page = parseInt(params.get('page') || '1', 10);

    let filtered = quizzes;
    if (categorySlug) filtered = filtered.filter((q) => q.category?.slug === categorySlug);
    if (difficulty) filtered = filtered.filter((q) => q.difficulty === difficulty);
    if (search) {
      filtered = filtered.filter(
        (q) =>
          q.title.toLowerCase().includes(search) ||
          q.description.toLowerCase().includes(search) ||
          (q.tags || []).some((t) => t.toLowerCase().includes(search))
      );
    }

    const total = filtered.length;
    const start = (page - 1) * limit;
    return {
      data: {
        success: true,
        quizzes: filtered.slice(start, start + limit),
        pagination: { total, page, pages: Math.ceil(total / limit) },
      },
    };
  }
  if (m === 'POST' && pathname === '/quizzes') {
    return { data: await createQuiz(body) };
  }
  if (m === 'GET' && pathname.startsWith('/quizzes/')) {
    const id = pathname.replace('/quizzes/', '');
    const { quizzes } = await getMergedCatalog();
    const quiz = quizzes.find((q) => q._id === id);
    if (!quiz) throw createApiError(404, 'Quiz not found');
    const questions = await getMergedQuestions(id);
    return { data: { success: true, quiz, questions } };
  }
  if (m === 'DELETE' && pathname.startsWith('/quizzes/')) {
    const id = pathname.replace('/quizzes/', '');
    return { data: await deleteQuiz(id) };
  }

  // Attempts
  if (m === 'POST' && pathname === '/attempts') {
    return { data: await submitAttempt(body) };
  }
  if (m === 'GET' && pathname === '/attempts/my') {
    return { data: await getMyAttempts() };
  }
  if (m === 'GET' && pathname.match(/^\/attempts\/[^/]+\/review$/)) {
    const id = pathname.split('/')[2];
    return { data: await getAttemptReview(id) };
  }
  if (m === 'GET' && pathname.startsWith('/attempts/')) {
    const id = pathname.replace('/attempts/', '');
    return { data: await getAttemptById(id) };
  }

  // Users & Leaderboard
  if (m === 'GET' && pathname === '/users/stats') {
    return { data: await getUserStats() };
  }
  if (m === 'GET' && pathname === '/users/count') {
    const entries = await fetchCollectionDocs('leaderboard');
    return { data: { success: true, count: entries.length } };
  }
  if (m === 'GET' && pathname === '/leaderboard') {
    return { data: await getLeaderboard() };
  }

  // Bookmarks
  if (m === 'GET' && pathname === '/bookmarks') {
    return { data: await getBookmarks() };
  }
  if (m === 'POST' && pathname.startsWith('/bookmarks/')) {
    const quizId = pathname.replace('/bookmarks/', '');
    return { data: await addBookmark(quizId) };
  }
  if (m === 'DELETE' && pathname.startsWith('/bookmarks/')) {
    const quizId = pathname.replace('/bookmarks/', '');
    return { data: await removeBookmark(quizId) };
  }

  // Admin
  if (m === 'GET' && pathname === '/admin/stats') {
    return { data: await getAdminStats() };
  }
  if (m === 'GET' && pathname === '/admin/users') {
    return { data: await getAdminUsers() };
  }
  if (m === 'DELETE' && pathname.startsWith('/admin/users/')) {
    const id = pathname.replace('/admin/users/', '');
    return { data: await deleteAdminUser(id) };
  }
  if (m === 'GET' && pathname.match(/^\/admin\/quizzes\/[^/]+\/questions$/)) {
    await requireAdmin();
    const quizId = pathname.split('/')[3];
    const questions = await getMergedQuestions(quizId);
    return { data: { success: true, questions } };
  }
  if (m === 'PUT' && pathname.startsWith('/admin/questions/')) {
    const qId = pathname.replace('/admin/questions/', '');
    return { data: await updateQuestion(qId, body) };
  }
  if (m === 'DELETE' && pathname.startsWith('/admin/questions/')) {
    const qId = pathname.replace('/admin/questions/', '');
    return { data: await deleteQuestion(qId) };
  }

  throw createApiError(404, `Route not found: ${m} ${pathname}`);
}
