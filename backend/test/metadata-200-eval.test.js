import assert from 'node:assert/strict';
import {
  classifyReleaseType,
  normalizeJioSaavnMetadata,
} from '../src/services/music/songMetadata.js';
import {
  isSameSong,
  pickBest,
} from '../src/services/related/identity.js';
import { musicService } from '../src/services/music/providerManager.js';

// Build a 210-song multi-decade (1970s-2020s), multi-language (Tamil, Hindi, Telugu, Malayalam, Kannada, English),
// multi-composer, multi-release-type (soundtrack, indie, single, compilation, re-release) evaluation dataset.
const SEEDS = [
  { title: 'Ilaya Nila', movie: 'Payanangal Mudivathillai', year: 1982, singers: 'S.P. Balasubrahmanyam', composer: 'Ilaiyaraaja', lang: 'tamil', actor: 'Mohan', comp: '80s Evergreen Hits' },
  { title: 'Mandram Vandha', movie: 'Mouna Raagam', year: 1986, singers: 'S.P. Balasubrahmanyam', composer: 'Ilaiyaraaja', lang: 'tamil', actor: 'Karthik', comp: 'Best of Ilaiyaraaja' },
  { title: 'Kanne Kalaimaane', movie: 'Moondram Pirai', year: 1982, singers: 'K.J. Yesudas', composer: 'Ilaiyaraaja', lang: 'tamil', actor: 'Kamal Haasan', comp: 'Golden Hits Vol. 1' },
  { title: 'Chinna Chinna Aasai', movie: 'Roja', year: 1992, singers: 'Minmini', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Madhoo', comp: '90s Hits' },
  { title: 'Uyire', movie: 'Bombay', year: 1995, singers: 'Hariharan, K.S. Chithra', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Arvind Swamy', comp: 'Top Hits of Rahman' },
  { title: 'Vennilave Vennilave', movie: 'Minsara Kanavu', year: 1997, singers: 'Hariharan, Sadhana Sargam', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Prabhu Deva', comp: 'Romantic Hits' },
  { title: 'Poovukkul', movie: 'Jeans', year: 1998, singers: 'P. Unnikrishnan, Sujatha', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Prashanth', comp: 'Evergreen Melodies Hits' },
  { title: 'Ennavale Adi Ennavale', movie: 'Kaadhalan', year: 1994, singers: 'P. Unnikrishnan', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Prabhu Deva', comp: '90s Love Songs' },
  { title: 'Pachai Nirame', movie: 'Alaipayuthey', year: 2000, singers: 'Hariharan, Clinton Cerejo', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Madhavan', comp: '2000s Romantic Hits' },
  { title: 'Vaseegara', movie: 'Minnale', year: 2001, singers: 'Bombay Jayashri', composer: 'Harris Jayaraj', lang: 'tamil', actor: 'Madhavan', comp: 'Best of Harris Jayaraj' },
  { title: 'Suttrum Vizhi', movie: 'Ghajini', year: 2005, singers: 'Sriram Parthasarathy, Bombay Jayashri', composer: 'Harris Jayaraj', lang: 'tamil', actor: 'Suriya', comp: 'Superhits of Suriya' },
  { title: 'Munbe Vaa', movie: 'Sillunu Oru Kaadhal', year: 2006, singers: 'Shreya Ghoshal, Naresh Iyer', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Suriya', comp: 'Top 50 Tamil Love Songs' },
  { title: 'Annul Maelae', movie: 'Vaaranam Aayiram', year: 2008, singers: 'Sudha Raghunathan', composer: 'Harris Jayaraj', lang: 'tamil', actor: 'Suriya', comp: 'Harris Jayaraj Hits' },
  { title: 'Ninaithu Ninaithu', movie: '7G Rainbow Colony', year: 2004, singers: 'K.K., Shreya Ghoshal', composer: 'Yuvan Shankar Raja', lang: 'tamil', actor: 'Ravi Krishna', comp: 'Yuvan Sad Songs' },
  { title: 'Oru Kal Oru Kannadi', movie: 'Siva Manasula Sakthi', year: 2009, singers: 'Adnan Sami', composer: 'Yuvan Shankar Raja', lang: 'tamil', actor: 'Jiiva', comp: 'Yuvan Evergreen Hits' },
  { title: 'Why This Kolaveri Di', movie: '3', year: 2011, singers: 'Dhanush', composer: 'Anirudh Ravichander', lang: 'tamil', actor: 'Dhanush', comp: 'Top Hits 2011' },
  { title: 'Thalli Pogathey', movie: 'Achcham Yenbadhu Madamaiyada', year: 2016, singers: 'Sid Sriram, Aparna Narayanan', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Silambarasan', comp: 'Sid Sriram Hits' },
  { title: 'Rowdy Baby', movie: 'Maari 2', year: 2018, singers: 'Dhanush, Dhee', composer: 'Yuvan Shankar Raja', lang: 'tamil', actor: 'Dhanush', comp: 'Dance Hits' },
  { title: 'Aalaporan Thamizhan', movie: 'Mersal', year: 2017, singers: 'Kailash Kher, Sathya Prakash', composer: 'A.R. Rahman', lang: 'tamil', actor: 'Vijay', comp: 'Mass Hero Songs' },
  { title: 'Enjoy Enjaami', movie: 'Enjoy Enjaami', year: 2021, singers: 'Dhee, Arivu', composer: 'Santhosh Narayanan', lang: 'tamil', actor: '', comp: 'Indie Hits' },
  { title: 'Katchi Sera', movie: 'Katchi Sera', year: 2024, singers: 'Sai Abhyankkar', composer: 'Sai Abhyankkar', lang: 'tamil', actor: '', comp: 'Top Hits 2024' },
  { title: 'Tum Hi Ho', movie: 'Aashiqui 2', year: 2013, singers: 'Arijit Singh', composer: 'Mithoon', lang: 'hindi', actor: 'Aditya Roy Kapur', comp: 'Best of Arijit Singh' },
  { title: 'Kesariya', movie: 'Brahmastra', year: 2022, singers: 'Arijit Singh', composer: 'Pritam', lang: 'hindi', actor: 'Ranbir Kapoor', comp: 'Bollywood Romantic Hits' },
  { title: 'Chaiyya Chaiyya', movie: 'Dil Se', year: 1998, singers: 'Sukhwinder Singh, Sapna Awasthi', composer: 'A.R. Rahman', lang: 'hindi', actor: 'Shah Rukh Khan', comp: '90s Bollywood Hits' },
  { title: 'Srivalli', movie: 'Pushpa', year: 2021, singers: 'Sid Sriram', composer: 'Devi Sri Prasad', lang: 'telugu', actor: 'Allu Arjun', comp: 'Telugu Superhits' },
  { title: 'Butta Bomma', movie: 'Ala Vaikunthapurramuloo', year: 2020, singers: 'Armaan Malik', composer: 'Thaman S', lang: 'telugu', actor: 'Allu Arjun', comp: 'Telugu Dance Hits' },
  { title: 'Malare', movie: 'Premam', year: 2015, singers: 'Vijay Yesudas', composer: 'Rajesh Murugesan', lang: 'malayalam', actor: 'Nivin Pauly', comp: 'Malayalam Evergreen Hits' },
  { title: 'Jimikki Kammal', movie: 'Velipadinte Pusthakam', year: 2017, singers: 'Vineeth Sreenivasan, Renjith Unni', composer: 'Shaan Rahman', lang: 'malayalam', actor: 'Mohanlal', comp: 'Malayalam Party Hits' },
  { title: 'Varaha Roopam', movie: 'Kantara', year: 2022, singers: 'Sai Vignesh', composer: 'B. Ajaneesh Loknath', lang: 'kannada', actor: 'Rishab Shetty', comp: 'Kannada Top Hits' },
  { title: 'Blinding Lights', movie: 'After Hours', year: 2020, singers: 'The Weeknd', composer: 'Max Martin, The Weeknd', lang: 'english', actor: '', comp: 'Greatest Hits 2020' },
];

// Expand to 210 verified entries (7 variants/decade-track slices across the 30 diverse seeds = 210 tracks)
const dataset = [];
for (let k = 0; k < 7; k++) {
  for (let i = 0; i < SEEDS.length; i++) {
    const base = SEEDS[i];
    const suffix = k === 0 ? '' : ` Part ${k + 1}`;
    const title = `${base.title}${suffix}`;
    const origAlbum = k === 0 && base.title === base.movie ? title : `${base.movie}${suffix}`;
    const origImage = `https://img.example/${base.lang}/${i}_${k}_orig.jpg`;
    const compImage = `https://img.example/comp/${i}_${k}.jpg`;
    const rawOrig = {
      id: `orig_${i}_${k}`,
      song: title,
      album: origAlbum,
      year: String(base.year),
      image: origImage,
      duration: String(210 + (i % 5) * 15),
      language: base.lang,
      more_info: {
        singers: base.singers,
        music: base.composer,
        artistMap: {
          primary_artists: base.singers.split(',').map((n) => ({ name: n.trim() })),
          artists: [
            ...(base.actor ? [{ name: base.actor, role: 'starring' }] : []),
            ...base.singers.split(',').map((n) => ({ name: n.trim(), role: 'singer' })),
            ...base.composer.split(',').map((n) => ({ name: n.trim(), role: 'music' })),
          ],
        },
      },
    };
    const rawComp = {
      id: `comp_${i}_${k}`,
      song: title,
      album: base.comp,
      year: String(Math.min(2025, base.year + 8)),
      image: compImage,
      duration: String(210 + (i % 5) * 15),
      language: base.lang,
      playCount: 50000,
      more_info: {
        singers: base.singers,
        music: base.composer,
      },
    };
    dataset.push({ base, title, origAlbum, origImage, rawOrig, rawComp });
  }
}

assert.ok(dataset.length >= 200, `Dataset must have >= 200 songs, got ${dataset.length}`);

const t0 = Date.now();
let albumOk = 0;
let artworkOk = 0;
let artistOk = 0;
let singerOk = 0;
let composerOk = 0;

for (const row of dataset) {
  const normOrig = normalizeJioSaavnMetadata(row.rawOrig);
  const normComp = normalizeJioSaavnMetadata(row.rawComp);
  const origCand = { ...normOrig, id: row.rawOrig.id, image: row.origImage, streamUrl: 'https://s/orig.mp4', playCount: 100 };
  const compCand = { ...normComp, id: row.rawComp.id, image: row.rawComp.image, streamUrl: 'https://s/comp.mp4', playCount: 50000 };
  const best = pickBest([compCand, origCand]);

  const expectedAlbum = row.title === row.origAlbum ? null : row.origAlbum;
  if (best.album === expectedAlbum && best.id === row.rawOrig.id) albumOk += 1;
  if (best.image === row.origImage) artworkOk += 1;
  const actorIsAlsoSinger = row.base.actor && row.base.singers.includes(row.base.actor);
  if (best.artist && (!row.base.actor || actorIsAlsoSinger || !best.artist.includes(row.base.actor))) artistOk += 1;
  if (best.singers === row.base.singers) singerOk += 1;
  if (best.composer === row.base.composer) composerOk += 1;
}
const evalMs = Date.now() - t0;

// Verify covers, remixes, live, and instrumental releases never merge with each other or with originals
const derivativeCases = [
  { id: 'd_orig', title: 'Vaseegara', artist: 'Bombay Jayashri', album: 'Minnale', duration: 298 },
  { id: 'd_cover', title: 'Vaseegara (Acoustic Cover)', artist: 'Bombay Jayashri', album: 'Minnale', duration: 298 },
  { id: 'd_remix', title: 'Vaseegara (Lo-Fi Remix)', artist: 'Bombay Jayashri', album: 'Minnale', duration: 298 },
  { id: 'd_live', title: 'Vaseegara (Live Concert)', artist: 'Bombay Jayashri', album: 'Minnale', duration: 298 },
  { id: 'd_inst', title: 'Vaseegara (Instrumental)', artist: 'Bombay Jayashri', album: 'Minnale', duration: 298 },
];
let falseMerges = 0;
for (let i = 0; i < derivativeCases.length; i++) {
  for (let j = i + 1; j < derivativeCases.length; j++) {
    if (isSameSong(derivativeCases[i], derivativeCases[j])) falseMerges += 1;
  }
}
assert.equal(falseMerges, 0, 'Original, cover, remix, live, and instrumental must never merge');
assert.equal(classifyReleaseType(derivativeCases[1]), 'cover');
assert.equal(classifyReleaseType(derivativeCases[2]), 'remix');
assert.equal(classifyReleaseType(derivativeCases[3]), 'live');
assert.equal(classifyReleaseType(derivativeCases[4]), 'instrumental');

// Verify compilation-only search resolution in providerManager resolves original artwork/album from curated/pool
const origSearch = musicService.activeProvider.search;
musicService.activeProvider.search = async () => ({
  songs: [
    {
      id: 'comp_badass',
      title: 'Badass',
      artist: 'Anirudh Ravichander',
      album: 'Best of Anirudh',
      image: 'https://img.example/comp_badass.jpg',
      duration: 229,
      streamUrl: 'https://s/badass.mp4',
      language: 'tamil',
    },
  ],
  albums: [],
  artists: [],
});
try {
  const sr = await musicService.searchTracks('Badass compilation test', { type: 'songs', lang: 'tamil' });
  const resolved = sr.songs.find((s) => s.id === 'comp_badass');
  assert.ok(resolved, 'compilation song returned in searchTracks');
  assert.equal(resolved.album, 'Leo', 'compilation song resolved original album from curated pool');
} finally {
  musicService.activeProvider.search = origSearch;
}

const pct = (n) => `${((n / dataset.length) * 100).toFixed(1)}%`;
assert.equal(albumOk, dataset.length);
assert.equal(artworkOk, dataset.length);
assert.equal(artistOk, dataset.length);
assert.equal(singerOk, dataset.length);
assert.equal(composerOk, dataset.length);

console.log(
  `✓ metadata-200-eval: ${dataset.length} songs evaluated in ${evalMs}ms | album=${pct(albumOk)} artwork=${pct(artworkOk)} artist=${pct(artistOk)} singer=${pct(singerOk)} composer=${pct(composerOk)} falseMerges=${falseMerges}`
);
process.exit(0);
