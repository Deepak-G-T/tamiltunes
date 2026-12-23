# TamilTune — Automatic Home Feed & Personalized Recommendations

## 1. Implemented Home Sections
1. `Continue Listening`
2. `Recently Played`
3. `Made for You`
4. `Your Daily Mix` (`Daily Mix 2`, `Daily Mix 3` when enough seeds exist)
5. `Discover Weekly`
6. `Because You Listened To <Artist>`
7. `Based on Your Listening`
8. `Video Songs`
9. `Trending Now`
10. `New Tamil Releases`
11. `Popular Artists`
12. `Trending Albums`
13. `Tamil Love Songs`
14. `Tamil Gana Hits`
15. `90s and 2000s Classics`
16. `Hidden Gems`
17. `Recommended Playlists`
18. `Rediscover Old Favourites`

## 2. Recommendation Algorithm
- **Listening Preferences (`40%`)**: Normalizes favorite tracks, play counts, completion ratios, preferred genres/moods, preferred release years, and IST time-of-day patterns.
- **Related Artists & Composers (`20%`)**: Matches singers and music directors/composers from user history, favorites, and saved playlists.
- **Trending Music (`15%`)**: Rewards tracks gaining unique listeners, meaningful plays (>=30s or completed), favorites, playlist additions, completion rates, and recent growth with exponential time decay (`halfLifeHours = 72`) and a per-user anti-spam cap (`maxPlaysPerUser = 3`).
- **New Releases (`15%`)**: Prioritizes verified recent release years/dates sorted newest first, excluding compilations.
- **Discovery & Hidden Gems (`10%`)**: Boosts unplayed, non-skipped tracks and older favorites (`> 21` days since last play) for controlled rediscovery.
- **Skip Penalty**: Recently skipped tracks (`listenedSec < 20`, not completed) receive a `0.2x` score multiplier.

## 3. Refresh Schedule (Configurable via Environment Variables)
| Section / Layer | Env Variable | Default Interval |
| :--- | :--- | :--- |
| Trending Now | `HOME_REFRESH_TRENDING_MS` | 30 minutes |
| New Tamil Releases | `HOME_REFRESH_NEW_MS` | 2 hours |
| Popular Artists | `HOME_REFRESH_ARTISTS_MS` | 6 hours |
| Trending Albums | `HOME_REFRESH_ALBUMS_MS` | 6 hours |
| Personalized Recommendations | `HOME_REFRESH_PERSONALIZED_MS` | 4 hours |
| Your Daily Mix | `HOME_REFRESH_DAILY_MIX_MS` | Daily (IST `UTC+05:30`) |
| Discover Weekly | `HOME_REFRESH_DISCOVER_WEEKLY_MS` | Weekly (IST `UTC+05:30`) |
| Recently Played | — | Immediate after listening |
| Response Cache TTL / SWR Grace | `HOME_FEED_TTL_MS` / `HOME_FEED_STALE_GRACE_MS` | 3 minutes / 12 hours |
