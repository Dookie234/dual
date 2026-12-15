// Skills: folders with a SKILL.md (YAML front matter: name, description) plus any files it refers to.
// Same layout as Claude Code skills, so existing skill folders can be added as-is.
//   built-in: <app>/skills/<name>/      user: <DATA>/skills/<name>/
const fs = require('node:fs');
const path = require('node:path');

const BUILTIN = path.join(__dirname, '..', 'skills');
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

function parseSkill(dir) {
  const file = path.join(dir, 'SKILL.md');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const fm = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const field = (k) => {
    if (!fm) return '';
    const m = new RegExp(`^${k}\\s*:\\s*(.*)$`, 'mi').exec(fm[1]);
    if (!m) return '';
    let v = m[1].trim();
    if (v === '>' || v === '|' || v === '>-' || v === '|-') { // folded block
      const rest = fm[1].slice(fm[1].indexOf(m[0]) + m[0].length).split(/\r?\n/);
      const lines = []; for (const l of rest.slice(1)) { if (/^\s+\S/.test(l)) lines.push(l.trim()); else if (l.trim()) break; }
      v = lines.join(' ');
    }
    return v.replace(/^["']|["']$/g, '').trim();
  };
  const name = (field('name') || path.basename(dir)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (!name) return null;
  return { name, description: field('description') || firstLine(text), dir, file };
}
function firstLine(text) {
  const body = text.replace(/^---[\s\S]*?---/, '');
  const l = body.split(/\r?\n/).map((x) => x.replace(/^#+\s*/, '').trim()).find(Boolean);
  return (l || '').slice(0, 200);
}

function scan(root, builtin) {
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
  return entries.filter((e) => e.isDirectory()).map((e) => parseSkill(path.join(root, e.name))).filter(Boolean).map((s) => ({ ...s, builtin }));
}

class Skills {
  constructor(dataDir) { this.userRoot = path.join(dataDir, 'skills'); }

  /** All skills; user skills override built-ins with the same name. */
  list(disabled = []) {
    const map = new Map();
    for (const s of scan(BUILTIN, true)) map.set(s.name, s);
    for (const s of scan(this.userRoot, false)) map.set(s.name, s);
    const off = new Set(disabled);
    return [...map.values()].sort((a, b) => (a.builtin === b.builtin ? a.name.localeCompare(b.name) : a.builtin ? -1 : 1)).map((s) => ({ ...s, enabled: !off.has(s.name) }));
  }

  /** Copies a skill folder (has SKILL.md), or every skill inside a folder of skills. Returns the names added. */
  importFolder(src) {
    const one = parseSkill(src);
    const found = one ? [one] : scan(src, false);
    if (!found.length) throw new Error('No SKILL.md found in that folder (or in its subfolders).');
    fs.mkdirSync(this.userRoot, { recursive: true });
    for (const s of found) {
      const dest = path.join(this.userRoot, s.name);
      if (path.resolve(s.dir) === path.resolve(dest)) continue;
      fs.rmSync(dest, { recursive: true, force: true });
      fs.cpSync(s.dir, dest, { recursive: true, filter: (p) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(p) });
    }
    return found.map((s) => s.name);
  }

  /** Creates a simple skill from text. */
  create({ name, description, instructions }) {
    const n = String(name || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!NAME_RE.test(n)) throw new Error('Skill name: letters, numbers and dashes (max 40).');
    const d = String(description || '').replace(/\s+/g, ' ').trim();
    if (!d) throw new Error('Add a short description: it tells the agents when to use the skill.');
    if (!String(instructions || '').trim()) throw new Error('Add the instructions for the skill.');
    const dir = path.join(this.userRoot, n);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${n}\ndescription: ${d.replace(/\n/g, ' ')}\n---\n\n${String(instructions).trim()}\n`);
    return n;
  }

  remove(name) {
    const s = scan(this.userRoot, false).find((x) => x.name === name);
    if (!s) throw new Error('Built-in skills can only be turned off, not removed.');
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
}

module.exports = { Skills };
