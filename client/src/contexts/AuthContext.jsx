import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import api from '../services/api';
import {
  loginWithEmail,
  registerWithEmail,
  loginWithGoogle as fbLoginWithGoogle,
  logoutFirebase,
  syncUserProfile,
  restoreFirestoreSessionUser,
} from '../services/firebaseService';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const explicitAuthInFlight = useRef(false);

  const fetchUser = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (fbUser) {
      try {
        const idToken = await fbUser.getIdToken();
        const profile = await syncUserProfile(fbUser, { recordLogin: false });
        setToken(idToken);
        setUser(profile);
      } catch (error) {
        console.error('Auth check failed:', error);
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      const fsUser = await restoreFirestoreSessionUser();
      if (fsUser) {
        setToken(fsUser._id);
        setUser(fsUser);
      } else {
        setToken(null);
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (explicitAuthInFlight.current) {
        setLoading(false);
        return;
      }

      if (!fbUser) {
        try {
          const fsUser = await restoreFirestoreSessionUser();
          if (fsUser) {
            setToken(fsUser._id);
            setUser(fsUser);
          } else {
            setUser(null);
            setToken(null);
          }
        } catch {
          setUser(null);
          setToken(null);
        } finally {
          setLoading(false);
        }
        return;
      }

      try {
        const idToken = await fbUser.getIdToken();
        const profile = await syncUserProfile(fbUser, { recordLogin: false });
        setToken(idToken);
        setUser(profile);
      } catch (error) {
        console.error('Firebase auth sync error:', error);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const login = async (email, password) => {
    explicitAuthInFlight.current = true;
    try {
      const res = await loginWithEmail(email, password);
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : res.user?._id;
      setToken(idToken);
      setUser(res.user);
      return res;
    } finally {
      explicitAuthInFlight.current = false;
    }
  };

  const register = async (name, email, password) => {
    explicitAuthInFlight.current = true;
    try {
      const res = await registerWithEmail(name, email, password);
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : res.user?._id;
      setToken(idToken);
      setUser(res.user);
      return res;
    } finally {
      explicitAuthInFlight.current = false;
    }
  };

  const loginWithGoogle = async () => {
    explicitAuthInFlight.current = true;
    try {
      const res = await fbLoginWithGoogle();
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : res.user?._id;
      setToken(idToken);
      setUser(res.user);
      return res;
    } finally {
      explicitAuthInFlight.current = false;
    }
  };

  const logout = async () => {
    await logoutFirebase();
    localStorage.removeItem('quizmaster-token');
    setToken(null);
    setUser(null);
  };

  const updateProfile = async (data) => {
    const res = await api.put('/auth/profile', data);
    if (res.data.success) {
      setUser(res.data.user);
      return res.data;
    }
    throw new Error(res.data.message);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        register,
        loginWithGoogle,
        logout,
        updateProfile,
        fetchUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
