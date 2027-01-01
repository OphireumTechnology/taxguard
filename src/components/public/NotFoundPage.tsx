import React from 'react';
import { useApp } from '../../context/AppContext';
import { BrandLogo } from '../common/BrandLogo';
import { COMPANY_CONTACT } from '../../config/companyBranding';
import { Compass, Home, Phone, ArrowLeft, Lock } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  const { setCurrentPage } = useApp();

  return (
    <div className="max-w-3xl mx-auto px-4 py-24 text-center space-y-8 text-slate-100">
      <div className="flex justify-center">
        <BrandLogo variant="emblem" size="lg" />
      </div>

      <div className="space-y-3">
        <span className="text-xs font-mono font-bold text-[#D4A843] tracking-widest uppercase">
          Status Code 404 • Resource Not Located
        </span>
        <h1 className="font-serif text-4xl sm:text-5xl font-extrabold text-white">
          Page Not Found
        </h1>
        <p className="text-xs sm:text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
          The requested URL or record is unavailable or may have been relocated within our encrypted portal hierarchy.
        </p>
      </div>

      <div className="pt-4 flex flex-wrap justify-center gap-4">
        <button type="button"
          onClick={() => setCurrentPage('home')}
          className="px-6 py-3 rounded-xl font-bold text-xs text-[#071A2E] bg-[#D4A843] hover:bg-[#D9BF7A] transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center gap-2 shadow-lg"
        >
          <Home className="w-4 h-4" />
          Return to Homepage
        </button>

        <a
          href="/portal"
          onClick={(e) => {
            e.preventDefault();
            setCurrentPage('portal');
          }}
          className="px-6 py-3 rounded-xl font-semibold text-xs text-white bg-[#0D2340] hover:bg-[#132E52] border border-[#1E3A5F] transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center gap-2"
          role="link"
        >
          <Lock className="w-4 h-4 text-[#D4A843]" />
          Client Portal Login
        </a>

        <button type="button"
          onClick={() => setCurrentPage('contact')}
          className="px-6 py-3 rounded-xl font-semibold text-xs text-slate-300 hover:text-white border border-[#1E3A5F] transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center gap-2"
        >
          <Phone className="w-4 h-4 text-[#D4A843]" />
          Contact Support ({COMPANY_CONTACT.phoneDisplay})
        </button>
      </div>
    </div>
  );
};


