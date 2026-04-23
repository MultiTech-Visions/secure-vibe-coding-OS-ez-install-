#!/usr/bin/env node

/**
 * Secure Vibe Coding OS — Interactive Install Wizard
 *
 * Designed to be launched by double-clicking install.sh / install.command / install.bat.
 * Walks the user through every step the /install Claude Code command does, but
 * without requiring Claude Code. Heavy lifting is delegated to scripts/setup.mjs.
 *
 * Flow:
 *   1. Verify Node 18+
 *   2. npm install if node_modules missing
 *   3. Ask: site name, admin email, clerk option (auto-create | bring keys)
 *   4. setup.mjs init              — Clerk app + .env.local + JWT template
 *   5. setup.mjs convex-setup      — login + project creation (handles retries)
 *   6. setup.mjs configure         — webhook + Convex env vars
 *   7. setup.mjs write-install-summary
 *   8. Print summary; offer to launch dev servers in new terminal windows
 */

import { execSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT_DIR, '.env.local');
const SETUP = path.join(__dirname, 'setup.mjs');

process.chdir(ROOT_DIR);

// ---- tiny TTY helpers ------------------------------------------------------

const isTTY = process.stdout.isTTY;
const c = {
  reset: isTTY ? '\x1b[0m' : '',
  bold: isTTY ? '\x1b[1m' : '',
  dim: isTTY ? '\x1b[2m' : '',
  green: isTTY ? '\x1b[32m' : '',
  yellow: isTTY ? '\x1b[33m' : '',
  red: isTTY ? '\x1b[31m' : '',
  cyan: isTTY ? '\x1b[36m' : '',
  magenta: isTTY ? '\x1b[35m' : '',
};

function banner(title) {
  const bar = '='.repeat(Math.max(title.length + 4, 48));
  console.log();
  console.log(`${c.cyan}${c.bold}${bar}${c.reset}`);
  console.log(`${c.cyan}${c.bold}  ${title}${c.reset}`);
  console.log(`${c.cyan}${c.bold}${bar}${c.reset}`);
  console.log();
}

function step(n, total, label) {
  console.log();
  console.log(`${c.magenta}${c.bold}[${n}/${total}] ${label}${c.reset}`);
}

function ok(msg)   { console.log(`  ${c.green}✓${c.reset} ${msg}`); }
function info(msg) { console.log(`  ${c.cyan}•${c.reset} ${msg}`); }
function warn(msg) { console.log(`  ${c.yellow}!${c.reset} ${msg}`); }
function fail(msg) { console.log(`  ${c.red}✗${c.reset} ${msg}`); }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
function ask(prompt) {
  return new Promise(resolve => rl.question(prompt, answer => resolve(answer.trim())));
}

async function askDefault(label, def) {
  const suffix = def ? ` ${c.dim}[${def}]${c.reset}` : '';
  const a = await ask(`${label}${suffix}: `);
  return a || def || '';
}

async function askChoice(label, choices, defaultIdx = 0) {
  console.log();
  console.log(`${c.bold}${label}${c.reset}`);
  choices.forEach((ch, i) => {
    const marker = i === defaultIdx ? `${c.green}${i + 1})${c.reset}` : `  ${i + 1})`;
    console.log(`  ${marker} ${ch.label}${ch.desc ? `  ${c.dim}— ${ch.desc}${c.reset}` : ''}`);
  });
  while (true) {
    const raw = await ask(`Choice [${defaultIdx + 1}]: `);
    if (!raw) return defaultIdx;
    const n = parseInt(raw, 10);
    if (Number.isInteger(n) && n >= 1 && n <= choices.length) return n - 1;
    console.log(`${c.yellow}Please enter a number between 1 and ${choices.length}.${c.reset}`);
  }
}

async function askRequired(label, validate) {
  while (true) {
    const v = await ask(`${label}: `);
    if (v && (!validate || validate(v))) return v;
    console.log(`${c.yellow}A value is required.${c.reset}`);
  }
}

async function pause(msg = 'Press Enter to continue...') {
  await ask(`${c.dim}${msg}${c.reset}`);
}

function bail(msg) {
  fail(msg);
  console.log();
  console.log(`${c.red}Installation aborted.${c.reset}`);
  rl.close();
  process.exit(1);
}

// ---- subprocess helpers ----------------------------------------------------

