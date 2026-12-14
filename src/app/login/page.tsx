'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { CheckCircle, Sparkles, TrendingUp, Zap } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const auth = useAuth();
  const { isAuthenticated, isLoading, hasCompletedOnboarding } = auth;
  const [email, setEmail] = useState('');

  React.useEffect(() => {
    if (!isLoading && isAuthenticated) {
      if (hasCompletedOnboarding) {
        router.push('/dashboard');
      } else {
        router.push('/onboarding');
      }
    }
  }, [isLoading, isAuthenticated, hasCompletedOnboarding, router]);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email || !password) {
      setError('Please fill in all fields');
      return;
    }
    setLoading(true);
    try {
      await auth.login(email, password);
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    try {
      await auth.loginWithGoogle();
    } catch (err: any) {
      setError(err.message || 'Google login failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const features = [
    { icon: <Sparkles className="h-5 w-5" />, text: 'AI-powered lead scoring & follow-ups' },
    { icon: <TrendingUp className="h-5 w-5" />, text: 'Smart revenue analytics & forecasting' },
    { icon: <CheckCircle className="h-5 w-5" />, text: '1-Click appointment reminders' },
    { icon: <Zap className="h-5 w-5" />, text: 'One-click invoice generation' },
  ];

  return (
    <div className="min-h-screen flex">
      {/* Left — Brand panel */}
      <div className="hidden lg:flex lg:w-1/2 xl:w-[55%] gradient-hero relative overflow-hidden">
        {/* Decorative blobs */}
        <div className="absolute top-20 -left-20 w-72 h-72 bg-white/5 rounded-full blur-3xl" />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-indigo-400/10 rounded-full blur-3xl" />

        <div className="relative z-10 flex flex-col justify-center px-12 xl:px-20 py-12 w-full">
          {/* Logo */}
          <div className="flex items-center gap-2 mb-12">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center">
              <span className="text-white font-bold text-lg">B</span>
            </div>
            <span className="text-2xl font-bold text-white">
              BizPilot
            </span>
            <span className="px-2 py-0.5 bg-white/20 text-white text-xs font-bold rounded-md">
              AI 2.0
            </span>
          </div>

          {/* Tagline */}
          <h1 className="text-4xl xl:text-5xl font-extrabold text-white leading-tight mb-4">
            Your AI Employee for
            <br />
            <span className="text-indigo-200">Sales & Operations</span>
          </h1>
          <p className="text-lg text-indigo-200 mb-10 max-w-md">
            Never lose a customer again. Automate follow-ups, bookings, invoices, and get AI-powered insights.
          </p>

          {/* Feature list */}
          <ul className="space-y-4">
            {features.map((f, i) => (
              <li
                key={i}
                className="flex items-center gap-3 text-white/90"
              >
                <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center flex-shrink-0">
                  {f.icon}
                </div>
                <span className="text-sm font-medium">{f.text}</span>
              </li>
            ))}
          </ul>

          {/* Social proof */}
          <div className="mt-14 flex items-center gap-4">
            <div className="flex -space-x-2">
              {['RS', 'PM', 'AK', 'SG'].map((initials, i) => (
                <div
                  key={i}
                  className="w-8 h-8 rounded-full bg-white/20 backdrop-blur border-2 border-indigo-600 flex items-center justify-center text-xs font-medium text-white"
                >
                  {initials}
                </div>
              ))}
            </div>
            <p className="text-sm text-indigo-200">
              <span className="font-semibold text-white">2,500+</span> businesses trust BizPilot AI
            </p>
          </div>
        </div>
      </div>

      {/* Right — Login form */}
      <div className="flex-1 flex items-center justify-center px-6 py-12 bg-white">
        <div className="w-full max-w-sm">
          {/* Mobile logo */}
          <div className="lg:hidden flex items-center gap-2 mb-8 justify-center">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center">
              <span className="text-white font-bold text-lg">B</span>
            </div>
            <span className="text-2xl font-bold">
              <span className="text-indigo-600">Biz</span>
              <span className="text-slate-800">Pilot</span>
            </span>
            <span className="px-1.5 py-0.5 bg-indigo-100 text-indigo-700 text-[10px] font-bold rounded-md">
              AI
            </span>
          </div>

          <h2 className="text-2xl font-bold text-slate-900 mb-1">
            Welcome back
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            Sign in to your BizPilot AI account
          </p>

          {/* Sandbox Info Card */}
          <div className="mb-6 p-4 bg-indigo-50/70 border border-indigo-100 rounded-xl text-indigo-950 text-xs leading-relaxed space-y-1">
            <span className="font-bold flex items-center gap-1.5 text-indigo-700 text-sm mb-1">
              <Sparkles className="h-3.5 w-3.5" />
              Sandbox Test Mode Active
            </span>
            <p>
              BizPilot AI is running in a secure sandbox. You can sign up with any email to instantly explore lead tracking, score leads, schedule calendar bookings, and test invoice upgrades.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-rose-50 text-rose-700 text-sm rounded-lg border border-rose-200">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <Input
              label="Email"
              id="email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
            <Input
              label="Password"
              id="password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Remember me
              </label>
              <button
                type="button"
                className="text-sm text-indigo-600 hover:text-indigo-700 font-medium"
              >
                Forgot password?
              </button>
            </div>

            <Button
              type="submit"
              isLoading={loading}
              className="w-full"
              size="lg"
            >
              Log in
            </Button>
          </form>

          {/* Divider */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-400 uppercase">or</span>
            </div>
          </div>

          {/* Google Login */}
          <Button
            type="button"
            variant="outline"
            className="w-full"
            size="lg"
            isLoading={googleLoading}
            onClick={handleGoogleLogin}
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24">
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            Continue with Google
          </Button>

          {/* Sign up link */}
          <p className="text-center text-sm text-slate-500 mt-8">
            Don&apos;t have an account?{' '}
            <Link
              href="/signup"
              className="font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Sign up for free
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
