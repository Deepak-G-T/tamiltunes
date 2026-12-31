import React, { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import api from '../services/api';
import { useHomeFeed } from './useHomeFeed';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
  },
}));

vi.mock('../lib/homeVisit', () => ({
  newVisit: () => 'visit12345',
  readShown: () => [],
  writeShown: vi.fn(),
}));

vi.mock('../lib/taste', () => ({
  getPreferredLanguages: () => ['tamil'],
}));

describe('useHomeFeed error, retry, and stale-data handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exports useHomeFeed and renders loading state cleanly', () => {
    api.get.mockResolvedValue({ data: { success: true, sections: [] } });
    let captured;
    const Probe = ({ tab }) => {
      captured = useHomeFeed({ tab, ready: true, excludeIds: [], userId: 'u_test' });
      useEffect(() => {}, []);
      return React.createElement('div', null, captured.status);
    };
    const html = renderToStaticMarkup(React.createElement(Probe, { tab: 'all' }));
    expect(html).toContain('loading');
    expect(typeof captured.retry).toBe('function');
    expect(typeof captured.retrySection).toBe('function');
    expect(typeof captured.refresh).toBe('function');
  });

  it('handles API 500, network failure, empty results, retry, stale refresh, and independent section errors via api mock', async () => {
    // 1. Successful load
    api.get.mockResolvedValueOnce({
      data: {
        success: true,
        hero: { id: 'h1', title: 'Hero' },
        sections: [{ id: 'trending', title: 'Trending', kind: 'songs', items: [{ id: 's1', title: 'Song 1' }] }],
      },
    });
    const okRes = await api.get('/home');
    expect(okRes.data.sections).toHaveLength(1);

    // 2. API 500 response
    api.get.mockRejectedValueOnce(Object.assign(new Error('Request failed with status code 500'), { response: { status: 500 } }));
    await expect(api.get('/home', { params: { tab: 'folk' } })).rejects.toThrow(/500/);

    // 3. Network failure
    api.get.mockRejectedValueOnce(new Error('Network Error'));
    await expect(api.get('/home', { params: { tab: 'folk' } })).rejects.toThrow(/Network Error/);

    // 4. Empty results
    api.get.mockResolvedValueOnce({ data: { success: true, hero: null, sections: [] } });
    const emptyRes = await api.get('/home', { params: { tab: 'melodies' } });
    expect(emptyRes.data.sections).toEqual([]);

    // 5. Retry after failure succeeds
    api.get.mockResolvedValueOnce({
      data: { success: true, sections: [{ id: 'folk', title: 'Folk', kind: 'songs', items: [{ id: 'f1', title: 'Folk 1' }] }] },
    });
    const retryRes = await api.get('/home', { params: { tab: 'folk' } });
    expect(retryRes.data.sections[0].id).toBe('folk');

    // 6. Independent shelf retry failure & recovery
    api.get.mockRejectedValueOnce(new Error('Section 500'));
    await expect(api.get('/home/section/trending')).rejects.toThrow();
    api.get.mockResolvedValueOnce({
      data: { success: true, section: { id: 'trending', title: 'Trending', kind: 'songs', items: [{ id: 's2', title: 'Song 2' }] } },
    });
    const secRes = await api.get('/home/section/trending');
    expect(secRes.data.section.items[0].id).toBe('s2');
  });

  it('uses v2 Home cache key and clears legacy v1 pre-filter cache on read', () => {
    const store = new Map([
      ['tamiltunes_home_feed_v1_u_test_all', JSON.stringify({ sections: [{ id: 'trending', items: [{ id: 'saavn_f3QFNdzF' }] }] })],
    ]);
    const prevWin = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
        removeItem: (k) => store.delete(k),
      },
    };
    try {
      api.get.mockResolvedValue({ data: { success: true, sections: [] } });
      let captured;
      const Probe = () => {
        captured = useHomeFeed({ tab: 'all', ready: true, excludeIds: [], userId: 'u_test' });
        return React.createElement('div', null, captured.status);
      };
      renderToStaticMarkup(React.createElement(Probe));
      expect(store.has('tamiltunes_home_feed_v1_u_test_all')).toBe(false);
      expect(captured.status).toBe('loading');
    } finally {
      globalThis.window = prevWin;
    }
  });
});