function extractTrailingJson(text) {
  // setup.mjs ends with a pretty-printed JSON object. Find the outermost
  // {...} block at the tail by scanning from the end for the matching brace.
  if (!text) return null;
  let end = -1;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === '}') { end = i; break; }
  }
  if (end === -1) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = end; i >= 0; i--) {
    const ch = text[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '}') depth++;
    else if (ch === '{') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(text.slice(i, end + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function runSetup(args) {
  // setup.mjs prints human-readable lines then a final JSON doc.
  const res = spawnSync(process.execPath, [SETUP, ...args], {
    cwd: ROOT_DIR,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  });
  const stdout = res.stdout || '';
  const stderr = res.stderr || '';
  const parsed = extractTrailingJson(stdout) || extractTrailingJson(stderr);
  return { code: res.status ?? 0, parsed, stdout, stderr };
}

function runInherit(cmd, args, { timeoutMs } = {}) {
  // Streams stdio to the user so they can see e.g. Convex login URL.
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT_DIR, stdio: 'inherit', shell: false });
    let timer = null;
    if (timeoutMs) {
      timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch {}
      }, timeoutMs);
    }
    child.on('exit', code => {
      if (timer) clearTimeout(timer);
      resolve(code ?? 1);
    });
    child.on('error', () => resolve(1));
  });
}

function which(cmd) {
  const probe = process.platform === 'win32' ? 'where' : 'command';
  const args = process.platform === 'win32' ? [cmd] : ['-v', cmd];
  try {
    const res = spawnSync(probe, args, { encoding: 'utf-8' });
    if (res.status === 0 && res.stdout.trim()) return res.stdout.trim().split(/\r?\n/)[0];
  } catch {}
  return null;
}

