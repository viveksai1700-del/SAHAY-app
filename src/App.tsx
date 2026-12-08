import { useEffect, useState } from 'react';
import { signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, googleAuthProvider } from './lib/firebase';
import {
  fetchCurrentSession,
  loginWithDemoAccount,
  logoutSession,
} from './lib/api';
import { LoginScreen } from './components/LoginScreen';
import { WorkspaceShell } from './components/WorkspaceShell';
import { PublicConsentPage } from './components/PublicConsentPage';
import { PublicRightsPage } from './components/PublicRightsPage';
import type { BusinessProfile, DemoAccountOption, SessionInfo } from './types/workspace';

function parseLocation() {
  const pathname = window.location.pathname;
  const search = new URLSearchParams(window.location.search);

  const consentMatch = /^\/c\/([^/]+)\/?$/.exec(pathname);
  if (consentMatch) {
    return {
      kind: 'public-consent' as const,
      slug: decodeURIComponent(consentMatch[1]),
      mode: search.get('mode') === 'withdraw' ? ('withdraw' as const) : ('give' as const),
    };
  }

  const rightsMatch = /^\/rights\/([^/]+)\/?$/.exec(pathname);
  if (rightsMatch) {
    return {
      kind: 'public-rights' as const,
      slug: decodeURIComponent(rightsMatch[1]),
      tab: search.get('tab') === 'grievance' ? ('grievance' as const) : ('rights' as const),
    };
  }

  return { kind: 'app' as const };
}

export default function App() {
  // Token is held strictly in React memory (never persisted in localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [business, setBusiness] = useState<BusinessProfile | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [route, setRoute] = useState(() => parseLocation());

  useEffect(() => {
    const onPopState = () => setRoute(parseLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(path: string) {
    window.history.pushState({}, '', path);
    setRoute(parseLocation());
    window.scrollTo({ top: 0 });
  }

  async function handleGoogleLogin() {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();
      const me = await fetchCurrentSession(idToken);
      setToken(idToken);
      setSession(me.session);
      setBusiness(me.business);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Google sign-in could not be completed. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDemoLogin(accountKey: DemoAccountOption['key']) {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const loginRes = await loginWithDemoAccount(accountKey);
      const me = await fetchCurrentSession(loginRes.token);
      setToken(loginRes.token);
      setSession(me.session);
      setBusiness(me.business);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to open demo clinic workspace.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignOut() {
    const activeToken = token;
    const wasFirebase = session?.authMethod === 'firebase';
    setToken(null);
    setSession(null);
    setBusiness(null);
    setErrorMessage(null);
    window.scrollTo({ top: 0 });

    if (activeToken) {
      await logoutSession(activeToken).catch(() => {});
    }
    if (wasFirebase) {
      await firebaseSignOut(auth).catch(() => {});
    }
  }

  if (route.kind === 'public-consent') {
    return (
      <PublicConsentPage
        slug={route.slug}
        initialMode={route.mode}
        onNavigate={navigate}
        hasClinicSession={Boolean(token && session)}
      />
    );
  }

  if (route.kind === 'public-rights') {
    return (
      <PublicRightsPage
        slug={route.slug}
        initialTab={route.tab}
        onNavigate={navigate}
        hasClinicSession={Boolean(token && session)}
      />
    );
  }

  if (!token || !session || !business) {
    return (
      <LoginScreen
        onGoogleLogin={handleGoogleLogin}
        onDemoLogin={handleDemoLogin}
        onNavigatePublic={navigate}
        isSubmitting={isSubmitting}
        errorMessage={errorMessage}
      />
    );
  }

  return (
    <WorkspaceShell
      token={token}
      session={session}
      business={business}
      onBusinessUpdated={setBusiness}
      onSignOut={handleSignOut}
      onNavigatePublic={navigate}
    />
  );
}
