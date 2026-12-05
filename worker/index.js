const INSTAGRAM_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
  'www.instagr.am',
]);

const FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'mbasic.facebook.com',
  'web.facebook.com',
  'fb.watch',
  'www.fb.watch',
  'fb.com',
  'www.fb.com',
]);

export function parseSocialUrl(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') {
    return { ok: false, error: 'Please paste a Facebook or Instagram URL.' };
  }

  let trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please paste a Facebook or Instagram URL.' };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Check the link and try again.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTP/HTTPS links are supported.' };
  }

  const host = parsed.hostname.toLowerCase();

  if (INSTAGRAM_HOSTS.has(host)) {
    const match = parsed.pathname.match(/^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
    const kind = match ? match[1].toLowerCase() : 'post';
    const shortcode = match ? match[2] : null;
    const normalizedKind = kind === 'reels' ? 'reel' : kind === 'p' ? 'post' : kind;
    const urlSegment = normalizedKind === 'reel' ? 'reel' : normalizedKind === 'tv' ? 'tv' : 'p';
    const canonicalUrl = shortcode
      ? `https://www.instagram.com/${urlSegment}/${shortcode}/`
      : parsed.toString();

    return {
      ok: true,
      platform: 'instagram',
      kind: normalizedKind,
      id: shortcode,
      canonicalUrl,
    };
  }

  if (FACEBOOK_HOSTS.has(host)) {
    let kind = 'video';
    let id = null;

    const reelMatch = parsed.pathname.match(/\/reel\/([A-Za-z0-9_-]+)/i);
    const shareMatch = parsed.pathname.match(/\/share\/([rvp])\/([A-Za-z0-9_-]+)/i);
    const videosMatch = parsed.pathname.match(/\/videos\/(?:[^/]+\/)?(\d+)/i);
    const watchId = parsed.searchParams.get('v');

    if (reelMatch) {
      kind = 'reel';
      id = reelMatch[1];
    } else if (shareMatch) {
      kind = shareMatch[1].toLowerCase() === 'r' ? 'reel' : 'share';
      id = shareMatch[2];
    } else if (videosMatch) {
      kind = 'video';
      id = videosMatch[1];
    } else if (watchId) {
      kind = 'video';
      id = watchId;
    } else if (host.includes('fb.watch')) {
      kind = 'watch';
      id = parsed.pathname.replace(/^\/+|\/+$/g, '') || null;
    }

    return {
      ok: true,
      platform: 'facebook',
      kind,
      id,
      canonicalUrl: parsed.toString(),
    };
  }

  return {
    ok: false,
    error: 'Unsupported domain. Currently supports Facebook and Instagram Reels, videos, and posts.',
  };
}

export function decodeEscapedUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u003D/gi, '=')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim();
}

export function decodeHtmlEntities(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

export function isAllowedImageHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  const h = hostname.toLowerCase();
  return (
    h === 'fbcdn.net' ||
    h.endsWith('.fbcdn.net') ||
    h === 'cdninstagram.com' ||
    h.endsWith('.cdninstagram.com') ||
    h === 'fbsbx.com' ||
    h.endsWith('.fbsbx.com') ||
    h === 'instagram.com' ||
    h.endsWith('.instagram.com')
  );
}

function getMetaTag(html, attrName, attrValue) {
  const re1 = new RegExp(
    `<meta[^>]+${attrName}=["']${attrValue}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']${attrValue}["']`,
    'i'
  );
  const m = html.match(re1) || html.match(re2);
  return m ? decodeHtmlEntities(m[1]) : null;
}

