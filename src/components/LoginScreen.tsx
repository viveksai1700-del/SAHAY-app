import { useEffect, useState } from 'react';
import { ArrowRight, ExternalLink, Lock, ShieldCheck, Users } from 'lucide-react';
import { fetchDemoAccounts } from '../lib/api';
import type { DemoAccountOption } from '../types/workspace';
import { BrandMark } from './BrandMark';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<void>;
  onDemoLogin: (accountKey: DemoAccountOption['key']) => Promise<void>;
  onNavigatePublic: (path: string) => void;
  isSubmitting: boolean;
  errorMessage: string | null;
}

const HERO_IMAGE_PATH = '/src/assets/images/clinic_reception_hero_1796763732612.jpg';

export function LoginScreen({
  onGoogleLogin,
  onDemoLogin,
  onNavigatePublic,
  isSubmitting,
  errorMessage,
}: LoginScreenProps) {
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountOption[]>([]);
  const [loadingDemos, setLoadingDemos] = useState(true);
  const [demoLoadError, setDemoLoadError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchDemoAccounts()
      .then((res) => {
        if (active) {
          setDemoAccounts(res.accounts);
          setLoadingDemos(false);
        }
      })
      .catch((err) => {
        if (active) {
          setDemoLoadError(err instanceof Error ? err.message : 'Unable to load demo clinics');
          setLoadingDemos(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const arogyaAccounts = demoAccounts.filter((a) => a.businessSlug === 'arogya-family-clinic');
  const narmadaAccounts = demoAccounts.filter((a) => a.businessSlug === 'narmada-dental-care');

  return (
    <div className="min-h-screen bg-[#F4F7F6] text-[#0F172A] flex flex-col">
      {/* Clean single-row Top Bar Contract */}
      <header className="w-full border-b border-slate-200/80 bg-white/95 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <BrandMark className="w-7 h-7 shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Sahay DPDP
            </span>
          </div>

          <button
            type="button"
            onClick={() => onNavigatePublic('/c/arogya-family-clinic')}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 hover:border-teal-600 hover:text-teal-800 bg-white text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Preview Patient Consent</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          {/* Left column: Visual identity + plain-language purpose */}
          <section className="lg:col-span-6 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-teal-800">
                  DPDP workflow kit for small Indian clinics · Fake demo data
                </p>
                <h1 className="text-3xl sm:text-[2.35rem] font-bold tracking-tight text-slate-900 leading-[1.14]">
                  Simple patient privacy workflows for busy Indian clinics.
                </h1>
                <p className="text-[15px] text-slate-600 leading-relaxed max-w-xl">
                  Map what patient data you collect, publish plain-language notices, capture
                  versioned consent with 1-tap withdrawal, protect under-18 records, and track
                  grievance and breach timelines in one calm workspace.
                </p>
              </div>

              {/* Editorial Clinic Hero Visual with Zero-Broken-Image fallback */}
              <div className="rounded-2xl overflow-hidden border border-slate-200/90 bg-slate-100 aspect-video relative">
                {imageFailed ? (
                  <div className="w-full h-full bg-gradient-to-br from-teal-900 via-teal-800 to-slate-900 p-6 flex flex-col justify-end text-white">
                    <ShieldCheck className="w-8 h-8 text-teal-200 mb-3" aria-hidden="true" />
                    <p className="font-display text-lg font-semibold">
                      Reception-ready privacy &amp; consent desk
                    </p>
                    <p className="text-xs text-teal-100/90 mt-1">
                      Isolated workspaces for Indian clinics and healthcare practices.
                    </p>
                  </div>
                ) : (
                  <>
                    <img
                      src={HERO_IMAGE_PATH}
                      alt="Modern small Indian family clinic reception desk with tablet stand in soft daylight"
                      referrerPolicy="no-referrer"
                      onError={() => setImageFailed(true)}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/30 to-transparent p-4 sm:p-5">
                      <p className="text-xs sm:text-sm font-medium text-white">
                        Designed for clinic owners, front-desk staff, and walk-in patients on mobile.
                      </p>
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-slate-900">
                    <Lock className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                    <h2 className="text-xs font-semibold">Strict Clinic Isolation</h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Each business is isolated server-side; cross-clinic access is blocked and logged.
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-slate-900">
                    <Users className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                    <h2 className="text-xs font-semibold">Owner &amp; Staff Roles</h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Owners control notices and audit logs; staff handle daily desk workflows.
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-slate-900">
                    <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                    <h2 className="text-xs font-semibold">Encrypted &amp; Audited</h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Patient contacts encrypted at rest; audit trail kept ≥1 year with zero-PII logs.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-amber-50/80 border border-amber-200/90 px-4 py-3.5 text-xs text-amber-950 leading-relaxed">
              <strong>Legal Review Notice:</strong> Sahay DPDP is a workflow and record-keeping
              tool. It is not legal advice and does not make a business compliant with the DPDP
              Act, 2023. Uncertain requirements are marked <strong>LEGAL REVIEW</strong>.
            </div>
          </section>

          {/* Right column: Sign-in & Instant Demo Clinics */}
          <section className="lg:col-span-6 bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Open your clinic workspace</h2>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Try a pre-loaded demo clinic right away in one click, or sign in with Google to
                  create your own private workspace.
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
                >
                  {errorMessage}
                </div>
              )}

              {/* Instant Demo Clinics First for Effortless Exploration */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Instant Demo Workspaces (Fake Clinic Data)
                  </p>
                  <span className="text-xs text-slate-500">1-click sign-in</span>
                </div>

                {loadingDemos ? (
                  <div className="space-y-3" aria-busy="true">
                    <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
                    <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
                  </div>
                ) : demoLoadError ? (
                  <p className="text-sm text-red-700">{demoLoadError}</p>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Arogya Family Clinic (Demo)
                        </h3>
                        <span className="text-xs text-slate-500">Bengaluru · Primary clinic</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {arogyaAccounts.map((acct) => (
                          <button
                            key={acct.key}
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => onDemoLogin(acct.key)}
                            className="group min-h-[60px] text-left px-4 py-3 rounded-xl border border-slate-200 hover:border-teal-600 hover:bg-teal-50/50 transition-colors duration-150 cursor-pointer disabled:opacity-60 flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                {acct.displayName}
                              </div>
                              <div className="text-xs text-slate-600 mt-0.5">
                                {acct.role === 'OWNER' ? 'Clinic Owner · Full access' : 'Front-Desk Staff'}
                              </div>
                            </div>
                            <ArrowRight
                              className="w-4 h-4 text-slate-400 group-hover:text-teal-700 group-hover:translate-x-0.5 transition-all shrink-0"
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 pt-3 border-t border-slate-100">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Narmada Dental Care (Demo)
                        </h3>
                        <span className="text-xs text-slate-500">Pune · Isolated second clinic</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {narmadaAccounts.map((acct) => (
                          <button
                            key={acct.key}
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => onDemoLogin(acct.key)}
                            className="group min-h-[60px] text-left px-4 py-3 rounded-xl border border-slate-200 hover:border-teal-600 hover:bg-teal-50/50 transition-colors duration-150 cursor-pointer disabled:opacity-60 flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                {acct.displayName}
                              </div>
                              <div className="text-xs text-slate-600 mt-0.5">
                                {acct.role === 'OWNER' ? 'Clinic Owner · Full access' : 'Front-Desk Staff'}
                              </div>
                            </div>
                            <ArrowRight
                              className="w-4 h-4 text-slate-400 group-hover:text-teal-700 group-hover:translate-x-0.5 transition-all shrink-0"
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink-0 px-3 text-xs text-slate-500">
                  Or sign in with your Google account
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                onClick={onGoogleLogin}
                disabled={isSubmitting}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold text-sm transition-colors duration-150 flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              >
                <span>{isSubmitting ? 'Signing in...' : 'Continue with Google'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
              <span>Want to preview the patient reception flow?</span>
              <button
                type="button"
                onClick={() => onNavigatePublic('/c/arogya-family-clinic')}
                className="font-semibold text-teal-800 hover:underline inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
              >
                <span>Try patient consent page</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>
            Sahay DPDP · Workflow organizer only (not legal advice or compliance certification)
          </span>
          <span>All pre-loaded clinic names and contacts are fake demo data</span>
        </div>
      </footer>
    </div>
  );
}
