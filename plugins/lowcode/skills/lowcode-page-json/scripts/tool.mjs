import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const findRoot = () => {
  const fromGit = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const candidates = [process.env.META4_ROOT, fromGit.status === 0 ? fromGit.stdout.trim() : undefined, process.cwd()];
  const found = candidates.find((dir) => dir && existsSync(path.join(dir, 'apps/lowcode/tsconfig.app.json')));

  if (!found) throw new Error('run this from inside the meta4 repository, or set META4_ROOT to its path');

  return path.resolve(found);
};

const root = findRoot();
const require = createRequire(path.join(root, 'package.json'));

// The repository does not have to depend on esbuild: fall back to a copy installed once into a per-user cache.
const loadEsbuild = () => {
  try {
    return require('esbuild');
  } catch {
    const cache = path.join(homedir(), '.cache/meta4-lowcode-skill');

    if (!existsSync(path.join(cache, 'node_modules/esbuild'))) {
      mkdirSync(cache, { recursive: true });
      console.error(`esbuild is not in ${path.join(root, 'node_modules')}, installing it into ${cache}`);

      const installed = spawnSync('npm', ['install', '--prefix', cache, '--no-save', '--no-audit', '--no-fund', 'esbuild'], { stdio: 'inherit' });

      if (installed.status !== 0) throw new Error('could not install esbuild; run `npm install --no-save esbuild` in the repository');
    }

    return createRequire(path.join(cache, 'package.json'))('esbuild');
  }
};

const esbuild = loadEsbuild();
const tsconfig = path.join(root, 'apps/lowcode/tsconfig.app.json');
const lowcodeSrc = path.join(root, 'apps/lowcode/src');
const resolution = { absWorkingDir: root, alias: { '@lowcode': lowcodeSrc }, nodePaths: [path.join(root, 'node_modules')] };
const loaders = { '.svg': 'dataurl', '.png': 'dataurl', '.txt': 'text', '.webp': 'dataurl' };
const work = path.join(tmpdir(), 'lowcode-page-json');
const overridesDir = path.join(root, 'apps/shell/config/page-overrides');
const usage = `usage:
  node tool.mjs build <page.ts> <out.json>
  node tool.mjs validate <page.json>
  node tool.mjs app <name> <viewsDir> [--out <dir in page-overrides>] [--prefix <route prefix>]
    build + validate every <viewsDir>/<view>/page.ts into apps/shell/config/page-overrides/<out>/<view>.json
    and print the overrides.json entries to add
  node tool.mjs props <BlockType>
  node tool.mjs render <page.json | override route> <out.png> [--path <url>] [--width 1232] [--height 1000]
      [--graphql <url>] [--token <jwt>]
    a .json argument renders that page at --path (default /); a route such as app-manager/x/artifacts/42
    renders the page that page-overrides/overrides.json maps to it, with its route params`;

const bundleNode = async (options) => {
  mkdirSync(work, { recursive: true });

  const outfile = path.join(work, `${path.basename(options.name)}.cjs`);

  await esbuild.build({
    ...resolution,
    ...options.build,
    bundle: true,
    format: 'cjs',
    loader: loaders,
    logLevel: 'error',
    outfile,
    platform: 'node',
    tsconfig,
  });

  return outfile;
};

process.env.META4_ROOT = root;

const run = (file, args) => {
  const result = spawnSync(process.execPath, [file, ...args], { stdio: 'inherit' });

  process.exitCode = result.status ?? 1;
};

const runSync = (file, args) => spawnSync(process.execPath, [file, ...args], { stdio: 'inherit' }).status ?? 1;

const buildPage = async (entry, out) => {
  const outfile = await bundleNode({
    name: 'build',
    build: {
      stdin: {
        contents: `import page from ${JSON.stringify(path.resolve(entry))};
            import { keepIds } from ${JSON.stringify(path.join(here, 'stable-ids.ts'))};
            import { existsSync, readFileSync, writeFileSync } from 'node:fs';
            const previous = existsSync(process.argv[2]) ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : null;
            writeFileSync(process.argv[2], JSON.stringify(keepIds(page, previous), null, 2) + '\\n');
            console.log('written', process.argv[2], previous ? '(ids of the existing file kept)' : '');`,
        loader: 'ts',
        resolveDir: root,
      },
    },
  });

  return runSync(outfile, [path.resolve(out)]);
};

