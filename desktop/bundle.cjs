const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const postcss = require('postcss');
const tailwind = require('tailwindcss');
const pkg = require('./package.json');

const out = path.resolve(__dirname, '../.rumbo-build');
const read = file => fs.readFileSync(file, 'utf8');
const asset = file => path.join(__dirname, 'node_modules', file);
const write = (file, data) => fs.writeFileSync(path.join(out, file), data);

async function bundle(){
  fs.mkdirSync(out, {recursive:true});
  const source = read(path.join(__dirname, '../index.html'));
  const css = await postcss([tailwind({
    content: [{raw:source, extension:'html'}],
    theme: {extend:{colors:{winbg:'var(--win-bg-color)', winaccent:'var(--win-accent-color)'}}}
  })]).process('@tailwind base; @tailwind components; @tailwind utilities;', {from:undefined});
  const leaflet = read(asset('leaflet/dist/leaflet.css')).replace(/url\((images\/[\w.-]+\.png)\)/g,
    (_, file) => 'url(data:image/png;base64,' + fs.readFileSync(asset('leaflet/dist/' + file)).toString('base64') + ')');
  const js = [
    'leaflet/dist/leaflet.js', 'xlsx/dist/xlsx.full.min.js', 'jspdf/dist/jspdf.umd.min.js',
    'jspdf-autotable/dist/jspdf.plugin.autotable.min.js', 'lucide/dist/umd/lucide.min.js'
  ].map(file => read(asset(file)).replace(/^\/\/# sourceMappingURL=.*$/gm, '')).join('\n;\n');
  new vm.Script(js);
  write('Vendor.js', js);
  function mapKey(name) {
    const key = process.env[name] || '';
    if (!/^[a-zA-Z0-9_.-]*$/.test(key)) throw Error('Formato inválido de ' + name);
    return JSON.stringify(key);
  }
  const html = source
    .replace("const GEOAPIFY_API_KEY = ''", () => 'const GEOAPIFY_API_KEY = ' + mapKey('RUMBO_GEOAPIFY_KEY'))
    .replace("const CARTO_KEY = ''", () => 'const CARTO_KEY = ' + mapKey('RUMBO_CARTO_KEY'))
    .replace(/<!-- Tailwind CSS -->[\s\S]*?<script src="https:\/\/unpkg.com\/lucide@latest"><\/script>/,
    () => '<style>' + css.css + '\n' + leaflet + '</style>\n<script src="/.rumbo/vendor.js"></script>')
    .replace(/@import url\('https:\/\/fonts\.googleapis\.com\/[^']+'\);/, '')
    .replace('<!--RUMBO_VERSION-->', 'Rumbo v' + pkg.version);
  if (!html.includes('<small class="login-version">Rumbo v' + pkg.version + '</small>')) {
    throw Error('Falta la versión instalada en la pantalla de inicio de sesión.');
  }
  if (!html.includes('/.rumbo/vendor.js') || /<script[^>]+src="https?:/.test(html)) {
    throw Error('Revisá las dependencias de la interfaz antes de publicarla.');
  }
  for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(match[1]);
  write('Rumbo.html', html);
  write('Version.cs', 'using System.Reflection;\n[assembly: AssemblyVersion("' + pkg.version + '.0")]\n');
  const notices = Object.keys(pkg.devDependencies).map(name => {
    const license = fs.readdirSync(asset(name)).find(n => /^LICENSE(\.txt)?$/i.test(n));
    return name + ' ' + pkg.devDependencies[name] + '\n\n' + read(asset(name + '/' + license));
  });
  for (const file of ['LICENSE.txt', 'NOTICE.txt'])
    notices.push('Microsoft WebView2 SDK\n\n' + read(path.resolve(process.argv[2], file)));
  write('Licencias.txt', notices.join('\n\n----------------------------------------\n\n'));
}
bundle().catch(error => { console.error(error); process.exitCode = 1; });
