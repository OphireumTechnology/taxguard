import React, { useState } from 'react';
import { HomePage } from '../components/public/HomePage';
import { ServicesPage } from '../components/public/ServicesPage';
import { IndustriesPage } from '../components/public/IndustriesPage';
import { PricingPage } from '../components/public/PricingPage';
import { TaxStrategiesPage } from '../components/public/TaxStrategiesPage';
import { BookConsultationPage } from '../components/public/BookConsultationPage';
import { PublicLayout } from '../components/layout/PublicLayout';

export const PublicV2Router: React.FC = () => {
  const [section, setSection] = useState<'home' | 'services' | 'industries' | 'pricing' | 'strategies' | 'book'>('home');

  return (
    <PublicLayout>
      <div className="bg-[#06182B] border-b border-slate-800 px-4 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono uppercase tracking-wider text-[#E5B552]">
            Destria Public Experience Preview
          </span>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['home', 'Home'],
                ['services', 'Services'],
                ['industries', 'Industries'],
                ['strategies', 'Strategies'],
                ['pricing', 'Pricing'],
                ['book', 'Book Consultation'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`px-3 py-1 rounded-md transition ${
                  section === id
                    ? 'bg-[#D4A843] text-[#06182B] font-bold'
                    : 'text-slate-300 hover:text-white bg-[#0A2038]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {section === 'home' && <HomePage />}
      {section === 'services' && <ServicesPage />}
      {section === 'industries' && <IndustriesPage />}
      {section === 'strategies' && <TaxStrategiesPage />}
      {section === 'pricing' && <PricingPage />}
      {section === 'book' && <BookConsultationPage />}
    </PublicLayout>
  );
};
