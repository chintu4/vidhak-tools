# Vidhak Tools (`vidhak.com/t/`)

Social cover and thumbnail downloader — starting with **Facebook Reels / Watch** and **Instagram Reels / Posts** covers.

## Features

- **Facebook & Instagram Reels Cover Extraction**: Parses Open Graph tags, embedded JSON (`preferred_thumbnail`, `image_versions2`, `thumbnailUrl`, `display_url`), and embed endpoints.
- **CORS-Safe Image Proxy & Direct Download**: Streams cover images from Meta/Instagram CDNs (`fbcdn.net`, `cdninstagram.com`, `fbsbx.com`) with `Content-Disposition: attachment` for one-click downloads.
- **Zero-Build Static Frontend**: Fast, responsive dark UI hosted on Cloudflare Pages (`vidhak-tools.pages.dev`) and routed at `https://vidhak.com/t/` via Cloudflare Worker (`vidhak-tools-proxy`).

## Local Testing

```bash
npm test
```