const validatePage = async (file) => {
  const outfile = await bundleNode({ name: 'validate', build: { entryPoints: [path.join(here, 'validate.ts')] } });

  return runSync(outfile, [path.resolve(file)]);
};

const pascal = (name) => name.replace(/(^|[-_])(\w)/g, (_, __, c) => c.toUpperCase());
const camel = (name) => pascal(name).replace(/^\w/, (c) => c.toLowerCase());

const routesOf = (base, view) => {
  const known = {
    list: [base],
    form: [`${base}/create`, `${base}/:id/edit`],
    create: [`${base}/create`],
    edit: [`${base}/:id/edit`],
    preview: [`${base}/:id`],
  };

  return known[view] ?? [`${base}/${view}`];
};

const overrideOf = (route) => {
  const url = `/${route.replace(/^\/+|\/+$/g, '')}`;
  const file = path.join(overridesDir, 'overrides.json');
  const routes = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const parts = url.split('/').slice(1);
  const matches = (pattern) => {
    const segments = pattern.split('/');

    return segments.length === parts.length && segments.every((s, i) => s.startsWith(':') || s === parts[i]);
  };
  const ranked = Object.keys(routes)
    .filter(matches)
    .sort((a, b) => (a.match(/:/g) ?? []).length - (b.match(/:/g) ?? []).length);

  if (ranked.length === 0) throw new Error(`no route of ${path.relative(root, file)} matches ${url}`);

  return { file: path.join(overridesDir, routes[ranked[0]]), pattern: `/${ranked[0]}`, url };
};

