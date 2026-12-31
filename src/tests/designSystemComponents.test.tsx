import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  Alert,
  AuditTimeline,
  Badge,
  Breadcrumb,
  Button,
  Card,
  Checkbox,
  DocumentPreview,
  FormError,
  FormField,
  IconButton,
  LoadingIndicator,
  MetricCard,
  Notification,
  PageHeader,
  ProgressIndicator,
  RadioGroup,
  ResponsiveGrid,
  SearchInput,
  SectionHeader,
  StatusIndicator,
  Switch,
  Table,
  Tabs,
  Textarea,
} from '../components/ui';

describe('TaxGuard canonical design system (src/components/ui)', () => {
  it('defaults Button explicitly to type="button" while allowing type="submit"', () => {
    const def = renderToStaticMarkup(<Button>Save</Button>);
    expect(def).toContain('type="button"');
    const sub = renderToStaticMarkup(<Button type="submit">Apply</Button>);
    expect(sub).toContain('type="submit"');
  });

  it('requires accessible names on IconButton and renders loading aria-busy', () => {
    const html = renderToStaticMarkup(
      <IconButton aria-label="Refresh records" isLoading>
        <span>R</span>
      </IconButton>,
    );
    expect(html).toContain('aria-label="Refresh records"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('type="button"');
  });

  it('wires FormField, Textarea, FormError, Checkbox, RadioGroup, Switch, and SearchInput accessibly', () => {
    const html = renderToStaticMarkup(
      <>
        <FormField htmlFor="ein" label="EIN" required error="Invalid EIN">
          <input id="ein" />
        </FormField>
        <Textarea id="note" label="Review note" error="Required" />
        <FormError id="e1">Bad value</FormError>
        <Checkbox id="ack" label="Acknowledge" description="Recorded" />
        <RadioGroup name="mode" legend="Mode" value="a" onChange={() => {}} options={[{ value: 'a', label: 'A' }]} />
        <Switch checked={true} onChange={() => {}} label="Enabled" />
        <SearchInput value="W-2" onChange={() => {}} onClear={() => {}} />
      </>,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="note-error"');
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Clear search"');
  });

  it('renders semantic status, alerts, headers, breadcrumbs, metric cards, and timelines without color-only signals', () => {
    const html = renderToStaticMarkup(
      <>
        <PageHeader eyebrow="Stage 10" title="Review" description="Human check" />
        <SectionHeader title="Queue" />
        <Breadcrumb items={[{ label: 'Home' }, { label: 'Review' }]} />
        <Badge tone="error">Blocked</Badge>
        <StatusIndicator tone="warning" label="Disputed" />
        <Alert tone="error" title="Unavailable">Try again</Alert>
        <Alert tone="info">Ready</Alert>
        <Notification tone="success" title="Saved" timestamp="2026-12-28T00:00:00Z" />
        <ResponsiveGrid cols={2}>
          <Card>
            <MetricCard label="Open cases" value={12} />
          </Card>
        </ResponsiveGrid>
        <AuditTimeline entries={[{ id: '1', timestamp: '2026-12-28', title: 'Fact certified', actor: 'acct' }]} />
      </>,
    );
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('Disputed');
    expect(html).toContain('role="alert"');
    expect(html).toContain('role="status"');
    expect(html).toContain('tabular-nums');
    expect(html).toContain('Fact certified');
  });

  it('renders Table, Tabs, ProgressIndicator, LoadingIndicator, and DocumentPreview', () => {
    const html = renderToStaticMarkup(
      <>
        <Table
          caption="Audit rows"
          columns={[{ key: 'amt', header: 'Amount', numeric: true, render: r => r.amt }]}
          rows={[{ id: 'r1', amt: '$100.00' }]}
        />
        <Tabs label="Case" items={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]} activeId="a" onChange={() => {}} />
        <ProgressIndicator label="Completion" value={150} max={100} />
        <LoadingIndicator label="Fetching" />
        <DocumentPreview fileName="w2.pdf" version={2} checksum="abc123" statusLabel="VERIFIED" />
      </>,
    );
    expect(html).toContain('<caption class="sr-only">Audit rows</caption>');
    expect(html).toContain('scope="col"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-valuenow="100"');
    expect(html).toContain('v2');
    expect(html).toContain('SHA-256: abc123');
  });
});
