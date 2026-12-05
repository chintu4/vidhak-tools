import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {
  parseSocialUrl,
  extractCoversFromHtml,
  isAllowedImageHost,
} from '../worker/index.js';

test('parseSocialUrl parses Instagram Reels, posts, and missing protocol', () => {
  const reel = parseSocialUrl('https://www.instagram.com/reel/CxYz123_Ab/?igsh=abc');
  assert.equal(reel.ok, true);
  assert.equal(reel.platform, 'instagram');
  assert.equal(reel.kind, 'reel');
  assert.equal(reel.id, 'CxYz123_Ab');
  assert.equal(reel.canonicalUrl, 'https://www.instagram.com/reel/CxYz123_Ab/');

  const reelsPlural = parseSocialUrl('instagram.com/reels/AbC999/');
  assert.equal(reelsPlural.ok, true);
  assert.equal(reelsPlural.kind, 'reel');
  assert.equal(reelsPlural.id, 'AbC999');

  const post = parseSocialUrl('https://www.instagram.com/p/Post123/');
  assert.equal(post.ok, true);
  assert.equal(post.kind, 'post');
  assert.equal(post.id, 'Post123');
});

test('parseSocialUrl parses Facebook Reels, share/r, watch, and fb.watch', () => {
  const fbReel = parseSocialUrl('https://www.facebook.com/reel/123456789012345/');
  assert.equal(fbReel.ok, true);
  assert.equal(fbReel.platform, 'facebook');
  assert.equal(fbReel.kind, 'reel');
  assert.equal(fbReel.id, '123456789012345');

  const fbShare = parseSocialUrl('https://www.facebook.com/share/r/AbCdEf123/');
  assert.equal(fbShare.ok, true);
  assert.equal(fbShare.platform, 'facebook');
  assert.equal(fbShare.kind, 'reel');
  assert.equal(fbShare.id, 'AbCdEf123');

  const fbWatch = parseSocialUrl('https://fb.watch/xyz123/');
  assert.equal(fbWatch.ok, true);
  assert.equal(fbWatch.platform, 'facebook');
  assert.equal(fbWatch.kind, 'watch');
  assert.equal(fbWatch.id, 'xyz123');
});

test('parseSocialUrl rejects empty, invalid, and unsupported URLs', () => {
  assert.equal(parseSocialUrl('').ok, false);
  assert.equal(parseSocialUrl('   ').ok, false);
  assert.equal(parseSocialUrl('not a url').ok, false);
  assert.equal(parseSocialUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ').ok, false);
});

test('extractCoversFromHtml extracts Instagram OG, image_versions2, and embed covers', () => {
  const html = `
    <html>
      <head>
        <meta property="og:title" content="Creator Reel Title &amp; More" />
        <meta property="og:image" content="https://scontent.cdninstagram.com/v/cover1.jpg?a=1&amp;b=2" />
      </head>
      <body>
        <script>
          {"owner":{"username":"vidhak_creator"},"image_versions2":{"candidates":[{"width":1080,"height":1920,"url":"https:\\/\\/scontent.cdninstagram.com\\/v\\/cover2.jpg?x=1\\u0026y=2"}]}}
        </script>
      </body>
    </html>
  `;
  const res = extractCoversFromHtml(html, 'instagram');
  assert.equal(res.title, 'Creator Reel Title & More');
  assert.equal(res.author, '@vidhak_creator');
  assert.equal(res.covers.length, 2);
  assert.equal(res.covers[0].url, 'https://scontent.cdninstagram.com/v/cover1.jpg?a=1&b=2');
  assert.equal(res.covers[1].url, 'https://scontent.cdninstagram.com/v/cover2.jpg?x=1&y=2');
  assert.equal(res.covers[1].width, 1080);
  assert.equal(res.covers[1].height, 1920);
});

test('extractCoversFromHtml extracts Facebook preferred_thumbnail and deduplicates', () => {
  const html = `
    <html>
      <head>
        <meta property="og:image" content="https://scontent.xx.fbcdn.net/v/thumb.jpg?oe=1&amp;oh=2" />
      </head>
      <script>
        {"preferred_thumbnail":{"image":{"uri":"https:\\/\\/scontent.xx.fbcdn.net\\/v\\/thumb.jpg?oe=1\\u0026oh=2"}},"thumbnailUrl":"https:\\/\\/scontent.xx.fbcdn.net\\/v\\/thumb_hd.jpg"}
      </script>
    </html>
  `;
  const res = extractCoversFromHtml(html, 'facebook');
  assert.equal(res.covers.length, 2);
  assert.equal(res.covers[0].url, 'https://scontent.xx.fbcdn.net/v/thumb.jpg?oe=1&oh=2');
  assert.equal(res.covers[1].url, 'https://scontent.xx.fbcdn.net/v/thumb_hd.jpg');
});

test('isAllowedImageHost permits Meta CDNs and blocks SSRF hosts', () => {
  assert.equal(isAllowedImageHost('scontent.cdninstagram.com'), true);
  assert.equal(isAllowedImageHost('scontent-maa2-1.xx.fbcdn.net'), true);
  assert.equal(isAllowedImageHost('lookaside.fbsbx.com'), true);
  assert.equal(isAllowedImageHost('notfbcdn.net'), false);
  assert.equal(isAllowedImageHost('127.0.0.1'), false);
  assert.equal(isAllowedImageHost('localhost'), false);
});

test('Worker redirects /t to /t/ and validates API requests', async () => {
  const redirectRes = await worker.fetch(new Request('https://vidhak.com/t'));
  assert.equal(redirectRes.status, 301);
  assert.equal(redirectRes.headers.get('Location'), 'https://vidhak.com/t/');

  const badExtract = await worker.fetch(
    new Request('https://vidhak.com/t/api/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/foo' }),
    })
  );
  assert.equal(badExtract.status, 400);

  const badImgHost = await worker.fetch(
    new Request('https://vidhak.com/t/api/image?url=https://evil.com/x.jpg')
  );
  assert.equal(badImgHost.status, 403);
});
