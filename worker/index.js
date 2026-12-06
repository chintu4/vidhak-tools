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

const DESKTOP_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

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

function isLikelyOverlayOrCrawlerUrl(url) {
  const lower = url.toLowerCase();
  return (
    lower.includes('lookaside.fbsbx.com') ||
    lower.includes('lookaside.instagram.com') ||
    lower.includes('/platform/crawler/') ||
    lower.includes('play_button') ||
    lower.includes('play_icon') ||
    lower.includes('rsrc.php')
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

export function extractCoversFromHtml(html, platform, options = {}) {
  if (!html || typeof html !== 'string') {
    return { covers: [], title: null, author: null };
  }

  const { isCrawlerFetch = false } = options;
  const cleanCandidates = [];
  const fallbackCandidates = [];
  const seen = new Set();

  const addCandidate = (rawUrl, label, width = null, height = null, { fallbackOnly = false } = {}) => {
    const url = decodeEscapedUrl(rawUrl);
    if (!url || !url.startsWith('http')) return;
    if (url.includes('static.cdninstagram.com/rsrc.php') || url.includes('rsrc.php')) return;
    if (seen.has(url)) return;
    seen.add(url);

    const item = { url, label, width, height };
    if (fallbackOnly || isLikelyOverlayOrCrawlerUrl(url)) {
      fallbackCandidates.push(item);
    } else {
      cleanCandidates.push(item);
    }
  };

  // 1. Instagram image_versions2 candidates with dimensions (cleanest, highest-res first)
  const versionsBlock = html.match(/"image_versions2"\s*:\s*\{\s*"candidates"\s*:\s*\[([^\]]+)\]/);
  if (versionsBlock) {
    const versionItems = [];
    const itemRe = /"width"\s*:\s*(\d+)[^}]*?"height"\s*:\s*(\d+)[^}]*?"url"\s*:\s*"([^"]+)"/g;
    let m;
    while ((m = itemRe.exec(versionsBlock[1])) !== null) {
      versionItems.push({
        width: Number(m[1]),
        height: Number(m[2]),
        url: m[3],
      });
    }
    versionItems.sort((a, b) => b.width * b.height - a.width * a.height);
    for (const v of versionItems) {
      addCandidate(v.url, `${v.width}×${v.height} Cover`, v.width, v.height);
    }
  }

  // 2. Clean JSON-embedded cover / poster / thumbnail URLs (no play button overlay)
  const jsonUrlPatterns = [
    { re: /"preferred_thumbnail"\s*:\s*\{\s*"image"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/g, label: 'Clean Reel Cover' },
    { re: /"cover_frame_url"\s*:\s*"([^"]+)"/g, label: 'Reel Cover Frame' },
    { re: /"display_url"\s*:\s*"([^"]+)"/g, label: 'Full Display Cover' },
    { re: /"thumbnailImage"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/g, label: 'Video Thumbnail' },
    { re: /"thumbnailUrl"\s*:\s*"([^"]+)"/g, label: 'Video Poster' },
    { re: /"thumbnail_src"\s*:\s*"([^"]+)"/g, label: 'Thumbnail Source' },
  ];

  for (const { re, label } of jsonUrlPatterns) {
    let m;
    while ((m = re.exec(html)) !== null) {
      addCandidate(m[1], label);
    }
  }

  // 3. HTML <video poster="..."> and Instagram embed <img> (clean, no play button)
  const posterMatch = html.match(/<video[^>]+poster=["']([^"']+)["']/i);
  if (posterMatch) {
    addCandidate(decodeHtmlEntities(posterMatch[1]), 'Video Poster');
  }

  if (platform === 'instagram') {
    const embedImg = html.match(/<img[^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]+src=["']([^"']+)["']/i);
    if (embedImg) {
      addCandidate(decodeHtmlEntities(embedImg[1]), 'Embed Cover');
    }
  }

  // 4. Open Graph / Twitter meta tags
  // Note: Meta crawler fetches (facebookexternalhit) often bake a play button into og:image.
  // Keep og:image as fallback-only when fetched as a crawler, or after clean JSON covers.
  const ogImage = getMetaTag(html, 'property', 'og:image') || getMetaTag(html, 'property', 'og:image:secure_url');
  const twImage = getMetaTag(html, 'name', 'twitter:image');
  if (ogImage) {
    addCandidate(ogImage, isCrawlerFetch ? 'OG Preview (may include play icon)' : 'Open Graph Cover', null, null, {
      fallbackOnly: isCrawlerFetch,
    });
  }
  if (twImage) {
    addCandidate(twImage, 'Twitter Card Cover', null, null, {
      fallbackOnly: isCrawlerFetch,
    });
  }

  // 5. Fallback: any scontent / cdninstagram image URL in HTML if nothing else matched
  if (cleanCandidates.length === 0 && fallbackCandidates.length === 0) {
    const fallbackRe = /https?:\\?\/\\?\/[^"'\s<>]+?(?:fbcdn\.net|cdninstagram\.com)[^"'\s<>]+?\.(?:jpg|jpeg|png|webp)[^"'\s<>]*/gi;
    let m;
    let count = 0;
    while ((m = fallbackRe.exec(html)) !== null && count < 4) {
      addCandidate(m[0], 'Detected Media Image');
      count += 1;
    }
  }

  const covers = cleanCandidates.length > 0 ? cleanCandidates : fallbackCandidates;

  const title =
    getMetaTag(html, 'property', 'og:title') ||
    getMetaTag(html, 'name', 'twitter:title') ||
    null;

  let author = null;
  const authorMatch = html.match(/"owner"\s*:\s*\{[^}]*?"username"\s*:\s*"([^"]+)"/);
  if (authorMatch) {
    author = `@${authorMatch[1]}`;
  }

  return { covers, title, author };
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

