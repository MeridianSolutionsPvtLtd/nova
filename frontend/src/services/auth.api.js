// ─── Auth API ──────────────────────────────────────────
// Canonical auth against the common Agent-Integration backend.
// Contract VERIFIED against Agent-Integration/routers/auth.py + models/user.py:
//   POST /api/auth/login     JSON {email, password}        -> {access_token, refresh_token, token_type}
//   POST /api/auth/register  JSON {name, email, password}  -> {message}  (NO tokens — log in afterwards)
//   POST /api/auth/refresh   JSON {refresh_token}          -> new tokens (see http.js)
//   GET  /api/auth/me                                      -> user profile
// NOTE: login is JSON + email (NOT an OAuth2 form with `username`), and
// /api/auth/me DOES exist. Login/signup use raw fetch (no auth header / no
// refresh-retry needed pre-session); apiGetMe goes through apiFetch.
import { API_BASE } from '../config/env.js';
import { apiFetch, setTokens, clearTokens, parseApiErrorDetail } from './http.js';

/** Log in with email + password. Stores the returned token pair. */
export async function apiLogin(email, password) {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Login failed');
  }

  const data = await res.json();
  setTokens(data.access_token, data.refresh_token);
  return data;
}

/**
 * Register a new account. The backend returns a confirmation message, NOT
 * tokens, so callers must log in afterwards to obtain a session (see Login.jsx).
 */
export async function apiSignup(name, email, password) {
  const res = await fetch(`${API_BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Signup failed');
  }

  return res.json();
}

/** PUT the user's avatar choice so it follows them to every browser. */
export async function apiSaveAvatar(avatar) {
  const res = await apiFetch('/api/auth/me/avatar', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatar }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Could not save avatar');
  }
  return res.json();
}

/** GET the authenticated user's profile (id, name, email, usage, …). */
export async function apiGetMe() {
  const res = await apiFetch('/api/auth/me');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Failed to load profile');
  }
  return res.json();
}

/** GET the authenticated user's usage & quota limits (storage, daily_files, …). */
export async function apiGetUsage() {
  const res = await apiFetch('/api/auth/usage');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Failed to load usage');
  }
  return res.json();
}

/**
 * Change the signed-in user's password.
 * POST /api/auth/change-password {current_password, new_password} -> {message}
 * VERIFIED against Agent-Integration/routers/auth.py (AuthChangePasswordRequest).
 * A wrong current password comes back as 400 "Current password is incorrect",
 * which parseApiErrorDetail surfaces verbatim for the form to display.
 */
export async function apiChangePassword(currentPassword, newPassword) {
  const res = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Failed to change password');
  }
  return res.json();
}

export function apiLogout() {
  clearTokens();
}

/**
 * Request a password-reset email.
 * POST /api/auth/forgot-password JSON {email} -> 200 {message}
 * VERIFIED against AI-Arena/routers/auth.py (ForgotPasswordRequest).
 * The backend answers 200 with the same generic message whether or not the
 * account exists (anti-enumeration) — callers must not claim an email was sent.
 * Only a malformed email yields 422.
 */
export async function apiForgotPassword(email) {
  const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email || '').trim() }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(parseApiErrorDetail(err) || 'Could not process the request. Please try again.');
  }

  return res.json();
}

/**
 * Complete a password reset with the emailed single-use token.
 * POST /api/auth/reset-password JSON {token, new_password} -> 200 {message}
 * VERIFIED against AI-Arena/routers/auth.py (ResetPasswordRequest: token 1-500
 * chars, new_password 8-72 chars). Invalid/expired/used token -> 400
 * "The reset link is invalid or has expired." (surfaced verbatim).
 */
export async function apiResetPassword(token, newPassword) {
  const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, new_password: newPassword }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const error = new Error(parseApiErrorDetail(err) || 'Could not reset your password. Please try again.');
    error.status = res.status;
    throw error;
  }

  return res.json();
}
