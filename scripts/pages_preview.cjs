// Copy the exact embedded device UI into the Pages artifact. Never edit backend/web.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const backend = path.resolve(__dirname, '../backend');
const output = path.resolve(__dirname, '../site/device');
const read = name => fs.readFileSync(path.join(backend, 'web', name), 'utf8');
const version = fs.readFileSync(path.join(backend, 'main.go'), 'utf8').match(/const version = "([^"]+)"/)[1];
const files = [
  'style.css', 'ui/workspace.css', 'ui/workspace.js', 'marked.min.js', 'purify.min.js',
  'admin-ui.js', 'admin-updates.js', 'recovery.js', 'guard.css', 'guard.js', 'admin.js',
  'guest-mode.js', 'portal-designer.js', 'ui/designer.css', 'ui/designer.js',
  'portal-theme.js', 'portal-theme.css', 'portal.js', 'OAF-NOTICE.txt', 'OAF-LICENSE.txt'
];
function assets(text) {
  // Absolute device paths also occur inside the lazy designer and its srcdoc.
  return text.replace(/(["'])\/([^"'\s?]+)(?=["'?])/g, (match, quote, name) => {
    if (name === 'site-logo' || name === 'default-logo.png') return quote + 'assets/gate.png';
    return files.includes(name) ? quote + 'device/' + name : match;
  });
}
function page(name) {
  const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; frame-src 'self' about:; connect-src 'none'; form-action 'none'";
  return assets(read(name + '.html'))
    .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '"><script src="js/device-bridge.js"></script>');
}

fs.mkdirSync(path.join(output, 'ui'), { recursive: true });
for (const file of files) {
  let text = assets(read(file));
  if (file === 'admin.js') {
    text = text.replace("new URL('/admin-access?mode=recovery',location.href)", "new URL('/admin-access?mode=recovery',document.baseURI)");
  }
  fs.writeFileSync(path.join(output, file), text);
}
const pages = { version, admin: page('admin'), portal: page('portal') };
fs.writeFileSync(path.join(output, 'pages.js'), 'window.UFIDevicePages = ' + JSON.stringify(pages) + ';\n');
console.log('Prepared embedded device UI v' + version);