export function extractCoversFromHtml(html, platform) {
  if (!html || typeof html !== 'string') {
    return { covers: [], title: null, author: null };
  }

  const candidates = [];
  const seen = new Set();

  const addCandidate = (rawUrl, label, width = null, height = null) => {
    const url = decodeEscapedUrl(rawUrl);
    if (!url || !url.startsWith('http')) return;
    if (url.includes('static.cdninstagram.com/rsrc.php') || url.includes('rsrc.php')) return;
    if (seen.has(url)) return;
    seen.add(url);
    candidates.push({ url, label, width, height });
  };

  // 1. Open Graph / Twitter meta tags
  const ogImage = getMetaTag(html, 'property', 'og:image') || getMetaTag(html, 'property', 'og:image:secure_url');
  const twImage = getMetaTag(html, 'name', 'twitter:image');
  if (ogImage) addCandidate(ogImage, 'Primary Cover (OG)');
  if (twImage) addCandidate(twImage, 'Twitter Card Cover');

  // 2. JSON-embedded high-res cover / thumbnail URLs
  const jsonUrlPatterns = [
    { re: /"preferred_thumbnail"\s*:\s*\{\s*"image"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/g, label: 'Preferred Thumbnail' },
    { re: /"thumbnailImage"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/g, label: 'Video Thumbnail' },
    { re: /"thumbnailUrl"\s*:\s*"([^"]+)"/g, label: 'Video Poster' },
    { re: /"thumbnail_src"\s*:\s*"([^"]+)"/g, label: 'Thumbnail Source' },
    { re: /"display_url"\s*:\s*"([^"]+)"/g, label: 'Full Display Cover' },
    { re: /"cover_frame_url"\s*:\s*"([^"]+)"/g, label: 'Reel Cover Frame' },
  ];

  for (const { re, label } of jsonUrlPatterns) {
    let m;
    while ((m = re.exec(html)) !== null) {
      addCandidate(m[1], label);
    }
  }

  // 3. Instagram image_versions2 candidates with dimensions
  const versionsBlock = html.match(/"image_versions2"\s*:\s*\{\s*"candidates"\s*:\s*\[([^\]]+)\]/);
  if (versionsBlock) {
    const itemRe = /"width"\s*:\s*(\d+)[^}]*?"height"\s*:\s*(\d+)[^}]*?"url"\s*:\s*"([^"]+)"/g;
    let m;
    while ((m = itemRe.exec(versionsBlock[1])) !== null) {
      addCandidate(m[3], `${m[1]}×${m[2]} Cover`, Number(m[1]), Number(m[2]));
    }
  }

  // 4. Instagram embed image tag
  if (platform === 'instagram') {
    const embedImg = html.match(/<img[^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]+src=["']([^"']+)["']/i);
    if (embedImg) {
      addCandidate(decodeHtmlEntities(embedImg[1]), 'Embed Cover');
    }
  }

  // 5. Fallback: any scontent / cdninstagram image URL in HTML if nothing else matched
  if (candidates.length === 0) {
    const fallbackRe = /https?:\\?\/\\?\/[^"'\s<>]+?(?:fbcdn\.net|cdninstagram\.com)[^"'\s<>]+?\.(?:jpg|jpeg|png|webp)[^"'\s<>]*/gi;
    let m;
    let count = 0;
    while ((m = fallbackRe.exec(html)) !== null && count < 4) {
      addCandidate(m[0], 'Detected Media Image');
      count += 1;
    }
  }

  const title =
    getMetaTag(html, 'property', 'og:title') ||
    getMetaTag(html, 'name', 'twitter:title') ||
    null;

  let author = null;
  const authorMatch = html.match(/"owner"\s*:\s*\{[^}]*?"username"\s*:\s*"([^"]+)"/);
  if (authorMatch) {
    author = `@${authorMatch[1]}`;
  }

  return { covers: candidates, title, author };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

