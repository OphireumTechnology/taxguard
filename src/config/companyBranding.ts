export const COMPANY_BRANDING = {
  displayName: 'Destria Tax Services, LLC',
  legalName: 'Destria Tax Services, LLC',
  uppercaseName: 'DESTRIA TAX SERVICES, LLC',
  email: 'info@destriataxservices.com',
} as const;

export const COMPANY_CONTACT = {
  location: 'Columbia, SC',
  phoneDisplay: '(678) 205-9486',
  phoneE164: '+16782059486',
  phoneHref: 'tel:+16782059486',
  email: 'info@destriataxservices.com',
  website: 'https://destriataxservices.com',
} as const;

export const COMPANY_MAILTO_HREF = `mailto:${COMPANY_CONTACT.email}`;