const commands = {
  async build([entry, out]) {
    if (!entry || !out) throw new Error(usage);

    process.exitCode = await buildPage(entry, out);
  },

  async validate([file]) {
    if (!file) throw new Error(usage);

    process.exitCode = await validatePage(file);
  },

  async app([name, viewsDir, ...rest]) {
    if (!name || !viewsDir) throw new Error(usage);

    const flag = (key, fallback) => (rest.includes(`--${key}`) ? rest[rest.indexOf(`--${key}`) + 1] : fallback);
    const dir = flag('out', name);
    const prefix = flag('prefix', '');
    const outDir = path.join(overridesDir, dir);
    const views = readdirSync(viewsDir).filter((v) => existsSync(path.join(viewsDir, v, 'page.ts')));

    if (views.length === 0) throw new Error(`no <view>/page.ts found in ${viewsDir}`);

    mkdirSync(outDir, { recursive: true });

    const failed = [];

    for (const view of views) {
      const out = path.join(outDir, `${view}.json`);

      if ((await buildPage(path.join(viewsDir, view, 'page.ts'), out)) !== 0 || (await validatePage(out)) !== 0) {
        failed.push(view);
      }
    }

    if (failed.length > 0) throw new Error(`fix and re-run, invalid views: ${failed.join(', ')}`);

    const base = [prefix, name].filter(Boolean).join('/');
    const entries = views.flatMap((v) => routesOf(base, v).map((r) => `  ${JSON.stringify(r)}: ${JSON.stringify(`${dir}/${v}.json`)},`));

    console.log(`\nbuilt ${views.length} views into ${path.relative(root, outDir)}`);
    console.log(`add to ${path.relative(root, path.join(overridesDir, 'overrides.json'))} (the shell dev server rereads it on reload):\n`);
    console.log(entries.join('\n'));
  },

  async props([type]) {
    if (!type) throw new Error(usage);

    const outfile = await bundleNode({ name: 'props', build: { entryPoints: [path.join(here, 'props.ts')] } });

    run(outfile, [type]);
  },

  async render([route, out, ...rest]) {
    if (!route || !out) throw new Error(usage);

    const flag = (name, fallback) => {
      const index = rest.indexOf(`--${name}`);

      return index === -1 ? fallback : rest[index + 1];
    };
    const dist = path.join(work, 'harness');
    const target = route.endsWith('.json') ? { file: path.resolve(route), pattern: '*', url: flag('path', '/') } : overrideOf(route);

    rmSync(dist, { force: true, recursive: true });
    mkdirSync(dist, { recursive: true });

    await esbuild.build({
      ...resolution,
      banner: { js: "globalThis.process=globalThis.process||{env:{NODE_ENV:'development'}};" },
      bundle: true,
      define: {
        'process.env.NODE_ENV': '"development"',
        __GRAPHQL_URL__: JSON.stringify(flag('graphql', 'https://fest-hasura.qa.srv.festcloud.ai/v1/graphql')),
        __PATH__: JSON.stringify(target.url),
        __ROUTE__: JSON.stringify(target.pattern),
        __TOKEN__: JSON.stringify(flag('token', '')),
      },
      entryPoints: [path.join(here, 'harness/main.tsx')],
      format: 'esm',
      jsx: 'automatic',
      loader: loaders,
      logLevel: 'error',
      outdir: dist,
      platform: 'browser',
      plugins: [
        {
          name: 'page-json',
          setup(build) {
            build.onResolve({ filter: /^page-json$/ }, () => ({ path: target.file }));
          },
        },
      ],
      splitting: true,
      tsconfig,
    });

    writeFileSync(
      path.join(dist, 'index.html'),
      `<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"/><base href="/"/>
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@100..900&display=swap" rel="stylesheet"/>
<link href="https://fonts.googleapis.com/css2?family=Geologica:wght@100..900&display=swap" rel="stylesheet"/>
<link rel="stylesheet" href="/main.css"/></head><body style="margin:0"><div id="root"></div>
<script type="module" src="/main.js"></script></body></html>`
    );

    const mounts = [
      ['/assets/images/', path.join(root, 'shared/assets/src/lib/images')],
      ['/assets/icons/', path.join(root, 'shared/assets/src/lib/icons')],
      ['/', dist],
    ];
    const types = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
    const server = createServer((request, response) => {
      const url = decodeURIComponent((request.url ?? '/').split('?')[0]);
      const [prefix, dir] = mounts.find(([p]) => url.startsWith(p)) ?? mounts[2];
      const file = path.join(dir, url === '/' ? 'index.html' : url.slice(prefix.length));

      if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) {
        response.writeHead(404).end();

        return;
      }

      response.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).pipe(response);
    });

    await new Promise((resolve) => server.listen(0, resolve));

    const { chromium } = require('playwright');
    const cache = path.join(homedir(), 'Library/Caches/ms-playwright');
    const shells = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell')) : [];
    const executablePath = shells
      .map((d) => path.join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'))
      .find(existsSync);
    const launch = executablePath ? { executablePath } : { channel: 'chrome' };
    const browser = await chromium.launch(launch);
    const page = await browser.newPage({
      viewport: { height: Number(flag('height', 1000)), width: Number(flag('width', 1232)) },
    });
    const logs = [];

    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(`${m.type()}: ${m.text().slice(0, 240)}`));
    page.on('pageerror', (e) => logs.push(`pageerror: ${e.message.slice(0, 240)}`));

    await page.goto(`http://localhost:${server.address().port}/`, { waitUntil: 'networkidle', timeout: 90000 });
    await page.waitForTimeout(3500);
    await page.screenshot({ fullPage: true, path: path.resolve(out) });
    await browser.close();
    server.close();

    console.log(logs.length ? `console problems:\n${logs.slice(0, 12).join('\n')}` : 'no console errors');
    console.log('screenshot', path.resolve(out));
  },
};

const [command, ...args] = process.argv.slice(2);

if (!commands[command]) {
  console.error(usage);
  process.exit(1);
}

commands[command](args).catch((error) => {
  console.error(error.message);
  process.exit(1);
});
