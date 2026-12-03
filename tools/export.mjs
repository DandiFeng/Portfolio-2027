// Export the canvas design pages (design/*.dc.html) into a static website (site/).
//
// Each page is rendered in headless Chromium with its own logic class, so the
// output always matches the canvas. Every image is inlined as a data URI, which
// means each exported page is one self-contained file. That matters for the
// password protection: StatiCrypt encrypts the whole page, images included.
//
// Usage: node tools/export.mjs
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// CommonJS require so a globally installed Playwright (NODE_PATH) also works.
const { chromium } = createRequire(import.meta.url)('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESIGN = path.join(ROOT, 'design');
const OUT = path.join(ROOT, 'site');

// Canvas file + props -> output file.
const PAGES = [
  { src: 'HomeV2.dc.html', props: {}, out: 'index.html', description: 'Dandi Feng — Product Researcher and Designer. Portfolio of research, design and measurement work.' },
  { src: 'CaseStudy.dc.html', props: { project: '1' }, out: 'case-study-1.html', description: 'Case study: customer research and measurement for Thomson Reuters Tax Automation.' },
  { src: 'CaseStudy.dc.html', props: { project: '2' }, out: 'case-study-2.html', description: 'Case study: driving growth through gamification in Thomson Reuters product communities.' },
  { src: 'CaseStudy.dc.html', props: { project: '3' }, out: 'case-study-3.html', description: 'Case study: designing an easy-to-use flight claims tool for Porter Airlines.' }
];

// Links between canvas boards -> links between site pages.
const LINKS = {
  'HomeV2.dc.html': 'index.html',
  'CaseStudy.dc.html': 'case-study-1.html',
  'CaseStudy2.dc.html': 'case-study-2.html',
  'CaseStudy3.dc.html': 'case-study-3.html'
};

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif' };

async function loadAssets() {
  const dir = path.join(DESIGN, 'assets');
  const map = {};
  for (const name of await readdir(dir)) {
    const ext = path.extname(name).toLowerCase();
    if (!MIME[ext]) continue;
    const id = path.basename(name, ext);
    const data = await readFile(path.join(dir, name));
    map[id] = `data:${MIME[ext]};base64,${data.toString('base64')}`;
  }
  return map;
}

function splitDesignFile(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [, 'Dandi Feng'])[1].trim();
  const xdc = (html.match(/<x-dc>([\s\S]*?)<\/x-dc>/i) || [, ''])[1];
  const helmet = (xdc.match(/<helmet>([\s\S]*?)<\/helmet>/i) || [, ''])[1];
  const body = xdc.replace(/<helmet>[\s\S]*?<\/helmet>/i, '');
  const script = (html.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/i) || [, ''])[1];
  return { title, helmet, body, script };
}

