export const COMPANY_BRANDING = {
  displayName: 'Destria Tax Services, LLC',
  legalName: 'DESTRIA TAX SERVICES, LLC',
  uppercaseName: 'DESTRIA TAX SERVICES LLC',
  shortName: 'Destria Tax Services',
  founderName: 'Desmond Hinds',
  founderTitle: 'Founder & Chief Executive Officer',
  tagline: 'Preserving Wealth. Building Legacies.',
  website: 'https://destriataxservices.com',
  email: 'info@destriataxservices.com',
  location: 'Columbia, South Carolina',
} as const;

export const COMPANY_CONTACT = {
  email: 'info@destriataxservices.com',
  phoneDisplay: '+1 (803) 200-1257',
  phoneE164: '+18032001257',
  phoneHref: 'tel:+18032001257',
  location: 'Columbia, South Carolina',
  address: 'Columbia, SC 29201',
  website: 'https://destriataxservices.com',
  hours: 'Mon–Fri 9:00 AM – 6:00 PM EST',
} as const;

export const COMPANY_MAILTO_HREF = `mailto:${COMPANY_CONTACT.email}`;
