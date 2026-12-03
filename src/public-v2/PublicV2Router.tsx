import React from 'react';
import { useApp } from '../context/AppContext';
import { HomePage } from '../components/public/HomePage';

export const PublicV2Router: React.FC = () => {
  const { setCurrentPage } = useApp();
  return (
    <div className="min-h-screen bg-[#071A2E] text-white">
      <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between border-b border-slate-800 text-xs text-slate-300">
        <span>Destria Tax Services, LLC · TaxGuard Public Experience</span>
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined') window.history.replaceState(null, '', '/');
            setCurrentPage('home');
          }}
          className="text-[#D4A843] font-semibold hover:underline"
        >
          Open Main Experience
        </button>
      </div>
      <HomePage />
    </div>
  );
};

export default PublicV2Router;
