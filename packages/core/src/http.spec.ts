import { describe, it, expect, vi } from 'vitest';
import {
  calculateExponentialBackoff,
  fetchWithRetry,
  parseRetryAfter,
  RequestPacer,
  resolveRateLimit,
  withJitter,
} from './http';

const noJitter = { requestJitterMs: 0 };

function response(status: number, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : 'body', { status, headers });
}

describe('fetchWithRetry', () => {
  it('成功したレスポンスはリトライせずに返す', async () => {
    const fetch = vi.fn().mockResolvedValue(response(200));
    const sleep = vi.fn().mockResolvedValue(undefined);

    const res = await fetchWithRetry('https://docs.stripe.com/a', undefined, {
      fetch,
      sleep,
      rateLimit: noJitter,
    });

    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('404 のようなリトライ対象外のステータスはそのまま返す', async () => {
    const fetch = vi.fn().mockResolvedValue(response(404));
    const sleep = vi.fn().mockResolvedValue(undefined);

    const res = await fetchWithRetry('https://docs.stripe.com/a', undefined, { fetch, sleep });

    expect(res.status).toBe(404);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('429 は Retry-After の秒数だけ待ってリトライする', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response(429, { 'Retry-After': '2' }))
      .mockResolvedValueOnce(response(200));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const onRetry = vi.fn();

    const res = await fetchWithRetry('https://docs.stripe.com/a', undefined, {
      fetch,
      sleep,
      onRetry,
      rateLimit: noJitter,
    });

    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(2000);
    expect(onRetry).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, waitMs: 2000, reason: 'HTTP 429' })
    );
  });

  it('5xx は指数バックオフでリトライし、上限に達したら最後のレスポンスを返す', async () => {
    const fetch = vi.fn().mockResolvedValue(response(503));
    const sleep = vi.fn().mockResolvedValue(undefined);

    const res = await fetchWithRetry('https://docs.stripe.com/a', undefined, {
      fetch,
      sleep,
      rateLimit: { ...noJitter, maxRetries: 2, backoffBaseMs: 100, backoffMaxMs: 150 },
    });

    expect(res.status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(call => call[0])).toEqual([100, 150]);
  });

  it('Retry-After が backoffMaxMs を超える場合は上限で切る', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response(429, { 'Retry-After': '120' }))
      .mockResolvedValueOnce(response(200));
    const sleep = vi.fn().mockResolvedValue(undefined);

    await fetchWithRetry('https://docs.stripe.com/a', undefined, {
      fetch,
      sleep,
      rateLimit: { ...noJitter, backoffMaxMs: 5000 },
    });

    expect(sleep).toHaveBeenCalledWith(5000);
  });

  it('ネットワークエラーはリトライし、上限に達したら投げる', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('network down'));
    const sleep = vi.fn().mockResolvedValue(undefined);

    await expect(
      fetchWithRetry('https://docs.stripe.com/a', undefined, {
        fetch,
        sleep,
        rateLimit: { ...noJitter, maxRetries: 1 },
      })
    ).rejects.toThrow('network down');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('ネットワークエラーの後に成功すればそのレスポンスを返す', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('reset'))
      .mockResolvedValueOnce(response(200));
    const sleep = vi.fn().mockResolvedValue(undefined);

    const res = await fetchWithRetry('https://docs.stripe.com/a', undefined, { fetch, sleep });

    expect(res.status).toBe(200);
  });
});

describe('parseRetryAfter', () => {
  it('秒数をミリ秒にする', () => {
    expect(parseRetryAfter('3')).toBe(3000);
  });

  it('HTTP 日付は現在時刻との差にする', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:10 GMT', now)).toBe(10000);
  });

  it('過去の日付・0・不正な値・未指定は undefined', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(parseRetryAfter('Wed, 31 Dec 2025 23:59:00 GMT', now)).toBeUndefined();
    expect(parseRetryAfter('0')).toBeUndefined();
    expect(parseRetryAfter('soon')).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});

describe('RequestPacer', () => {
  it('最初のリクエストでは待たず、2 回目以降は requestDelayMs だけ待つ', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const pacer = new RequestPacer(resolveRateLimit({ requestDelayMs: 1000, ...noJitter }), sleep);

    await pacer.wait();
    await pacer.wait();
    await pacer.wait();

    expect(sleep.mock.calls.map(call => call[0])).toEqual([1000, 1000]);
  });

  it('requestDelayMs が 0 なら待たない', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const pacer = new RequestPacer(resolveRateLimit({ requestDelayMs: 0, ...noJitter }), sleep);

    await pacer.wait();
    await pacer.wait();

    expect(sleep).not.toHaveBeenCalled();
  });
});

describe('helpers', () => {
  it('calculateExponentialBackoff は上限で切る', () => {
    expect(calculateExponentialBackoff(0, 1000, 30000)).toBe(1000);
    expect(calculateExponentialBackoff(3, 1000, 30000)).toBe(8000);
    expect(calculateExponentialBackoff(10, 1000, 30000)).toBe(30000);
  });

  it('withJitter は ±jitter/2 の範囲に収まり、負にならない', () => {
    expect(withJitter(1000, 500, () => 0)).toBe(750);
    expect(withJitter(1000, 500, () => 0.999999)).toBe(1249);
    expect(withJitter(100, 500, () => 0)).toBe(0);
  });
});