async function runExtractionAttempts(attempts, platform) {
  let cleanCovers = [];
  let fallbackCovers = [];
  let title = null;
  let author = null;

  for (const attempt of attempts) {
    if (attempt.onlyIfEmpty && (cleanCovers.length > 0 || fallbackCovers.length > 0)) {
      break;
    }
    try {
      const res = await fetchWithTimeout(attempt.url, {
        headers: {
          'User-Agent': attempt.ua,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          ...(attempt.extraHeaders || {}),
        },
      });
      if (!res.ok) continue;
      const html = await res.text();
      const extracted = extractCoversFromHtml(html, platform, {
        isCrawlerFetch: Boolean(attempt.isCrawlerFetch),
      });
      if (extracted.title && !title) title = extracted.title;
      if (extracted.author && !author) author = extracted.author;

      if (extracted.covers.length > 0) {
        if (attempt.isCrawlerFetch) {
          fallbackCovers.push(...extracted.covers);
        } else {
          cleanCovers.push(...extracted.covers);
        }
      }
      if (cleanCovers.length >= 2) break;
    } catch {
      // Try next strategy
    }
  }

  const combined = cleanCovers.length > 0 ? cleanCovers : fallbackCovers;
  const unique = [];
  const seen = new Set();
  for (const c of combined) {
    if (!seen.has(c.url)) {
      seen.add(c.url);
      unique.push(c);
    }
  }

  return { covers: unique, title, author };
}

async function extractInstagram(parsed) {
  const attempts = [];
  if (parsed.id) {
    const segment = parsed.kind === 'reel' ? 'reel' : parsed.kind === 'tv' ? 'tv' : 'p';
    attempts.push({
      url: `https://www.instagram.com/${segment}/${parsed.id}/embed/captioned/`,
      ua: DESKTOP_CHROME_UA,
      isCrawlerFetch: false,
    });
  }
  attempts.push({
    url: parsed.canonicalUrl,
    ua: DESKTOP_CHROME_UA,
    isCrawlerFetch: false,
  });
  attempts.push({
    url: parsed.canonicalUrl,
    ua: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    isCrawlerFetch: true,
    onlyIfEmpty: true,
  });

  return runExtractionAttempts(attempts, 'instagram');
}

async function extractFacebook(parsed) {
  const attempts = [
    {
      url: parsed.canonicalUrl,
      ua: DESKTOP_CHROME_UA,
      isCrawlerFetch: false,
      extraHeaders: {
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-Dest': 'document',
      },
    },
    {
      url: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(parsed.canonicalUrl)}&show_text=false`,
      ua: DESKTOP_CHROME_UA,
      isCrawlerFetch: false,
      extraHeaders: {
        'Sec-Fetch-Mode': 'navigate',
      },
    },
    {
      url: parsed.canonicalUrl,
      ua: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      isCrawlerFetch: true,
      onlyIfEmpty: true,
    },
  ];

  return runExtractionAttempts(attempts, 'facebook');
}


const GA4_MEASUREMENT_ID = 'G-THL9X0T917';
const GA4_HEAD_SNIPPET = `<!-- Google tag (gtag.js) --><script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA4_MEASUREMENT_ID}');</script>`;

function injectGa4IntoHtml(html) {
  if (!html || typeof html !== 'string' || html.includes(GA4_MEASUREMENT_ID)) return html;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${GA4_HEAD_SNIPPET}</head>`);
  }
  return `${GA4_HEAD_SNIPPET}${html}`;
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

    // Normalize /t and any /t/<tool-name> path without a file extension to a trailing slash
    if (
      !url.pathname.startsWith('/t/api/') &&
      !url.pathname.endsWith('/') &&
      !/\.[a-zA-Z0-9]+$/.test(url.pathname)
    ) {
      return Response.redirect(`${url.origin}${url.pathname}/${url.search}`, 301);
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
            'User-Agent': DESKTOP_CHROME_UA,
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
    const ct = (assetRes.headers.get('Content-Type') || '').toLowerCase();
    if (ct.includes('text/html') && assetRes.status >= 200 && assetRes.status < 300) {
      const rawHtml = await assetRes.text();
      const injectedHtml = injectGa4IntoHtml(rawHtml);
      const hdrs = new Headers(assetRes.headers);
      hdrs.delete('Content-Length');
      return new Response(injectedHtml, {
        status: assetRes.status,
        headers: hdrs,
      });
    }
    return new Response(assetRes.body, {
      status: assetRes.status,
      headers: assetRes.headers,
    });
  },
};
