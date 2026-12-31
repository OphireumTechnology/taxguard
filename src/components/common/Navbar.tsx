import React, { useState, useEffect, useRef } from 'react';
import { useApp, PageRoute } from '../../context/AppContext';
import { BrandLogo } from './BrandLogo';
import { COMPANY_CONTACT } from '../../config/companyBranding';
import {
  Phone,
  Calendar,
  Menu,
  X,
  ChevronDown,
  Lock,
  LayoutDashboard,
  Briefcase,
  ShieldAlert,
  User as UserIcon,
  HelpCircle,
  Sparkles,
  FileSpreadsheet,
  Building2,
  Scale,
  CreditCard,
  Layers,
  ArrowRight,
  HardHat,
  Stethoscope,
  Truck,
  Laptop,
  Utensils,
  HeartHandshake,
  DollarSign,
  FileCheck
} from 'lucide-react';

export const Navbar: React.FC = () => {
  const { currentPage, setCurrentPage, currentRole, currentUser } = useApp();

  // Desktop dropdown states
  const [servicesOpen, setServicesOpen] = useState(false);
  const [industriesOpen, setIndustriesOpen] = useState(false);
  const [taxStrategiesOpen, setTaxStrategiesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Mobile drawer states
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileServicesOpen, setMobileServicesOpen] = useState(false);
  const [mobileIndustriesOpen, setMobileIndustriesOpen] = useState(false);
  const [mobileStrategiesOpen, setMobileStrategiesOpen] = useState(false);

  // Refs for click-outside and focus management
  const servicesRef = useRef<HTMLDivElement>(null);
  const industriesRef = useRef<HTMLDivElement>(null);
  const taxStrategiesRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);

  const servicesBtnRef = useRef<HTMLButtonElement>(null);
  const industriesBtnRef = useRef<HTMLButtonElement>(null);
  const taxStrategiesBtnRef = useRef<HTMLButtonElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const hamburgerBtnRef = useRef<HTMLButtonElement>(null);

  const closeAllDropdowns = () => {
    setServicesOpen(false);
    setIndustriesOpen(false);
    setTaxStrategiesOpen(false);
    setMoreOpen(false);
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        servicesRef.current && !servicesRef.current.contains(target) &&
        industriesRef.current && !industriesRef.current.contains(target) &&
        taxStrategiesRef.current && !taxStrategiesRef.current.contains(target) &&
        moreRef.current && !moreRef.current.contains(target)
      ) {
        closeAllDropdowns();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close dropdowns and drawer on Escape key with focus restoration
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (servicesOpen) {
          setServicesOpen(false);
          servicesBtnRef.current?.focus();
        } else if (industriesOpen) {
          setIndustriesOpen(false);
          industriesBtnRef.current?.focus();
        } else if (taxStrategiesOpen) {
          setTaxStrategiesOpen(false);
          taxStrategiesBtnRef.current?.focus();
        } else if (moreOpen) {
          setMoreOpen(false);
          moreBtnRef.current?.focus();
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
          hamburgerBtnRef.current?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [servicesOpen, industriesOpen, taxStrategiesOpen, moreOpen, mobileMenuOpen]);

  // Lock background scroll when mobile menu is open
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const handleNavClick = (page: PageRoute) => {
    setCurrentPage(page);
    closeAllDropdowns();
    setMobileMenuOpen(false);
  };

  const handlePortalAction = () => {
    setCurrentPage('portal');
    setMobileMenuOpen(false);
  };

  const handleStaffAction = () => {
    setCurrentPage('staff');
    setMobileMenuOpen(false);
  };

  const getPortalButtonLabel = () => {
    if (currentUser && currentRole === 'client') {
      return 'Client Tax Center';
    }
    return 'Client Portal';
  };

  const isMoreActive = ['pricing', 'resources', 'careers', 'contact', 'founder', 'industries'].includes(currentPage);

  const isStaffRouteActive = currentPage === 'staff_login' || currentPage === 'staff';
  const isClientRouteActive = currentPage === 'client_login' || currentPage === 'login' || currentPage === 'portal';

  return (
    <div className="w-full bg-[#06182B]/95 backdrop-blur-md border-b border-[#132F52]/90 relative z-40">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-6">
        <div className="flex items-center justify-between min-h-[68px] sm:min-h-[76px] lg:min-h-[84px] py-2 gap-2 xl:gap-3 min-w-0">

          {/* BRAND LOGO AREA */}
          <div className="flex-shrink-0 py-0.5">
            <BrandLogo
              size="md"
              className="[&>img]:rounded-full [&>img]:overflow-hidden"
              hideTaglineOnCompact={true}
              onClick={() => handleNavClick('home')}
            />
          </div>

          {/* DESKTOP PRIMARY NAVIGATION (1280px+ where full nav + 64px emblem + Book Consultation fit cleanly) */}
          <nav
            className="hidden xl:flex items-center gap-0.5 2xl:gap-1.5 flex-shrink-0"
            aria-label="Primary Site Navigation"
          >
            {/* 1. Home */}
            <button
              type="button"
              onClick={() => handleNavClick('home')}
              className={`text-xs font-medium tracking-wider uppercase transition-colors whitespace-nowrap px-2 xl:px-2.5 py-2 rounded-md hover:bg-[#0B2748]/70 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843] ${
                currentPage === 'home'
                  ? 'text-[#E2BD67] font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Home
            </button>

            {/* 2. About */}
            <button
              type="button"
              onClick={() => handleNavClick('about')}
              className={`text-xs font-medium tracking-wider uppercase transition-colors whitespace-nowrap px-2 xl:px-2.5 py-2 rounded-md hover:bg-[#0B2748]/70 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843] ${
                currentPage === 'about'
                  ? 'text-[#E2BD67] font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              About
            </button>

            {/* 3. Services ▼ */}
            <div className="relative" ref={servicesRef}>
              <button
                ref={servicesBtnRef}
                type="button"
                onClick={() => {
                  setServicesOpen(!servicesOpen);
                  setIndustriesOpen(false);
                  setTaxStrategiesOpen(false);
                  setMoreOpen(false);
                }}
                aria-expanded={servicesOpen}
                aria-haspopup="true"
                className={`text-xs font-medium tracking-wider uppercase flex items-center gap-1 transition-colors whitespace-nowrap px-2 xl:px-2.5 py-2 rounded-md hover:bg-[#0B2748]/70 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843] ${
                  currentPage === 'services'
                    ? 'text-[#E2BD67] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span>Services</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${servicesOpen ? 'rotate-180 text-[#E2BD67]' : 'text-slate-400'}`} />
              </button>

              {servicesOpen && (
                <div
                  role="menu"
                  className="absolute left-0 mt-2 w-80 rounded-xl bg-[#0B2748] border border-[#1E3A5F] shadow-2xl p-2 z-50 animate-in fade-in slide-in-from-top-2 text-slate-100"
                >
                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('services')}
                    className="w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors group flex items-start gap-3"
                  >
                    <div className="p-1.5 rounded-md bg-[#06182B] text-[#D4A843] border border-[#0B2748] group-hover:border-[#D4A843]/50 transition-colors mt-0.5">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-100 group-hover:text-[#E2BD67] transition-colors">
                        All Comprehensive Services
                      </div>
                      <div className="text-[11px] text-slate-400">Complete overview of personal &amp; business advisory</div>
                    </div>
                  </button>

                  <div className="h-px bg-[#1E3A5F]/70 my-1" />

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('services')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200 hover:text-white">Individual Tax Filings</div>
                      <div className="text-[10px] text-slate-400">Form 1040, W-2, 1099 &amp; Itemized Deductions</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('services')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <Building2 className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200 hover:text-white">Business Tax &amp; Bookkeeping</div>
                      <div className="text-[10px] text-slate-400">LLC, S-Corp, Form 1120-S &amp; QBO Reconciliations</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('services')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <Scale className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200 hover:text-white">Financial Protection &amp; Estates</div>
                      <div className="text-[10px] text-slate-400">Living Wills, Trusts &amp; Legal Coordination</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('services')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <CreditCard className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200 hover:text-white">Credit &amp; Financial Solutions</div>
                      <div className="text-[10px] text-slate-400">Restoration, Identity Shield &amp; Consulting</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* 4. Industries ▼ */}
            <div className="relative" ref={industriesRef}>
              <button
                ref={industriesBtnRef}
                type="button"
                onClick={() => {
                  setIndustriesOpen(!industriesOpen);
                  setServicesOpen(false);
                  setTaxStrategiesOpen(false);
                  setMoreOpen(false);
                }}
                aria-expanded={industriesOpen}
                aria-haspopup="true"
                className={`text-xs font-medium tracking-wider uppercase flex items-center gap-1 transition-colors whitespace-nowrap px-2 2xl:px-2.5 py-2 rounded-md hover:bg-[#0B2748]/70 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843] ${
                  currentPage === 'industries'
                    ? 'text-[#E2BD67] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span>Industries</span>
                <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${industriesOpen ? 'rotate-180 text-[#E2BD67]' : 'text-slate-400'}`} />
              </button>

              {industriesOpen && (
                <div
                  role="menu"
                  className="absolute left-0 mt-2 w-80 rounded-xl bg-[#0B2748] border border-[#1E3A5F] shadow-2xl p-2 z-50 animate-in fade-in slide-in-from-top-2 text-slate-100"
                >
                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('industries')}
                    className="w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors group flex items-start gap-3"
                  >
                    <div className="p-1.5 rounded-md bg-[#06182B] text-[#D4A843] border border-[#0B2748] group-hover:border-[#D4A843]/50 transition-colors mt-0.5">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-100 group-hover:text-[#E2BD67] transition-colors">
                        Specialized Practice Sectors
                      </div>
                      <div className="text-[11px] text-slate-400">8 tailored commercial frameworks</div>
                    </div>
                  </button>

                  <div className="h-px bg-[#1E3A5F]/70 my-1" />

                  <div className="grid grid-cols-1 gap-0.5">
                    {[
                      { name: 'Construction & Contractors', icon: HardHat },
                      { name: 'Real Estate Investors & Syndications', icon: Building2 },
                      { name: 'Healthcare & Medical Practices', icon: Stethoscope },
                      { name: 'Legal & Professional Services', icon: Scale },
                      { name: 'Transportation & Logistics', icon: Truck },
                      { name: 'Technology & E-commerce', icon: Laptop },
                      { name: 'Restaurants & Hospitality', icon: Utensils },
                      { name: 'Nonprofits & Foundations', icon: HeartHandshake }
                    ].map((sec, idx) => {
                      const IconComp = sec.icon;
                      return (
                        <button type="button"
                          key={idx}
                          role="menuitem"
                          onClick={() => handleNavClick('industries')}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-center gap-2 text-xs text-slate-200 hover:text-[#E2BD67]"
                        >
                          <IconComp className="w-3.5 h-3.5 text-[#D4A843] flex-shrink-0" />
                          <span className="truncate">{sec.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 5. Tax Strategies ▼ */}
            <div className="relative" ref={taxStrategiesRef}>
              <button
                ref={taxStrategiesBtnRef}
                type="button"
                onClick={() => {
                  setTaxStrategiesOpen(!taxStrategiesOpen);
                  setServicesOpen(false);
                  setIndustriesOpen(false);
                  setMoreOpen(false);
                }}
                aria-expanded={taxStrategiesOpen}
                aria-haspopup="true"
                className={`text-xs font-medium tracking-wider uppercase flex items-center gap-1 transition-colors whitespace-nowrap px-1.5 xl:px-2.5 py-2 rounded-md hover:bg-[#0B2748]/70 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843] ${
                  currentPage === 'tax_strategies'
                    ? 'text-[#E2BD67] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span>
                  <span className="hidden xl:inline">Tax </span>Strategies
                </span>
                <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${taxStrategiesOpen ? 'rotate-180 text-[#E2BD67]' : 'text-slate-400'}`} />
              </button>

              {taxStrategiesOpen && (
                <div
                  role="menu"
                  className="absolute left-0 mt-2 w-80 rounded-xl bg-[#0B2748] border border-[#1E3A5F] shadow-2xl p-2 z-50 animate-in fade-in slide-in-from-top-2 text-slate-100"
                >
                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('tax_strategies')}
                    className="w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors group flex items-start gap-3"
                  >
                    <div className="p-1.5 rounded-md bg-[#06182B] text-[#D4A843] border border-[#0B2748] group-hover:border-[#D4A843]/50 transition-colors mt-0.5">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-100 group-hover:text-[#E2BD67] transition-colors">
                        Tax Strategies Catalog
                      </div>
                      <div className="text-[11px] text-slate-400">16 strategic tax reduction domains</div>
                    </div>
                  </button>

                  <div className="h-px bg-[#1E3A5F]/70 my-1" />

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('tax_strategies')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <UserIcon className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200">High-Net-Worth &amp; Executives</div>
                      <div className="text-[10px] text-slate-400">Alternative Minimum Tax, stock options &amp; trusts</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('tax_strategies')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <Building2 className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200">Small Business Pass-Throughs</div>
                      <div className="text-[10px] text-slate-400">Section 199A QBI, reasonable salary &amp; deductions</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('tax_strategies')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <FileCheck className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200">Real Estate &amp; Capital Assets</div>
                      <div className="text-[10px] text-slate-400">Cost segregation, 1031 exchanges &amp; depreciation</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('tax_strategies')}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <Scale className="w-3.5 h-3.5 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-medium text-slate-200">Retirement &amp; Succession</div>
                      <div className="text-[10px] text-slate-400">Defined benefit plans &amp; wealth preservation</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* 6. More ▼ */}
            <div className="relative" ref={moreRef}>
              <button
                ref={moreBtnRef}
                type="button"
                onClick={() => {
                  setMoreOpen(!moreOpen);
                  setServicesOpen(false);
                  setIndustriesOpen(false);
                  setTaxStrategiesOpen(false);
                }}
                aria-expanded={moreOpen}
                aria-haspopup="true"
                className={`text-xs font-medium tracking-wider uppercase flex items-center gap-1 transition-colors whitespace-nowrap px-2 xl:px-2.5 py-2 rounded-md hover:bg-[#0B2748]/70 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843] ${
                  isMoreActive
                    ? 'text-[#E2BD67] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <span>More</span>
                <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${moreOpen ? 'rotate-180 text-[#E2BD67]' : 'text-slate-400'}`} />
              </button>

              {moreOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 rounded-xl bg-[#0B2748] border border-[#1E3A5F] shadow-2xl p-2 z-50 animate-in fade-in slide-in-from-top-2 text-slate-100"
                >
                  {/* Shown in More only on lg screens where Industries is not in top bar */}
                  <div className="xl:hidden">
                    <button type="button"
                      role="menuitem"
                      onClick={() => handleNavClick('industries')}
                      className={`w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5 ${currentPage === 'industries' ? 'bg-[#132E52]' : ''}`}
                    >
                      <Layers className="w-4 h-4 text-[#D4A843] mt-0.5 flex-shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-slate-100">Industries &amp; Sectors</div>
                        <div className="text-[11px] text-slate-400">8 specialized commercial practice areas</div>
                      </div>
                    </button>

                    <div className="h-px bg-[#1E3A5F]/70 my-1" />
                  </div>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('resources')}
                    className={`w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5 ${currentPage === 'resources' ? 'bg-[#132E52]' : ''}`}
                  >
                    <HelpCircle className="w-4 h-4 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-100">Resources &amp; FAQ</div>
                      <div className="text-[11px] text-slate-400">Tax Deadlines, Checklists &amp; Guides</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('contact')}
                    className={`w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5 ${currentPage === 'contact' ? 'bg-[#132E52]' : ''}`}
                  >
                    <Building2 className="w-4 h-4 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-100">Contact Us</div>
                      <div className="text-[11px] text-slate-400">Columbia, SC Office &amp; Inquiries</div>
                    </div>
                  </button>

                  <div className="h-px bg-[#1E3A5F]/70 my-1" />

                  <a
                    href="/staff"
                    role="menuitem"
                    onClick={(e) => {
                      e.preventDefault();
                      handleStaffAction();
                    }}
                    className="w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5"
                  >
                    <Briefcase className="w-4 h-4 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-100">Staff Practice Portal</div>
                      <div className="text-[11px] text-slate-400">Accountant, reviewer &amp; admin workspace</div>
                    </div>
                  </a>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('pricing')}
                    className={`w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5 ${currentPage === 'pricing' ? 'bg-[#132E52]' : ''}`}
                  >
                    <DollarSign className="w-4 h-4 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-100">Pricing &amp; Engagements</div>
                      <div className="text-[11px] text-slate-400">Transparent advisory pricing models</div>
                    </div>
                  </button>

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('careers')}
                    className={`w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5 ${currentPage === 'careers' ? 'bg-[#132E52]' : ''}`}
                  >
                    <Briefcase className="w-4 h-4 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-100">Careers &amp; Opportunities</div>
                      <div className="text-[11px] text-slate-400">Open Accounting &amp; Preparer Roles</div>
                    </div>
                  </button>

                  <div className="h-px bg-[#1E3A5F]/70 my-1" />

                  <button type="button"
                    role="menuitem"
                    onClick={() => handleNavClick('founder')}
                    className={`w-full text-left p-2.5 rounded-lg hover:bg-[#132E52] transition-colors flex items-start gap-2.5 ${currentPage === 'founder' ? 'bg-[#132E52]' : ''}`}
                  >
                    <UserIcon className="w-4 h-4 text-[#D4A843] mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-slate-100">Meet Desmond Hinds</div>
                      <div className="text-[11px] text-slate-400">Founder &amp; Chief Executive Officer</div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </nav>

          {/* DESKTOP UTILITY ACTIONS (1280px+) */}
          <div className="hidden xl:flex items-center gap-2 2xl:gap-2.5 flex-shrink-0">
            {/* 1. Client Portal CTA */}
            <a
              href="/portal"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                handlePortalAction();
              }}
              aria-current={isClientRouteActive ? 'page' : undefined}
              className={`h-10 px-3 2xl:px-3.5 rounded-xl text-xs font-semibold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] ${
                isClientRouteActive
                  ? 'text-white bg-[#0B1F36] border border-[#D4A843]/70 shadow-[0_0_16px_rgba(212,175,55,0.14)]'
                  : 'text-slate-100 bg-[#0B1F36] hover:bg-[#122D4E] border border-[#1A3B63] hover:border-[#D4A843]/55'
              }`}
              aria-label="Client Portal"
              role="link"
            >
              <Lock className="w-3.5 h-3.5 text-[#D4A843] flex-shrink-0" />
              <span>{getPortalButtonLabel()}</span>
            </a>

            {/* 2. Staff Portal CTA */}
            <a
              href="/staff"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                handleStaffAction();
              }}
              aria-current={isStaffRouteActive ? 'page' : undefined}
              className={`h-10 px-3 2xl:px-3.5 rounded-xl text-xs transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 flex items-center justify-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] ${
                isStaffRouteActive
                  ? 'font-semibold text-white bg-[#0B1F36] border border-[#D4A843]/70 shadow-[0_0_16px_rgba(212,175,55,0.16)]'
                  : 'font-medium text-[#A9B7C8] hover:text-white bg-[#06182B] hover:bg-[#0B1F36] border border-[#1A3B63] hover:border-[#D4A843]/55'
              }`}
              aria-label="Staff Portal"
              role="link"
            >
              <Briefcase className={`w-3.5 h-3.5 flex-shrink-0 ${isStaffRouteActive ? 'text-[#D4A843]' : 'text-[#A9B7C8]'}`} />
              <span>Staff Portal</span>
            </a>

            {/* 3. Book Consultation CTA */}
            <button
              type="button"
              onClick={() => handleNavClick('book_consultation')}
              className="h-10 px-3.5 2xl:px-4 rounded-xl text-xs font-bold text-[#06182B] bg-gradient-to-r from-[#D4A843] via-[#E4C461] to-[#C89F2B] hover:brightness-105 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 shadow-md active:scale-95 flex items-center justify-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843]"
              aria-label="Book a Consultation"
              id="navbar-book-consultation-desktop"
            >
              <Calendar className="w-3.5 h-3.5 text-[#06182B] flex-shrink-0" />
              <span>Book Consultation</span>
            </button>
          </div>

          {/* RESPONSIVE COMPACT / TABLET / MOBILE ACTIONS (< 1280px, clean down to 320px) */}
          <div className="flex xl:hidden items-center gap-1.5 sm:gap-2 flex-shrink-0">
            {/* Client Portal Button */}
            <a
              href="/portal"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                handlePortalAction();
              }}
              className="h-8 sm:h-9 lg:h-10 px-2 sm:px-3 rounded-lg lg:rounded-xl text-[11px] sm:text-xs font-semibold text-slate-100 bg-[#0D2340] border border-[#1E3A5F] hover:border-[#D4A843]/50 transition-colors flex items-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843]"
              aria-label="Client Portal"
              role="link"
            >
              <Lock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#D4A843] flex-shrink-0" />
              <span className="hidden sm:inline">Client </span>
              <span>Portal</span>
            </a>

            {/* Staff Portal Button (Visible on lg: 1024px–1279px) */}
            <a
              href="/staff"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                handleStaffAction();
              }}
              aria-current={isStaffRouteActive ? 'page' : undefined}
              className={`hidden lg:inline-flex h-10 px-3 rounded-xl text-xs transition-colors items-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] ${
                isStaffRouteActive
                  ? 'font-semibold text-white bg-[#0B1F36] border border-[#D4A843]/70'
                  : 'font-medium text-[#A9B7C8] hover:text-white bg-[#06182B] hover:bg-[#0B1F36] border border-[#1A3B63] hover:border-[#D4A843]/55'
              }`}
              aria-label="Staff Portal"
              role="link"
            >
              <Briefcase className={`w-3.5 h-3.5 flex-shrink-0 ${isStaffRouteActive ? 'text-[#D4A843]' : 'text-[#A9B7C8]'}`} />
              <span>Staff Portal</span>
            </a>

            {/* Book Consultation CTA (Visible on md: 768px–1279px so CTA is always prominent on tablet & laptop) */}
            <button
              type="button"
              onClick={() => handleNavClick('book_consultation')}
              className="hidden md:inline-flex h-9 lg:h-10 px-3 lg:px-4 rounded-lg lg:rounded-xl text-xs font-bold text-[#06182B] bg-gradient-to-r from-[#D4A843] via-[#E4C461] to-[#C89F2B] hover:brightness-105 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 shadow-md active:scale-95 items-center justify-center gap-1.5 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843]"
              aria-label="Book a Consultation"
              id="navbar-book-consultation-compact"
            >
              <Calendar className="w-3.5 h-3.5 text-[#06182B] flex-shrink-0" />
              <span>Book Consultation</span>
            </button>

            {/* Hamburger Button (always visible & unclipped down to 320px) */}
            <button
              ref={hamburgerBtnRef}
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="w-10 h-10 sm:w-11 sm:h-11 min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-xl text-slate-200 hover:text-white bg-[#0D2340]/60 hover:bg-[#0B2748] border border-[#1E3A5F] transition-colors flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-[#D4A843]"
              aria-label="Open Navigation Menu"
              aria-expanded={mobileMenuOpen}
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>

        </div>
      </div>

      {/* MOBILE MENU SIDE DRAWER & BACKDROP */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation Menu"
        >
          {/* Backdrop Overlay */}
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm transition-opacity animate-in fade-in"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />

          {/* Drawer Container */}
          <div
            ref={mobileDrawerRef}
            className="relative w-full max-w-sm bg-[#06182B] border-l border-[#0B2748] shadow-2xl flex flex-col justify-between z-50 h-full overflow-y-auto animate-in slide-in-from-right duration-200"
          >
            {/* Drawer Top Header */}
            <div className="p-4 border-b border-[#0B2748] flex items-center justify-between bg-[#050E1A]">
              <BrandLogo
                size="sm"
                variant="compact"
                className="[&>img]:rounded-full [&>img]:overflow-hidden"
                onClick={() => handleNavClick('home')}
              />

              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-[#0B2748] border border-[#0B2748] transition-colors focus:outline-none focus:ring-2 focus:ring-[#D4A843]"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Links */}
            <div className="flex-1 px-4 py-4 space-y-1">
              {/* Home */}
              <button
                type="button"
                onClick={() => handleNavClick('home')}
                className={`w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium transition-colors flex items-center justify-between min-h-[44px] ${
                  currentPage === 'home'
                    ? 'bg-[#0B2748] text-[#E2BD67] font-semibold border-l-4 border-[#D4A843]'
                    : 'text-slate-200 hover:bg-[#0B2748]/60 hover:text-white'
                }`}
              >
                <span>Home</span>
                {currentPage === 'home' && <span className="w-1.5 h-1.5 rounded-full bg-[#D4A843]" />}
              </button>

              {/* About Us */}
              <button
                type="button"
                onClick={() => handleNavClick('about')}
                className={`w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium transition-colors flex items-center justify-between min-h-[44px] ${
                  currentPage === 'about'
                    ? 'bg-[#0B2748] text-[#E2BD67] font-semibold border-l-4 border-[#D4A843]'
                    : 'text-slate-200 hover:bg-[#0B2748]/60 hover:text-white'
                }`}
              >
                <span>About Us</span>
                {currentPage === 'about' && <span className="w-1.5 h-1.5 rounded-full bg-[#D4A843]" />}
              </button>

              {/* Collapsible Services */}
              <div>
                <button
                  type="button"
                  onClick={() => setMobileServicesOpen(!mobileServicesOpen)}
                  className="w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium text-slate-200 hover:bg-[#0B2748]/60 hover:text-white transition-colors flex items-center justify-between min-h-[44px]"
                  aria-expanded={mobileServicesOpen}
                >
                  <span className={currentPage === 'services' ? 'text-[#E2BD67] font-semibold' : ''}>
                    Services
                  </span>
                  <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${mobileServicesOpen ? 'rotate-180 text-[#E2BD67]' : 'text-slate-400'}`} />
                </button>

                {mobileServicesOpen && (
                  <div className="pl-4 pr-1 py-1 space-y-1 bg-[#050E1A]/60 rounded-xl my-1 border border-[#0B2748]">
                    <button
                      type="button"
                      onClick={() => handleNavClick('services')}
                      className="w-full text-left px-3 py-2 text-xs font-semibold text-[#E2BD67] hover:underline"
                    >
                      All Comprehensive Services &rarr;
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('services')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Individual Tax Filings (1040, W-2)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('services')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Business Tax &amp; Bookkeeping (LLC, S-Corp)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('services')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Financial Protection &amp; Estates
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('services')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Credit &amp; Financial Solutions
                    </button>
                  </div>
                )}
              </div>

              {/* Collapsible Industries */}
              <div>
                <button
                  type="button"
                  onClick={() => setMobileIndustriesOpen(!mobileIndustriesOpen)}
                  className="w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium text-slate-200 hover:bg-[#0B2748]/60 hover:text-white transition-colors flex items-center justify-between min-h-[44px]"
                  aria-expanded={mobileIndustriesOpen}
                >
                  <span className={currentPage === 'industries' ? 'text-[#E2BD67] font-semibold' : ''}>
                    Specialized Industries
                  </span>
                  <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${mobileIndustriesOpen ? 'rotate-180 text-[#E2BD67]' : 'text-slate-400'}`} />
                </button>

                {mobileIndustriesOpen && (
                  <div className="pl-4 pr-1 py-1 space-y-1 bg-[#050E1A]/60 rounded-xl my-1 border border-[#0B2748]">
                    <button
                      type="button"
                      onClick={() => handleNavClick('industries')}
                      className="w-full text-left px-3 py-2 text-xs font-semibold text-[#E2BD67] hover:underline"
                    >
                      All 8 Commercial Sectors &rarr;
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('industries')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Construction &amp; Contractors
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('industries')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Real Estate Investors &amp; Syndications
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('industries')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Healthcare &amp; Medical Practices
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('industries')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Legal &amp; Professional Services
                    </button>
                  </div>
                )}
              </div>

              {/* Collapsible Tax Strategies */}
              <div>
                <button
                  type="button"
                  onClick={() => setMobileStrategiesOpen(!mobileStrategiesOpen)}
                  className="w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium text-slate-200 hover:bg-[#0B2748]/60 hover:text-white transition-colors flex items-center justify-between min-h-[44px]"
                  aria-expanded={mobileStrategiesOpen}
                >
                  <span className={currentPage === 'tax_strategies' ? 'text-[#E2BD67] font-semibold' : ''}>
                    Tax Strategies
                  </span>
                  <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${mobileStrategiesOpen ? 'rotate-180 text-[#E2BD67]' : 'text-slate-400'}`} />
                </button>

                {mobileStrategiesOpen && (
                  <div className="pl-4 pr-1 py-1 space-y-1 bg-[#050E1A]/60 rounded-xl my-1 border border-[#0B2748]">
                    <button
                      type="button"
                      onClick={() => handleNavClick('tax_strategies')}
                      className="w-full text-left px-3 py-2 text-xs font-semibold text-[#E2BD67] hover:underline"
                    >
                      Full Strategies Catalog (16 Domains) &rarr;
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('tax_strategies')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; High-Net-Worth &amp; Executives
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('tax_strategies')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Small Business Pass-Throughs
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('tax_strategies')}
                      className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:text-white"
                    >
                      &bull; Real Estate &amp; Capital Assets
                    </button>
                  </div>
                )}
              </div>

              {/* Pricing */}
              <button
                type="button"
                onClick={() => handleNavClick('pricing')}
                className={`w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium transition-colors flex items-center justify-between min-h-[44px] ${
                  currentPage === 'pricing'
                    ? 'bg-[#0B2748] text-[#E2BD67] font-semibold border-l-4 border-[#D4A843]'
                    : 'text-slate-200 hover:bg-[#0B2748]/60 hover:text-white'
                }`}
              >
                <span>Pricing &amp; Engagements</span>
                {currentPage === 'pricing' && <span className="w-1.5 h-1.5 rounded-full bg-[#D4A843]" />}
              </button>

              {/* Contact */}
              <button
                type="button"
                onClick={() => handleNavClick('contact')}
                className={`w-full text-left px-3.5 py-3 rounded-xl text-sm font-medium transition-colors flex items-center justify-between min-h-[44px] ${
                  currentPage === 'contact'
                    ? 'bg-[#0B2748] text-[#E2BD67] font-semibold border-l-4 border-[#D4A843]'
                    : 'text-slate-200 hover:bg-[#0B2748]/60 hover:text-white'
                }`}
              >
                <span>Contact Us</span>
                {currentPage === 'contact' && <span className="w-1.5 h-1.5 rounded-full bg-[#D4A843]" />}
              </button>

              {/* Secondary Links */}
              <div className="pt-2 border-t border-[#0B2748] space-y-1">
                <button
                  type="button"
                  onClick={() => handleNavClick('founder')}
                  className="w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-[#0B2748]/40 flex items-center gap-2"
                >
                  <UserIcon className="w-3.5 h-3.5 text-[#D4A843]" />
                  <span>Meet Desmond Hinds</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleNavClick('resources')}
                  className="w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-[#0B2748]/40 flex items-center gap-2"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#D4A843]" />
                  <span>Resources &amp; Tax FAQ</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleNavClick('careers')}
                  className="w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-[#0B2748]/40 flex items-center gap-2"
                >
                  <Briefcase className="w-3.5 h-3.5 text-[#D4A843]" />
                  <span>Careers &amp; Recruitment</span>
                </button>

                <a
                  href="/staff"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    handleStaffAction();
                  }}
                  className="w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-[#0B2748]/40 flex items-center gap-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843]"
                  aria-label="Staff Practice Portal"
                  role="link"
                >
                  <Briefcase className="w-3.5 h-3.5 text-[#D4A843]" />
                  <span>Staff Practice Portal</span>
                </a>
              </div>

            </div>

            {/* Drawer Bottom CTAs */}
            <div className="p-4 border-t border-[#0B2748] bg-[#050E1A] space-y-2.5">
              {/* Telephone Direct Line */}
              <a
                href={COMPANY_CONTACT.phoneHref}
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:text-white bg-[#0B2748] border border-[#0B2748] hover:border-[#D4A843]/50 transition-colors min-h-[44px] whitespace-nowrap"
              >
                <Phone className="w-4 h-4 text-[#D4A843] flex-shrink-0" />
                <span>Call Directly: {COMPANY_CONTACT.phoneDisplay}</span>
              </a>

              {/* Client Portal CTA */}
              <a
                href="/portal"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  handlePortalAction();
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold text-slate-100 bg-[#0D2340] border border-[#1E3A5F] hover:border-[#D4A843]/50 transition-colors min-h-[44px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843]"
                aria-label="Client Portal"
                role="link"
              >
                <Lock className="w-4 h-4 text-[#D4A843]" />
                <span>{getPortalButtonLabel()}</span>
              </a>

              {/* Staff Portal CTA */}
              <a
                href="/staff"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  handleStaffAction();
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-medium text-slate-300 hover:text-white bg-[#071A2E] border border-[#1E3A5F] hover:border-[#D4A843]/50 transition-colors min-h-[44px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#D4A843]"
                aria-label="Staff Portal"
                role="link"
              >
                <Briefcase className="w-4 h-4 text-[#D4A843]" />
                <span>Staff Portal</span>
              </a>

              {/* Book Consultation CTA */}
              <button
                type="button"
                onClick={() => handleNavClick('book_consultation')}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-bold text-[#06182B] bg-gradient-to-r from-[#D4A843] to-[#E2BD67] hover:brightness-105 shadow-md active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow] min-h-[44px]"
              >
                <Calendar className="w-4 h-4 text-[#06182B]" />
                <span>Book a Consultation</span>
              </button>

              <div className="text-center pt-1">
                <span className="text-[10px] text-slate-500">
                  Columbia, SC &bull; Preserving Wealth. Building Legacies.
                </span>
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
};

