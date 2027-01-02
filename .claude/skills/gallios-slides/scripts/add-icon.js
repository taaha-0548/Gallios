// Adds a Lucide icon in the three deck colours: node scripts/add-icon.js <name> <LucideName>   e.g. phone LuPhone
// Needs extra packages once: npm install --no-save react react-dom react-icons sharp
const path = require('path'), [name, lu] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(name || '') || !lu) { console.error('usage: node scripts/add-icon.js <name> <LucideName>'); process.exit(1); }
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server'), sharp = require('sharp'), Icon = require('react-icons/lu')[lu];
if (!Icon) { console.error(`${lu} is not in react-icons/lu`); process.exit(1); }
Promise.all([['a', '#4F46E5'], ['w', '#FFFFFF'], ['k', '#111827']].map(([tone, color]) =>
  sharp(Buffer.from(renderToStaticMarkup(React.createElement(Icon, { size: 256, color, strokeWidth: 2 })))).png().toFile(path.join(__dirname, '..', 'assets', 'icons', `${name}-${tone}.png`))))
  .then(() => console.log('added', name)).catch(e => { console.error(e); process.exit(1); });
