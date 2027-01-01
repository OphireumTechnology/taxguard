import { it, expect } from 'vitest';
import express from 'express';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { ALL_WORKFORCE_AGENT_SPECS as specs } from '../server/ai/workforce/WorkforceDispatcher';
import {
  createPerAgentHarness,
  SCOPE,
  DOC_1,
  DOC_2,
} from './helpers/workforcePerAgentHarness';
import { createAiWorkforceRouter } from '../server/routes/ai-workforce.routes';
// Run with TAXGUARD_TEST_CHROMIUM pointing at an installed Chromium executable.
// Real React panels and Express router, synthetic sessions, evidence and storage.
it.runIf(process.env.TAXGUARD_TEST_CHROMIUM)(
  'executes all assigned agents through their panels and the loopback API',
  async () => {
    const js = (
      await build({
        bundle: true,
        write: false,
        define: {
          'import.meta.env': '{}',
          'process.env.NODE_ENV': '"production"',
        },
        stdin: {
          resolveDir: process.cwd(),
          loader: 'tsx',
          contents: `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {CaseAiWorkforcePanel as Case} from './src/components/workspace/CaseAiWorkforcePanel'
import {AiWorkforceMatrixView as Admin} from './src/components/admin/AiWorkforceMatrixView'
import {StageThreeDuplicateAdvisoryPanel as Pilot} from './src/components/workspace/StageThreeDuplicateAdvisoryPanel'
const props=window.fixture
const View=props.admin?Admin:props.pilot?Pilot:Case
createRoot(document.getElementById('root')).render(<View {...props}/>)`,
        },
        plugins: [
          {
            name: 'fixtures',
            setup(b) {
              b.onResolve(
                { filter: /context\/AppContext$|^\.\/api$/ },
                (a) => ({ namespace: 'fixture', path: a.path }),
              );
              b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
                contents:
                  "export const getStoredToken=()=> 'executor'; export const useApp=()=>({currentUser:{tenantId:'tenant_synthetic_a'}})",
              }));
            },
          },
        ],
      })
    ).outputFiles[0].text;
    let h: ReturnType<typeof createPerAgentHarness>,
      fixture: Record<string, unknown>;
    const app = express();
    app.use(express.json());
    app.use(
      '/api/ai-workforce',
      createAiWorkforceRouter({
        getRuntime: () => h,
        authenticate: (req, res, next) => {
          if (req.headers.authorization !== 'Bearer executor') {
            res.sendStatus(401);
            return;
          }
          next();
        },
      }),
    );
    app.get('/', (_, r) =>
      r.send(
        '<div id="root"></div><script>window.fixture=' +
          JSON.stringify(fixture) +
          '</script><script src="/ui.js"></script>',
      ),
    );
    app.get('/ui.js', (_, r) => r.type('js').send(js));
    const server = app.listen(0, '127.0.0.1');
    const browser = await chromium.launch({
      executablePath: process.env.TAXGUARD_TEST_CHROMIUM,
      args: ['--disable-gpu'],
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const verified: string[] = [];
    // Drop only the first successful receipt after Express has committed the synthetic job.
    const submissions = new Map<string, string[]>();
    await page.route(/\/api\/ai-workforce\/(agents\/A00\/execute|a10\/jobs)$/, async route => {
      const path = new URL(route.request().url()).pathname;
      const attempts = submissions.get(path) ?? [];
      attempts.push(route.request().postData()!);
      submissions.set(path, attempts);
      if (attempts.length > 1) return route.continue();
      const receipt = await route.fetch();
      expect(receipt.status()).toBe(201);
      await route.abort('failed');
    });
    try {
      for (const spec of specs.filter((s) => s.agent_id !== 'A39')) {
        const id = spec.agent_id,
          admin = id > 'A50',
          pilot = id === 'A10';
        h = createPerAgentHarness(spec);
        if (pilot) {
          h.reviseEvidence(DOC_1);
          h.reviseEvidence(DOC_2);
        }
        fixture = {
          admin,
          pilot,
          activeStage: pilot ? 3 : h.stage,
          tenantId: SCOPE.tenant_id,
          caseId: SCOPE.tax_case_id,
          clientId: SCOPE.client_id,
          taxYear: SCOPE.tax_year,
        };
        await page.goto('http://127.0.0.1:' + (server.address() as any).port);
        if (!pilot) await page.locator('select').first().selectOption(id);
        if (!admin) {
          if (!pilot)
            await page
              .locator('form:has(textarea) input')
              .fill(id === 'A14' || id === 'A20' ? DOC_1 : h.input().evidence_source_ids.join(','));
          await page
            .locator('form:has(textarea) textarea')
            .fill(
              pilot
                ? [DOC_1, DOC_2].join(',')
                : JSON.stringify(id === 'A11' ? { case_facts: [
                    { fact_id: 'salary', source_id: DOC_1, document_version: 1 },
                    { fact_id: 'interest', source_id: DOC_2, document_version: 2 },
                    { fact_id: 'rent' },
                  ] } : id === 'A12' ? { transactions: [
                    { transaction_id: 'office', description: 'Office rent', amount_cents: -32000 },
                    { transaction_id: 'unknown', description: 'Transfer', amount_cents: 500 },
                    { transaction_id: 'coded-line', description: 'Rent', amount_cents: -200, account_code: '1000' },
                  ] } : id === 'A13' ? {
                    bank_ending_balance_cents: 100, ledger_ending_balance_cents: 100,
                    bank_rows: [
                      { transaction_id: 'B1', match_key: 'rent', amount_cents: -500 },
                      { transaction_id: 'B2', match_key: 'other', amount_cents: 600 },
                    ],
                    ledger_rows: [
                      { transaction_id: 'L1', match_key: 'rent', amount_cents: -500 },
                      { transaction_id: 'L2', match_key: 'pending', amount_cents: 600 },
                    ],
                   } : id === 'A14' ? { lines: [
                    { account_code: '1010', debit_cents: 7500, credit_cents: 0, source_id: DOC_1, document_version: 1 },
                    { account_code: '4000', debit_cents: 0, credit_cents: 7500 },
                  ] } : id === 'A15' ? { ...h.input().payload, reported_net_income_cents: 300001, opening_cash_cents: 50, net_cash_flow_cents: -10, closing_cash_cents: 38,
                    beginning_equity_cents: 250000, owner_contributions_cents: 60000, owner_distributions_cents: 10000, other_equity_adjustments_cents: 5 } : id === 'A16' ? { ...h.input().payload, book_depreciation_cents: 500, tax_depreciation_cents: 800 } : id === 'A17' ? {
                    tax_issue: 'Synthetic research', authority_citations: ['Example'],
                    authority_versions: [{ citation: 'Example', jurisdiction: 'US', version: 'v2', effective_from: '2025-06-01' }],
                   } : id === 'A18' ? {
                    ...h.input().payload, above_the_line_adjustments_cents: 10001, itemized_deductions_cents: 1600000,
                  } : id === 'A19' ? {
                    resident_state: 'NJ', income_source_states: ['NY', 'ny', 'NJ'],
                    state_adjustments: [{ state: 'NY', additions_cents: 25, subtractions_cents: 60 }],
                  } : id === 'A20' ? {
                    entity_type: 'LLC', llc_tax_classification: 'S_CORP', owner_count: 2,
                    election_source_id: DOC_1, distributions_cents: 100,
                  } : id === 'A21' ? {
                    w2_wages_cents: 50000, schedule_c_net_cents: -500, investment_income_cents: 0, net_se_earnings_cents: 40000,
                    reported_income_subtotal_cents: 49600,
                  } : id === 'A22' ? {
                    filing_status: 'MFJ', state_local_tax_paid_cents: 4500000, salt_magi_cents: 51000000,
                    mortgage_interest_cents: 10000, charitable_contributions_cents: 0,
                  } : h.input().payload),
            );
        }
        else {
          const figures = page.getByLabel('Figures for the check', { exact: false });
          await figures.fill('not json');
          await page.locator('button').first().click();
          await page.getByRole('alert').filter({ hasText: 'JSON object' }).waitFor();
          expect(h.store.advisories.size, id).toBe(0);
          await figures.fill(JSON.stringify(h.input().payload ?? {}));
        }
        if (id === 'A11') {
          // The browser itself refuses blank text, and accepts ordinary text.
          await page.getByText('A11 · Link a fact to a workpaper').click();
          const link = page.locator('form').filter({ has: page.locator('input[name=factKey]') });
          for (const [name, value] of Object.entries({ sourceId: DOC_1, sourceVersion: '1', requirementId: 'req-1', workpaperId: 'wp-1', factKey: 'wages', value: '100' }))
            await link.locator(`input[name=${name}]`).fill(value);
          expect(await link.evaluate((f: HTMLFormElement) => f.checkValidity())).toBe(true);
          await link.locator('input[name=factKey]').fill('   ');
          expect(await link.evaluate((f: HTMLFormElement) => f.checkValidity())).toBe(false);
        }
        await page
          .locator(admin ? 'button' : 'form:has(textarea) button[type=submit]')
          .first()
          .click();
        // The message of this very run: lists on the page show a status of their own while they load.
        const done = admin ? `${id} governance advisory generated` : pilot ? /byte-duplicate advisory generated|completed A10 advisory/ : new RegExp(`^${id} \\(.+\\) advisory recorded`);
        await page.locator('[role=status]').filter({ hasText: done }).waitFor();
        expect([...h.store.advisories.values()], id).toMatchObject([
          {
            agent_id: id,
            authoritative_mutation: false,
            human_review_required: true,
            external_submission_allowed: false,
          },
        ]);
        if (id === 'A00' || pilot) expect(h.store.jobs.size).toBe(1);
        if (pilot) {
          const groups = page.getByRole('region', { name: 'Matching document groups' });
          await groups.getByText('Match 1 · 2 distinct documents').click();
          const items = groups.getByRole('listitem');
          expect(await items.count()).toBe(2);
          for (const pin of [...h.store.advisories.values()][0].evidence_pins) {
            const row = items.filter({ hasText: pin.source_id });
            expect(await row.innerText()).toContain(pin.document_record_id);
            expect(await row.innerText()).toContain('Version 2');
          }
        }
        if (id === 'A11') {
          const draft = page.getByRole('region', { name: 'Evidence chain draft' });
          await draft.waitFor();
          expect(await draft.innerText()).toContain('Missing source for rent');
          expect(await draft.innerText()).toContain('Stale reference for interest');
          expect(await draft.getByRole('listitem').innerText()).toContain(DOC_1);
          expect(await draft.innerText()).not.toContain(DOC_2);
        }
        if (id === 'A12') {
          const panel = page.getByRole('region', { name: 'Bookkeeping proposals' });
          await panel.waitFor();
          const rows = panel.getByRole('listitem');
          expect(await rows.count()).toBe(2);
          const rent = await rows.filter({ hasText: 'office' }).innerText();
          expect(rent).toContain('-32000 cents');
          expect(rent).toContain('6200');
          expect(rent).toContain('Matched rent');
          expect(await rows.filter({ hasText: 'unknown' }).innerText()).toContain('Needs accountant classification');
          expect(await panel.innerText()).not.toContain('coded-line');
        }
        if (id === 'A13') {
          const panel = page.getByRole('region', { name: 'Reconciliation details' });
          await panel.waitFor();
          expect(await panel.innerText()).toContain('Variance 0 cents');
          expect(await panel.innerText()).toContain('Unmatched bank IDs · B2');
          expect(await panel.innerText()).toContain('Unmatched ledger IDs · L2');
          expect(await panel.getByRole('listitem').innerText()).toContain('Bank B1 · Ledger L1 · -500 cents');
          expect([...h.store.advisories.values()][0].structured_data.period_closed).toBe(false);
        }
        if (id === 'A14') {
          const panel = page.getByRole('region', { name: 'Journal draft' });
          await panel.waitFor();
          const rows = panel.getByRole('listitem');
          expect(await rows.count()).toBe(2);
          expect(await rows.first().innerText()).toContain('1010 · Debit 7500 cents');
          expect(await rows.first().innerText()).toContain(DOC_1 + ' · Version 1');
          expect(await rows.last().innerText()).toContain('4000 · Credit 7500 cents');
          expect(await rows.last().innerText()).toContain('Supporting reference missing');
          expect(await page.getByRole('region', { name: 'Journal draft' }).innerText()).toContain('This draft cannot be approved yet: At least one line has no supporting document.');
          expect([...h.store.advisories.values()][0].structured_data.posting_allowed).toBe(false);
        }
        if (id === 'A15') {
          const panel = page.getByRole('region', { name: 'Statement checks' });
          await panel.waitFor(); // count() and allTextContents() do not wait for the list to load
          const rows = panel.getByRole('listitem');
          expect(await rows.allTextContents()).toEqual(['Balance sheet · Balanced', 'Net income · +1 cents', 'Cash flow · -2 cents', 'Equity · -5 cents']);
        }
        if (id === 'A16') {
          const panel = page.getByRole('region', { name: 'Book-to-tax adjustments' });
          const details = await panel.innerText();
          expect(details).toContain('Meals · PERMANENT · +10000 cents');
          expect(details).toContain('Depreciation · TEMPORARY · -300 cents');
          expect(details).toContain('Net adjustment 9700 cents · Estimated taxable income 309700 cents');
          await panel.getByText('Documents and approval checks of this bridge').click();
          await panel.getByText(/lack authorized evidence references/).first().waitFor(); // the depreciation amounts name no document
        }
        if (id === 'A17') {
          const memo = page.getByRole('region', { name: 'Tax research memo' });
          expect(await memo.innerText()).toContain('Unverified references. CPA/EA review required.');
          expect(await memo.innerText()).toContain('A citation names no supporting document.');
          expect(await memo.getByRole('listitem').innerText()).toBe('Example · US · v2 · 2025-06-01 to open · Partial year');
        }
        if (id === 'A18') {
          const panel = page.getByRole('region', { name: 'Federal deduction comparison' });
          await panel.waitFor();
          expect(await panel.getByRole('listitem').allTextContents()).toEqual([
            'Standard $15,750.00 · Taxable income $79,149.99',
            'Itemized $16,000.00 · Taxable income $78,899.99',
          ]);
          expect(await panel.innerText()).toContain('Lower taxable income with itemized deductions.');
          expect(await panel.innerText()).toContain('Eligibility unverified.');
          expect(await panel.innerText()).toContain('Do not use these amounts in a return.');
          expect(await panel.innerText()).toContain('No document named for: filing status, gross income, adjustments to income, itemized deductions.');
        }
        if (id === 'A19') {
          const panel = page.getByRole('region', { name: 'State review checklist' });
          await panel.waitFor();
          const rows = panel.getByRole('listitem');
          // Locator.count() is immediate; wait for both rows before asserting cardinality.
          await rows.nth(1).waitFor();
          expect(await rows.count()).toBe(2);
          expect(await rows.first().innerText()).toContain('Check credit for other states');
          expect(await rows.first().innerText()).toContain('Adjustments not supplied');
          expect(await rows.last().innerText()).toContain('NY · Potential nonresident');
          expect(await rows.last().innerText()).toContain('Additions 25 − subtractions 60 = -35 cents');
          expect(await rows.first().innerText()).toContain('No document named for: residency, income source.');
          expect(await rows.last().innerText()).toContain('No document named for: income source, adjustments.');
        }
        if (id === 'A20') {
          const panel = page.getByRole('region', { name: 'Entity review' });
          const details = await panel.innerText();
          expect(details).toContain('Proposed return · 1120-S');
          expect(details).toContain('Form 2553 · ' + DOC_1 + ' · Version 1');
          expect(details).toContain('Verify election effective date');
          expect(details).toContain('Officer compensation missing');
          expect(details).toContain('Filing is not authorized');
          expect(details).toContain('Not entered: officer compensation.');
          expect(details).toContain('No document named for: entity type, number of owners, tax classification, distributions.');
          // An election that starts after the tax year: no return is proposed for this year.
          await page.locator('form:has(textarea) textarea').fill(JSON.stringify({
            entity_type: 'LLC', llc_tax_classification: 'S_CORP', owner_count: 2, election_source_id: DOC_1,
            election_effective_date: SCOPE.tax_year + 1 + '-01-01',
          }));
          await page.locator('form:has(textarea) button[type=submit]').first().click();
          const future = page.getByRole('region', { name: 'Entity review' }).filter({ hasText: 'after the tax year' });
          await future.waitFor();
          expect(await future.innerText()).toContain('Proposed return · Unresolved');
          expect(await page.getByText('Entity or election details are inconsistent').count()).toBe(0);
        }
        if (id === 'A21') {
          const details = await page.getByRole('region', { name: 'Individual income review' }).innerText();
          expect(details).toContain('Reported subtotal · 49500 cents');
          expect(details).toContain('Investment income · 0 cents');
          expect(details).toContain('Church employee income · Not supplied');
          expect(details).toContain('Review self-employment earnings threshold.');
          expect(details).toContain('Differs from the subtotal of the return by -100 cents.');
          expect(details).toContain('No document named for: W-2 wages, Schedule C net, investment income, net self-employment earnings, reported subtotal.');
          expect(details).toContain('Do not use these amounts in a return.');
        }
        if (id === 'A22') {
          const details = await page.getByRole('region', { name: 'Deduction worksheet' }).innerText();
          expect(details).toContain('Excluded by limit · 800000 cents');
          expect(details).toContain('Candidate subtotal · 3710000 cents');
          expect(details).toContain('VERIFY QUALIFYING DEBT');
          expect(details).toContain('No document named for: filing status');
          expect(details).toContain('Filing is not authorized');
        }
        verified.push(id);
      }
      expect(submissions.size).toBe(2);
      for (const attempts of submissions.values()) {
        expect(attempts).toHaveLength(2);
        expect(attempts[1]).toBe(attempts[0]);
      }
      expect(errors).toEqual([]);
      expect(new Set(verified).size).toBe(60);
      expect(verified).not.toContain('A39');
    } finally {
      await browser.close();
      server.close();
    }
  },
  180000,
);
