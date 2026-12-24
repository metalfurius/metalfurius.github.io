import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const VERSION = 1;
export class ContractError extends Error {
    constructor(code) { super(code); this.code = code; }
}
export const fail = code => { throw new ContractError(code); };
const controls = (value, allowWhitespace = false) => [...value].some(char => char.charCodeAt(0) < 32 && !(allowWhitespace && [9, 10, 13].includes(char.charCodeAt(0))));
const text = (value, max = 1000) => typeof value === 'string' && value.trim().length >= 3 && value.length <= max && !controls(value, true);
const secret = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{16,})\b/;
export const safePath = value => typeof value === 'string' && value.length > 0 && value.length < 240 && !value.startsWith('/') && !/[\\:]/.test(value) && !controls(value) && value.split('/').every(part => part && part !== '.' && part !== '..');
const list = (v, max = 20) => Array.isArray(v) && v.length <= max;
const keys = (v, allowed) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => allowed.includes(k));
export const encode = value => JSON.stringify(value, null, 2) + '\n';
export function parseJson(raw) {
    if (Buffer.byteLength(raw, 'utf8') > 65536) fail('json-size');
    if (secret.test(raw)) fail('secret-like-content');
    try { return JSON.parse(raw); } catch { fail('json-invalid'); }
}
export function validateManifest(m) {
    if (!keys(m, ['schemaVersion', 'contractVersion', 'repository', 'hub', 'role', 'lifecycle', 'privacy', 'documents'])) fail('manifest-fields');
    if (m.schemaVersion !== 1 || m.contractVersion !== VERSION) fail('manifest-version');
    if (!/^metalfurius\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(m.repository) || m.hub !== 'metalfurius/project-knowledge') fail('manifest-repository');
    if (!['source', 'hub'].includes(m.role) || !['active', 'maintenance'].includes(m.lifecycle)) fail('manifest-policy');
    if ((m.role === 'hub') !== (m.repository === m.hub)) fail('manifest-role');
    if (!['standard', 'content-sensitive'].includes(m.privacy)) fail('manifest-privacy');
    if (!list(m.documents) || !m.documents.length || new Set(m.documents).size !== m.documents.length || !m.documents.every(safePath)) fail('manifest-documents');
    if (m.privacy === 'content-sensitive' && m.documents.some(p => !['AGENTS.md', '.knowledge/README.md'].includes(p))) fail('manifest-private-documents');
    return m;
}
export function validateRecord(r, manifest, { exists = () => true, changed = null } = {}) {
    if (!keys(r, ['schemaVersion', 'id', 'date', 'impact', 'summary', 'reason', 'documents', 'evidence'])) fail('record-fields');
    if (r.schemaVersion !== VERSION || !/^[a-z0-9][a-z0-9-]{2,99}$/.test(r.id ?? '')) fail('record-version-id');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '') || !Number.isFinite(Date.parse(r.date)) || new Date(r.date).toISOString().slice(0, 10) !== r.date) fail('record-date');
    if (!['update', 'none'].includes(r.impact) || !text(r.summary) || secret.test(JSON.stringify(r))) fail('record-content');
    if (!list(r.documents) || new Set(r.documents).size !== r.documents.length || !r.documents.every(p => safePath(p) && manifest.documents.includes(p) && exists(p))) fail('record-documents');
    if (r.impact === 'update' && (!r.documents.length || (changed && !r.documents.some(p => changed.has(p))))) fail('record-update-without-document');
    if (r.impact === 'none' && (!text(r.reason) || r.reason.trim().length < 12)) fail('record-missing-reason');
    if (r.reason !== undefined && !text(r.reason)) fail('record-reason');
    if (!list(r.evidence) || !r.evidence.every(ref => {
        if (typeof ref !== 'string' || ref.length > 1000) return false;
        if (safePath(ref)) return exists(ref);
        try { const url = new URL(ref); return url.protocol === 'https:' && !url.username && !url.password && !url.search && url.hostname === 'github.com'; } catch { return false; }
    })) fail('record-evidence');
    return r;
}
export function validateCatalog(c) {
    if (!c || c.schemaVersion !== 1 || !Array.isArray(c.projects) || c.projects.length !== 16) fail('catalog-shape');
    const ids = new Set(); const repos = new Set();
    for (const p of c.projects) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(p.id) || p.repository !== `metalfurius/${p.id}` || ids.has(p.id) || repos.has(p.repository)) fail('catalog-identity');
        ids.add(p.id); repos.add(p.repository);
        if (!['active', 'maintenance', 'paused', 'retired'].includes(p.lifecycle) || !['public', 'private'].includes(p.visibility) || !text(p.defaultBranch, 100)) fail('catalog-state');
        const expected = ['active', 'maintenance'].includes(p.lifecycle) ? 'full' : p.lifecycle === 'paused' ? 'paused' : 'reference';
        if (p.integration !== expected || p.automaticSync !== (expected === 'full' && p.id !== 'project-knowledge')) fail('catalog-integration');
        if (p.baselineSha !== null && !/^[a-f0-9]{40}$/.test(p.baselineSha)) fail('catalog-baseline');
        if (!text(p.lifecycleReason) || p.lifecycleSource !== 'owner' || !/^\d{4}-\d{2}-\d{2}$/.test(p.lifecycleChangedAt)) fail('catalog-owner-decision');
        if (!list(p.documents) || !p.documents.every(safePath) || !['standard', 'content-sensitive'].includes(p.privacy)) fail('catalog-documents');
        if (p.privacy === 'content-sensitive' && p.documents.some(d => !['AGENTS.md', '.knowledge/README.md'].includes(d))) fail('catalog-private-documents');
    }
    return c;
}
export function git(root, ...args) {
    try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 }); }
    catch { fail('git-operation'); }
}
export function checkImpact(root, base, head = 'HEAD') {
    const m = validateManifest(parseJson(fs.readFileSync(path.join(root, '.knowledge/manifest.json'), 'utf8')));
    const read = p => fs.readFileSync(path.join(root, p), 'utf8');
    const exists = p => {
        const target = path.join(root, p);
        try { const stat = fs.lstatSync(target); if (!stat.isFile() || stat.isSymbolicLink()) return false;
            return fs.realpathSync(target).startsWith(fs.realpathSync(root) + path.sep); } catch { return false; }
    };
    for (const p of m.documents) if (!exists(p)) fail('document-missing');
    const dir = path.join(root, '.knowledge/changes');
    const records = fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort() : [];
    const seen = new Set();
    for (const name of records) {
        if (!/^[a-z0-9-]+\.json$/.test(name) || !exists(`.knowledge/changes/${name}`)) fail('record-file');
        const r = validateRecord(parseJson(read(`.knowledge/changes/${name}`)), m, { exists });
        if (name !== `${r.id}.json` || seen.has(r.id)) fail('record-duplicate-id');
        seen.add(r.id);
    }
    if (!base) return { records: seen.size };
    if (!/^[a-f0-9]{40}$/.test(base) || !/^[a-zA-Z0-9/._-]+$/.test(head)) fail('git-ref');
    const changed = new Set(git(root, 'diff', '--name-only', '--no-renames', '-z', base, head).split('\0').filter(Boolean));
    if (!changed.size) return { records: seen.size, changed: 0 };
    // This exemption is hub-only and restricted to the generated import surface.
    if (m.role === 'hub' && [...changed].every(p => /^projects\/[A-Za-z0-9._-]+\/(?:status\.json|updates\/[a-z0-9-]+\.json)$/.test(p))) return { generated: true };
    const statuses = git(root, 'diff', '--name-status', '--no-renames', '-z', base, head).split('\0').filter(Boolean);
    const additions = [];
    for (let i = 0; i < statuses.length; i += 2) {
        const [status, file] = [statuses[i], statuses[i + 1]];
        if (!file?.startsWith('.knowledge/changes/')) continue;
        if (status !== 'A' || !/^\.knowledge\/changes\/[a-z0-9-]+\.json$/.test(file)) fail('record-history-immutable');
        additions.push(file);
    }
    if (!additions.length) fail('knowledge-record-required');
    for (const p of additions) validateRecord(parseJson(read(p)), m, { exists, changed });
    return { records: additions.length, changed: changed.size };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (process.argv.includes('--help')) {
        console.log('node .knowledge/check.mjs [--base <40-character-commit-SHA>]');
        process.exit(0);
    }
    try {
        const root = process.cwd();
        const baseIndex = process.argv.indexOf('--base');
        const base = baseIndex === -1 ? null : process.argv[baseIndex + 1];
        if (base && /^0{40}$/.test(base)) fail('base-ref-required');
        console.log(JSON.stringify({ ok: true, ...checkImpact(root, base) }));
    } catch (e) { console.error(JSON.stringify({ ok: false, code: e instanceof ContractError ? e.code : 'validation-failed' })); process.exitCode = 1; }
}
