/**
 * The permanent iPhone link for reviewers: exps://gxaucmtgdtmsrueyeqyx.supabase.co/functions/v1/app
 *
 * MyDoc as a self-hosted update for Expo Go, so the app opens without the developer's Mac or an Expo tunnel. Expo Go
 * asks for a manifest (the platform comes in the `expo-platform` header), then the JavaScript bundle and the assets
 * the manifest lists, the same exchange it has with a dev server.
 *
 * Why not EAS Update: since May 2026 Expo Go opens EAS Update projects only for their owners and team members.
 * Self-hosted updates must be plain JavaScript, not Hermes bytecode; mobile/scripts/build-app-link.mjs exports so
 * and writes ./build.ts (generated, not in git). Rebuild and deploy: see that script.
 */
import { BUILD, FILES } from './build.ts';

type Platform = 'ios' | 'android';
type PlatformBuild = {
  id: string;
  bundleFile: string;
  bundleKey: string;
  bundleHash: string;
  assets: { key: string; ext: string; file: string; type: string; hash: string }[];
};

const BASE = `${(Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')}/functions/v1/app`;

function bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function manifest(platform: Platform) {
  const p = (BUILD.platforms as Record<Platform, PlatformBuild>)[platform];
  return {
    id: p.id,
    createdAt: BUILD.createdAt,
    runtimeVersion: BUILD.runtimeVersion,
    launchAsset: { hash: p.bundleHash, key: p.bundleKey, contentType: 'application/javascript', fileExtension: '.bundle', url: `${BASE}/files/${p.bundleFile}` },
    assets: p.assets.map((a) => ({ hash: a.hash, key: a.key, contentType: a.type, fileExtension: `.${a.ext}`, url: `${BASE}/files/${a.file}` })),
    metadata: {},
    // scopeKey keeps this app's storage in Expo Go apart from other projects opened there.
    extra: { expoClient: BUILD.config, scopeKey: '@anonymous/mydoc-hackathon' },
  };
}

Deno.serve((req) => {
  const url = new URL(req.url);
  // Supabase passes the path with the function's name in front: /app, /app/files/...
  const path = url.pathname.replace(/^.*?\/app(?=\/|$)/, '') || '/';

  if (req.method === 'GET' && (path === '/' || path === '/manifest')) {
    const platform: Platform = (req.headers.get('expo-platform') ?? url.searchParams.get('platform')) === 'android' ? 'android' : 'ios';
    const boundary = `mydoc-${crypto.randomUUID()}`;
    const body =
      `--${boundary}\r\nContent-Disposition: form-data; name="manifest"; filename="manifest"\r\nContent-Type: application/json\r\n\r\n` +
      `${JSON.stringify(manifest(platform))}\r\n--${boundary}--\r\n`;
    return new Response(body, {
      headers: {
        'content-type': `multipart/mixed; boundary=${boundary}`,
        'expo-protocol-version': '0',
        'expo-sfv-version': '0',
        'cache-control': 'private, max-age=0',
      },
    });
  }

  const m = req.method === 'GET' ? path.match(/^\/files\/([\w.-]+)$/) : null;
  const f = m ? FILES[m[1]] : undefined;
  if (f) {
    // File names carry the content hash, so a file never changes under its name.
    const headers = { 'content-type': f.type, 'cache-control': 'public, max-age=31536000, immutable' };
    const data = bytes(f.data);
    if (!f.gzip) return new Response(data, { headers });
    // Clients that take gzip (Expo Go on iPhone and Android does) get the stored bytes as they are: nothing to unpack
    // here and a quarter of the traffic. Unpacking a 2 MB bundle as a stream took the edge runtime close to a minute.
    if (/\bgzip\b/i.test(req.headers.get('accept-encoding') ?? '')) {
      return new Response(data, { headers: { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' } });
    }
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')), { headers: { ...headers, vary: 'accept-encoding' } });
  }

  return new Response('Not found', { status: 404 });
});
