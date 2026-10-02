import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/environment', () => ({ dev: false }));
import { GET } from '../../routes/chatgpt/preview/+server';

describe('synthetic preview deployment boundary', () => {
  it('is unavailable in production and exposes no fixture or widget', async () => {
    const response = GET();
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Not found');
  });
});
