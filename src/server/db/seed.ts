import type { DbClient } from './postgres';
import { hashPassword, sha256Hex } from '../security/authSecurity';

export const DEFAULT_TENANT_ID = 'tenant_destria_default';

export async function seedDatabase(db: DbClient): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw Object.assign(new Error('Demonstration accounts are never created in production.'), { code: 'PRODUCTION_SEED_REFUSED' });
  }
  await db.withTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO taxguard_tenants (tenant_id, legal_name, dba_name, domain, status)
       VALUES ($1, $2, $3, $4, 'ACTIVE')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [DEFAULT_TENANT_ID, 'DESTRIA TAX SERVICES, LLC', 'TaxGuard Enterprise Platform', 'destriataxservices.com'],
    );

    const bootstrapUsers = [
      {
        id: 'usr-client-01',
        email: 'client@destriatax.com',
        name: 'Jordan Avery',
        role: 'client',
        pass: process.env.TAXGUARD_BOOTSTRAP_CLIENT_PASS || 'DemoClientPassword123!',
        mfa: false,
      },
      {
        id: 'usr-staff-01',
        email: 'staff@destriatax.com',
        name: 'Elena Rostova, CPA',
        role: 'accountant',
        pass: process.env.TAXGUARD_BOOTSTRAP_STAFF_PASS || 'DemoStaffPassword123!',
        mfa: true,
      },
      {
        id: 'usr-reviewer-01',
        email: 'reviewer@destriatax.com',
        name: 'Marcus Vance, CPA',
        role: 'reviewer',
        pass: process.env.TAXGUARD_BOOTSTRAP_REVIEWER_PASS || 'DemoReviewerPassword123!',
        mfa: true,
      },
      {
        id: 'usr-bookkeeper-01',
        email: 'bookkeeper@destriatax.com',
        name: 'Clara Lin, CPB',
        role: 'bookkeeper',
        pass: process.env.TAXGUARD_BOOTSTRAP_BOOKKEEPER_PASS || 'DemoBookkeeperPassword123!',
        mfa: true,
      },
      {
        id: 'usr-manager-01',
        email: 'manager@destriatax.com',
        name: 'Desmond Hinds, EA',
        role: 'practice_manager',
        pass: process.env.TAXGUARD_BOOTSTRAP_MANAGER_PASS || 'DemoManagerPassword123!',
        mfa: true,
      },
      {
        id: 'usr-operations-01',
        email: 'operations@destriatax.com',
        name: 'Sienna Cole',
        role: 'operations',
        pass: process.env.TAXGUARD_BOOTSTRAP_OPERATIONS_PASS || 'DemoOperationsPassword123!',
        mfa: false,
      },
      {
        id: 'usr-admin-01',
        email: 'admin@destriatax.com',
        name: 'Destria Principal Admin',
        role: 'admin',
        pass: process.env.TAXGUARD_BOOTSTRAP_ADMIN_PASS || 'DemoAdminPassword123!',
        mfa: true,
      },
    ];

    for (const u of bootstrapUsers) {
      await tx.query(
        `INSERT INTO taxguard_identities (id, tenant_id, email, password_hash, name, role, status, mfa_enabled, email_verified)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, TRUE)
         ON CONFLICT (email) DO NOTHING`,
        [u.id, DEFAULT_TENANT_ID, u.email, hashPassword(u.pass), u.name, u.role, u.mfa],
      );
    }

    // Seed primary client CLIENT-1001 if absent
    await tx.query(
      `INSERT INTO taxguard_clients (
         client_id, tenant_id, identity_id, legal_name, email, phone, taxpayer_type,
         assigned_accountant_uid, assigned_reviewer_uid, assigned_bookkeeper_uid, onboarding_status
       )
       VALUES ($1, $2, 'usr-client-01', 'Jordan Avery', 'client@destriatax.com', '+1 803 555 0142', 'INDIVIDUAL',
         'usr-staff-01', 'usr-reviewer-01', 'usr-bookkeeper-01', 'APPROVED')
       ON CONFLICT (client_id) DO NOTHING`,
      ['CLIENT-1001', DEFAULT_TENANT_ID],
    );

    await tx.query(
      `INSERT INTO taxguard_onboarding_dossiers (
         client_id, tenant_id, status, revision, fields_json, consent_version, consent_signer, consent_at
       )
       VALUES (
         'CLIENT-1001', $1, 'APPROVED', 1,
         '{"taxpayerType":"INDIVIDUAL","legalName":"Jordan Avery","street":"1201 Main St Suite 400","city":"Columbia","state":"SC","postalCode":"29201","tinType":"SSN","tinLast4":"4821"}'::jsonb,
         '2026-01', 'Jordan Avery', NOW()
       )
       ON CONFLICT (client_id) DO NOTHING`,
      [DEFAULT_TENANT_ID],
    );

    await tx.query(
      `INSERT INTO taxguard_tax_years (id, tenant_id, client_id, tax_year, status)
       VALUES ('ty_2025_CLIENT-1001', $1, 'CLIENT-1001', 2025, 'IN_PROGRESS')
       ON CONFLICT (tenant_id, client_id, tax_year) DO NOTHING`,
      [DEFAULT_TENANT_ID],
    );

    await tx.query(
      `INSERT INTO taxguard_engagements (
         engagement_id, tenant_id, client_id, tax_year, title, engagement_type, engagement_status
       )
       VALUES ('eng_2025_CLIENT-1001', $1, 'CLIENT-1001', 2025, '2025 Individual Form 1040 & Advisory', 'TAX_PREPARATION', 'active')
       ON CONFLICT (engagement_id) DO NOTHING`,
      [DEFAULT_TENANT_ID],
    );

    await tx.query(
      `INSERT INTO taxguard_workflow_cases (
         case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, case_status,
         stage_statuses, preparer_uid, reviewer_uid
       )
       VALUES (
         'case_2025_CLIENT-1001', $1, 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, 2, 'ACTIVE',
         '{"1":"COMPLETED","2":"IN_PROGRESS"}'::jsonb, 'usr-staff-01', 'usr-reviewer-01'
       )
       ON CONFLICT (case_id) DO NOTHING`,
      [DEFAULT_TENANT_ID],
    );

    // Billing service catalog
    const catalog = [
      ['IND-1040', 'Federal Form 1040 & State Return Preparation', '650.00'],
      ['BUS-1120S', 'S-Corporation Form 1120-S & K-1 Package', '1850.00'],
      ['BUS-1065', 'Partnership Form 1065 & Capital Account Tie-Out', '1950.00'],
      ['BOOK-CLOSE', 'Monthly General Ledger Close & Bank Reconciliation', '450.00'],
      ['TAX-PLAN', 'Multi-Year Tax Strategy & Safe-Harbor Projection', '550.00'],
      ['IRS-NOTICE', 'Agency Notice Audit Defense & Resolution', '375.00'],
    ] as const;

    for (const [code, name, fee] of catalog) {
      await tx.query(
        `INSERT INTO taxguard_billing_catalog (service_code, tenant_id, name, base_fee, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (service_code) DO NOTHING`,
        [code, DEFAULT_TENANT_ID, name, fee],
      );
    }

    // Standard Chart of Accounts for CLIENT-1001
    const coa = [
      ['coa_1001_1000', '1000', 'Operating Checking Account', 'ASSET', 'DEBIT'],
      ['coa_1001_1200', '1200', 'Accounts Receivable', 'ASSET', 'DEBIT'],
      ['coa_1001_1500', '1500', 'Office Equipment & Computers', 'ASSET', 'DEBIT'],
      ['coa_1001_2000', '2000', 'Accounts Payable', 'LIABILITY', 'CREDIT'],
      ['coa_1001_2100', '2100', 'Accrued Tax Liabilities', 'LIABILITY', 'CREDIT'],
      ['coa_1001_3000', '3000', 'Owner Equity / Capital', 'EQUITY', 'CREDIT'],
      ['coa_1001_4000', '4000', 'Consulting & Service Revenue', 'REVENUE', 'CREDIT'],
      ['coa_1001_4100', '4100', 'Interest & Dividend Income', 'REVENUE', 'CREDIT'],
      ['coa_1001_5000', '5000', 'Direct Subcontractor Costs', 'EXPENSE', 'DEBIT'],
      ['coa_1001_6100', '6100', 'Software & Technology Subscriptions', 'EXPENSE', 'DEBIT'],
      ['coa_1001_6200', '6200', 'Accounting & Legal Fees', 'EXPENSE', 'DEBIT'],
    ] as const;

    for (const [acctId, code, name, type, norm] of coa) {
      await tx.query(
        `INSERT INTO taxguard_coa_accounts (account_id, tenant_id, client_id, account_code, account_name, account_type, normal_balance, is_active)
         VALUES ($1, $2, 'CLIENT-1001', $3, $4, $5, $6, TRUE)
         ON CONFLICT (tenant_id, client_id, account_code) DO NOTHING`,
        [acctId, DEFAULT_TENANT_ID, code, name, type, norm],
      );
    }

    // Seed baseline checklist template
    await tx.query(
      `INSERT INTO taxguard_checklist_templates (template_id, tenant_id, name, status, version, items_json)
       VALUES (
         'tpl_std_1040',
         $1,
         'Standard Individual 1040 Evidence Pack',
         'ACTIVE',
         1,
         $2::jsonb
       )
       ON CONFLICT (template_id) DO NOTHING`,
      [
        DEFAULT_TENANT_ID,
        JSON.stringify([
          { title: 'Form W-2 Wage & Tax Statements', category: 'income', required: true },
          { title: 'Form 1099-INT / 1099-DIV Investment Statements', category: 'income', required: false },
          { title: 'Prior Year Federal Tax Return (Form 1040)', category: 'prior_return', required: true },
          { title: 'Government-Issued Photo Identification', category: 'identity', required: true },
        ]),
      ],
    );

    // Seed an initial document request for CLIENT-1001 so Stage 02/Client Service has actionable state
    await tx.query(
      `INSERT INTO taxguard_document_requests (
         request_id, tenant_id, client_id, engagement_id, tax_year, title, category, required, due_date, instructions, status
       )
       VALUES (
         'req_1001_w2_2025', $1, 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025,
         '2025 Form W-2 / Wage Statements', 'income', TRUE, '2026-03-15',
         'Upload all employer W-2 forms for Tax Year 2025 in PDF format.', 'OPEN'
       )
       ON CONFLICT (request_id) DO NOTHING`,
      [DEFAULT_TENANT_ID],
    );

    // Initial audit log genesis record if empty
    const auditCount = await tx.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM taxguard_audit_log');
    if (Number(auditCount.rows[0]?.count || 0) === 0) {
      await tx.query(
        `INSERT INTO taxguard_audit_log (event_id, tenant_id, category, action, actor_uid, actor_role, details, payload_hash, prev_hash)
         VALUES ($1, $2, 'SYSTEM', 'DATABASE_COMMISSIONING_BOOTSTRAPPED', 'system', 'system', $3::jsonb, $4, NULL)`,
        [
          'evt_genesis_001',
          DEFAULT_TENANT_ID,
          JSON.stringify({ version: '23.1', authorities: 22 }),
          sha256Hex('evt_genesis_001:SYSTEM:DATABASE_COMMISSIONING_BOOTSTRAPPED'),
        ],
      );
    }
  });
}
