import { describe, it, expect } from 'vitest';
import { parseStripeChangelog } from './changelog';

describe('parseStripeChangelog', () => {
  it('空文字列は空配列', () => {
    expect(parseStripeChangelog('')).toEqual([]);
  });
});
