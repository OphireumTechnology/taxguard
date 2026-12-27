import { describe, expect, it } from 'vitest';
import { escapeHtml } from '../public-v2/assistant/PublicV2AssistantPage';

describe('print window of the public assistant', () => {
  it('shows markup as text', () => {
    const html = escapeHtml(`<img src=x onerror="alert('x')"> & more`);
    expect(html).not.toMatch(/[<>"']/);
    expect(html).toBe('&#60;img src=x onerror=&#34;alert(&#39;x&#39;)&#34;&#62; &#38; more');
  });
});
