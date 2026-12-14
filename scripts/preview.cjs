// Local check of the static Pages site, at its production path. Serve only
// the generated page and browser scripts, never private build artifacts.
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(__dirname, '..');
http
  .createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const file = url.pathname.replace(/^\/tokenscope\//, '') || 'index.html';
    if (!/^(index\.html|web\/[\w-]+\.(js|wasm))$/.test(file)) {
      response.writeHead(404);
      response.end();
      return;
    }
    fs.readFile(path.join(root, file), (err, data) => {
      if (err) {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': file.endsWith('html')
          ? 'text/html; charset=utf-8'
          : file.endsWith('wasm')
            ? 'application/wasm'
            : 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      response.end(data);
    });
  })
  .listen(4781, '127.0.0.1', () => console.log('http://127.0.0.1:4781/tokenscope/'));
