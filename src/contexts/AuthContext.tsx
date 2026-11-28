import { userErrorMessage } from '../lib/userErrors';
import { useToast } from '../components/Toast';
import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import { readUserProfile } from '../lib/userProfiles';
import {
  getCapabilities,
  storedUserRole,
  ROLE_META,
  type RoleCapabilities,
  type UserProfile,
} from '../types';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  capabilities: RoleCapabilities;
  loading: boolean;
  authError: string | null;
  connectionOk: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateOwnProfile: (updates: Partial<UserProfile>) => Promise<void>;
  bypassOnboarding: () => Promise<void>;
}

function getLocalOnboardingBypass(uid: string): boolean {
  try {
    return localStorage.getItem(`pastor_report_onboarding_bypass_${uid}`) === 'true';
  } catch {
    return false;
  }
}

function setLocalOnboardingBypass(uid: string) {
  try {
    localStorage.setItem(`pastor_report_onboarding_bypass_${uid}`, 'true');
  } catch {
    // ignore storage errors
  }
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { notify, dismissErrors } = useToast();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [connectionOk, setConnectionOk] = useState(true);

  useEffect(() => { if (authError) notify(authError, 'error'); }, [authError, notify]);

  useEffect(() => {
    testConnection().then(setConnectionOk);
  }, []);

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      setProfile(null);
      setFirebaseUser(fbUser);
      setAuthError(null);

      if (!fbUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      if (!fbUser.emailVerified) {
        setAuthError('Please verify your email address before signing in.');
        setLoading(false);
        return;
      }

      const isBootstrapEmail =
        fbUser.emailVerified && fbUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

      setLoading(true);
      const userRef = doc(db, 'users', fbUser.uid);

      unsubProfile = onSnapshot(
        userRef,
        async (snap) => {
          if (auth.currentUser?.uid !== fbUser.uid) return;
          if (!snap.exists()) {
            if (!isBootstrapEmail) {
              // New accounts are only created by the PastorPro mobile app; the web app signs
              // existing accounts in but never registers one on first contact. Signing out
              // triggers another onAuthStateChanged pass that resets authError to null, so the
              // message is delivered as a toast directly instead of through authError/state.
              notify(
                'No PastorPro account was found for this sign-in. Create your account in the PastorPro mobile app first, then sign in here.',
                'error',
              );
              setProfile(null);
              setLoading(false);
              try {
                await firebaseSignOut(auth);
              } catch (err) {
                console.warn('Sign-out after unregistered account check failed:', err);
              }
              return;
            }
            const newProfile = {
              uid: fbUser.uid,
              email: fbUser.email || '',
              displayName: fbUser.displayName || fbUser.email || 'Pastor User',
              photoURL: fbUser.photoURL || '',
              userRole: storedUserRole('super_admin'),
              role: 'super_admin',
              roleTitle: ROLE_META.super_admin.label,
              isAdmin: true,
              level: ROLE_META.super_admin.level,
              isPremium: false,
              isActive: true,
              isApproved: true,
              approvalStatus: 'approved',
              onboardingCompleted: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            try {
              await setDoc(userRef, newProfile);
            } catch (err) {
              setAuthError(
                userErrorMessage(err, 'Unable to create your profile. Please try again or contact your mission administrator.'),
              );
              setLoading(false);
            }
            return;
          }

          const raw = snap.data() as Record<string, unknown>;
          const nextProfile = readUserProfile(fbUser.uid, raw);
          setProfile({
            ...nextProfile,
            email: nextProfile.email || fbUser.email || '',
            photoURL: String(raw.photoURL || fbUser.photoURL || ''),
            isActive: fbUser.emailVerified && nextProfile.isActive,
            onboardingCompleted:
              nextProfile.isAdmin || getLocalOnboardingBypass(fbUser.uid) || nextProfile.onboardingCompleted,
          });
          setLoading(false);
        },
        (err) => {
          if (auth.currentUser?.uid !== fbUser.uid) return;
          console.warn('Firestore user profile read failed:', err);
          setProfile(null);
          setAuthError(
            userErrorMessage(err, 'Unable to load your profile. Check your connection or contact your mission administrator.'),
          );
          setLoading(false);
        },
      );
    });

    return () => {
      if (unsubProfile) unsubProfile();
      unsubAuth();
    };
  }, []);

  const signInWithGoogle = async () => {
    dismissErrors();
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const msg =
        userErrorMessage(error, 'Unable to sign in with Google. Please try again.');
      setAuthError(msg);
      throw error;
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    dismissErrors();
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      const msg =
        userErrorMessage(error, 'Unable to sign in. Please try again.');
      setAuthError(msg);
      throw error;
    }
  };

  // Intentionally does not touch authError/dismissErrors: the caller decides how to
  // present success/failure, since a reset request should never reveal account existence.
  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const signOut = async () => {
    try {
      await firebaseSignOut(auth);
      setProfile(null);
      setAuthError(null);
      dismissErrors();
    } catch (error) {
      console.error('Sign-out failed:', error);
      notify(userErrorMessage(error, 'Unable to sign out. Please try again.'), 'error');
    }
  };

  const updateOwnProfile = async (updates: Partial<UserProfile>) => {
    if (!firebaseUser) return;
    const allowedKeys = [
      'displayName',
      'photoURL',
      'phone',
      'unionId',
      'unionName',
      'missionId',
      'missionName',
      'regionId',
      'regionName',
      'districtId',
      'districtName',
      'churchId',
      'churchName',
      'onboardingCompleted',
    ] as const;

    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    for (const key of allowedKeys) {
      if (key in updates && updates[key] !== undefined) {
        payload[key] = updates[key];
      }
    }

    if ('missionId' in payload) payload.mission = payload.missionId;
    if ('districtId' in payload) payload.district = payload.districtId;
    if ('regionId' in payload) payload.region = payload.regionId;

    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), payload);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `users/${firebaseUser.uid}`,
      );
    }
  };

  const bypassOnboarding = async () => {
    if (!firebaseUser) return;
    setLocalOnboardingBypass(firebaseUser.uid);
    setProfile((prev) =>
      prev ? { ...prev, onboardingCompleted: true } : prev,
    );
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        onboardingCompleted: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn(
        'Could not persist onboarding bypass to Firestore; continuing with local session bypass.',
        err,
      );
    }
  };

  const capabilities = getCapabilities(profile);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        capabilities,
        loading,
        authError,
        connectionOk,
        signInWithGoogle,
        signInWithEmail,
        resetPassword,
        signOut,
        updateOwnProfile,
        bypassOnboarding,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