function readEnv() {
  if (!fs.existsSync(ENV_FILE)) return {};
  const out = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf-8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// ---- phases ---------------------------------------------------------------

async function phasePrereqs() {
  step(1, 6, 'Checking prerequisites');
  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (major < 18) {
    bail(`Node.js 18+ required. Detected ${process.version}. Update from https://nodejs.org/`);
  }
  ok(`Node.js ${process.version}`);

  const marker = path.join(ROOT_DIR, 'node_modules', '.package-lock.json');
  if (!fs.existsSync(marker)) {
    info('Installing dependencies (can take a few minutes)...');
    const code = await runInherit(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install']);
    if (code !== 0) bail('npm install failed. Check your network and try again.');
    ok('Dependencies installed');
  } else {
    ok('Dependencies already installed');
  }
}

async function phaseCollect() {
  step(2, 6, 'Site configuration');
  const defaultName = path.basename(ROOT_DIR);
  const siteName = await askDefault(`Site name`, defaultName);

  console.log();
  console.log(`${c.dim}Admin email controls who can access the Security Monitoring dashboard.${c.reset}`);
  console.log(`${c.dim}Use the email you'll sign in with. Leave blank to set later.${c.reset}`);
  let adminEmail = await ask('Admin email: ');
  if (!adminEmail) {
    warn('Using placeholder example@example.com — change ADMIN_EMAIL in Convex later.');
    adminEmail = 'example@example.com';
  }

  const clerkChoice = await askChoice('Clerk authentication', [
    { label: 'Create a Clerk app automatically (recommended)', desc: 'No Clerk account needed upfront — you get a claim link at the end' },
    { label: 'I already have Clerk API keys',                  desc: 'Paste your existing pk_/sk_ keys' },
  ], 0);

  let clerkPk = null, clerkSk = null;
  if (clerkChoice === 1) {
    clerkPk = await askRequired('Clerk Publishable Key (pk_test_... or pk_live_...)', v => /^pk_(test|live)_/.test(v));
    clerkSk = await askRequired('Clerk Secret Key (sk_test_... or sk_live_...)',     v => /^sk_(test|live)_/.test(v));
  }

  return { siteName, adminEmail, clerkPk, clerkSk };
}

function renderSteps(stepsArr) {
  for (const s of stepsArr || []) ok(s);
}

async function phaseInit({ siteName, adminEmail, clerkPk, clerkSk }) {
  step(3, 6, 'Initializing environment & Clerk');
  const args = ['init', `--site-name=${siteName}`, `--admin-email=${adminEmail}`];
  if (clerkPk && clerkSk) args.push(`--clerk-pk=${clerkPk}`, `--clerk-sk=${clerkSk}`);

  info('Running setup.mjs init...');
  const { parsed, stderr, code } = runSetup(args);
  if (!parsed || parsed.success === false) {
    fail(parsed?.error || `init exited with code ${code}`);
    if (stderr) console.log(c.dim + stderr.trim() + c.reset);
    bail('Unable to initialize environment.');
  }
  renderSteps(parsed.steps);
  return {
    claimUrl: parsed.claimUrl || null,
    accountless: !!parsed.claimUrl,
    completedSteps: parsed.steps || [],
  };
}

async function phaseConvex({ siteName }) {
  step(4, 6, 'Setting up Convex');
  let team = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const args = ['convex-setup', `--project-name=${siteName}`];
    if (team) args.push(`--team=${team}`);

    info(`Running setup.mjs convex-setup${team ? ` (team: ${team})` : ''}...`);
    const { parsed, stderr } = runSetup(args);

    if (!parsed) {
      fail('Unexpected output from convex-setup');
      if (stderr) console.log(c.dim + stderr.trim() + c.reset);
      bail('Convex setup failed.');
    }

    if (parsed.success) {
      renderSteps(parsed.steps);
      return { completedSteps: parsed.steps || [] };
    }

    if (parsed.needsLogin) {
      warn('Convex login required.');
      console.log();
      console.log(`${c.bold}A browser window will open for Convex login.${c.reset}`);
      console.log(`${c.dim}Complete the sign-in, then return here. (up to 5 min)${c.reset}`);
      await pause('Press Enter to start login...');
      const loginCode = await runInherit(
        process.platform === 'win32' ? 'npx.cmd' : 'npx',
        ['convex', 'login', '--device-name', 'secure-vibe-installer'],
        { timeoutMs: 5 * 60 * 1000 },
      );
      if (loginCode !== 0) {
        warn('Convex login did not complete.');
        const retry = await askChoice('What next?', [
          { label: 'Try the login again' },
          { label: 'Skip — I\'ll finish Convex later manually' },
        ], 0);
        if (retry === 1) bail('Re-run this installer once Convex is logged in.');
      }
      continue; // retry convex-setup
    }

    if (parsed.needsTeamSelection && Array.isArray(parsed.teams) && parsed.teams.length) {
      console.log();
      const idx = await askChoice('Which Convex team should own this project?',
        parsed.teams.map(t => ({ label: t.name, desc: t.slug })), 0);
      team = parsed.teams[idx].slug;
      continue; // retry with team
    }

    // Other error
    fail(parsed.error || 'Convex setup failed.');
    if (parsed.detail) console.log(c.dim + parsed.detail + c.reset);
    if (parsed.hint) info(parsed.hint);
    const again = await askChoice('Try again?', [
      { label: 'Retry' },
      { label: 'Abort — I\'ll fix this manually' },
    ], 0);
    if (again === 1) bail('Convex setup was not completed.');
  }
  bail('Too many Convex setup attempts.');
}

async function phaseConfigure({ adminEmail }) {
  step(5, 6, 'Creating webhook & Convex env vars');
  const env = readEnv();
  const clerkSk = env.CLERK_SECRET_KEY;
  if (!clerkSk) bail('CLERK_SECRET_KEY missing from .env.local — re-run init.');

  info('Running setup.mjs configure...');
  const { parsed, stderr } = runSetup([
    'configure',
    `--clerk-sk=${clerkSk}`,
    `--admin-email=${adminEmail}`,
  ]);
  if (!parsed) {
    if (stderr) console.log(c.dim + stderr.trim() + c.reset);
    bail('Configure step failed.');
  }
  renderSteps(parsed.steps);
  return {
    completedSteps: parsed.steps || [],
    manualSteps: parsed.manualSteps || [],
  };
}

async function phaseSummary({ claimUrl, accountless, completedSteps, manualSteps }) {
  step(6, 6, 'Writing installation summary');
  const escape = s => s.replace(/,/g, '\\,');
  const args = [
    'write-install-summary',
    `--claim-url=${claimUrl || ''}`,
    `--accountless=${accountless ? 'true' : 'false'}`,
    `--completed-steps=${completedSteps.map(escape).join(',')}`,
    `--manual-steps=${manualSteps.map(escape).join(',')}`,
  ];
  const { parsed } = runSetup(args);
  if (parsed?.success) ok(`Saved to ${parsed.path}`);
  else warn('Could not write docs/INSTALL.md (continuing).');
}

// ---- dev-server launcher (optional, post-install) --------------------------

function openNewTerminal(label, command) {
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', label, 'cmd.exe', '/k', command], {
      cwd: ROOT_DIR, detached: true, stdio: 'ignore', windowsHide: false,
    }).unref();
    return true;
  }
  if (process.platform === 'darwin') {
    const esc = command.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const osa = `tell application "Terminal" to do script "cd \\"${ROOT_DIR}\\" && ${esc}"`;
    spawn('osascript', ['-e', osa], { detached: true, stdio: 'ignore' }).unref();
    return true;
  }
  // Linux — try a few common terminal emulators
  const candidates = [
    ['gnome-terminal', ['--title', label, '--', 'bash', '-lc', `${command}; exec bash`]],
    ['konsole',        ['-p', `tabtitle=${label}`, '-e', 'bash', '-lc', `${command}; exec bash`]],
    ['xfce4-terminal', ['--title', label, '-e', `bash -lc "${command}; exec bash"`]],
    ['xterm',          ['-T', label, '-e', `bash -lc "${command}; exec bash"`]],
  ];
  for (const [bin, args] of candidates) {
    if (which(bin)) {
      spawn(bin, args, { cwd: ROOT_DIR, detached: true, stdio: 'ignore' }).unref();
      return true;
    }
  }
  return false;
}

