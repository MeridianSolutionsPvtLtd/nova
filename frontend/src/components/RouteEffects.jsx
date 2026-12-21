import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const TITLES = {
  '/dashboard': 'Overview',
  '/catalog': 'My Agents',
  '/builder': 'Agent Builder',
  '/integrations': 'Integrations',
  '/chats': 'Chats',
  '/chat': 'Agent Chat',
  '/settings': 'Settings',
  '/documentation': 'Documentation',
  '/login': 'Sign In',
  '/signup': 'Create Account',
  '/forgot-password': 'Forgot Password',
  '/reset-password': 'Reset Password',
};

/** Per-route tab title, and start each new page at the top. */
export default function RouteEffects() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    // The embedded widget keeps its host-provided title
    if (pathname.startsWith('/embed')) return;
    const section = TITLES[`/${pathname.split('/')[1]}`];
    document.title = section ? `${section} · Meridian – Nova` : 'Meridian – Nova';
    if (!hash) window.scrollTo(0, 0);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