async function extractInstagram(parsed) {
  const urlsToTry = [];
  if (parsed.id) {
    urlsToTry.push({
      url: `https://www.instagram.com/${parsed.kind === 'reel' ? 'reel' : 'p'}/${parsed.id}/embed/captioned/`,
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    });
  }
  urlsToTry.push({
    url: parsed.canonicalUrl,
    ua: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  });
  urlsToTry.push({
    url: parsed.canonicalUrl,
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  });

  let bestResult = { covers: [], title: null, author: null };

  for (const attempt of urlsToTry) {
    try {
      const res = await fetchWithTimeout(attempt.url, {
        headers: {
          'User-Agent': attempt.ua,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!res.ok) continue;
      const html = await res.text();
      const extracted = extractCoversFromHtml(html, 'instagram');
      if (extracted.covers.length > 0) {
        bestResult = {
          covers: [...bestResult.covers, ...extracted.covers],
          title: bestResult.title || extracted.title,
          author: bestResult.author || extracted.author,
        };
        if (bestResult.covers.length >= 2) break;
      }
    } catch {
      // Try next strategy
    }
  }

  // Deduplicate merged covers
  const unique = [];
  const seen = new Set();
  for (const c of bestResult.covers) {
    if (!seen.has(c.url)) {
      seen.add(c.url);
      unique.push(c);
    }
  }

  return { ...bestResult, covers: unique };
}

async function extractFacebook(parsed) {
  const attempts = [
    {
      url: parsed.canonicalUrl,
      ua: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    },
    {
      url: parsed.canonicalUrl,
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
    {
      url: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(parsed.canonicalUrl)}&show_text=false`,
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
  ];

  let bestResult = { covers: [], title: null, author: null };

  for (const attempt of attempts) {
    try {
      const res = await fetchWithTimeout(attempt.url, {
        headers: {
          'User-Agent': attempt.ua,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Sec-Fetch-Mode': 'navigate',
        },
      });
      if (!res.ok) continue;
      const html = await res.text();
      const extracted = extractCoversFromHtml(html, 'facebook');
      if (extracted.covers.length > 0) {
        bestResult = {
          covers: [...bestResult.covers, ...extracted.covers],
          title: bestResult.title || extracted.title,
          author: bestResult.author || extracted.author,
        };
        if (bestResult.covers.length >= 2) break;
      }
    } catch {
      // Try next strategy
    }
  }

  const unique = [];
  const seen = new Set();
  for (const c of bestResult.covers) {
    if (!seen.has(c.url)) {
      seen.add(c.url);
      unique.push(c);
    }
  }

  return { ...bestResult, covers: unique };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Normalize /t -> /t/
    if (url.pathname === '/t') {
      return Response.redirect(`${url.origin}/t/${url.search}`, 301);
    }

    // 1. Cover/Thumbnail extraction API
    if (url.pathname === '/t/api/extract' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
      }

      const parsed = parseSocialUrl(body?.url);
      if (!parsed.ok) {
        return jsonResponse({ ok: false, error: parsed.error }, 400);
      }

      const result =
        parsed.platform === 'instagram'
          ? await extractInstagram(parsed)
          : await extractFacebook(parsed);

      if (result.covers.length === 0) {
        return jsonResponse(
          {
            ok: false,
            platform: parsed.platform,
            kind: parsed.kind,
            error:
              'Could not extract a cover image. The post or reel may be private, age-restricted, or temporarily rate-limited.',
          },
          404
        );
      }

      return jsonResponse({
        ok: true,
        platform: parsed.platform,
        kind: parsed.kind,
        id: parsed.id,
        canonicalUrl: parsed.canonicalUrl,
        title: result.title,
        author: result.author,
        covers: result.covers,
      });
    }

    // 2. CORS-safe image proxy & download endpoint
    if (url.pathname === '/t/api/image' && request.method === 'GET') {
      const targetRaw = url.searchParams.get('url');
      const shouldDownload = url.searchParams.get('download') === '1';
      const filenameBase = (url.searchParams.get('name') || 'vidhak-cover').replace(/[^a-zA-Z0-9_-]/g, '-');

      if (!targetRaw) {
        return new Response('Missing url parameter', { status: 400 });
      }

      let targetUrl;
      try {
        targetUrl = new URL(targetRaw);
      } catch {
        return new Response('Invalid image URL', { status: 400 });
      }

      if ((targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') || !isAllowedImageHost(targetUrl.hostname)) {
        return new Response('Forbidden image host', { status: 403 });
      }

      try {
        const imgRes = await fetchWithTimeout(targetUrl.toString(), {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          },
        }, 12000);

        if (!imgRes.ok) {
          return new Response(`Upstream image error (${imgRes.status})`, { status: 502 });
        }

        const contentType = imgRes.headers.get('Content-Type') || 'image/jpeg';
        const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
        const headers = new Headers();
        headers.set('Content-Type', contentType);
        headers.set('Cache-Control', 'public, max-age=3600');
        headers.set('X-Content-Type-Options', 'nosniff');

        if (shouldDownload) {
          headers.set('Content-Disposition', `attachment; filename="${filenameBase}.${ext}"`);
        }

        return new Response(imgRes.body, { status: 200, headers });
      } catch {
        return new Response('Failed to fetch upstream image', { status: 502 });
      }
    }

    // 3. Proxy static frontend assets from Cloudflare Pages
    const origin = env?.PAGES_ORIGIN || 'https://vidhak-tools.pages.dev';
    const strippedPath = url.pathname.replace(/^\/t\//, '/') || '/';
    const target = new URL(strippedPath, origin);
    target.search = url.search;

    const assetRes = await fetch(new Request(target.toString(), request));
    return new Response(assetRes.body, {
      status: assetRes.status,
      headers: assetRes.headers,
    });
  },
};
