'use strict';

const { loadRecap } = require('./recapLoader');

const ARTIST_THUMB = 'file:///C:/thumbs/artist-300.jpg';
const TRACK_THUMB = 'file:///C:/thumbs/track-300.jpg';
const ALBUM_THUMB = 'file:///C:/thumbs/album-300.jpg';

// Fake MediaMonkey object with spies on both thumbnail methods.
function fakeObject(props, cachedThumb) {
  return {
    ...props,
    getCachedThumb: jest.fn(typeof cachedThumb === 'function' ? cachedThumb : () => cachedThumb),
    getThumbAsync: jest.fn(() => 0),
  };
}

// Fake `app` whose getObject serves objects keyed by type ('artist:<name>', 'track:<id>', 'album:<id>').
function fakeApp(objects = {}, { reject = false, throwSync = false } = {}) {
  return {
    getObject: jest.fn((type, info) => {
      if (throwSync) throw new Error('native error');
      if (reject) return Promise.reject(new Error('native rejection'));
      const key = type === 'artist' ? `artist:${info.name}` : `${type}:${info.id}`;
      return Promise.resolve(objects[key] || null);
    }),
  };
}

function load(app, extraGlobals = {}) {
  return loadRecap(['helpers/recapImages.js'], { app, window: {}, ...extraGlobals });
}

describe('recapArtistImage', () => {
  test('returns the cached thumbnail of an artist in the library', async () => {
    const artist = fakeObject({ name: 'Queen' }, ARTIST_THUMB);
    const app = fakeApp({ 'artist:Queen': artist });
    const ctx = load(app);
    await expect(ctx.recapArtistImage('Queen', 120)).resolves.toBe(ARTIST_THUMB);
    expect(artist.getCachedThumb).toHaveBeenCalledWith(120, 120);
  });

  test('looks the artist up without creating it and without online search', async () => {
    const artist = fakeObject({ name: 'Queen' }, '');
    const app = fakeApp({ 'artist:Queen': artist });
    const ctx = load(app);
    await expect(ctx.recapArtistImage('  Queen  ', 200)).resolves.toBe('');
    expect(app.getObject).toHaveBeenCalledTimes(1);
    const [type, info] = app.getObject.mock.calls[0];
    expect(type).toBe('artist');
    expect(info).toEqual({ name: 'Queen', canCreateNew: false, canReturnEmpty: true });
    expect(artist.getThumbAsync).not.toHaveBeenCalled();
  });

  test('returns an empty string for an artist that is not in the library', async () => {
    const ctx = load(fakeApp({}));
    await expect(ctx.recapArtistImage('Nobody', 200)).resolves.toBe('');
  });

  test.each([['-'], [''], [null], [undefined], [42]])('maps the placeholder %p to an empty string', async (value) => {
    const artist = fakeObject({ name: 'Queen' }, value);
    const ctx = load(fakeApp({ 'artist:Queen': artist }));
    await expect(ctx.recapArtistImage('Queen', 200)).resolves.toBe('');
  });

  test.each([
    ['file:///C:/thumbs/a.jpg', true], ['C:\\thumbs\\a.jpg', true], ['d:/thumbs/a.jpg', true],
    ['\\\\server\\share\\a.jpg', true], ['data:image/png;base64,AAAA', true],
    ['https://tracker.example/a.png', false], ['http://x/a.jpg', false], ['javascript:alert(1)', false],
    ['data:text/html,<script>alert(1)</script>', false], ['thumbs/a.jpg', false],
  ])('only uses local pictures: %p -> %p', async (path, used) => {
    const artist = fakeObject({ name: 'Queen' }, path);
    const ctx = load(fakeApp({ 'artist:Queen': artist }));
    await expect(ctx.recapArtistImage('Queen', 200)).resolves.toBe(used ? path : '');
  });

  test('returns an empty string when getCachedThumb throws', async () => {
    const artist = fakeObject({ name: 'Queen' }, () => { throw new Error('boom'); });
    const ctx = load(fakeApp({ 'artist:Queen': artist }));
    await expect(ctx.recapArtistImage('Queen', 200)).resolves.toBe('');
  });

  test.each([
    ['rejects', { reject: true }],
    ['throws', { throwSync: true }],
  ])('returns an empty string when app.getObject %s', async (_label, options) => {
    const ctx = load(fakeApp({}, options));
    await expect(ctx.recapArtistImage('Queen', 200)).resolves.toBe('');
  });

  test('returns an empty string when app is missing', async () => {
    const ctx = loadRecap(['helpers/recapImages.js'], { window: {} });
    await expect(ctx.recapArtistImage('Queen', 200)).resolves.toBe('');
  });

  test.each([[''], ['   '], [null], [undefined], [12], [{}]])('bad name %p gives an empty string without a lookup', async (name) => {
    const app = fakeApp({});
    const ctx = load(app);
    await expect(ctx.recapArtistImage(name, 200)).resolves.toBe('');
    expect(app.getObject).not.toHaveBeenCalled();
  });

  test('uses recapLocalPromise when it is loaded', async () => {
    const artist = fakeObject({ name: 'Queen' }, ARTIST_THUMB);
    const recapLocalPromise = jest.fn((p) => p);
    const ctx = load(fakeApp({ 'artist:Queen': artist }), { recapLocalPromise });
    await expect(ctx.recapArtistImage('Queen', 200)).resolves.toBe(ARTIST_THUMB);
    expect(recapLocalPromise).toHaveBeenCalledTimes(1);
  });

  test('works together with recapData.js (window.localPromise)', async () => {
    const artist = fakeObject({ name: 'Queen' }, ARTIST_THUMB);
    const localPromise = jest.fn((p) => p);
    const ctx = loadRecap(['helpers/recapData.js', 'helpers/recapImages.js'], {
      app: fakeApp({ 'artist:Queen': artist }),
      window: { localPromise },
    });
    await expect(ctx.recapArtistImage('Queen', 200)).resolves.toBe(ARTIST_THUMB);
    expect(localPromise).toHaveBeenCalledTimes(1);
  });
});

