import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle, CheckCircle2, RefreshCw, KeyRound } from 'lucide-react';
import Button from '../components/Button';
import BrandLockup from '../components/BrandLockup';
import ThemeToggle from '../components/ThemeToggle';
import { Input } from '../components/FormInputs';
import { apiForgotPassword } from '../services/api';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    const value = email.trim();
    if (!value) {
      setError('Please enter your email address.');
      return;
    }
    if (!EMAIL_PATTERN.test(value)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      const data = await apiForgotPassword(value);
      // Backend returns the same generic message whether or not the account
      // exists; show it as-is and do not claim an email was definitely sent.
      setConfirmation(
        data?.message || 'If an account exists for that email, a password-reset link will be sent.'
      );
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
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

        <div className="glass rounded-2xl border border-border p-6 sm:p-8 shadow-xl">
          {confirmation ? (
            <div className="text-center space-y-4" role="status">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 size={24} />
              </div>
              <div>
                <h1 className="text-xl font-bold text-text-primary tracking-tight">Check your email</h1>
                <p className="text-xs text-text-secondary mt-2 leading-relaxed">{confirmation}</p>
                <p className="text-xs text-text-muted mt-2 leading-relaxed">
                  The link can only be used once and expires shortly, so use it soon. Check your spam folder if it doesn't arrive.
                </p>
              </div>
              <Button
                className="w-full rounded-xl py-2.5 font-semibold text-xs shadow-xs"
                onClick={() => navigate('/login')}
              >
                Back to Sign In
              </Button>
            </div>
          ) : (
            <>
              <div className="text-center mb-6">
                <div className="w-12 h-12 rounded-xl bg-primary-light border border-primary/20 text-primary flex items-center justify-center mx-auto mb-3">
                  <KeyRound size={22} />
                </div>
                <h1 className="text-xl font-bold text-text-primary tracking-tight">Forgot your password?</h1>
                <p className="text-xs text-text-secondary mt-1.5 leading-relaxed">
                  Enter your account email and we'll send you a link to choose a new password.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <Input
                  label="Work Email"
                  id="email"
                  type="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="email"
                  autoFocus
                  aria-invalid={Boolean(error)}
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
                  <span>{loading ? 'Sending...' : 'Send Reset Link'}</span>
                </Button>
              </form>

              <p className="mt-6 text-center text-xs text-text-muted">
                Remembered it?{' '}
                <Link to="/login" className="font-semibold text-primary hover:text-primary-hover transition-colors">
                  Sign in
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
