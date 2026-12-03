export interface FaqEntry {
  question: string;
  answer: string;
  category:
    | 'Tax Preparation & Strategy'
    | 'Business Services'
    | 'Security & Privacy'
    | 'Consultations & Engagement'
    | 'Legal & Estate Coordination';
}

export const FAQ_DATA: FaqEntry[] = [
  {
    category: 'Tax Preparation & Strategy',
    question: 'What makes Destria Tax Services & TaxGuard different from standard tax software?',
    answer:
      'Destria combines licensed CPA/EA human oversight with an 18-stage deterministic workflow. Every tax form calculation, reconciliation, and advisory position is tied to verified source documents and reviewed by a qualified professional before authorization or signature.',
  },
  {
    category: 'Tax Preparation & Strategy',
    question: 'How are federal and multi-state tax returns reviewed before filing?',
    answer:
      'Our maker-checker architecture enforces separation between preparer work (Stage 09) and independent senior quality control review (Stages 06 and 10). No return can be released for Form 8879 client e-signature until all critical diagnostics and exceptions are resolved.',
  },
  {
    category: 'Business Services',
    question: 'Do you handle both monthly bookkeeping and year-end corporate tax preparation?',
    answer:
      'Yes. Our durable double-entry accounting ledger connects directly to our Book-to-Tax engine (Schedule M-1 / M-3), allowing your bookkeeper, accountant, and reviewer to work from one reconciled trial balance without year-end scramble.',
  },
  {
    category: 'Business Services',
    question: 'Can you evaluate whether an S-Corporation election makes sense for my LLC?',
    answer:
      'During onboarding and advisory planning, our accountants run side-by-side Form 1040 Schedule C, Form 1120-S, reasonable compensation, and state PTET projections to determine whether an S-Corp election produces genuine net savings.',
  },
  {
    category: 'Security & Privacy',
    question: 'How is my sensitive tax data protected inside the Client Portal?',
    answer:
      'All documents are encrypted in transit (TLS) and at rest, integrity-checked with SHA-256 hashes, scanned prior to review, and isolated per tenant and client grant. We also require verified Multi-Factor Authentication (MFA) for sensitive staff and client actions.',
  },
  {
    category: 'Security & Privacy',
    question: 'Does Destria comply with IRC § 7216 confidentiality requirements?',
    answer:
      'Yes. TaxGuard enforces explicit IRC § 7216 consent records before tax return information is shared or used for ancillary advisory coordination, and all access events are logged in an immutable security audit trail.',
  },
  {
    category: 'Consultations & Engagement',
    question: 'How do I schedule a consultation or send documents securely?',
    answer:
      'You can request an initial discovery call directly from our Book Consultation page or, once enrolled, schedule inside the Client Portal Appointments module and upload files directly into your encrypted Stage 02 Document Vault.',
  },
  {
    category: 'Legal & Estate Coordination',
    question: 'Does Destria provide legal representation or draft wills and trusts?',
    answer:
      'Destria Tax Services, LLC provides tax preparation, accounting, and tax advisory services—not legal representation. When estate, trust, or corporate governance documents are needed, we coordinate tax structuring directly alongside your independent licensed attorney.',
  },
];
