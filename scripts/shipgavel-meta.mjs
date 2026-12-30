import { readFileSync, writeFileSync } from 'node:fs';
const domain = process.env.SHIPGAVEL_DOMAIN || process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
if (!domain || !/^[a-z0-9.-]+$/i.test(domain)) throw Error('Set SHIPGAVEL_DOMAIN to the production hostname without https:// or a trailing slash.');
const origin = new URL('https://' + domain).origin;
const path = 'dist/index.html';
const html = readFileSync(path, 'utf8');
const output = html.replaceAll('content="/brand/share.jpg"', 'content="' + origin + '/brand/share.jpg"')
  .replace('</head>', '<link rel="canonical" href="'+origin+'/" />\n<meta property="og:url" content="'+origin+'/" />\n</head>');
if (output.split(origin+'/brand/share.jpg').length !== 3) throw Error('Check social image tags in index.html');
writeFileSync(path,output);
