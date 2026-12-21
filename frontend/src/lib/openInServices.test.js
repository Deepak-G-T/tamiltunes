import { describe, it, expect } from 'vitest';
import { buildOpenLinks, buildSearchTerm } from './openInServices';

describe('openInServices', () => {
  it('joins title and artist and tidies spaces', () => {
    expect(buildSearchTerm({ title: ' Vaathi  Coming ', artist: 'Anirudh' })).toBe('Vaathi Coming Anirudh');
  });
  it('returns no links without a title or artist', () => {
    expect(buildOpenLinks({})).toEqual([]);
  });
  it('builds encoded search links for the three services', () => {
    const links = buildOpenLinks({ title: 'Kuthu & Beat', artist: 'A.R. Rahman' });
    expect(links.map((l) => l.id)).toEqual(['spotify', 'youtube-music', 'apple-music']);
    expect(links[0].url).toBe('https://open.spotify.com/search/Kuthu%20%26%20Beat%20A.R.%20Rahman');
    links.forEach((l) => expect(l.url.startsWith('https://')).toBe(true));
  });
});