describe('recapTrackImage', () => {
  test('returns the cached thumbnail of the track', async () => {
    const track = fakeObject({ id: 7, idalbum: 3 }, TRACK_THUMB);
    const app = fakeApp({ 'track:7': track });
    const ctx = load(app);
    await expect(ctx.recapTrackImage(7, 300)).resolves.toBe(TRACK_THUMB);
    expect(app.getObject).toHaveBeenCalledTimes(1);
    expect(app.getObject.mock.calls[0][1]).toEqual({ id: 7, canCreateNew: false, canReturnEmpty: true });
    expect(track.getThumbAsync).not.toHaveBeenCalled();
  });

  test("falls back to the album's cached thumbnail", async () => {
    const track = fakeObject({ id: 7, idalbum: 3, album: 'A Night at the Opera', albumArtist: 'Queen', artist: 'Queen' }, '-');
    const album = fakeObject({ id: 3 }, ALBUM_THUMB);
    const app = fakeApp({ 'track:7': track, 'album:3': album });
    const ctx = load(app);
    await expect(ctx.recapTrackImage(7, 300)).resolves.toBe(ALBUM_THUMB);
    expect(app.getObject.mock.calls[1]).toEqual([
      'album',
      { id: 3, name: 'A Night at the Opera', artist: 'Queen', canCreateNew: false, canReturnEmpty: true },
    ]);
    expect(track.getThumbAsync).not.toHaveBeenCalled();
    expect(album.getThumbAsync).not.toHaveBeenCalled();
  });

  test('returns an empty string when neither track nor album has a cached picture', async () => {
    const track = fakeObject({ id: 7, idalbum: 3 }, '');
    const album = fakeObject({ id: 3 }, '-');
    const ctx = load(fakeApp({ 'track:7': track, 'album:3': album }));
    await expect(ctx.recapTrackImage(7, 300)).resolves.toBe('');
  });

  test('does not look up an album when the track has none', async () => {
    const track = fakeObject({ id: 7, idalbum: 0 }, '');
    const app = fakeApp({ 'track:7': track });
    const ctx = load(app);
    await expect(ctx.recapTrackImage(7, 300)).resolves.toBe('');
    expect(app.getObject).toHaveBeenCalledTimes(1);
  });

  test('returns an empty string for an unknown song id', async () => {
    const ctx = load(fakeApp({}));
    await expect(ctx.recapTrackImage(99, 300)).resolves.toBe('');
  });

  test('returns an empty string when getCachedThumb throws on track and album', async () => {
    const boom = () => { throw new Error('boom'); };
    const track = fakeObject({ id: 7, idalbum: 3 }, boom);
    const album = fakeObject({ id: 3 }, boom);
    const ctx = load(fakeApp({ 'track:7': track, 'album:3': album }));
    await expect(ctx.recapTrackImage(7, 300)).resolves.toBe('');
  });

  test.each([
    ['rejects', { reject: true }],
    ['throws', { throwSync: true }],
  ])('returns an empty string when app.getObject %s', async (_label, options) => {
    const ctx = load(fakeApp({}, options));
    await expect(ctx.recapTrackImage(7, 300)).resolves.toBe('');
  });

  test.each([[0], [-1], [1.5], [NaN], [null], [undefined], ['abc'], [{}]])('bad id %p gives an empty string without a lookup', async (id) => {
    const app = fakeApp({});
    const ctx = load(app);
    await expect(ctx.recapTrackImage(id, 300)).resolves.toBe('');
    expect(app.getObject).not.toHaveBeenCalled();
  });

  test('accepts a numeric string id', async () => {
    const track = fakeObject({ id: 7 }, TRACK_THUMB);
    const ctx = load(fakeApp({ 'track:7': track }));
    await expect(ctx.recapTrackImage('7', 300)).resolves.toBe(TRACK_THUMB);
  });
});

describe('recapImageSize', () => {
  test.each([
    [120, 120],
    [99.6, 100],
    [5000, 1000],
    [0, 300],
    [-10, 300],
    [undefined, 300],
    ['abc', 300],
  ])('%p -> %p', (size, expected) => {
    const ctx = load(fakeApp({}));
    expect(ctx.recapImageSize(size)).toBe(expected);
  });
});
