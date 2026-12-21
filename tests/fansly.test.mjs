import test from 'node:test';
import assert from 'node:assert/strict';
import plugin, { meta } from '../src/fansly.js';
import { createHost, context } from './helpers.mjs';

const OFFER = '990982399313588224';
const POST = '990982399821115393';
const ACCOUNT = '978160778249003008';
const AM = {
  id: OFFER, access: true, deleted: false, accountId: ACCOUNT,
  media: {
    id: '990893240985071616', type: 2, mimetype: 'video/mp4', flags: 6,
    locations: [{ location: 'https://cdn3.fansly.com/' + ACCOUNT + '/video.mp4?token=1' }],
    variants: [{ type: 1, locations: [{ location: 'https://cdn3.fansly.com/' + ACCOUNT + '/cover.jpeg?token=2' }] }]
  }
};
const S1 = { id: '991394869429686272', mediaOfferId: OFFER, correlationId: POST, mediaType: 2, postTags: [{ tag: 'sweden' }, { tag: 'denmark' }] };
const P1 = { id: POST, content: 'Test post title' };
const A1 = { id: ACCOUNT, username: 'tester', displayName: 'Tester' };

function hostFor(routes, options) {
  const { host, requests } = createHost(request => {
    for (const [pattern, handler] of routes) if (pattern.test(request.url)) return handler(new URL(request.url), request);
    throw new Error('Unexpected upstream: ' + request.url);
  }, options);
  return { host, requests };
}
const json = body => ({ data: body, status: 200, headers: {} });
const ok = response => json({ success: true, response });
const version = ok({ ts: Date.now() });
const device = ok('991394777662513152');
const suggestions = ok({ mediaOfferSuggestions: [S1], aggregationData: { accountMedia: [AM], posts: [P1], accounts: [A1] } });

test('meta declares identity and domains', () => {
  assert.equal(meta.id, 'zhenguojian.fansly');
  assert.equal(meta.version, '0.6.22');
  assert.equal(meta.protocol, 1);
  assert.deepEqual(meta.linkDomains, ['fansly.com', 'www.fansly.com']);
});

test('home fetches recommend section with client headers', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/versioning/, () => version],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/device\/id/, () => device],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/contentdiscovery\/media\/suggestionsnew/, () => suggestions]
  ]);
  const source = plugin(host);
  const result = await source.home.getSections({}, context());
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, 'recommend');
  assert.equal(result.items[0].items[0].title, 'Test post title');
  assert.equal(result.items[0].items[0].tags[0], 'sweden');
  const feedRequest = requests[2];
  assert.equal(feedRequest.headers['fansly-client-id'], '991394777662513152');
  assert.match(feedRequest.headers['fansly-client-check'], /^[0-9a-f]+$/);
  assert.match(feedRequest.headers['fansly-client-ts'], /^[0-9]+$/);
});

test('section pagination advances the cursor', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/versioning/, () => version],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/device\/id/, () => device],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/contentdiscovery\/media\/suggestionsnew/, () => suggestions]
  ]);
  const source = plugin(host);
  const result = await source.home.listSection({ sectionId: 'recommend', cursor: JSON.stringify({ after: '991394869429686272' }) }, context());
  assert.match(requests[2].url, /after=991394869429686272/);
  assert.deepEqual(JSON.parse(result.next), { after: S1.id, tagIds: '', action: 'home' });
});

test('search resolves a tag then lists its media', async () => {
  const { host, requests } = hostFor([
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/versioning/, () => version],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/device\/id/, () => device],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/search\/mediaoffersuggestiontags/, () => ok({ searchResults: { mediaOfferSuggestionTags: [{ id: '436275047410180099', tag: 'Sweden', label: 'Sweden' }] } })],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/contentdiscovery\/media\/suggestionsnew/, () => suggestions]
  ]);
  const source = plugin(host);
  const result = await source.search.search({ query: 'sweden' }, context());
  assert.match(requests[3].url, /tagIds=436275047410180099/);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, OFFER);
});

test('detail reads cached title, tags and credits', async () => {
  const storage = { media: JSON.stringify({ [OFFER]: { id: OFFER, fetchedAt: 1, preview: { title: 'Cached title', tags: ['sweden'], cover: { url: 'https://cdn3.fansly.com/cover.jpeg' } }, uploader: 'tester', access: true, paid: false, sensitive: false, media: { location: AM.media.locations[0].location } } }) };
  const { host, requests } = hostFor([
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/versioning/, () => version],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/device\/id/, () => device],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/account\/media/, () => ok([AM])]
  ], { storage });
  const source = plugin(host);
  const detail = await source.media.getDetail({ id: OFFER }, context());
  assert.equal(requests[2].url, 'https://apiv3.fansly.com/api/v1/account/media?ids=' + OFFER + '&ngsw-bypass=true');
  assert.equal(detail.title, 'Cached title');
  assert.deepEqual(detail.tags, ['sweden']);
  assert.deepEqual(detail.credits, [{ role: 'uploader', name: 'tester' }]);
  assert.equal(detail.playlists[0].episodes[0].id, OFFER);
});

test('playback returns the MP4 with a Referer', async () => {
  const { host } = hostFor([
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/versioning/, () => version],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/device\/id/, () => device],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/account\/media/, () => ok([AM])]
  ]);
  const source = plugin(host);
  const result = await source.media.resolvePlayback({ episodeId: OFFER }, context());
  assert.equal(result.streams.length, 1);
  assert.equal(result.streams[0].format, 'progressive');
  assert.equal(result.streams[0].headers.Referer, 'https://fansly.com/');
});

test('paid media is reported as locked', async () => {
  const paid = { ...AM, access: false };
  const { host } = hostFor([
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/versioning/, () => version],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/device\/id/, () => device],
    [/^https:\/\/apiv3\.fansly\.com\/api\/v1\/account\/media/, () => ok([paid])]
  ]);
  const source = plugin(host);
  await assert.rejects(source.media.resolvePlayback({ episodeId: OFFER }, context()), /訂閱或購買/);
});

test('matchUrl maps media pages', () => {
  const { host } = hostFor([]);
  const source = plugin(host);
  assert.deepEqual(source.media.matchUrl({ url: 'https://fansly.com/media/' + OFFER }), { mediaId: OFFER });
  assert.equal(source.media.matchUrl({ url: 'https://fansly.com/post/' + POST }), null);
  assert.equal(source.media.matchUrl({ url: 'https://example.com/media/' + OFFER }), null);
});
