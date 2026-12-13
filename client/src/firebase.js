import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getAnalytics, isSupported, logEvent } from 'firebase/analytics';

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyBvBLs3wYdlmiVoXR77KGN35uZosDjYDV8",
  authDomain: "quizz-d9632.firebaseapp.com",
  projectId: "quizz-d9632",
  storageBucket: "quizz-d9632.firebasestorage.app",
  messagingSenderId: "390200343374",
  appId: "1:390200343374:web:f231aa5b2795ebe4aefc1f",
  measurementId: "G-GZ8F3WJK81",
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let analytics = null;
const analyticsReady =
  typeof window !== 'undefined'
    ? isSupported()
        .then((supported) => {
          if (supported) {
            analytics = getAnalytics(app);
          }
          return analytics;
        })
        .catch(() => null)
    : Promise.resolve(null);

export const trackEvent = async (eventName, params = {}) => {
  try {
    const instance = analytics || (await analyticsReady);
    if (instance) {
      logEvent(instance, eventName, params);
    }
  } catch {
    // Ignore analytics failures (e.g., ad blockers)
  }
};

export { app, auth, db, googleProvider, analytics };
