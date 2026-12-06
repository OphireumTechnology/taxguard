export interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
}

export const FAQ_DATA: FaqItem[] = [
  {
    id: 'faq_1',
    category: 'Tax Preparation & Strategy',
    question: 'What documents should I upload before my tax preparation begins?',
    answer:
      'Start with your prior-year federal and state tax returns, all W-2s and 1099 forms, mortgage interest (1098), brokerage statements, and any business profit-and-loss reports. Your Client Tax Center provides an interactive checklist tailored to your profile.',
  },
  {
    id: 'faq_2',
    category: 'Tax Preparation & Strategy',
    question: 'How does Destria combine AI technology with human CPA review?',
    answer:
      'Our AI-assisted workflow accelerates document classification, OCR data extraction, and variance checks. Every tax calculation, strategy recommendation, and final return is reviewed and signed off by qualified human tax professionals before filing.',
  },
  {
    id: 'faq_3',
    category: 'Business Services',
    question: 'When should a business owner evaluate an S-Corp election?',
    answer:
      'Profitable LLCs and sole proprietors typically evaluate Form 2553 S-Corp elections once net business profit consistently exceeds reasonable owner compensation benchmarks, often around $80,000+ annually, after accounting for payroll administration costs.',
  },
  {
    id: 'faq_4',
    category: 'Security & Privacy',
    question: 'How are my tax returns and SSNs protected in the Client Portal?',
    answer:
      'All documents are encrypted in transit (TLS) and at rest, isolated by strict tenant and client access controls, and governed under Gramm-Leach-Bliley Act (GLBA) and IRC Section 7216 confidentiality standards.',
  },
  {
    id: 'faq_5',
    category: 'Consultations & Engagement',
    question: 'What happens after I submit a consultation request?',
    answer:
      'Our Columbia, SC practice coordination team reviews your topic and preferred time window, confirms availability, and schedules a confidential video, phone, or in-office advisory session.',
  },
  {
    id: 'faq_6',
    category: 'Legal & Estate Coordination',
    question: 'Do you coordinate with attorneys and wealth advisors on trusts and estates?',
    answer:
      'Yes. While Destria Tax Services, LLC does not provide legal counsel, we collaborate directly with your estate attorney and financial advisor on Form 1041 trust compliance, gifting schedules, and business succession tax modeling.',
  },
];