async function offerDevStart() {
  console.log();
  const choice = await askChoice('Start the dev servers now?', [
    { label: 'Yes — open two terminal windows and start them' },
    { label: 'Not yet — I\'ll run them later' },
  ], 0);
  if (choice !== 0) return;
  const a = openNewTerminal('Convex Dev',  process.platform === 'win32' ? 'npx convex dev' : 'npx convex dev');
  const b = openNewTerminal('Next.js Dev', process.platform === 'win32' ? 'npm run dev'   : 'npm run dev');
  if (a && b) {
    ok('Launched `npx convex dev` and `npm run dev` in new windows.');
  } else {
    warn('Could not open a new terminal automatically.');
    info('Run these in two separate terminals:');
    console.log(`    ${c.cyan}npx convex dev${c.reset}`);
    console.log(`    ${c.cyan}npm run dev${c.reset}`);
  }
}

// ---- main ------------------------------------------------------------------

async function main() {
  banner('Secure Vibe Coding OS — Installer');
  console.log(`${c.dim}Everything below is automatic. You\'ll only be asked a few quick questions.${c.reset}`);

  try {
    await phasePrereqs();
    const answers = await phaseCollect();
    const init = await phaseInit(answers);
    const convex = await phaseConvex(answers);
    const configure = await phaseConfigure(answers);

    const completedSteps = [
      'Dependencies installed',
      ...init.completedSteps,
      ...convex.completedSteps,
      ...configure.completedSteps,
    ];
    await phaseSummary({
      claimUrl: init.claimUrl,
      accountless: init.accountless,
      completedSteps,
      manualSteps: configure.manualSteps,
    });

    banner('Installation Complete');
    if (init.accountless && init.claimUrl) {
      console.log(`${c.bold}Claim your Clerk app:${c.reset}`);
      console.log(`  ${c.cyan}${init.claimUrl}${c.reset}`);
      console.log(`${c.dim}  Click "Claim", create your Clerk account, then skip the remaining${c.reset}`);
      console.log(`${c.dim}  setup steps on that page — the installer already did them.${c.reset}`);
      console.log();
    }
    if (configure.manualSteps.length) {
      console.log(`${c.yellow}${c.bold}A few steps need manual follow-up:${c.reset}`);
      for (const s of configure.manualSteps) console.log(`  - ${s}`);
      console.log();
    }
    console.log(`${c.bold}Full summary:${c.reset} docs/INSTALL.md`);
    console.log();
    console.log(`${c.bold}Optional later:${c.reset} enable Billing + create a Plan in Clerk Dashboard.`);

    await offerDevStart();

    console.log();
    ok('All done.');
  } catch (err) {
    fail(err.message || String(err));
    if (err.stack) console.log(c.dim + err.stack + c.reset);
  } finally {
    rl.close();
  }
}

await main();
