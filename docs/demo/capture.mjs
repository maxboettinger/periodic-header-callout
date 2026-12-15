// From the repo root, with Node 22.12+ and a desktop:
// npm ci --ignore-scripts --prefix docs/demo && npm run capture --prefix docs/demo
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { build } from 'esbuild';
import ObsidianLauncher from 'obsidian-launcher';
import { chromium } from 'playwright-core';

const demo = import.meta.dirname;
const repo = resolve(demo, '../..');
const id = 'periodic-header-callout';
const version = '1.15.1'; // Stable desktop app and installer
const launcher = new ObsidianLauncher({ cacheDir: join(demo, 'node_modules/.cache/obsidian') });
const writeJSON = (path, data) => writeFile(path, JSON.stringify(data));

async function stage(vault) {
  // Ignore any local .obsidian folder, plugins and symlinks in the sample.
  await cp(join(demo, 'vault'), vault, {
    recursive: true,
    filter: async path => {
      const file = await lstat(path);
      return file.isDirectory() ? !path.endsWith('.obsidian') : file.isFile() && path.endsWith('.md');
    },
  });
  const config = join(vault, '.obsidian');
  const plugin = join(config, 'plugins', id);
  await mkdir(plugin, { recursive: true });
  for (const file of ['manifest.json', 'styles.css']) {
    await copyFile(join(repo, file), join(plugin, file));
  }
  await build({
    entryPoints: [join(repo, 'src/main.ts')], outfile: join(plugin, 'main.js'),
    bundle: true, external: ['obsidian'], format: 'cjs', target: 'es2022',
  });
  await writeJSON(join(config, 'community-plugins.json'), [id]);
  await writeJSON(join(config, 'core-plugins.json'), []);
  await writeJSON(join(config, 'appearance.json'), { theme: 'moonstone' });
  await writeJSON(join(config, 'app.json'), { defaultViewMode: 'preview' });
  await writeJSON(join(plugin, 'data.json'), {
    builtin: { daily: { template: 'Templates/Daily.md' }, weekly: { format: 'GGGG-[W]WW' } },
  });
}

async function connect(proc) {
  // Only accept the random debugging endpoint printed by this child.
  const lines = createInterface({ input: proc.stderr });
  const timeout = setTimeout(() => lines.close(), 30000);
  try {
    for await (const line of lines) {
      const match = line.match(/^DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/\S+)/);
      if (match) return await chromium.connectOverCDP(match[1]);
      console.error(line);
    }
    throw Error('Obsidian did not start its debugging endpoint.');
  } finally {
    clearTimeout(timeout);
    lines.close();
    proc.stderr.resume();
  }
}

async function run(temp) {
  const vault = join(temp, 'Survey');
  await stage(vault);
  const executable = await launcher.downloadInstaller(version);
  const profile = await launcher.setupConfigDir({ appVersion: version, installerVersion: version, vault });
  assert.equal(dirname(profile), temp);
  // The launcher enables Obsidian's CLI by default. Keep it off in this profile.
  const config = join(profile, 'obsidian.json');
  const settings = JSON.parse(await readFile(config, 'utf8'));
  assert.deepEqual(Object.values(settings.vaults).map(v => v.path), [vault]);
  await writeJSON(config, { ...settings, cli: false });
  const proc = spawn(executable, [
    '--user-data-dir=' + profile, '--remote-debugging-port=0', '--lang=en-US', '--use-mock-keychain',
  ], { cwd: temp, env: { ...process.env, HOME: temp }, stdio: ['ignore', 'ignore', 'pipe'] });
  const exit = once(proc, 'exit');
  try {
    const browser = await connect(proc);
    const [context] = browser.contexts();
    const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 15000 });
    page.setDefaultTimeout(12000);
    await page.waitForFunction(id => window.app?.workspace?.layoutReady && app.plugins.plugins[id], id);
    assert.equal(await page.evaluate(() => app.vault.adapter.getBasePath()), vault);
    await capture(page, vault);
  } finally {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    const timeout = setTimeout(() => proc.kill('SIGKILL'), 5000);
    await exit.finally(() => clearTimeout(timeout));
  }
}

