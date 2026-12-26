import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ page: 'staff', role: 'accountant' }));
vi.mock('../context/AppContext', () => ({ useApp: () => ({
  currentUser: { id: 'u', name: 'Test Staff', email: 'staff@example.test', role: app.role, status: 'active' }, authLifecycleState: 'AUTHENTICATED', currentPage: app.page, currentRole: app.role,
  logout: vi.fn(), notifications: [], markNotificationRead: vi.fn(), clearAllNotifications: vi.fn(), setCurrentPage: vi.fn(),
}) }));
import { DashboardApplicationShell } from '../components/layout/DashboardApplicationShell';
import { PortalLayout } from '../components/layout/PortalLayout';

// A screen reader goes to the content through the one main part of a page. None makes that impossible, two make it unclear.
const mains = (html: string) => (html.match(/<main\b/g) ?? []).length;
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []);
describe('every page has one main part', () => {
  beforeEach(() => { app.page = 'staff'; app.role = 'accountant'; });
  it('the common frame marks the work area, which is also the target of "Skip to workspace"', () => {
    const html = renderToStaticMarkup(<DashboardApplicationShell workspace="accountant" navigation={null}><p>Cases</p></DashboardApplicationShell>);
    expect(mains(html)).toBe(1);
    expect(html.match(/<main[^>]* id="([^"]+)"/)?.[1]).toBe(html.match(/class="tg-skip-link" href="#([^"]+)"/)?.[1]);
  });
  it('no page inside the common frame adds another', () => {
    const inFrame = files('src/components').filter(f => !f.endsWith('DashboardApplicationShell.tsx') && fs.readFileSync(f, 'utf8').includes('<DashboardApplicationShell'));
    expect(inFrame.length).toBeGreaterThanOrEqual(8);
    expect(inFrame.filter(f => /<main\b/.test(fs.readFileSync(f, 'utf8')))).toEqual([]);
  });
  it('the older frame marks it always, so that a page that loads or refuses has one too, and its pages add none', () => {
    app.page = 'tax_forms_library'; expect(mains(renderToStaticMarkup(<PortalLayout><p>Loading</p></PortalLayout>))).toBe(1);
    for (const f of ['taxForms/TaxFormsLibrary', 'auth/StaffAccountSecurityPage', 'workspace/StaffOnboardingStatusPage', 'appointments/ConsultationRoomPanel', 'admin/commandCenter/AiCommandCenterPage'])
      expect(fs.readFileSync(`src/components/${f}.tsx`, 'utf8'), f).not.toMatch(/<main\b/);
  });
});
