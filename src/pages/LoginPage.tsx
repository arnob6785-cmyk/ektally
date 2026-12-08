import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Lock, LogIn, LogOut, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { EKTALLY_LOGO_LIGHT_URL, EKTALLY_LOGO_URL } from '../lib/utils';
import { Button } from '../components/ui';
import { LanguageToggle } from '../components/ui/LanguageToggle';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { PWAInstallButton } from '../components/ui/PWAControls';
import { BotanicalBackdropCanvas } from '../components/auth/BotanicalBackdropCanvas';

const GoogleMark: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const LoginPage: React.FC = () => {
  const {
    user,
    authLoading,
    verifyingTenant,
    isAuthorized,
    authError,
    loginWithGoogle,
    logout,
    clearError,
  } = useAuth();
  const { language, t } = useLanguage();
  const { theme, isDark } = useTheme();

  const [submitting, setSubmitting] = useState(false);
  const [mobileAuthOpen, setMobileAuthOpen] = useState(false);

  const isLockedAuthPanel =
    verifyingTenant || Boolean(user && !isAuthorized && Boolean(authError));
  const showMobilePanel = mobileAuthOpen || isLockedAuthPanel;

  useEffect(() => {
    if (!showMobilePanel) return;
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showMobilePanel]);

  useEffect(() => {
    if (!mobileAuthOpen || isLockedAuthPanel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileAuthOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileAuthOpen, isLockedAuthPanel]);

  if (user && isAuthorized) {
    return <Navigate to="/" replace />;
  }

  const handleGoogleSignIn = async () => {
    clearError();
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch {
      // authError handled by context
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenMobileAuth = () => {
    clearError();
    setMobileAuthOpen(true);
  };

  return (
    <div className="relative min-h-[max(100vh,100dvh)] w-full overflow-x-hidden bg-[#f8fafc] dark:bg-[#050507] text-slate-900 dark:text-zinc-100 flex flex-col justify-between lg:grid lg:grid-cols-2 lg:grid-rows-[1fr_auto]">
      {/* Full-Screen Modern Light/Black & Green Animated Backdrop (Mobile & PC) */}
      <div
        aria-hidden="true"
        className={
          isDark
            ? 'pointer-events-none fixed -inset-2 lg:absolute lg:inset-0 bg-gradient-to-br from-[#050507] via-[#07150d] to-[#050507] overflow-hidden'
            : 'pointer-events-none fixed -inset-2 lg:absolute lg:inset-0 bg-gradient-to-br from-[#ffffff] via-[#ecfdf5] to-[#f8fafc] overflow-hidden'
        }
      >
        <div
          className={
            isDark
              ? 'absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full bg-[#4ade80]/15 blur-[110px]'
              : 'absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full bg-[#22c55e]/20 blur-[110px]'
          }
        />
        <div
          className={
            isDark
              ? 'absolute -bottom-36 -right-20 w-[460px] h-[460px] rounded-full bg-[#22c55e]/15 blur-[120px]'
              : 'absolute -bottom-36 -right-20 w-[460px] h-[460px] rounded-full bg-[#4ade80]/20 blur-[120px]'
          }
        />
        <div
          className={
            isDark
              ? 'absolute inset-0 opacity-60 [background-image:linear-gradient(to_right,rgba(74,222,128,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(74,222,128,0.06)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_80%)]'
              : 'absolute inset-0 opacity-65 [background-image:linear-gradient(to_right,rgba(22,163,74,0.08)_1px,transparent_1px),linear-gradient(to_bottom,rgba(22,163,74,0.08)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_80%)]'
          }
        />
        <BotanicalBackdropCanvas theme={theme} />
      </div>

      {/* 1. Brand Mark & Hero Statement (Mobile: Top-aligned compact hero | Desktop: Left Top/Center) */}
      <div className="relative z-10 lg:col-start-1 lg:row-start-1 flex-1 flex flex-col justify-start lg:justify-between px-4 pt-4 pb-2 sm:p-10 sm:pt-8 sm:pb-6 lg:p-14 lg:pb-8">
        <div className="flex items-center justify-between gap-2">
          <img
            src={isDark ? EKTALLY_LOGO_URL : EKTALLY_LOGO_LIGHT_URL}
            alt="EkTally"
            referrerPolicy="no-referrer"
            className="h-6 sm:h-9 w-auto object-contain shrink-0"
          />
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeToggle compactMobile />
            <LanguageToggle compactMobile />
            <button
              type="button"
              onClick={handleOpenMobileAuth}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-lg bg-[#22c55e] text-zinc-950 hover:bg-[#4ade80] active:scale-[0.97] transition-all duration-200 shadow-[0_0_20px_-4px_rgba(34,197,94,0.4)] cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{language === 'bn' ? 'লগ ইন' : 'Log In'}</span>
            </button>
          </div>
        </div>

        <div className="mt-14 sm:mt-24 lg:my-auto lg:py-8 max-w-xl">
          <p className="hidden lg:block text-xs font-mono text-[#15803d] dark:text-[#4ade80] mb-2 tracking-wide">
            {t.login.kicker}
          </p>
          <p className="lg:hidden text-[11px] sm:text-xs font-mono text-[#15803d] dark:text-[#4ade80] mb-2.5 tracking-wide">
            {language === 'bn'
              ? 'ব্যবসা ও ব্যক্তিগত হিসাবের দ্বৈত প্ল্যাটফর্ম'
              : 'Dual-Mode Business & Personal Ledger'}
          </p>
          <h1 className="text-[30px] sm:text-4xl font-semibold text-slate-900 dark:text-white tracking-tight leading-[1.13] text-balance mb-3">
            {t.login.headlinePrefix}{' '}
            <span className="text-[#16a34a] dark:text-[#4ade80]">{t.login.headlineHighlight}</span>{' '}
            {t.login.headlineSuffix}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300/90 lg:text-slate-600 lg:dark:text-zinc-400 leading-relaxed max-w-md">
            {t.login.subtitle}
          </p>
        </div>
      </div>

      {/* 2. Tenant Auth Panel (Mobile: Animated Overlay Modal | Desktop: Right Column) */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget && !isLockedAuthPanel) {
            setMobileAuthOpen(false);
          }
        }}
        className={`max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:p-4 max-lg:overflow-y-auto max-lg:overflow-x-hidden max-lg:flex max-lg:items-center max-lg:justify-center max-lg:transition-[opacity,visibility,backdrop-filter,background-color] max-lg:duration-300 max-lg:ease-[cubic-bezier(0.22,1,0.36,1)] ${
          showMobilePanel
            ? isDark
              ? 'max-lg:bg-[#030604]/75 max-lg:backdrop-blur-md max-lg:opacity-100 max-lg:visible max-lg:pointer-events-auto'
              : 'max-lg:bg-slate-900/45 max-lg:backdrop-blur-md max-lg:opacity-100 max-lg:visible max-lg:pointer-events-auto'
            : 'max-lg:bg-transparent max-lg:backdrop-blur-none max-lg:opacity-0 max-lg:invisible max-lg:pointer-events-none'
        } lg:relative lg:z-10 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:flex lg:items-center lg:justify-center lg:p-16 lg:overflow-hidden`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[480px] h-[480px] rounded-full bg-[#22c55e]/[0.08] blur-[120px]"
        />
        <div
          className={`relative z-10 w-full max-w-md bg-white/95 dark:bg-[#0e1012]/95 backdrop-blur-md border border-emerald-200 dark:border-[#4ade80]/20 rounded-2xl sm:rounded-xl p-5 sm:p-8 shadow-xl dark:shadow-[0_24px_80px_-16px_rgba(34,197,94,0.22)] max-lg:my-auto max-lg:transition-[transform,opacity,filter] max-lg:duration-[350ms] max-lg:ease-[cubic-bezier(0.22,1,0.36,1)] ${
            showMobilePanel
              ? 'max-lg:translate-y-0 max-lg:scale-100 max-lg:opacity-100 max-lg:blur-0'
              : 'max-lg:translate-y-8 max-lg:scale-[0.92] max-lg:opacity-0 max-lg:blur-[2px]'
          }`}
        >
          {!isLockedAuthPanel && (
            <button
              type="button"
              onClick={() => setMobileAuthOpen(false)}
              aria-label={t.common.close}
              className="lg:hidden absolute top-3 right-3 min-w-[40px] min-h-[40px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#14171a] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:border-[#4ade80]/30 active:scale-95 inline-flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="mb-4 sm:mb-6 pr-9 lg:pr-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-[#16a34a] dark:text-[#4ade80] mb-1.5 sm:mb-2">
              <Lock className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>{t.login.workspaceTag}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-zinc-100 tracking-tight">
              {t.login.signInTitle}
            </h2>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1.5 leading-relaxed">
              {t.login.authSubtitle}
            </p>
          </div>

          {authLoading || verifyingTenant ? (
            <div className="border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#121214] rounded-lg p-5 flex items-center gap-3">
              <div className="w-4 h-4 border-2 border-zinc-300 dark:border-zinc-700 border-t-[#22c55e] rounded-full animate-spin shrink-0" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  {verifyingTenant ? t.login.preparingWorkspace : t.login.checkingSession}
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-500">
                  {language === 'bn' ? 'অনুগ্রহ করে একটু অপেক্ষা করুন...' : 'Please wait a moment...'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {authError && (
                <div className="border border-red-500/30 bg-red-500/10 rounded-lg p-3 text-xs text-red-700 dark:text-red-300 leading-relaxed space-y-2">
                  <p>{authError}</p>
                  {user && !isAuthorized && (
                    <button
                      type="button"
                      onClick={logout}
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-700 dark:text-red-200 underline hover:opacity-80 cursor-pointer"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>{t.login.signOutSwitch}</span>
                    </button>
                  )}
                </div>
              )}

              <Button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={submitting}
                className="w-full min-h-[44px] py-2.5 flex items-center justify-center gap-2.5"
              >
                <GoogleMark />
                <span>
                  {submitting
                    ? t.login.signingIn
                    : language === 'bn'
                    ? 'Google দিয়ে সাইন ইন করুন'
                    : 'Continue with Google'}
                </span>
              </Button>

              <div className="rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50/70 dark:bg-[#121214] px-3.5 py-3 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#16a34a] dark:text-[#4ade80] shrink-0 mt-0.5" />
                <p className="text-[11px] sm:text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                  {language === 'bn'
                    ? 'আপনার Google অ্যাকাউন্ট দিয়ে নিরাপদভাবে সাইন ইন করুন। প্রথমবার লগইনেই আপনার জন্য আলাদা ওয়ার্কস্পেস তৈরি হয়ে যাবে।'
                    : 'Sign in securely with your Google account. Your private business and personal workspace is set up automatically on first sign-in.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. Architectural Highlights & Footer (Mobile: Compact bottom | Desktop: Left Bottom) */}
      <div className="relative z-10 lg:col-start-1 lg:row-start-2 px-4 pt-2 pb-4 sm:px-10 sm:pb-8 lg:px-14 lg:pt-0 lg:pb-10">
        <div className="lg:border-t lg:border-[#22c55e]/15 pt-2 lg:pt-5 grid grid-cols-2 gap-3 sm:gap-5 max-w-xl">
          <div>
            <p className="text-xs font-medium text-[#15803d] dark:text-[#86efac]">{t.login.highlight1Title}</p>
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-zinc-400 mt-0.5 sm:mt-1 leading-snug sm:leading-relaxed">
              {t.login.highlight1Desc}
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#15803d] dark:text-[#86efac]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#4ade80] shrink-0" />
              <span>{t.login.highlight3Title}</span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-zinc-400 mt-0.5 sm:mt-1 leading-snug sm:leading-relaxed">
              {t.login.highlight3Desc}
            </p>
          </div>
        </div>
        <div className="mt-3 sm:mt-4 w-full max-w-[280px]">
          <PWAInstallButton />
        </div>
        <footer className="mt-3 sm:mt-5 max-w-xl">
          <p className="text-[10px] font-mono text-zinc-500 tracking-wide">
            Developed by Shihab
          </p>
        </footer>
      </div>
    </div>
  );
};
