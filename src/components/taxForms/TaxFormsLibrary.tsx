import React, { useState } from 'react';
import { FileText, Search, ExternalLink, ShieldCheck } from 'lucide-react';

interface TaxFormCatalogEntry {
  formNumber: string;
  title: string;
  category: 'Individual' | 'Business' | 'Information Return' | 'Authorization';
  authority: string;
  summary: string;
  officialUrl: string;
}

const TAX_FORMS_CATALOG: TaxFormCatalogEntry[] = [
  {
    formNumber: 'Form 1040',
    title: 'U.S. Individual Income Tax Return',
    category: 'Individual',
    authority: 'IRS',
    summary: 'Primary annual federal individual income tax return.',
    officialUrl: 'https://www.irs.gov/forms-pubs/about-form-1040',
  },
  {
    formNumber: 'Form 1120-S',
    title: 'U.S. Income Tax Return for an S Corporation',
    category: 'Business',
    authority: 'IRS',
    summary: 'Annual return and Schedule K-1 pass-through reporting for S-Corps.',
    officialUrl: 'https://www.irs.gov/forms-pubs/about-form-1120-s',
  },
  {
    formNumber: 'Form 1065',
    title: 'U.S. Return of Partnership Income',
    category: 'Business',
    authority: 'IRS',
    summary: 'Information return reporting partnership income, deductions, and K-1 allocations.',
    officialUrl: 'https://www.irs.gov/forms-pubs/about-form-1065',
  },
  {
    formNumber: 'Form 1120',
    title: 'U.S. Corporation Income Tax Return',
    category: 'Business',
    authority: 'IRS',
    summary: 'Annual income tax return for domestic C-Corporations.',
    officialUrl: 'https://www.irs.gov/forms-pubs/about-form-1120',
  },
  {
    formNumber: 'Form 8879',
    title: 'IRS e-file Signature Authorization',
    category: 'Authorization',
    authority: 'IRS',
    summary: 'Client PIN authorization permitting electronic submission by an ERO.',
    officialUrl: 'https://www.irs.gov/forms-pubs/about-form-8879',
  },
  {
    formNumber: 'Form W-9',
    title: 'Request for Taxpayer Identification Number and Certification',
    category: 'Information Return',
    authority: 'IRS',
    summary: 'Vendor TIN certification used to substantiate 1099-NEC and 1099-MISC filings.',
    officialUrl: 'https://www.irs.gov/forms-pubs/about-form-w-9',
  },
];

export const TaxFormsLibrary: React.FC = () => {
  const [query, setQuery] = useState('');
  const filtered = TAX_FORMS_CATALOG.filter((f) => {
    const q = query.trim().toLowerCase();
    return (
      !q ||
      f.formNumber.toLowerCase().includes(q) ||
      f.title.toLowerCase().includes(q) ||
      f.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5B552]">
            Staff Practice Reference
          </p>
          <h1 className="font-serif text-2xl font-bold text-white flex items-center gap-2">
            <FileText className="w-6 h-6 text-[#D4A843]" />
            Federal &amp; State Tax Forms Library
          </h1>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by form number or title..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#071A2E] border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#D4A843]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((form) => (
          <div
            key={form.formNumber}
            className="rounded-xl bg-[#0A2038] border border-slate-700/60 p-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#E5B552]">
                  {form.formNumber}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-[#071A2E] border border-slate-700 text-slate-300">
                  {form.category}
                </span>
              </div>
              <h2 className="text-sm font-semibold text-white">{form.title}</h2>
              <p className="text-xs text-slate-400 leading-relaxed">{form.summary}</p>
            </div>
            <div className="pt-3 border-t border-slate-700/50 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                {form.authority} Authoritative
              </span>
              <a
                href={form.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#E5B552] hover:text-white font-semibold"
              >
                <span>IRS Ref</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
