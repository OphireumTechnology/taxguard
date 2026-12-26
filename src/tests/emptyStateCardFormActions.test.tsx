import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EmptyStateCard } from '../components/ui/EmptyStateCard';

describe('EmptyStateCard form actions', () => {
  it.each(['light', 'dark'] as const)('renders both %s actions as non-submit buttons', variant => {
    const markup = renderToStaticMarkup(
      <form>
        <EmptyStateCard
          title="No records"
          description="Try again"
          variant={variant}
          actionLabel="Retry"
          onAction={() => {}}
          secondaryActionLabel="Refresh"
          onSecondaryAction={() => {}}
        />
      </form>
    );
    const buttons = markup.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button).toContain('type="button"');
  });
});
