import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read = (name, encoding = 'utf8') => readFileSync(new URL(name, import.meta.url), encoding);
const model = {
  stories260K: 'b0a507e7ad0f626624f17112325e66691f9076d622e1d3274d103d00299f2696',
  tok512: '037cb335abb25d1fa9e8ecae30ed2a3a8ace9302862ebcdc05d51a6bbb10c312',
};
const payloads = Object.entries(model).map(([name, expected]) => {
  const bytes = read('model/' + name + '.bin', null);
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error(name + ' checksum');
  return "unpack('" + bytes.toString('base64') + "')";
});
const css = (
  read('src/style.css') +
  '\n' +
  read('src/live.css') +
  '\n' +
  read('src/granite.css') +
  '\n' +
  read('src/compare.css') +
  '\n' +
  read('src/browser.css')
).replace(
  /url\((geist(?:-mono)?)\)/g,
  (_, font) => 'url(data:font/woff2;base64,' + read('fonts/' + font + '.woff2', 'base64') + ')',
);
const script = [
  'engine',
  'fallback',
  'geometry',
  'scene',
  'app',
  'explore',
  'details',
  'lessons',
  'robot',
  'controls',
  'trace3d',
  'live',
  'granite3d',
  'granite',
  'compare',
  'browser',
  'systems',
]
  .map((name) => read('src/' + name + '.js'))
  .join('\n')
  .replace('/*MODEL*/', () => payloads.join(','));
const html = read('src/template.html')
  .replace('/*CSS*/', () => css)
  .replace('/*SCRIPT*/', () => read('vendor/three.min.js') + '\n' + script)
  .replace(
    '<!--LICENSES-->',
    () =>
      read('vendor/three-LICENSE.txt') + '\n' + read('model/LICENSE') + '\n\n' + read('fonts/geist-OFL.txt'),
  );
writeFileSync(new URL('index.html', import.meta.url), html);
console.log('Built index.html (' + Buffer.byteLength(html).toLocaleString() + ' bytes)');