// Render the unmodified app at 2x and crop to the visible content bounds.
async function camera(page, width) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', {
    width, height: 1100, deviceScaleFactor: 2, mobile: false,
  });
  return async (first, last) => {
    await first.waitFor();
    await last.waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      const animations = document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity);
      await Promise.allSettled(animations.map(a => a.finished));
    });
    const top = await first.boundingBox();
    const bottom = await last.boundingBox();
    const clip = {
      x: Math.floor(top.x) - 24, y: Math.floor(top.y) - 18,
      width: Math.ceil(top.width) + 48, height: Math.ceil(bottom.y + bottom.height - top.y) + 40,
      scale: 1,
    };
    // Chromium can return a frame from the arrow transition after a click.
    let previous;
    for (let attempt = 0; attempt < 8; attempt++) {
      const { data } = await session.send('Page.captureScreenshot', { clip, captureBeyondViewport: true });
      if (data === previous) return Buffer.from(data, 'base64');
      previous = data;
    }
    throw Error('Obsidian did not render two identical frames.');
  };
}

async function capture(page, vault) {
  const shoot = await camera(page, 600);
  await page.evaluate(async () => {
    app.workspace.leftSplit.collapse();
    app.workspace.rightSplit.collapse();
    const file = app.vault.getFileByPath('2026-05-31.md');
    await app.workspace.getLeaf().openFile(file, { state: { mode: 'preview' } });
  });

  const note = page.locator('.markdown-preview-view:visible');
  async function journal(week, month) {
    for (const target of [week, month]) {
      await note.locator(`.callout a[data-href="${target}"]:not(.is-unresolved)`).waitFor();
    }
    await note.locator('.phc-nav:hover').waitFor({ state: 'detached' });
    return shoot(note.locator('.inline-title'), note.locator('li').last());
  }
  const next = note.locator('.phc-next[data-phc-target="2026-06-01.md"][data-phc-exists="0"]');
  await next.waitFor();
  const hero = await journal('2026-W22', '2026-05');
  await next.click();
  await page.mouse.move(320, 450);
  await page.waitForFunction(() => app.workspace.getActiveFile()?.path === '2026-06-01.md');
  assert.match(await readFile(join(vault, '2026-06-01.md'), 'utf8'), /File the photos for June 1/);

  // The plugin opens new notes in editing mode. Switch back to Reading view.
  await page.evaluate(async () => {
    const leaf = app.workspace.activeLeaf;
    const view = leaf.getViewState();
    view.state.mode = 'preview';
    await leaf.setViewState(view);
  });
  const previous = note.locator('.phc-prev[data-phc-target="2026-05-31.md"][data-phc-exists="1"]');
  await previous.waitFor();
  const navigation = await journal('2026-W23', '2026-06');
  await previous.click();
  await page.waitForFunction(() => app.workspace.getActiveFile()?.path === '2026-05-31.md');

  const [popup] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 10000 }),
    page.evaluate(async id => {
      await app.setting.open();
      await app.setting.openTabById(id);
    }, id),
  ]);
  const shootSettings = await camera(popup, 900);
  const rows = popup.locator('.vertical-tab-content .setting-item:visible');
  const settings = await shootSettings(
    rows.filter({ hasText: /^Arrows$/ }), rows.filter({ hasText: 'Run template commands directly' }),
  );
  for (const [name, png] of Object.entries({ hero, navigation, settings })) {
    await writeFile(join(demo, '../img', name + '.png'), png);
  }
}

const temp = await realpath(await mkdtemp(join(tmpdir(), 'periodic-demo-')));
try {
  // Keep the launcher's fresh user data directory under the same cleanup root.
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = temp;
  await run(temp);
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
console.log(JSON.stringify({ obsidian: version, screenshots: ['hero.png', 'navigation.png', 'settings.png'] }));
