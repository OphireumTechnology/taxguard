import React, { useRef, useState } from 'react';
import { ArrowDownRight, CalendarCheck, Pause, Play } from 'lucide-react';
import { useInViewMotion } from '../home/useInViewMotion';

interface PricingHeroSectionProps {
  onExplorePlans: () => void;
  onScheduleConsultation: () => void;
  activeAnchor: string;
  onSelectAnchor: (id: string) => void;
}

const SECTION_NAV_LINKS = [
  { id: 'pricing-packages', label: 'Principal Packages' },
  { id: 'pricing-comparison', label: 'Compare Plans' },
  { id: 'pricing-package-details', label: 'Scope & Details' },
  { id: 'pricing-catalog', label: 'Service Catalog' },
  { id: 'pricing-estimator', label: 'Cost Estimator' },
  { id: 'pricing-terms', label: 'Terms & FAQ' },
] as const;

const NETWORK_NODES = [
  { x: 96, y: 120, r: 3.5, delay: '0s' },
  { x: 248, y: 84, r: 4, delay: '0.8s' },
  { x: 412, y: 146, r: 3.5, delay: '1.5s' },
  { x: 584, y: 92, r: 4.5, delay: '0.4s' },
  { x: 760, y: 158, r: 3.5, delay: '1.9s' },
  { x: 938, y: 98, r: 4, delay: '1.1s' },
  { x: 1120, y: 152, r: 3.5, delay: '2.2s' },
  { x: 182, y: 292, r: 3, delay: '1.3s' },
  { x: 358, y: 266, r: 3.5, delay: '0.6s' },
  { x: 540, y: 312, r: 3, delay: '2.1s' },
  { x: 716, y: 268, r: 4, delay: '0.9s' },
  { x: 892, y: 304, r: 3.5, delay: '1.7s' },
  { x: 1068, y: 256, r: 3.5, delay: '0.5s' },
] as const;

const NETWORK_LINKS: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6],
  [7, 8], [8, 9], [9, 10], [10, 11], [11, 12],
  [0, 7], [1, 8], [2, 8], [2, 9], [3, 10], [4, 10], [5, 11], [6, 12],
];