// Runs inside the browser: renders the template with the component's values.
function renderInBrowser({ body, script, props }) {
  const DCLogic = class {
    constructor(p) { this.props = p || {}; this.state = {}; }
    setState(s) { Object.assign(this.state, typeof s === 'function' ? s(this.state) : s); }
    forceUpdate() {}
  };
  const Component = new Function('DCLogic', `${script}\n;return Component;`)(DCLogic);
  const vals = new Component(props).renderVals();

  const literal = (expr) => {
    if (expr === 'true') return { ok: true, v: true };
    if (expr === 'false') return { ok: true, v: false };
    if (expr === 'null') return { ok: true, v: null };
    if (/^-?\d+(\.\d+)?$/.test(expr)) return { ok: true, v: Number(expr) };
    const q = expr.match(/^(['"])(.*)\1$/);
    if (q) return { ok: true, v: q[2] };
    return { ok: false };
  };
  const lookup = (expr, scopes) => {
    expr = expr.trim();
    const lit = literal(expr);
    if (lit.ok) return lit.v;
    const [head, ...rest] = expr.split('.');
    let cur;
    for (let i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i] && head in scopes[i]) { cur = scopes[i][head]; break; }
    }
    for (const k of rest) cur = cur == null ? undefined : cur[k];
    return cur;
  };
  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  const WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  const interp = (s, scopes) => s.replace(HOLE, (_, e) => { const v = lookup(e, scopes); return v == null ? '' : String(v); });

  const processChildren = (parent, scopes) => {
    for (const child of Array.from(parent.childNodes)) processNode(child, scopes);
  };
  const processNode = (node, scopes) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.nodeValue.includes('{{')) node.nodeValue = interp(node.nodeValue, scopes);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'sc-for') {
      const list = lookup((node.getAttribute('list') || '').replace(/[{}]/g, ''), scopes) || [];
      const as = node.getAttribute('as') || 'item';
      const frag = document.createDocumentFragment();
      list.forEach((item, i) => {
        const holder = document.createElement('div');
        for (const c of Array.from(node.childNodes)) holder.appendChild(c.cloneNode(true));
        processChildren(holder, scopes.concat([{ [as]: item, $index: i }]));
        while (holder.firstChild) frag.appendChild(holder.firstChild);
      });
      node.replaceWith(frag);
      return;
    }
    if (tag === 'sc-if') {
      const v = lookup((node.getAttribute('value') || '').replace(/[{}]/g, ''), scopes);
      if (!v) { node.remove(); return; }
      processChildren(node, scopes);
      node.replaceWith(...Array.from(node.childNodes));
      return;
    }
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name;
      if (name === 'ref' || name.startsWith('hint-')) { node.removeAttribute(name); continue; }
      const whole = attr.value.match(WHOLE);
      if (whole) {
        const v = lookup(whole[1], scopes);
        if (typeof v === 'function' || v == null || v === false) node.removeAttribute(name);
        else node.setAttribute(name, String(v));
      } else if (attr.value.includes('{{')) {
        node.setAttribute(name, interp(attr.value, scopes));
      }
    }
    processChildren(node, scopes);
  };

  const tpl = document.createElement('template');
  tpl.innerHTML = body;
  const root = document.createElement('div');
  root.appendChild(tpl.content);
  processChildren(root, [vals]);

  // Publications filter: tag rows and buttons so a small script can filter them.
  const pubs = root.querySelector('#publications');
  if (pubs && Array.isArray(vals.pubs)) {
    const ids = ['all', 'pub', 'talk'];
    pubs.querySelectorAll('[role="group"] button').forEach((b, i) => {
      b.setAttribute('data-filter', ids[i] || 'all');
      b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
    });
    pubs.querySelectorAll('ul > li').forEach((li, i) => {
      if (vals.pubs[i]) li.setAttribute('data-type', vals.pubs[i].type);
    });
  }
  return root.innerHTML;
}

const FILTER_SCRIPT = `<script>
(function () {
  var section = document.getElementById('publications');
  if (!section) return;
  var buttons = section.querySelectorAll('[data-filter]');
  buttons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var f = btn.getAttribute('data-filter');
      buttons.forEach(function (b) {
        var on = b === btn;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.style.background = on ? 'var(--text)' : 'transparent';
        b.style.color = on ? 'var(--bg)' : 'var(--text)';
      });
      section.querySelectorAll('li[data-type]').forEach(function (li) {
        li.hidden = !(f === 'all' || li.getAttribute('data-type') === f);
      });
    });
  });
})();
</script>`;

function finalize(html, assets) {
  // Inline every uploaded image.
  html = html.replace(/\/_blob\/([0-9a-f]{32})/g, (m, id) => {
    if (!assets[id]) throw new Error(`Missing asset for ${m} — add it to design/assets/${id}.<ext>`);
    return assets[id];
  });
  // Board-to-board links become page links.
  for (const [from, to] of Object.entries(LINKS)) html = html.split(`href="${from}`).join(`href="${to}`);
  return html;
}

async function main() {
  const assets = await loadAssets();
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');
  try {
    for (const spec of PAGES) {
      const source = await readFile(path.join(DESIGN, spec.src), 'utf8');
      const { title, helmet, body, script } = splitDesignFile(source);
      const rendered = await page.evaluate(renderInBrowser, { body, script, props: spec.props });
      const favicon = assets['a1578f119bc9b51989d689c29721e90e'] || '';
      const doc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${spec.description}">
<meta name="robots" content="noindex, nofollow">
${favicon ? `<link rel="icon" href="/_blob/a1578f119bc9b51989d689c29721e90e">` : ''}
${helmet.trim()}
</head>
<body>
${rendered.trim()}
${spec.src === 'HomeV2.dc.html' ? FILTER_SCRIPT : ''}
</body>
</html>
`;
      const out = finalize(doc, assets);
      await writeFile(path.join(OUT, spec.out), out);
      console.log(`exported ${spec.out} (${Math.round(out.length / 1024)} KB)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
