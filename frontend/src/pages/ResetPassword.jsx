import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, AlertCircle, CheckCircle2, RefreshCw, Lock } from 'lucide-react';
import Button from '../components/Button';
import BrandLockup from '../components/BrandLockup';
import ThemeToggle from '../components/ThemeToggle';
import { Input } from '../components/FormInputs';
import { apiResetPassword } from '../services/api';

// Mirrors backend ResetPasswordRequest.new_password (min 8, max 72).
const MIN_LEN = 8;
const MAX_LEN = 72;

export default function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Backend emails `${FRONTEND_RESET_URL}?token=<token>`. Kept in memory only.
  const token = (searchParams.get('token') || '').trim();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [linkRejected, setLinkRejected] = useState(false);
  const [done, setDone] = useState(false);

  const shell = (children) => (
    <div className="min-h-screen aurora flex items-center justify-center p-4 sm:p-6">
      <ThemeToggle className="!absolute top-5 right-5 sm:top-8 sm:right-8 z-10" />
      <div className="absolute top-5 left-5 sm:top-8 sm:left-8 z-10">
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="inline-flex items-center gap-2 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors cursor-pointer px-3 py-1.5 rounded-lg hover:bg-surface border border-transparent hover:border-border shadow-none hover:shadow-xs"
          aria-label="Back to sign in"
        >
          <ArrowLeft size={14} />
          <span>Back</span>
        </button>
      </div>
      <div className="w-full max-w-[420px] animate-in fade-in duration-300">
        <div className="flex items-center justify-center mb-6">
          <BrandLockup to="/" size="lg" />
        </div>
        <div className="glass rounded-2xl border border-border p-6 sm:p-8 shadow-xl">{children}</div>
      </div>
    </div>
  );

  const statusPanel = ({ tone, icon, title, body, actions }) => {
    const toneClass =
      tone === 'success'
        ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
        : 'bg-amber-50 border-amber-200 text-amber-600';
    return (
      <div className="text-center space-y-4" role={tone === 'success' ? 'status' : 'alert'}>
        <div className={`w-12 h-12 rounded-xl border flex items-center justify-center mx-auto ${toneClass}`}>{icon}</div>
        <div>
          <h1 className="text-xl font-bold text-text-primary tracking-tight">{title}</h1>
          <p className="text-xs text-text-secondary mt-2 leading-relaxed">{body}</p>
        </div>
        <div className="space-y-2">{actions}</div>
      </div>
    );
  };

  if (done) {
    return shell(
      statusPanel({
        tone: 'success',
        icon: <CheckCircle2 size={24} />,
        title: 'Password updated',
        body: 'Your password has been reset. Sign in with your new password.',
        actions: (
          <Button className="w-full rounded-xl py-2.5 font-semibold text-xs shadow-xs" onClick={() => navigate('/login')}>
            Go to Sign In
          </Button>
        ),
      })
    );
  }

  if (!token || linkRejected) {
    return shell(
      statusPanel({
        tone: 'warning',
        icon: <AlertCircle size={24} />,
        title: 'Reset link unavailable',
        body: !token
          ? 'This page needs the reset link from your email. Request a new one to continue.'
          : 'This reset link is invalid, has expired, or was already used. Request a new one to continue.',
        actions: (
          <>
            <Button className="w-full rounded-xl py-2.5 font-semibold text-xs shadow-xs" onClick={() => navigate('/forgot-password')}>
              Request a New Link
            </Button>
            <Button variant="secondary" className="w-full rounded-xl py-2.5 font-medium text-xs" onClick={() => navigate('/login')}>
              Back to Sign In
            </Button>
          </>
        ),
      })
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (password.length < MIN_LEN) {
      setError(`Password must be at least ${MIN_LEN} characters.`);
      return;
    }
    if (password.length > MAX_LEN) {
      setError(`Password must be at most ${MAX_LEN} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await apiResetPassword(token, password);
      setPassword('');
      setConfirm('');
      setDone(true);
    } catch (err) {
      if (err.status === 400) {
        // Backend: "The reset link is invalid or has expired." (also used tokens)
        setLinkRejected(true);
      } else {
        setError(err.message || 'Something went wrong. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return shell(
    <>
      <div className="text-center mb-6">
        <div className="w-12 h-12 rounded-xl bg-primary-light border border-primary/20 text-primary flex items-center justify-center mx-auto mb-3">
          <Lock size={22} />
        </div>
        <h1 className="text-xl font-bold text-text-primary tracking-tight">Choose a new password</h1>
        <p className="text-xs text-text-secondary mt-1.5 leading-relaxed">
          Use {MIN_LEN}–{MAX_LEN} characters.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input
          label="New Password"
          id="new-password"
          type="password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (error) setError('');
          }}
          autoComplete="new-password"
          autoFocus
          maxLength={MAX_LEN}
        />
        <Input
          label="Confirm New Password"
          id="confirm-password"
          type="password"
          placeholder="••••••••"
          value={confirm}
          onChange={(e) => {
            setConfirm(e.target.value);
            if (error) setError('');
          }}
          autoComplete="new-password"
          maxLength={MAX_LEN}
        />

        {error && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
            <AlertCircle size={15} className="shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <Button
          type="submit"
          className="w-full rounded-xl py-2.5 font-semibold text-xs shadow-xs flex items-center justify-center gap-2"
          disabled={loading}
        >
          {loading && <RefreshCw size={13} className="animate-spin" />}
          <span>{loading ? 'Updating...' : 'Reset Password'}</span>
        </Button>
      </form>

      <p className="mt-6 text-center text-xs text-text-muted">
        <Link to="/login" className="font-semibold text-primary hover:text-primary-hover transition-colors">
          Back to Sign In
        </Link>
      </p>
    </>
  );
}