export const PricingHeroSection: React.FC<PricingHeroSectionProps> = ({
  onExplorePlans,
  onScheduleConsultation,
  activeAnchor,
  onSelectAnchor,
}) => {
  const heroRef = useRef<HTMLElement>(null);
  const { shouldAnimate, prefersReducedMotion } = useInViewMotion(heroRef);
  const [userPaused, setUserPaused] = useState(false);

  const motionActive = shouldAnimate && !userPaused;

  return (
    <>
      <section
        ref={heroRef}
        aria-labelledby="pricing-hero-heading"
        className={`relative overflow-hidden border-b border-[rgba(148,163,184,0.16)] bg-[#06182B] ${
          motionActive ? '' : 'destria-motion-paused'
        }`}
      >
        {/* Slow-moving brand gradient illumination */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 68% 54% at 18% 12%, rgba(212, 168, 67, 0.14), transparent 65%), radial-gradient(ellipse 58% 50% at 84% 22%, rgba(59, 130, 246, 0.12), transparent 64%), linear-gradient(180deg, #071A2E 0%, #06182B 68%, #051323 100%)',
          }}
        />

        {/* Subtle drifting digital financial grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-12 destria-tech-grid-bg opacity-65"
        />

        {/* Animated Financial Network, Floating Charts & Geometric FinTech Vector Canvas */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 460"
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-80"
        >
          <defs>
            <linearGradient id="destriaPricingGoldLine" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(212, 168, 67, 0.04)" />
              <stop offset="50%" stopColor="rgba(212, 168, 67, 0.42)" />
              <stop offset="100%" stopColor="rgba(212, 168, 67, 0.06)" />
            </linearGradient>
            <linearGradient id="destriaPricingArea" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(212, 168, 67, 0.16)" />
              <stop offset="100%" stopColor="rgba(212, 168, 67, 0.0)" />
            </linearGradient>
            <linearGradient id="destriaPricingBlueCurve" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(96, 165, 250, 0.05)" />
              <stop offset="55%" stopColor="rgba(96, 165, 250, 0.34)" />
              <stop offset="100%" stopColor="rgba(96, 165, 250, 0.04)" />
            </linearGradient>
          </defs>

          {/* Geometric fintech orbital accent rings on right flank */}
          <g transform="translate(965 215)" opacity="0.45">
            <circle
              r="142"
              fill="none"
              stroke="rgba(212, 168, 67, 0.22)"
              strokeWidth="1"
              strokeDasharray="6 10"
              className="destria-orbit-slow"
            />
            <circle
              r="98"
              fill="none"
              stroke="rgba(96, 165, 250, 0.22)"
              strokeWidth="1"
              strokeDasharray="3 9"
              className="destria-orbit-reverse"
            />
            <polygon
              points="0,-54 47,-27 47,27 0,54 -47,27 -47,-27"
              fill="rgba(13, 39, 69, 0.35)"
              stroke="rgba(212, 168, 67, 0.28)"
              strokeWidth="1"
            />
          </g>

          {/* Abstract floating financial chart trendline & bars */}
          <path
            d="M 40 370 C 175 344, 260 356, 385 304 C 510 252, 620 278, 765 218 C 905 160, 1025 182, 1170 116"
            fill="none"
            stroke="url(#destriaPricingGoldLine)"
            strokeWidth="1.6"
            className="destria-ecosystem-stream"
          />
          <path
            d="M 40 370 C 175 344, 260 356, 385 304 C 510 252, 620 278, 765 218 C 905 160, 1025 182, 1170 116 L 1170 460 L 40 460 Z"
            fill="url(#destriaPricingArea)"
            opacity="0.45"
          />
          <path
            d="M 70 402 C 210 388, 325 322, 468 338 C 612 354, 745 276, 898 258 C 1010 245, 1095 214, 1165 186"
            fill="none"
            stroke="url(#destriaPricingBlueCurve)"
            strokeWidth="1.25"
            className="destria-neural-stream"
          />

          {/* Subtle financial bar cluster */}
          <g opacity="0.24" transform="translate(868 296)">
            <rect x="0" y="54" width="12" height="46" rx="2" fill="#D4A843" />
            <rect x="20" y="38" width="12" height="62" rx="2" fill="#60A5FA" />
            <rect x="40" y="46" width="12" height="54" rx="2" fill="#D4A843" />
            <rect x="60" y="22" width="12" height="78" rx="2" fill="#D4A843" />
            <rect x="80" y="30" width="12" height="70" rx="2" fill="#60A5FA" />
            <rect x="100" y="10" width="12" height="90" rx="2" fill="#E1BB60" />
          </g>

          {/* Animated network connection chords */}
          {NETWORK_LINKS.map(([a, b], idx) => {
            const n1 = NETWORK_NODES[a];
            const n2 = NETWORK_NODES[b];
            return (
              <line
                key={`${a}-${b}`}
                x1={n1.x}
                y1={n1.y}
                x2={n2.x}
                y2={n2.y}
                stroke={idx % 3 === 0 ? 'rgba(212, 168, 67, 0.22)' : 'rgba(96, 165, 250, 0.14)'}
                strokeWidth="1"
                className={idx % 2 === 0 ? 'destria-neural-stream' : undefined}
              />
            );
          })}

          {/* Moving financial data particles */}
          {NETWORK_NODES.map((node, idx) => (
            <g
              key={idx}
              className="destria-particle-float"
              style={{ animationDelay: node.delay }}
            >
              <circle
                cx={node.x}
                cy={node.y}
                r={node.r + 4}
                fill={idx % 2 === 0 ? 'rgba(212, 168, 67, 0.12)' : 'rgba(96, 165, 250, 0.10)'}
              />
              <circle
                cx={node.x}
                cy={node.y}
                r={node.r}
                fill={idx % 2 === 0 ? '#D4A843' : '#60A5FA'}
                opacity="0.72"
              />
            </g>
          ))}
        </svg>

        {/* Bottom contrast vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#06182B] to-transparent"
        />

        {/* Hero Foreground Content */}
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-14 pb-16 sm:pt-20 sm:pb-20 lg:pt-24 lg:pb-24">
          <div className="max-w-3xl space-y-6 destria-hero-enter">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium tracking-wide text-[#D4A843]">
              <span>Destria Tax Services, LLC</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="text-slate-300">Transparent Advisory Fee Architecture</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="text-slate-300">All Fees in USD</span>
            </div>

            <h1
              id="pricing-hero-heading"
              className="font-serif font-bold tracking-tight text-white leading-[1.12] [text-wrap:balance]"
              style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.65rem)' }}
            >
              Expert Financial Solutions.{' '}
              <span className="text-[#E1BB60]">Transparent Pricing.</span>
            </h1>

            <p className="text-lg sm:text-xl font-medium text-slate-100 leading-snug max-w-2xl">
              Tax preparation, strategic business advisory and personalized financial solutions designed around your evolving needs.
            </p>

            <p className="text-sm sm:text-base text-[#A9B7C8] leading-relaxed max-w-2xl">
              From individual tax returns to complex business structures and executive-level advisory, Destria Tax Services delivers professional expertise supported by secure, modern technology.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <button
                type="button"
                onClick={onExplorePlans}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#D4A843] px-6 py-3.5 text-sm font-bold text-[#06182B] shadow-lg shadow-[#D4A843]/15 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 hover:bg-[#E1BB60] whitespace-nowrap shrink-0"
              >
                <span>Explore Our Plans</span>
                <ArrowDownRight aria-hidden="true" className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onScheduleConsultation}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[rgba(212,168,67,0.45)] bg-[#0D2745]/80 px-6 py-3.5 text-sm font-semibold text-white transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 hover:border-[#E1BB60] hover:bg-[#143657] whitespace-nowrap shrink-0"
              >
                <CalendarCheck aria-hidden="true" className="h-4 w-4 text-[#D4A843]" />
                <span>Schedule a Consultation</span>
              </button>

              {!prefersReducedMotion && (
                <button
                  type="button"
                  onClick={() => setUserPaused((p) => !p)}
                  aria-pressed={userPaused}
                  aria-label={userPaused ? 'Resume background animation' : 'Pause background animation'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#071A2E]/75 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-[#D4A843]/50 hover:text-white whitespace-nowrap shrink-0"
                >
                  {userPaused ? (
                    <>
                      <Play aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
                      <span>Resume Motion</span>
                    </>
                  ) : (
                    <>
                      <Pause aria-hidden="true" className="h-3.5 w-3.5 text-[#D4A843]" />
                      <span>Pause Motion</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Quiet unboxed starting-rate orientation strip */}
            <div className="pt-4 border-t border-[rgba(148,163,184,0.16)] grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 max-w-2xl">
              <div>
                <div className="text-xs text-[#A9B7C8]">Individual Essential</div>
                <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                  Starting at <span className="text-[#E1BB60]">$395</span> / return
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A9B7C8]">Business Advisory</div>
                <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                  Starting at <span className="text-[#E1BB60]">$795</span> / month
                </div>
              </div>
              <div>
                <div className="text-xs text-[#A9B7C8]">Premium Family Office</div>
                <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                  Starting at <span className="text-[#E1BB60]">$2,495</span> / month
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Sticky Desktop Pricing Section Navigation (hidden on mobile to honor <=15% sticky viewport budget) */}
      <nav
        aria-label="Pricing page sections"
        className="hidden lg:block sticky top-[72px] z-30 border-b border-[rgba(148,163,184,0.16)] bg-[#071A2E]/95 backdrop-blur-md"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-6 py-3">
            <div className="flex items-center gap-1 overflow-x-auto">
              {SECTION_NAV_LINKS.map((item) => {
                const isActive = activeAnchor === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectAnchor(item.id)}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-[#102D4F] text-[#E1BB60] border border-[rgba(212,168,67,0.35)]'
                        : 'text-slate-300 hover:text-white hover:bg-[#0D2745]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onScheduleConsultation}
              className="rounded-lg bg-[#D4A843] px-4 py-2 text-xs font-bold text-[#06182B] transition-colors hover:bg-[#E1BB60] whitespace-nowrap shrink-0"
            >
              Schedule a Consultation
            </button>
          </div>
        </div>
      </nav>
    </>
  );
};
