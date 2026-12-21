// Light / dark theme store. The initial value is applied by the inline script in
// index.html before first paint; this module keeps React and storage in sync.
import { useSyncExternalStore } from 'react';

const KEY = 'nova_theme';
const CHROME_COLOR = { dark: '#06070c', light: '#f6f7fb' };
const listeners = new Set();

const read = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

function apply(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CHROME_COLOR[theme]);
  listeners.forEach((notify) => notify());
}

export function setTheme(theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the theme still applies for this visit
  }
  apply(theme);
}

function subscribe(notify) {
  listeners.add(notify);
  // Follow changes made in other tabs
  const onStorage = (e) => {
    if (e.key === KEY && e.newValue) apply(e.newValue);
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener('storage', onStorage);
  };
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => 'dark');
  return { theme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
