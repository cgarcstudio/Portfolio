/* ==========================================================================
   CGArc Editor
   A local tool for editing data/portfolio.json. It runs in Chrome or Edge and
   reads/writes the site folder on this computer (File System Access API).
   It never talks to GitHub or the live site; publishing stays in GitHub Desktop.
   ========================================================================== */
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const IMAGE_RE = /\.(webp|jpe?g|png|avif|gif)$/i;
const SITE_BASE = new URL('../', location.href).href;
const CAN_PICK = 'showDirectoryPicker' in window;

const state = {
    root: null,          // FileSystemDirectoryHandle of the site folder
    demo: false,         // read-only look around, data from the site itself
    data: null,          // parsed portfolio.json
    loadedText: '',      // the file text as last read or written
    groups: [],
    group: null,         // the section shown in the main area
    edit: null,          // { group, original, isNew, v, dirty }
    blobs: new Map(),    // path -> object URL (folder mode)
    lastDir: null,       // last image folder picked, to start the next picker there
    demoDirty: false,
    search: ''
};

/* --------------------------------------------------------------------------
   Small storage: remembers the folder and keeps backups (IndexedDB)
   -------------------------------------------------------------------------- */
const db = {
    open() {
        return this._p ||= new Promise((res, rej) => {
            const r = indexedDB.open('cgarc-editor', 1);
            r.onupgradeneeded = () => {
                r.result.createObjectStore('kv');
                r.result.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
            };
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
    },
    async tx(store, mode, fn) {
        const d = await this.open();
        return new Promise((res, rej) => {
            const t = d.transaction(store, mode);
            const out = fn(t.objectStore(store));
            t.oncomplete = () => res(out && 'result' in out ? out.result : out);
            t.onerror = () => rej(t.error);
        });
    },
    get: (k) => db.tx('kv', 'readonly', s => s.get(k)),
    set: (k, v) => db.tx('kv', 'readwrite', s => s.put(v, k)),
    addBackup: (b) => db.tx('backups', 'readwrite', s => s.add(b)),
    allBackups: () => db.tx('backups', 'readonly', s => s.getAll()),
    delBackup: (id) => db.tx('backups', 'readwrite', s => s.delete(id))
};
const MAX_BACKUPS = 40;

/* --------------------------------------------------------------------------
   Files in the site folder
   -------------------------------------------------------------------------- */
async function handleAt(path, kind = 'file') {
    const parts = path.split('/').filter(Boolean);
    let dir = state.root;
    for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
    const last = parts[parts.length - 1];
    return kind === 'dir' ? dir.getDirectoryHandle(last) : dir.getFileHandle(last);
}
async function exists(path) {
    try { await handleAt(path); return true; } catch { return false; }
}
async function readData() {
    const f = await (await handleAt('data/portfolio.json')).getFile();
    return f.text();
}
async function writeData(text) {
    const h = await handleAt('data/portfolio.json');
    const w = await h.createWritable();
    await w.write(text);
    await w.close();
}
/** sitemap.xml lists every page for Google; it is rewritten on each save */
function sitemapXML(data) {
    const site = data.site;
    const base = String((site.seo && site.seo.url) || 'https://cgarc.xyz').replace(/\/+$/, '');
    const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const urls = ['', 'about.html', ...site.divisions.map(d => `division.html?id=${d.id}`)];
    const items = data.projects.filter(p => p && p.category && p.url);
    items.filter(p => String(p.id).startsWith('cat_')).forEach(p => urls.push(p.url));
    items.filter(p => !String(p.id).startsWith('cat_') && p.details && /^product\.html/.test(p.url)).forEach(p => urls.push(p.url));
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + [...new Set(urls)].map(u => `  <url><loc>${xmlEsc(base + '/' + u)}</loc></url>\n`).join('') + '</urlset>\n';
}
async function writeSitemap(data) {
    try {
        const xml = sitemapXML(data);
        const h = await state.root.getFileHandle('sitemap.xml', { create: true });
        if ((await (await h.getFile()).text()) === xml) return;
        const w = await h.createWritable();
        await w.write(xml);
        await w.close();
    } catch (e) { console.warn('sitemap not written', e); }
}
async function ensurePermission(handle, mode = 'readwrite') {
    if ((await handle.queryPermission({ mode })) === 'granted') return true;
    return (await handle.requestPermission({ mode })) === 'granted';
}
/** Path of a picked file or folder inside the site folder, or null if it is outside */
async function relPath(handle) {
    const parts = await state.root.resolve(handle);
    return parts ? parts.join('/') : null;
}
/** A URL an <img> can show: a local file in folder mode, the site copy otherwise. null = file not found */
async function imgURL(path) {
    if (!path) return null;
    if (/^(https?:|data:|blob:)/.test(path)) return path;
    if (!state.root) return SITE_BASE + path;
    if (state.blobs.has(path)) return state.blobs.get(path);
    try {
        const file = await (await handleAt(path)).getFile();
        const url = URL.createObjectURL(file);
        state.blobs.set(path, url);
        return url;
    } catch { return null; }
}
function forgetBlobs(prefix = '') {
    for (const [p, u] of state.blobs) if (p.startsWith(prefix)) { URL.revokeObjectURL(u); state.blobs.delete(p); }
}

/* --------------------------------------------------------------------------
   Start screen
   -------------------------------------------------------------------------- */
async function initStart() {
    if (!CAN_PICK) {
        $('#openFolder').disabled = true;
        $('#startNote').textContent = 'این مرورگر انتخاب پوشه را پشتیبانی نمی‌کند. برای ذخیره، ویرایشگر را با Chrome یا Edge باز کنید. در این مرورگر فقط حالت نمایشی کار می‌کند.';
    }
    try {
        const saved = CAN_PICK && await db.get('root');
        if (saved) {
            const b = $('#reopenFolder');
            b.hidden = false;
            b.textContent = `باز کردن دوباره‌ی «${saved.name}»`;
            b.onclick = () => guard(async () => {
                if (!(await ensurePermission(saved))) throw new Error('اجازه‌ی دسترسی به پوشه داده نشد.');
                await connect(saved);
            });
        }
    } catch { /* storage not available: fine */ }

    $('#openFolder').onclick = () => guard(async () => {
        let handle;
        try { handle = await window.showDirectoryPicker({ id: 'cgarc-site', mode: 'readwrite' }); }
        catch (e) { if (e.name === 'AbortError') return; throw e; }
        await connect(handle);
    });
    $('#openDemo').onclick = () => guard(async () => {
        const r = await fetch(SITE_BASE + 'data/portfolio.json', { cache: 'no-cache' });
        if (!r.ok) throw new Error('فایل داده‌ی سایت پیدا نشد.');
        state.loadedText = await r.text();
        state.data = JSON.parse(state.loadedText);
        state.demo = true;
        startApp();
    });
}
async function guard(fn) {
    $('#startError').textContent = '';
    try { await fn(); } catch (e) { $('#startError').textContent = e.message || String(e); console.error(e); }
}
async function connect(handle) {
    state.root = handle;
    let text;
    try { text = await readData(); }
    catch {
        state.root = null;
        throw new Error('فایل data/portfolio.json در این پوشه نیست. پوشه‌ی اصلی سایت را انتخاب کنید (همان که index.html داخلش است).');
    }
    try { state.data = JSON.parse(text); }
    catch (e) { state.root = null; throw new Error('فایل JSON خراب است و باز نمی‌شود: ' + e.message); }
    state.loadedText = text;
    state.demo = false;
    try { await db.set('root', handle); } catch { /* not critical */ }
    startApp();
}

/* --------------------------------------------------------------------------
   Sections (built from the JSON, so new divisions or collections show up by themselves)
   -------------------------------------------------------------------------- */
const projects = () => state.data.projects;
const isEntry = (p) => p && p.id && p.category;

function buildGroups() {
    const groups = CONTENT.map(sec => ({ key: `txt:${sec.key}`, kind: 'content', section: sec, label: sec.title }));
    for (const d of state.data.site.divisions) {
        const cats = d.categories || [d.id];
        if (d.layout === 'collections') {
            groups.push({ key: `col:${d.id}`, kind: 'collection', division: d, cats, label: 'Collections' });
            for (const c of projects().filter(p => isEntry(p) && cats.includes(p.category) && String(p.id).startsWith('cat_'))) {
                groups.push({ key: `cat:${c.id.slice(4)}`, kind: 'model', division: d, category: c.id.slice(4), collection: c, label: c.title });
            }
        } else {
            groups.push({ key: `div:${d.id}`, kind: d.layout === 'gallery' ? 'showcase' : 'product', division: d, cats, category: cats[0], label: d.name });
        }
    }
    state.groups = groups;
}
function groupItems(g) {
    const all = projects().filter(isEntry);
    if (g.kind === 'collection') return all.filter(p => g.cats.includes(p.category) && String(p.id).startsWith('cat_'));
    if (g.kind === 'model') return all.filter(p => p.category === g.category);
    return all.filter(p => g.cats.includes(p.category) && !String(p.id).startsWith('cat_'));
}
const groupByKey = (key) => state.groups.find(g => g.key === key);
const collectionsOf = (d) => state.groups.filter(g => g.kind === 'model' && g.division.id === d.id);

/* --------------------------------------------------------------------------
   App shell
   -------------------------------------------------------------------------- */
function startApp() {
    $('#start').hidden = true;
    $('#app').hidden = false;
    $('#btnDownload').hidden = !state.demo;
    buildGroups();
    const keep = state.group && groupByKey(state.group.key);
    state.group = keep || state.groups.find(g => g.kind !== 'content');
    renderAll();
}
function renderAll() {
    renderStatus();
    renderSidebar();
    renderMain();
}
function renderStatus() {
    const total = projects().filter(p => isEntry(p) && !String(p.id).startsWith('cat_')).length;
    $('#status').innerHTML = state.demo
        ? `<span class="dot demo"></span><span><b>حالت نمایشی</b> — تغییرات فقط در همین صفحه می‌مانند${state.demoDirty ? '. برای نگه داشتنشان «دانلود JSON» را بزنید.' : '.'}</span>`
        : `<span class="dot"></span><span>پوشه: <b class="ltr">${esc(state.root.name)}</b> · ${total} محصول · ذخیره مستقیم در <code>data/portfolio.json</code></span>`;
}
function renderSidebar() {
    let html = `<div class="side-group" style="--c:#9aa3b5"><div class="side-title"><span>Site content</span><i></i></div>`;
    for (const g of state.groups.filter(x => x.kind === 'content')) {
        html += `<button class="side-item side-fa${state.group && state.group.key === g.key ? ' active' : ''}" type="button" data-key="${esc(g.key)}"><span>${esc(g.label)}</span></button>`;
    }
    html += `</div>`;
    for (const d of state.data.site.divisions) {
        const own = state.groups.filter(g => g.division && g.division.id === d.id);
        html += `<div class="side-group" style="--c:${esc(d.accent)}"><div class="side-title"><span>${esc(d.name)}</span><i></i></div>`;
        for (const g of own) {
            const sub = g.kind === 'model';
            html += `<button class="side-item${sub ? ' sub' : ''}${state.group && state.group.key === g.key ? ' active' : ''}" type="button" data-key="${esc(g.key)}">
                <span class="side-label">${esc(g.kind === 'collection' ? 'All collections' : g.label)}</span><span class="count">${groupItems(g).length}</span></button>`;
        }
        html += `</div>`;
    }
    $('#sidebar').innerHTML = html;
    $$('#sidebar .side-item').forEach(b => b.onclick = async () => {
        if (state.content && state.content.dirty && b.dataset.key !== state.group.key) {
            const c = await ask('تغییرات ذخیره نشده', 'تغییرات این صفحه هنوز ذخیره نشده‌اند.', [{ id: 'save', label: 'ذخیره', primary: true }, { id: 'leave', label: 'خروج بدون ذخیره', danger: true }, { id: 'stay', label: 'ماندن' }]);
            if (c === 'save') { if (!(await saveContent())) return; }
            else if (c !== 'leave') return;
        }
        state.content = null;
        state.group = groupByKey(b.dataset.key);
        state.search = '';
        renderSidebar();
        renderMain();
    });
}

const KIND_INFO = {
    product: { add: 'محصول جدید', what: 'محصول' },
    showcase: { add: 'پروژه‌ی جدید', what: 'پروژه' },
    model: { add: 'مدل جدید', what: 'مدل' },
    collection: { add: 'مجموعه‌ی جدید', what: 'مجموعه' }
};

function renderMain() {
    const g = state.group;
    const main = $('#main');
    if (!g) { main.innerHTML = '<p class="empty">بخشی پیدا نشد.</p>'; return; }
    if (g.kind === 'content') return renderContent(g);
    const d = g.division;
    const items = groupItems(g);
    const q = state.search.trim().toLowerCase();
    const shown = q ? items.filter(p => `${p.title} ${p.id}`.toLowerCase().includes(q)) : items;
    const info = KIND_INFO[g.kind];
    const title = g.kind === 'model' ? `${d.name} · ${g.label}` : g.kind === 'collection' ? `${d.name} · Collections` : d.name;
    const light = g.kind === 'model' || g.kind === 'collection';

    main.style.setProperty('--c', d.accent);
    main.innerHTML = `
        <div class="main-head">
            <div>
                <h1><i></i>${esc(title)}</h1>
                <div class="sub">${items.length} ${info.what}${g.kind === 'model' ? ` · <span class="ltr">category.html?id=${esc(g.category)}</span>` : ''}</div>
            </div>
            <div class="main-tools">
                <input class="search" type="search" placeholder="Search…" value="${esc(state.search)}" aria-label="جستجو">
                <button class="btn btn-primary" type="button" data-add>+ ${info.add}</button>
            </div>
        </div>
        <p class="hint">${q ? 'در حالت جستجو جابه‌جایی غیرفعال است.' : 'برای تغییر ترتیب، کارت‌ها را بکشید و رها کنید. اولین کارت (بالا راست) همان اولین کارت در سایت است.'} برای ویرایش روی هر کارت کلیک کنید.</p>
        <div class="items" id="items">
            <button class="tile tile-add" type="button" data-add><span>+</span>${info.add}</button>
            ${shown.map(p => `
                <div class="tile" draggable="${q ? 'false' : 'true'}" data-id="${esc(p.id)}" tabindex="0" role="button">
                    <div class="tile-media ${light ? 'light' : 'dark'}"><img alt="" data-src="${esc(p.image || '')}"></div>
                    <span class="tile-badge">${esc(p.id)}</span>
                    <div class="tile-body">
                        <span class="tile-title">${esc(p.title)}</span>
                        <span class="tile-meta">${esc(g.kind === 'collection' ? `${groupItems(groupByKey('cat:' + p.id.slice(4)) || { kind: 'model', category: p.id.slice(4) }).length} models` : (p.details && p.details.page_subtitle) || p.type || '')}</span>
                    </div>
                </div>`).join('')}
        </div>
        ${!shown.length && q ? '<p class="empty">چیزی پیدا نشد.</p>' : ''}`;

    const search = $('.search', main);
    search.oninput = () => {
        state.search = search.value;
        const pos = search.selectionStart;
        renderMain();
        const s = $('.search', main); s.focus(); s.setSelectionRange(pos, pos);
    };
    $$('[data-add]', main).forEach(b => b.onclick = () => openEditor(g, null));
    $$('.tile[data-id]', main).forEach(t => {
        const open = () => openEditor(g, projects().find(p => p.id === t.dataset.id));
        t.onclick = open;
        t.onkeydown = (e) => { if (e.key === 'Enter') open(); };
    });
    loadImages(main);
    if (!q) enableDrag($('#items'), '.tile[data-id]', (from, to) => reorder(g, from, to));
}
async function loadImages(root) {
    for (const img of $$('img[data-src]', root)) {
        const url = await imgURL(img.dataset.src);
        if (url) img.src = url;
        else img.replaceWith(Object.assign(document.createElement('span'), { className: 'missing', textContent: 'عکس پیدا نشد' }));
    }
}

/* Drag and drop for tiles and gallery thumbnails */
function enableDrag(container, selector, onDrop) {
    let dragged = null;
    $$(selector, container).forEach(el => {
        el.addEventListener('dragstart', (e) => {
            dragged = el; el.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', '');
        });
        el.addEventListener('dragend', () => { el.classList.remove('dragging'); $$('.drop-before, .drop-after', container).forEach(x => x.classList.remove('drop-before', 'drop-after')); });
        el.addEventListener('dragover', (e) => {
            if (!dragged || dragged === el) return;
            e.preventDefault();
            const els = $$(selector, container);
            el.classList.add(els.indexOf(dragged) < els.indexOf(el) ? 'drop-after' : 'drop-before');
        });
        el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
        el.addEventListener('drop', (e) => {
            e.preventDefault();
            if (!dragged || dragged === el) return;
            const els = $$(selector, container);
            onDrop(els.indexOf(dragged), els.indexOf(el));
            dragged = null;
        });
    });
}

/* --------------------------------------------------------------------------
   Saving: every change is written straight to data/portfolio.json, with a backup
   -------------------------------------------------------------------------- */
async function commit(next, note) {
    const text = JSON.stringify(next, null, 2);
    if (state.demo) {
        state.data = next;
        state.loadedText = text;
        state.demoDirty = true;
        afterChange();
        toast('در حالت نمایشی، تغییر فقط در همین صفحه است. برای نگه داشتنش «دانلود JSON» را بزنید.');
        return true;
    }
    try {
        if (!(await ensurePermission(state.root))) throw new Error('اجازه‌ی نوشتن در پوشه داده نشد.');
        const onDisk = await readData();
        if (onDisk !== state.loadedText) {
            const choice = await ask('فایل بیرون از ویرایشگر عوض شده',
                'فایل <code>portfolio.json</code> بعد از باز کردن ویرایشگر تغییر کرده است (مثلاً با Pull در GitHub Desktop یا ویرایش دستی). اگر بازنویسی کنید، آن تغییرات از بین می‌روند. اگر نسخه‌ی جدید را بارگذاری کنید، تغییرات همین فرم از بین می‌روند.',
                [{ id: 'reload', label: 'بارگذاری نسخه‌ی جدید', primary: true }, { id: 'overwrite', label: 'بازنویسی', danger: true }, { id: 'cancel', label: 'انصراف' }]);
            if (choice === 'reload') { await reloadFromDisk(); if (state.edit) closeEditor(true); return false; }
            if (choice !== 'overwrite') return false;
        }
        const previous = onDisk;
        await saveBackup(previous, note);
        await writeData(text);
        await writeSitemap(next);
        state.data = next;
        state.loadedText = text;
        afterChange();
        toast(`ذخیره شد: ${note}`, { label: 'برگرداندن', run: () => restoreText(previous, `برگرداندن «${note}»`) });
        return true;
    } catch (e) {
        console.error(e);
        toast('ذخیره نشد: ' + (e.message || e), null, true);
        return false;
    }
}
function afterChange() {
    if (state.content) state.content = null;
    buildGroups();
    if (state.group) state.group = groupByKey(state.group.key) || state.groups[0];
    renderAll();
}
async function saveBackup(text, note) {
    try {
        await db.addBackup({ time: Date.now(), note, text, folder: state.root ? state.root.name : 'demo' });
        const all = await db.allBackups();
        for (const b of all.slice(0, Math.max(0, all.length - MAX_BACKUPS))) await db.delBackup(b.id);
    } catch (e) { console.warn('backup failed', e); }
}
async function restoreText(text, note) {
    let next;
    try { next = JSON.parse(text); } catch { toast('این نسخه خراب است.', null, true); return; }
    await commit(next, note);
}
async function reloadFromDisk(silent) {
    const text = await readData();
    state.data = JSON.parse(text);
    state.loadedText = text;
    forgetBlobs();
    afterChange();
    if (!silent) toast('آخرین نسخه‌ی فایل بارگذاری شد.');
}
// When you come back from GitHub Desktop after a Pull, pick up the new file
window.addEventListener('focus', async () => {
    if (!state.root || state.edit || (state.content && state.content.dirty) || !$('#modal').hidden) return;
    try {
        const text = await readData();
        if (text !== state.loadedText) { await reloadFromDisk(true); toast('فایل JSON بیرون از ویرایشگر عوض شده بود؛ نسخه‌ی جدید بارگذاری شد.'); }
    } catch { /* permission may need a click; ignore */ }
});

/* Insert, move, delete, reorder */
function indexOfId(list, id) { return list.findIndex(p => p && p.id === id); }

/** Puts a new item at the top of its group (the site shows the first one first) */
function insertTop(list, item, matchFn, noteText) {
    const first = list.findIndex(p => isEntry(p) && matchFn(p));
    if (first >= 0) { list.splice(first, 0, item); return; }
    const note = list.findIndex(p => p && p._note === noteText);
    if (note >= 0) { list.splice(note + 1, 0, item); return; }
    list.push({ _note: noteText }, item);
}
function groupMatcher(g) {
    if (g.kind === 'model') return p => p.category === g.category;
    if (g.kind === 'collection') return p => g.cats.includes(p.category) && String(p.id).startsWith('cat_');
    return p => g.cats.includes(p.category) && !String(p.id).startsWith('cat_');
}
function groupNote(g) {
    if (g.kind === 'model') return `--- ${g.division.name} ${g.label} ---`;
    if (g.kind === 'collection') return `--- ${g.division.name} collections (the tiles on the ${g.division.name} page) ---`;
    return `--- ${g.division.name} ---`;
}
async function reorder(g, from, to) {
    const next = clone(state.data);
    const items = groupItems(g).map(p => p.id);
    const slots = items.map(id => indexOfId(next.projects, id));
    const order = [...items];
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    const byId = Object.fromEntries(slots.map(i => [next.projects[i].id, next.projects[i]]));
    slots.forEach((slot, n) => { next.projects[slot] = byId[order[n]]; });
    await commit(next, 'تغییر ترتیب');
}
async function removeItem(g, item) {
    if (g.kind === 'collection') {
        const n = projects().filter(p => p.category === item.id.slice(4)).length;
        if (n) { await ask('این مجموعه خالی نیست', `«${esc(item.title)}» هنوز ${n} مدل دارد. اول مدل‌ها را حذف کنید یا به مجموعه‌ی دیگری ببرید.`, [{ id: 'ok', label: 'باشه', primary: true }]); return false; }
    }
    const ok = await ask('حذف شود؟', `«${esc(item.title)}» از فایل JSON حذف می‌شود. فایل‌های عکس دست نمی‌خورند. از «نسخه‌های پشتیبان» می‌توانید برش گردانید.`,
        [{ id: 'yes', label: 'حذف', danger: true }, { id: 'no', label: 'انصراف' }]);
    if (ok !== 'yes') return false;
    const next = clone(state.data);
    next.projects.splice(indexOfId(next.projects, item.id), 1);
    return commit(next, `حذف ${item.title}`);
}

/* --------------------------------------------------------------------------
   Form values <-> JSON entries
   -------------------------------------------------------------------------- */
const lines = (text) => String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }

function youtubeId(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
    return m ? m[1] : null;
}
const embedURL = (id) => `https://www.youtube.com/embed/${id}`;

function fromItem(p, kind) {
    const det = p.details || {};
    return {
        id: String(p.id || ''),
        title: p.title || '',
        page_title: det.page_title && det.page_title !== p.title ? det.page_title : '',
        subtitle: det.page_subtitle || '',
        type: p.type || '',
        category: p.category || '',
        cover: p.image || '',
        gallery: [...(det.gallery || [])],
        buy_link: det.buy_link || '',
        button_text: det.button_text || '',
        video: det.video_link || '',
        features: (det.features || []).join('\n'),
        specs: (det.specifications || []).join('\n'),
        overview: clone(det.overview || []),
        description: det.description || '',
        slug: kind === 'collection' ? String(p.id).replace(/^cat_/, '') : '',
        banner: p.banner || '',
        coverAuto: !p.image || p.image === (det.gallery || [])[0],
        galleryDir: (det.gallery && det.gallery[0]) ? det.gallery[0].split('/').slice(0, -1).join('/') : ''
    };
}

/** Builds the JSON entry. Keeps any keys the editor does not know about. */
function toItem(v, g, original) {
    const kind = g.kind;
    const base = original ? clone(original) : {};
    const set = (obj, key, val) => { if (val === '' || val == null || (Array.isArray(val) && !val.length)) delete obj[key]; else obj[key] = val; };

    if (kind === 'collection') {
        const slug = v.slug;
        const out = { id: `cat_${slug}`, title: v.title.trim(), category: g.cats[0], type: v.type.trim(), image: v.cover.trim(), url: `category.html?id=${slug}`, banner: v.banner.trim() };
        const merged = Object.assign(original ? base : {}, out);
        if (!merged.banner) delete merged.banner;
        if (!merged.type) delete merged.type;
        return merged;
    }

    const id = v.id.trim();
    const item = original ? base : {};
    item.id = id;
    item.title = v.title.trim();
    item.category = kind === 'model' ? (v.category || g.category) : (original ? original.category : g.category);
    item.type = v.type.trim();
    item.image = v.cover.trim();
    if (kind === 'product' || kind === 'showcase') {
        const oldUrl = original && original.url;
        if (!oldUrl || oldUrl === `product.html?id=${original.id}`) item.url = `product.html?id=${id}`;
    }
    const det = item.details ? item.details : (item.details = {});
    det.page_title = v.page_title.trim() || item.title;
    det.page_subtitle = v.subtitle.trim();
    if (kind !== 'showcase') set(det, 'buy_link', v.buy_link.trim());
    if (kind === 'product') {
        const yid = youtubeId(v.video);
        set(det, 'video_link', yid ? embedURL(yid) : '');
        set(det, 'button_text', v.button_text.trim());
    }
    det.gallery = v.gallery.slice();
    if (kind === 'product') {
        set(det, 'features', lines(v.features));
        set(det, 'specifications', lines(v.specs));
    }
    if (kind === 'product' || kind === 'showcase') {
        set(det, 'overview', v.overview.filter(b => String(b.content || '').trim()).map(b => ({ type: b.type, content: b.content.trim() })));
    }
    // Lines left as just a label ("Size:") are dropped, so the site shows no empty rows
    if (kind === 'model') set(det, 'description', String(v.description || '').split('\n').map(s => s.trimEnd()).filter(s => !/^[^:]+:$/.test(s.trim())).join('\n').trim());

    // Keep a tidy key order for new entries
    if (!original) {
        const order = ['page_title', 'page_subtitle', 'buy_link', 'video_link', 'button_text', 'gallery', 'features', 'specifications', 'overview', 'description'];
        const sorted = {};
        for (const k of order) if (k in det) sorted[k] = det[k];
        item.details = sorted;
    }
    return item;
}

/** A sensible next id, following the pattern already used in that section */
function nextId(g) {
    const taken = new Set(projects().filter(p => p && p.id).map(p => String(p.id)));
    const items = groupItems(g);
    const numeric = (p) => /^\d+$/.test(String(p.id));
    if (g.kind === 'product' && (!items.length || items.every(numeric))) {
        // Product pages use numbers shared by all divisions (product.html?id=9)
        const max = Math.max(0, ...projects().filter(p => p && p.id && numeric(p)).map(p => +p.id));
        return String(max + 1);
    }
    const parsed = items.map(p => String(p.id).match(/^(.*?)(\d+)$/)).filter(Boolean);
    let prefix, width = 0, n = 1;
    if (parsed.length) {
        const counts = {};
        parsed.forEach(m => counts[m[1]] = (counts[m[1]] || 0) + 1);
        prefix = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
        const nums = parsed.filter(m => m[1] === prefix).map(m => m[2]);
        n = Math.max(...nums.map(Number)) + 1;
        if (nums.some(x => x.length > 1 && x.startsWith('0'))) width = Math.max(...nums.map(x => x.length));
    } else {
        prefix = (g.category || g.division.id).slice(0, 4) + '_';
        width = 2;
    }
    let id;
    do { id = prefix + String(n).padStart(width, '0'); n++; } while (taken.has(id));
    return id;
}

/** Description lines for a new ArchViz model: lines that the latest models share stay, the rest keep only their label */
function descriptionTemplate(items) {
    const recent = items.slice(0, 3).map(p => String((p.details || {}).description || '').split('\n'));
    if (!recent.length || !recent[0].join('').trim()) return '';
    return recent[0].map(line => {
        if (recent.every(d => d.includes(line))) return line;
        const i = line.indexOf(':');
        return i > 0 ? line.slice(0, i + 1) + ' ' : null;
    }).filter(l => l != null).join('\n');
}

function newValues(g) {
    const items = groupItems(g);
    const top = items[0];
    const v = fromItem({}, g.kind);
    v.id = g.kind === 'collection' ? '' : nextId(g);
    v.category = g.category || '';
    v.coverAuto = true;
    if (top) {
        const det = top.details || {};
        if (g.kind !== 'collection') v.type = top.type || '';
        if (g.kind !== 'collection') v.subtitle = g.kind === 'model' ? (det.page_subtitle || '') : '';
        if (g.kind === 'product') v.button_text = det.button_text || '';
        if (g.kind === 'model') v.description = descriptionTemplate(items);
        if (g.kind === 'showcase') v.subtitle = det.page_subtitle || '';
    }
    return v;
}

/* --------------------------------------------------------------------------
   Editing drawer
   -------------------------------------------------------------------------- */
function openEditor(g, item, opts = {}) {
    const isNew = !item || opts.duplicate;
    const v = item ? fromItem(item, g.kind) : newValues(g);
    if (opts.duplicate) {
        v.id = g.kind === 'collection' ? '' : nextId(g);
        v.title = v.title + ' copy';
        v.slug = '';
        v.banner = '';
    }
    state.edit = { group: g, original: isNew ? null : item, isNew, v, dirty: !!opts.duplicate, slugTouched: false };
    const info = KIND_INFO[g.kind];
    $('#drawerTitle').textContent = isNew ? `${info.add} — ${g.kind === 'model' ? g.division.name + ' · ' + g.label : g.division.name}` : `ویرایش ${info.what}: ${item.title}`;
    renderForm();
    setupPreview();
    $('#formErrors').innerHTML = '';
    $('#drawer').hidden = false;
    setTimeout(() => { const f = $('#form [data-k="title"]'); if (f && isNew) f.focus(); }, 50);
}
async function closeEditor(force) {
    if (!force && state.edit && state.edit.dirty) {
        const c = await ask('تغییرات ذخیره نشده', 'از این فرم خارج می‌شوید و تغییرات ذخیره‌نشده از بین می‌روند.', [{ id: 'leave', label: 'خروج بدون ذخیره', danger: true }, { id: 'stay', label: 'ماندن', primary: true }]);
        if (c !== 'leave') return;
    }
    $('#drawer').hidden = true;
    state.edit = null;
}
$$('#drawer [data-close]').forEach(b => b.onclick = () => closeEditor());

function field(label, key, o = {}) {
    const v = state.edit.v;
    const val = v[key] ?? '';
    const attrs = `data-k="${key}" ${o.readonly ? 'readonly' : ''} placeholder="${esc(o.placeholder || '')}"`;
    let input;
    if (o.type === 'textarea') input = `<textarea ${attrs} rows="${o.rows || 4}">${esc(val)}</textarea>`;
    else if (o.type === 'select') input = `<select ${attrs}>${o.options.map(([k, t]) => `<option value="${esc(k)}"${k === val ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    else input = `<input type="${o.type || 'text'}" ${attrs} value="${esc(val)}">`;
    return `<label class="field" data-field="${key}"><span>${label}${o.optional ? ' <small>(اختیاری)</small>' : ''}</span>${input}${o.help ? `<span class="help">${o.help}</span>` : ''}${o.extra || ''}</label>`;
}

function renderForm() {
    const { group: g, v, isNew, original } = state.edit;
    const k = g.kind;
    let html = '';

    if (k === 'collection') {
        html += `<div class="fieldset"><div class="fieldset-title">مجموعه</div>
            <div class="row">${field('عنوان', 'title', { placeholder: 'Bathroom' })}
            ${field('شناسه در لینک', 'slug', { help: 'فقط حروف کوچک انگلیسی و عدد. لینک صفحه: <span class="ltr">category.html?id=…</span>' + (isNew ? '' : '<br>اگر عوضش کنید، مدل‌های این مجموعه خودکار همراهش می‌آیند، ولی لینک‌هایی که قبلاً جایی گذاشته‌اید دیگر کار نمی‌کنند.') })}</div>
            ${field('نوع', 'type', { optional: true, placeholder: 'Bath - Shower - Sink' })}
            </div>`;
        html += coverBlock('عکس کارت مجموعه', 'روی صفحه‌ی ArchViz نشان داده می‌شود.');
        html += `<div class="fieldset"><div class="fieldset-title">بنر بالای صفحه</div>
            ${field('مسیر بنر', 'banner', { optional: true, help: 'عکس ۱۹۲۰×۳۸۴. اگر فایل نباشد، عکس کارت جایش نشان داده می‌شود.' })}</div>`;
    } else {
        html += `<div class="fieldset"><div class="fieldset-title">اطلاعات اصلی</div>
            <div class="row">${field('عنوان', 'title', { placeholder: k === 'model' ? 'Flower collection 05' : 'AeroPod Vehicle Concept' })}
            ${field('شناسه (id)', 'id', { help: isNew ? 'خودکار پیشنهاد شد؛ اگر لازم است عوضش کنید. تکراری نباشد.' : 'قابل اصلاح است؛ ولی لینک‌هایی که قبلاً از این محصول به اشتراک گذاشته‌اید دیگر کار نمی‌کنند.' })}</div>
            <div class="row">${field('زیرعنوان', 'subtitle', { optional: k !== 'product', placeholder: k === 'model' ? 'Premium high-poly asset…' : 'Hard-Surface - Blender Tutorial', help: k === 'model' ? '' : 'زیر عنوان روی کارت و صفحه‌ی محصول.' })}
            ${field('نوع (type)', 'type', { optional: true, placeholder: k === 'product' ? 'FULL TUTORIAL' : '' })}</div>
            ${k !== 'model' ? field('عنوان صفحه', 'page_title', { optional: true, help: 'اگر خالی بماند، همان عنوان کارت در صفحه‌ی محصول می‌آید.' }) : ''}
            ${k === 'model' ? field('مجموعه', 'category', { type: 'select', options: collectionsOf(g.division).map(c => [c.category, c.label]), help: 'با عوض کردن این، مدل به بالای مجموعه‌ی دیگر منتقل می‌شود.' }) : ''}
            </div>`;
        html += galleryBlock();
        html += coverBlock(k === 'model' ? 'عکس کارت' : 'عکس کارت (کاور)', k === 'model' ? 'به‌طور پیش‌فرض همان عکس اول گالری است.' : 'عکس روی کارت. اگر فایل جدایی ندارد، همان عکس اول گالری می‌ماند.');
        if (k !== 'showcase') {
            html += `<div class="fieldset"><div class="fieldset-title">خرید</div>
                <div class="row">${field('لینک خرید', 'buy_link', { optional: k !== 'product', placeholder: 'https://…' })}
                ${k === 'product' ? field('متن دکمه', 'button_text', { optional: true, placeholder: 'BUY TUTORIAL', help: 'اگر خالی بماند: ' + esc(state.data.site.labels.buy || 'Buy') }) : ''}</div></div>`;
        }
        if (k === 'product') {
            const yid = youtubeId(v.video);
            html += `<div class="fieldset"><div class="fieldset-title">ویدیو</div>
                ${field('لینک یوتیوب', 'video', { optional: true, placeholder: 'https://www.youtube.com/watch?v=…', help: 'هر نوع لینک یوتیوب را بچسبانید؛ خودش درستش می‌کند. اگر خالی باشد، بخش ویدیو نمایش داده نمی‌شود.', extra: `<div id="ytInfo">${ytInfo(yid)}</div>` })}</div>`;
            html += `<div class="fieldset"><div class="fieldset-title">ویژگی‌ها و مشخصات</div>
                <div class="row">${field('ویژگی‌ها (Features)', 'features', { type: 'textarea', rows: 6, optional: true, help: 'هر خط یک مورد.' })}
                ${field('مشخصات (Specifications)', 'specs', { type: 'textarea', rows: 6, optional: true, help: 'هر خط یک مورد.' })}</div></div>`;
        }
        if (k === 'model') {
            html += `<div class="fieldset"><div class="fieldset-title">مشخصات</div>
                ${field('مشخصات مدل', 'description', { type: 'textarea', rows: 10, optional: true, help: 'هر خط به شکل <span class="ltr">Label: Value</span>، مثل <span class="ltr">Size: 11 MB</span>. خط‌های مشترک با مدل‌های قبلی از قبل پر شده‌اند.' })}</div>`;
        }
        if (k === 'product' || k === 'showcase') html += overviewBlock();
    }

    if (!isNew) {
        html += `<div class="fieldset"><div class="fieldset-title">کارهای دیگر</div>
            <div class="modal-actions">
                <button class="btn btn-small" type="button" id="btnDuplicate">ساخت کپی از این</button>
                ${k === 'product' || k === 'showcase' ? `<a class="btn btn-small btn-ghost" href="../${esc(original.url || 'product.html?id=' + original.id)}" target="_blank" rel="noopener">دیدن در سایت</a>` : ''}
                ${k === 'collection' ? `<a class="btn btn-small btn-ghost" href="../${esc(original.url)}" target="_blank" rel="noopener">دیدن در سایت</a>` : ''}
                <button class="btn btn-small btn-danger" type="button" id="btnDelete">حذف</button>
            </div></div>`;
    }

    const form = $('#form');
    form.innerHTML = html;
    bindForm(form);
    renderGallery();
    renderCover();
}

function ytInfo(yid) {
    if (yid === '') return '';
    if (yid === null) return '<span class="help" style="color:var(--danger)">این لینک یوتیوب شناخته نشد.</span>';
    return `<div class="help ltr">${esc(embedURL(yid))}</div><img class="yt-thumb" src="https://img.youtube.com/vi/${yid}/mqdefault.jpg" alt="">`;
}

function galleryBlock() {
    const folderBtns = state.root ? `
        <button class="btn btn-small btn-primary" type="button" id="gPickDir">انتخاب پوشه‌ی عکس‌ها</button>
        <button class="btn btn-small" type="button" id="gRescan">بازخوانی پوشه</button>
        <button class="btn btn-small btn-ghost" type="button" id="gAddFiles">افزودن فایل</button>` :
        `<span class="help">در حالت نمایشی انتخاب پوشه کار نمی‌کند؛ مسیرها را در کادر پایین بنویسید.</span>`;
    return `<div class="fieldset"><div class="fieldset-title">گالری عکس‌ها <span class="gallery-path" id="gPath"></span></div>
        <div class="gallery-tools">${folderBtns}</div>
        <p class="help" style="font-size:12px;color:var(--faint)">پوشه را انتخاب کنید؛ همه‌ی عکس‌های داخلش به ترتیب شماره اضافه می‌شوند. عکسی به اسم <span class="ltr">cover</span> کاور می‌شود و در گالری نمی‌آید. برای تغییر ترتیب بکشید، ★ = کاور، ✕ = حذف از گالری.</p>
        <p class="help" style="font-size:12px;color:var(--faint)">جای عکس‌های این بخش: <span class="ltr">${esc(imageFolderOf(state.edit.group))}/&lt;نام محصول&gt;/</span></p>
        <div class="gallery-grid" id="gGrid"></div>
        <details${state.root ? '' : ' open'}><summary class="help" style="cursor:pointer">مسیرها به‌صورت متن</summary>
            <label class="field" style="margin-top:8px"><textarea id="gText" rows="5" data-k="__galleryText"></textarea><span class="help">هر خط یک مسیر، مثل <span class="ltr">public/image/archviz/products/kitchen/k19/preview01.webp</span></span></label>
        </details></div>`;
}
function coverBlock(title, help) {
    return `<div class="fieldset"><div class="fieldset-title">${title}</div>
        <div class="cover-row"><div class="cover-thumb" id="coverThumb"></div>
        ${field('مسیر عکس', 'cover', { help })}
        ${state.root ? '<button class="btn btn-small" type="button" id="coverPick">انتخاب فایل</button>' : ''}</div></div>`;
}
function overviewBlock() {
    return `<div class="fieldset"><div class="fieldset-title">توضیحات (Overview) <small class="help">اختیاری</small></div>
        <div class="blocks" id="blocks"></div>
        <div class="add-blocks">
            <button class="btn btn-small" type="button" data-addblock="paragraph">+ پاراگراف</button>
            <button class="btn btn-small" type="button" data-addblock="heading">+ تیتر</button>
            <button class="btn btn-small" type="button" data-addblock="warning">+ نکته‌ی رنگی</button>
            <button class="btn btn-small" type="button" data-addblock="quote">+ نقل‌قول</button>
        </div>
        <span class="help" style="font-size:12px;color:var(--faint)">می‌توانید از <span class="ltr">&lt;strong&gt;</span> برای پررنگ و <span class="ltr">&lt;br&gt;</span> برای خط جدید استفاده کنید.</span></div>`;
}

function bindForm(form) {
    const e = state.edit;
    const v = e.v;
    $$('[data-k]', form).forEach(el => {
        const key = el.dataset.k;
        if (key === '__galleryText') return;
        el.addEventListener('input', () => {
            v[key] = el.value;
            e.dirty = true;
            if (key === 'title' && e.group.kind === 'collection' && e.isNew && !e.slugTouched) {
                v.slug = slugify(v.title);
                const s = $('[data-k="slug"]', form); if (s) s.value = v.slug;
                syncBanner();
            }
            if (key === 'slug') { e.slugTouched = true; v.slug = slugify(el.value); if (el.value !== v.slug) el.value = v.slug; syncBanner(); }
            if (key === 'cover') { v.coverAuto = v.cover === v.gallery[0]; renderCover(); renderGallery(); }
            if (key === 'video') $('#ytInfo').innerHTML = ytInfo(youtubeId(v.video));
            el.closest('.field')?.classList.remove('invalid');
            schedulePreview();
        });
    });
    const gText = $('#gText', form);
    if (gText) gText.addEventListener('change', () => {
        v.gallery = lines(gText.value);
        e.dirty = true;
        afterGalleryChange();
    });
    $('#gPickDir', form)?.addEventListener('click', pickGalleryDir);
    $('#gRescan', form)?.addEventListener('click', () => scanGalleryDir(true));
    $('#gAddFiles', form)?.addEventListener('click', addGalleryFiles);
    $('#coverPick', form)?.addEventListener('click', pickCover);
    $$('[data-addblock]', form).forEach(b => b.onclick = () => { v.overview.push({ type: b.dataset.addblock, content: '' }); e.dirty = true; renderBlocks(true); });
    if ($('#blocks', form)) renderBlocks();
    $('#btnDelete', form)?.addEventListener('click', async () => {
        if (await removeItem(e.group, e.original)) closeEditor(true);
    });
    $('#btnDuplicate', form)?.addEventListener('click', async () => {
        if (e.dirty) {
            const c = await ask('اول ذخیره شود؟', 'تغییرات این فرم هنوز ذخیره نشده‌اند. کپی از نسخه‌ی ذخیره‌شده ساخته می‌شود.', [{ id: 'go', label: 'ادامه', primary: true }, { id: 'no', label: 'انصراف' }]);
            if (c !== 'go') return;
        }
        openEditor(e.group, e.original, { duplicate: true });
    });
}
function syncBanner() {
    const e = state.edit;
    if (e.group.kind !== 'collection' || !e.isNew) return;
    e.v.banner = e.v.slug ? `public/image/banners/banner_${e.group.division.id}_${e.v.slug}.webp` : '';
    const b = $('#form [data-k="banner"]'); if (b) b.value = e.v.banner;
}

/* Overview blocks */
const BLOCK_TYPES = [['paragraph', 'پاراگراف'], ['heading', 'تیتر'], ['warning', 'نکته‌ی رنگی'], ['quote', 'نقل‌قول']];
function renderBlocks(focusLast) {
    const e = state.edit;
    const box = $('#blocks');
    box.innerHTML = e.v.overview.map((b, i) => `
        <div class="block" data-i="${i}">
            <select data-bt>${BLOCK_TYPES.map(([k, t]) => `<option value="${k}"${k === b.type ? ' selected' : ''}>${t}</option>`).join('')}</select>
            <textarea data-bc rows="${b.type === 'heading' ? 1 : 3}">${esc(b.content)}</textarea>
            <div class="block-actions">
                <button class="icon-btn small" type="button" data-up title="بالا">▲</button>
                <button class="icon-btn small" type="button" data-down title="پایین">▼</button>
                <button class="icon-btn small" type="button" data-del title="حذف">✕</button>
            </div>
        </div>`).join('') || '<p class="help" style="font-size:12px;color:var(--faint)">هنوز توضیحی ندارد.</p>';
    $$('.block', box).forEach(row => {
        const i = +row.dataset.i;
        const b = e.v.overview[i];
        $('[data-bt]', row).onchange = (ev) => { b.type = ev.target.value; e.dirty = true; schedulePreview(); };
        $('[data-bc]', row).oninput = (ev) => { b.content = ev.target.value; e.dirty = true; schedulePreview(); };
        $('[data-up]', row).onclick = () => { if (i > 0) { e.v.overview.splice(i - 1, 0, e.v.overview.splice(i, 1)[0]); e.dirty = true; renderBlocks(); } };
        $('[data-down]', row).onclick = () => { if (i < e.v.overview.length - 1) { e.v.overview.splice(i + 1, 0, e.v.overview.splice(i, 1)[0]); e.dirty = true; renderBlocks(); } };
        $('[data-del]', row).onclick = () => { e.v.overview.splice(i, 1); e.dirty = true; renderBlocks(); };
    });
    if (focusLast) $$('[data-bc]', box).pop()?.focus();
    schedulePreview();
}

/* Gallery */
/** Each division keeps its images in public/image/<division id>/ */
function imageFolderOf(g) {
    const id = g.division.id;
    if (g.kind === 'model') return `public/image/${id}/products/${g.category}`;
    if (g.kind === 'collection') return `public/image/${id}/covers`;
    if (g.kind === 'showcase') return `public/image/${id}`;
    return `public/image/${id}/products`;
}
/** Where the file pickers open: the item's own folder, else its division's folder */
async function pickerStart() {
    const e = state.edit;
    const tries = [];
    if (e) {
        if (e.v.galleryDir) tries.push(e.v.galleryDir);
        else if (e.v.cover) tries.push(e.v.cover.split('/').slice(0, -1).join('/'));
        tries.push(imageFolderOf(e.group), `public/image/${e.group.division.id}`);
    }
    for (const t of tries) { try { return await handleAt(t, 'dir'); } catch { /* try the next */ } }
    return state.lastDir || state.root;
}
async function pickGalleryDir() {
    const e = state.edit;
    let dir;
    try {
        dir = await window.showDirectoryPicker({ startIn: await pickerStart(), mode: 'read' });
    } catch (err) { if (err.name !== 'AbortError') toast(err.message, null, true); return; }
    const rel = await relPath(dir);
    if (rel === null) { toast('این پوشه بیرون از پوشه‌ی سایت است. اول عکس‌ها را داخل پوشه‌ی public سایت بگذارید.', null, true); return; }
    state.lastDir = dir;
    e.v.galleryDir = rel;
    await scanGalleryDir();
}
async function scanGalleryDir(fresh) {
    const e = state.edit;
    if (!e.v.galleryDir) { toast('اول یک پوشه انتخاب کنید.'); return; }
    let dir;
    try { dir = await handleAt(e.v.galleryDir, 'dir'); }
    catch { toast('پوشه پیدا نشد: ' + e.v.galleryDir, null, true); return; }
    if (fresh) forgetBlobs(e.v.galleryDir + '/');
    const names = [];
    for await (const [name, h] of dir.entries()) if (h.kind === 'file' && IMAGE_RE.test(name)) names.push(name);
    names.sort(natural.compare);
    if (!names.length) { toast('داخل این پوشه عکسی نیست.', null, true); return; }
    const coverName = names.find(n => /^cover\./i.test(n));
    const gallery = names.filter(n => n !== coverName).map(n => `${e.v.galleryDir}/${n}`);
    e.v.gallery = gallery.length ? gallery : names.map(n => `${e.v.galleryDir}/${n}`);
    if (coverName) { e.v.cover = `${e.v.galleryDir}/${coverName}`; e.v.coverAuto = false; }
    e.dirty = true;
    afterGalleryChange();
    toast(`${e.v.gallery.length} عکس پیدا شد${coverName ? ' + کاور' : ''}.`);
}
async function addGalleryFiles() {
    const e = state.edit;
    let handles;
    try {
        handles = await window.showOpenFilePicker({ multiple: true, startIn: await pickerStart(), types: [{ description: 'Images', accept: { 'image/*': ['.webp', '.jpg', '.jpeg', '.png', '.avif'] } }] });
    } catch (err) { if (err.name !== 'AbortError') toast(err.message, null, true); return; }
    const paths = [];
    for (const h of handles) {
        const rel = await relPath(h);
        if (rel === null) { toast('فایل «' + h.name + '» بیرون از پوشه‌ی سایت است.', null, true); continue; }
        paths.push(rel);
    }
    paths.sort(natural.compare);
    e.v.gallery.push(...paths.filter(p => !e.v.gallery.includes(p)));
    e.dirty = true;
    afterGalleryChange();
}
async function pickCover() {
    const e = state.edit;
    let h;
    try {
        [h] = await window.showOpenFilePicker({ startIn: await pickerStart(), types: [{ description: 'Images', accept: { 'image/*': ['.webp', '.jpg', '.jpeg', '.png', '.avif'] } }] });
    } catch (err) { if (err.name !== 'AbortError') toast(err.message, null, true); return; }
    const rel = await relPath(h);
    if (rel === null) { toast('این فایل بیرون از پوشه‌ی سایت است.', null, true); return; }
    e.v.cover = rel;
    e.v.coverAuto = rel === e.v.gallery[0];
    e.dirty = true;
    $('#form [data-k="cover"]').value = rel;
    renderCover(); renderGallery(); schedulePreview();
}
function afterGalleryChange() {
    const v = state.edit.v;
    if (v.coverAuto || !v.cover) { v.cover = v.gallery[0] || ''; v.coverAuto = true; }
    const c = $('#form [data-k="cover"]'); if (c) c.value = v.cover;
    if (v.gallery[0]) v.galleryDir = v.gallery[0].split('/').slice(0, -1).join('/');
    renderGallery(); renderCover(); schedulePreview();
}
async function renderGallery() {
    const grid = $('#gGrid');
    if (!grid) return;
    const v = state.edit.v;
    $('#gPath').textContent = v.galleryDir ? v.galleryDir + '/' : '';
    $('#gText').value = v.gallery.join('\n');
    grid.innerHTML = v.gallery.map((p, i) => `
        <div class="g-item${p === v.cover ? ' cover' : ''}" draggable="true" data-i="${i}" title="${esc(p)}">
            <img alt="" data-src="${esc(p)}">
            <span class="g-num">${i + 1}</span>
            ${p === v.cover ? '<span class="g-cover-tag">کاور</span>' : ''}
            <span class="g-actions"><button type="button" data-cover title="کاور شود">★</button><button type="button" data-rm title="حذف از گالری">✕</button></span>
        </div>`).join('') || '<p class="help" style="font-size:12px;color:var(--faint)">هنوز عکسی ندارد.</p>';
    $$('.g-item', grid).forEach(el => {
        const i = +el.dataset.i;
        $('[data-cover]', el).onclick = () => { v.cover = v.gallery[i]; v.coverAuto = i === 0; state.edit.dirty = true; afterGalleryChange(); };
        $('[data-rm]', grid.children[i]).onclick = () => { v.gallery.splice(i, 1); state.edit.dirty = true; afterGalleryChange(); };
    });
    enableDrag(grid, '.g-item', (from, to) => {
        const [m] = v.gallery.splice(from, 1);
        v.gallery.splice(to, 0, m);
        state.edit.dirty = true;
        afterGalleryChange();
    });
    for (const img of $$('img[data-src]', grid)) {
        const url = await imgURL(img.dataset.src);
        if (url) { img.src = url; img.onerror = () => markMissing(img); }
        else markMissing(img);
    }
}
function markMissing(img) {
    const box = img.closest('.g-item');
    if (!box) return;
    box.classList.add('missing');
    img.replaceWith(Object.assign(document.createElement('span'), { textContent: 'پیدا نشد: ' + img.dataset.src.split('/').pop() }));
}
async function renderCover() {
    const box = $('#coverThumb');
    if (!box) return;
    const p = state.edit.v.cover;
    box.innerHTML = '';
    if (!p) { box.textContent = 'بدون عکس'; return; }
    const url = await imgURL(p);
    if (url) { const img = new Image(); img.src = url; img.onerror = () => { box.textContent = 'پیدا نشد'; }; box.appendChild(img); }
    else box.textContent = 'پیدا نشد';
}

/* --------------------------------------------------------------------------
   Checks before saving
   -------------------------------------------------------------------------- */
function validate() {
    const { group: g, v, isNew, original } = state.edit;
    const errors = [];
    const bad = (key, msg) => { errors.push(msg); $(`#form [data-field="${key}"]`)?.classList.add('invalid'); };
    const taken = new Set(projects().filter(p => p && p.id).map(p => String(p.id)));
    if (!v.title.trim()) bad('title', 'عنوان خالی است.');
    if (g.kind === 'collection') {
        if (!v.slug) bad('slug', 'شناسه‌ی لینک خالی است.');
        else if ((isNew || 'cat_' + v.slug !== original.id) && taken.has('cat_' + v.slug)) bad('slug', 'مجموعه‌ای با این شناسه هست.');
    } else {
        const id = v.id.trim();
        if (!id) bad('id', 'شناسه خالی است.');
        else if (!/^[A-Za-z0-9_-]+$/.test(id)) bad('id', 'شناسه فقط حروف انگلیسی، عدد، _ و - داشته باشد.');
        else if ((isNew || id !== String(original.id)) && taken.has(id)) bad('id', `شناسه‌ی «${id}» قبلاً استفاده شده.`);
        if (!v.gallery.length) errors.push('گالری خالی است؛ پوشه‌ی عکس‌ها را انتخاب کنید.');
        if (g.kind === 'product' && !v.subtitle.trim()) bad('subtitle', 'زیرعنوان خالی است.');
        if (v.buy_link.trim() && !/^https?:\/\//.test(v.buy_link.trim())) bad('buy_link', 'لینک خرید باید با https:// شروع شود.');
        if (g.kind === 'product' && v.video.trim() && !youtubeId(v.video)) bad('video', 'لینک یوتیوب شناخته نشد.');
    }
    if (!v.cover.trim()) bad('cover', 'عکس کارت انتخاب نشده.');
    return errors;
}
async function missingFiles() {
    if (!state.root) return [];
    const v = state.edit.v;
    const paths = [...new Set([v.cover, ...v.gallery].filter(Boolean))];
    const out = [];
    for (const p of paths) if (!(await exists(p))) out.push(p);
    return out;
}

$('#btnSave').onclick = saveEditor;
async function saveEditor() {
    const e = state.edit;
    if (!e) return;
    $$('#form .invalid').forEach(x => x.classList.remove('invalid'));
    const errors = validate();
    if (errors.length) { $('#formErrors').innerHTML = `<ul>${errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`; return; }
    $('#formErrors').innerHTML = '';

    const missing = await missingFiles();
    if (missing.length) {
        const c = await ask('چند عکس پیدا نشد', `این فایل‌ها در پوشه‌ی سایت نیستند و در سایت نمایش داده نمی‌شوند:<br><code style="display:block;margin-top:8px;white-space:pre-wrap">${missing.map(esc).join('\n')}</code>`,
            [{ id: 'save', label: 'با این حال ذخیره کن' }, { id: 'back', label: 'برگشت', primary: true }]);
        if (c !== 'save') return;
    }

    const g = e.group;
    // An existing entry whose id changed: links shared earlier stop working, so ask once
    const oldId = e.original ? String(e.original.id) : null;
    const newId = g.kind === 'collection' ? 'cat_' + e.v.slug : e.v.id.trim();
    const renamed = !e.isNew && oldId !== newId;
    if (renamed) {
        const c = await ask('شناسه عوض شود؟', `شناسه از <code>${esc(oldId)}</code> به <code>${esc(newId)}</code> تغییر می‌کند. لینک‌هایی که قبلاً با شناسه‌ی قدیمی جایی گذاشته‌اید (مثلاً در اینستاگرام یا یوتیوب) دیگر به این صفحه نمی‌رسند.`,
            [{ id: 'yes', label: 'تغییر شناسه', primary: true }, { id: 'no', label: 'برگشت' }]);
        if (c !== 'yes') return;
        if (g.kind === 'collection') {
            const oldSlug = oldId.replace(/^cat_/, '');
            const auto = (slug) => `public/image/banners/banner_${g.division.id}_${slug}.webp`;
            if (e.v.banner === auto(oldSlug)) e.v.banner = auto(e.v.slug);
        }
    }
    const item = toItem(e.v, g, e.original);
    const next = clone(state.data);
    const list = next.projects;

    if (e.isNew) {
        if (g.kind === 'collection') {
            // New tile goes after the last collection; its models get their own labelled group at the end
            const last = list.map((p, i) => [p, i]).filter(([p]) => isEntry(p) && groupMatcher(g)(p)).pop();
            if (last) list.splice(last[1] + 1, 0, item); else insertTop(list, item, groupMatcher(g), groupNote(g));
            list.push({ _note: `--- ${g.division.name} ${item.title} ---` });
        } else {
            const target = g.kind === 'model' ? (groupByKey('cat:' + item.category) || g) : g;
            insertTop(list, item, groupMatcher(target), groupNote(target));
        }
    } else {
        const at = indexOfId(list, e.original.id);
        if (g.kind === 'model' && item.category !== e.original.category) {
            list.splice(at, 1);
            const target = groupByKey('cat:' + item.category);
            insertTop(list, item, groupMatcher(target), groupNote(target));
        } else list[at] = item;
        // A renamed collection takes its models along
        if (renamed && g.kind === 'collection') {
            const oldSlug = oldId.replace(/^cat_/, '');
            for (const p of list) if (isEntry(p) && p.category === oldSlug) p.category = e.v.slug;
        }
    }

    $('#btnSave').disabled = true;
    const ok = await commit(next, `${e.isNew ? 'افزودن' : renamed ? `تغییر شناسه‌ی ${item.title} به ${newId}` : 'ویرایش'} ${renamed ? '' : item.title}`.trim());
    $('#btnSave').disabled = false;
    if (ok) {
        if (g.kind === 'model' && item.category !== g.category) state.group = groupByKey('cat:' + item.category) || state.group;
        renderAll();
        closeEditor(true);
    }
}

/* --------------------------------------------------------------------------
   Live preview: the site's own CSS and card templates, in an iframe
   -------------------------------------------------------------------------- */
let previewTimer = 0;
function setupPreview() {
    const frame = $('#preview');
    frame.onload = () => renderPreview();
    frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${esc(SITE_BASE)}">
        <link rel="stylesheet" href="css/style.css">
        <style>
            body { padding: 18px; cursor: auto; overflow-x: hidden; }
            .cursor, .to-top { display: none !important; }
            .pv-card { width: 300px; max-width: 100%; margin-bottom: 26px; }
            .pv-card.small { width: 230px; }
            .pv-label { font: 600 11px/1 sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #6b7385; margin: 0 0 10px; }
            .pv-page h1 { font-family: var(--font-display); font-weight: 400; font-size: 1.6rem; line-height: 1.15; margin: 4px 0 14px; }
            .pv-page .pv-sub { color: var(--accent); font-weight: 600; font-size: .9rem; }
            .pv-thumbs { display: flex; gap: 6px; flex-wrap: wrap; margin: 12px 0 18px; }
            .pv-thumbs img { width: 52px; height: 52px; object-fit: cover; border-radius: 6px; background: var(--studio); }
            .pv-page .btn { margin-bottom: 18px; }
            .pv-page .product-h { margin-top: 18px; }
            .pv-video { font-size: .85rem; color: #949cab; margin-bottom: 14px; }
            a { pointer-events: none; }
        </style></head><body><div id="pv"></div><script src="js/components.js"><\/script></body></html>`;
}
function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 160);
}
async function renderPreview() {
    const e = state.edit;
    const frame = $('#preview');
    if (!e || !frame.contentWindow) return;
    let C;
    try { C = frame.contentWindow.eval('Components'); } catch { return; }
    const root = frame.contentDocument.getElementById('pv');
    if (!C || !root) return;

    const g = e.group;
    const d = g.division;
    const labels = state.data.site.labels;
    const item = toItem(e.v, g, e.original);
    const show = clone(item);
    show.image = (await imgURL(item.image)) || '';
    const det = show.details || {};
    const thumbs = [];
    for (const p of (det.gallery || []).slice(0, 12)) thumbs.push((await imgURL(p)) || '');

    let html = '';
    if (g.kind === 'collection') {
        const n = projects().filter(p => p.category === e.v.slug).length;
        html = `<p class="pv-label">Collection tile</p><div class="pv-card">${C.collectionTile(show, n, labels.models, d.accent)}</div>`;
    } else if (g.kind === 'model') {
        const specs = String(det.description || '').split('\n').filter(Boolean).map(line => {
            const [k, ...rest] = line.split(':');
            return rest.length ? `<div><dt>${esc(k.trim())}</dt><dd>${esc(rest.join(':').trim())}</dd></div>` : `<div class="full"><dd>${esc(line)}</dd></div>`;
        }).join('');
        html = `<p class="pv-label">Card</p><div class="pv-card small">${C.modelCard(show, d.accent)}</div>
            <p class="pv-label">Quick view</p>
            <div class="qv-info pv-page" style="--accent:${esc(d.accent)}">
                <div class="pv-thumbs">${thumbs.map(u => `<img src="${esc(u)}" alt="">`).join('')}</div>
                <p class="pv-sub">${esc(det.page_subtitle || '')}</p>
                <h1>${esc(det.page_title || item.title)}</h1>
                ${specs ? `<dl class="spec-list">${specs}</dl>` : ''}
                ${det.buy_link ? `<span class="btn btn-primary" style="background:var(--accent);color:#fff">${esc(labels.buy)}</span>` : ''}
            </div>`;
    } else {
        const list = (a) => (a || []).map(x => `<li>${x}</li>`).join('');
        html = `<p class="pv-label">Card</p><div class="pv-card">${C.productCard(show, d.accent)}</div>
            <p class="pv-label">${g.kind === 'showcase' ? 'Project page' : 'Product page'}</p>
            <div class="pv-page" style="--accent:${esc(d.accent)}">
                <div class="pv-thumbs">${thumbs.map(u => `<img src="${esc(u)}" alt="">`).join('')}</div>
                <p class="pv-sub">${esc(det.page_subtitle || '')}</p>
                <h1>${esc(det.page_title || item.title)}</h1>
                ${det.buy_link ? `<span class="btn btn-primary" style="background:var(--accent);color:#fff">${esc(det.button_text || labels.buy)}</span>` : ''}
                ${det.video_link ? `<p class="pv-video">▶ ${esc(labels.video || 'Video')}: ${esc(det.video_link)}</p>` : ''}
                ${det.features && det.features.length ? `<h2 class="product-h">${esc(labels.features)}</h2><ul class="facts">${list(det.features)}</ul>` : ''}
                ${det.specifications && det.specifications.length ? `<h2 class="product-h">${esc(labels.specs)}</h2><ul class="facts">${list(det.specifications)}</ul>` : ''}
                ${det.overview && det.overview.length ? `<h2 class="product-h">${esc(labels.overview)}</h2><div class="rich">${C.richText(det.overview)}</div>` : ''}
            </div>`;
    }
    root.innerHTML = html;
}

/* --------------------------------------------------------------------------
   Backups, download, dialogs, toast
   -------------------------------------------------------------------------- */
$('#btnBackups').onclick = async () => {
    let list = [];
    try { list = (await db.allBackups()).reverse(); } catch { /* no storage */ }
    const fmt = (t) => new Date(t).toLocaleString('fa-IR');
    const body = list.length ? `<div class="backup-list">${list.map(b => `
        <div class="backup"><div><b>${esc(b.note || 'بدون توضیح')}</b><small>${fmt(b.time)} · ${(b.text.length / 1024).toFixed(0)} KB · ${esc(b.folder || '')}</small></div>
        <div class="modal-actions"><button class="btn btn-small" type="button" data-restore="${b.id}">بازگردانی</button><button class="btn btn-small btn-ghost" type="button" data-dl="${b.id}">دانلود</button></div></div>`).join('')}</div>`
        : '<p class="muted">هنوز نسخه‌ی پشتیبانی نیست. قبل از هر ذخیره، نسخه‌ی قبلی فایل اینجا نگه داشته می‌شود (۴۰ نسخه‌ی آخر).</p>';
    openModal(`<h3>نسخه‌های پشتیبان</h3><p class="muted" style="font-size:13px">هر نسخه، فایل JSON <b>قبل از</b> آن تغییر است. بازگردانی خودش هم یک تغییر جدید است و می‌شود برش گرداند. این پشتیبان‌ها فقط در همین مرورگر نگه داشته می‌شوند.</p>${body}
        <div class="modal-actions"><button class="btn" type="button" data-close>بستن</button></div>`);
    $$('[data-restore]', $('#modalPanel')).forEach(b => b.onclick = async () => {
        const bk = list.find(x => x.id === +b.dataset.restore);
        closeModal();
        const c = await ask('بازگردانی این نسخه؟', `فایل JSON به نسخه‌ی «${esc(bk.note)}» (${fmt(bk.time)}) برمی‌گردد.`, [{ id: 'yes', label: 'بازگردانی', primary: true }, { id: 'no', label: 'انصراف' }]);
        if (c === 'yes') restoreText(bk.text, `بازگردانی نسخه‌ی ${fmt(bk.time)}`);
    });
    $$('[data-dl]', $('#modalPanel')).forEach(b => b.onclick = () => {
        const bk = list.find(x => x.id === +b.dataset.dl);
        download(bk.text, `portfolio-backup-${new Date(bk.time).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`);
    });
};
$('#btnDownload').onclick = () => download(JSON.stringify(state.data, null, 2), 'portfolio.json');
function download(text, name) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

let modalResolve = null;
function openModal(html) {
    $('#modalPanel').innerHTML = html;
    $('#modal').hidden = false;
    $$('#modal [data-close]').forEach(b => b.onclick = () => closeModal());
    setTimeout(() => $('#modalPanel .btn-primary, #modalPanel .btn')?.focus(), 30);
}
function closeModal(value) {
    $('#modal').hidden = true;
    if (modalResolve) { const r = modalResolve; modalResolve = null; r(value); }
}
/** A small question dialog. Resolves with the id of the button pressed (undefined if dismissed). */
function ask(title, html, buttons) {
    return new Promise(res => {
        if (modalResolve) modalResolve(undefined);
        openModal(`<h3>${esc(title)}</h3><div class="muted">${html}</div><div class="modal-actions">${buttons.map(b =>
            `<button class="btn${b.primary ? ' btn-primary' : ''}${b.danger ? ' btn-danger' : ''}" type="button" data-answer="${b.id}">${esc(b.label)}</button>`).join('')}</div>`);
        modalResolve = res;
        $$('#modalPanel [data-answer]').forEach(b => b.onclick = () => closeModal(b.dataset.answer));
    });
}

let toastTimer = 0;
function toast(msg, action, isError) {
    const t = $('#toast');
    t.className = 'toast show' + (isError ? ' error' : '');
    t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
    if (action) $('button', t).onclick = () => { t.classList.remove('show'); action.run(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), action ? 9000 : isError ? 7000 : 3200);
}

/* Keyboard: Esc closes, Ctrl+S saves */
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (!$('#modal').hidden) closeModal();
        else if (state.edit) closeEditor();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (state.edit) { e.preventDefault(); saveEditor(); }
        else if (state.content) { e.preventDefault(); saveContent(); }
    }
});
window.addEventListener('beforeunload', (e) => {
    if ((state.edit && state.edit.dirty) || (state.content && state.content.dirty) || state.demoDirty) { e.preventDefault(); e.returnValue = ''; }
});


/* ==========================================================================
   Site content: the texts of the pages, the team, links and labels.
   Each page is described once (CONTENT); one form builder draws them all.
   ========================================================================== */
const SOCIAL_ICONS = ['instagram', 'youtube', 'telegram', 'whatsapp', 'x', 'facebook', 'pinterest', 'link', 'mail'];
const LINK_HELP = 'صفحه‌ی داخل سایت (مثل <span class="ltr">division.html?id=courses</span> یا <span class="ltr">#stores</span>) یا یک آدرس کامل.';

const CONTENT = [
    { key: 'home', title: 'صفحه‌ی اول', page: 'index.html', fields: [
        { type: 'group', title: 'بالای صفحه (Hero)', fields: [
            { path: 'site.hero.title', label: 'عنوان بزرگ', type: 'textarea', rows: 2 },
            { path: 'site.hero.text', label: 'متن زیر عنوان', type: 'textarea', rows: 3 },
            { type: 'row', fields: [{ path: 'site.hero.primary.label', label: 'دکمه‌ی اول — متن' }, { path: 'site.hero.primary.href', label: 'دکمه‌ی اول — لینک', help: LINK_HELP }] },
            { type: 'row', fields: [{ path: 'site.hero.secondary.label', label: 'دکمه‌ی دوم — متن' }, { path: 'site.hero.secondary.href', label: 'دکمه‌ی دوم — لینک' }] },
            { type: 'row', fields: [{ path: 'site.hero.credit.label', label: 'نوشته‌ی کوچک پایین (معرفی ویدیو)' }, { path: 'site.hero.credit.href', label: 'لینک آن' }] },
            { path: 'site.hero.video', label: 'ویدیوی پس‌زمینه', type: 'file', accept: { 'video/mp4': ['.mp4'] }, help: 'mp4، زیر حدود ۶ مگابایت.' },
            { path: 'site.hero.poster', label: 'عکس قبل از پخش ویدیو', type: 'image' }
        ] },
        { type: 'group', title: 'بخش «What we make» (کارت‌های بخش‌ها)', fields: [
            { path: 'site.home.divisions_title', label: 'عنوان' },
            { path: 'site.home.divisions_text', label: 'متن زیر عنوان', type: 'textarea', rows: 2 },
            { type: 'note', text: 'نام و متن هر کارت در «بخش‌های سایت» است.' }
        ] },
        { type: 'group', title: 'بخش درباره‌ی ما', fields: [
            { path: 'site.home.about_button', label: 'متن دکمه' },
            { type: 'note', text: 'عنوان و متن این بخش از «صفحه‌ی درباره‌ی ما» خوانده می‌شود (عنوان + پاراگراف‌های اول).' }
        ] },
        { type: 'group', title: 'بخش فروشگاه‌ها', fields: [
            { path: 'site.home.stores_title', label: 'عنوان' },
            { path: 'site.home.stores_text', label: 'متن زیر عنوان', type: 'textarea', rows: 2 },
            { type: 'note', text: 'لینک فروشگاه‌ها در «فروشگاه‌ها» است.' }
        ] }
    ] },
    { key: 'divisions', title: 'بخش‌های سایت', page: 'index.html#divisions', fields: [
        { type: 'note', text: 'هر بخش هم کارت صفحه‌ی اول است و هم صفحه‌ی خودش. ترتیب این‌جا = ترتیب کارت‌ها در صفحه‌ی اول.' },
        { type: 'list', path: 'site.divisions', itemTitle: (d) => d.name, noAdd: true, noDelete: true, fields: [
            { type: 'row', fields: [{ path: 'name', label: 'نام' }, { path: 'tagline', label: 'شعار کوتاه (زیر نام روی کارت)' }] },
            { path: 'description', label: 'توضیح (روی کارت و بالای صفحه‌ی بخش)', type: 'textarea', rows: 3 },
            { type: 'row', fields: [{ path: 'stat_label', label: 'برچسب تعداد', help: 'مثل «full courses» ← «4 full courses»' }, { path: 'empty_label', label: 'متن وقتی خالی است', optional: true, placeholder: 'Coming soon' }] },
            { type: 'row', fields: [{ path: 'home_title', label: 'عنوان ردیف در صفحه‌ی اول' }, { path: 'all_label', label: 'متن دکمه‌ی «همه»' }] },
            { type: 'row', fields: [{ path: 'accent', label: 'رنگ', type: 'color' }, { path: 'home_limit', label: 'تعداد کارت در صفحه‌ی اول', type: 'number' }] },
            { path: 'cover', label: 'عکس کارت', type: 'image' },
            { path: 'cover_position', label: 'نقطه‌ی تمرکز عکس کارت', optional: true, placeholder: '50% 50%', help: 'افقی و عمودی؛ مثلاً <span class="ltr">62% 50%</span> یعنی کمی به راست.' },
            { path: 'banner', label: 'بنر بالای صفحه‌ی بخش', type: 'image', optional: true, help: '۱۹۲۰×۳۸۴. اگر فایل نباشد، عکس کارت جایش می‌آید.' }
        ] }
    ] },
    { key: 'team', title: 'اعضای تیم', page: 'about.html#team', fields: [
        { path: 'site.about_page.team_title', label: 'عنوان بخش تیم' },
        { type: 'list', path: 'site.team', itemTitle: (m) => m.name || 'عضو جدید', addLabel: '+ عضو جدید',
            newItem: () => ({ name: '', role: '', photo: '', bio: [''], facts: [], software_title: 'Software', software: [] }), fields: [
            { type: 'row', fields: [{ path: 'name', label: 'نام' }, { path: 'role', label: 'سمت', placeholder: '3D Artist' }] },
            { path: 'photo', label: 'عکس', type: 'image', help: 'مربع (مثلاً ۸۰۰×۸۰۰)، در پوشه‌ی <span class="ltr">public/image/team/</span>' },
            { path: 'bio', label: 'معرفی', type: 'strings', multiline: true, addLabel: '+ پاراگراف' },
            { path: 'facts', label: 'نکته‌های کوتاه', type: 'pairs', keys: ['label', 'value'], labels: ['عنوان', 'مقدار'], placeholders: ['Experience', '5 years'], addLabel: '+ نکته' },
            { path: 'software_title', label: 'عنوان فهرست نرم‌افزارها', optional: true, placeholder: 'Software' },
            { path: 'software', label: 'نرم‌افزارها', type: 'lines', help: 'هر خط یکی.' }
        ] }
    ] },
    { key: 'about', title: 'صفحه‌ی درباره‌ی ما', page: 'about.html', fields: [
        { type: 'group', title: 'بالای صفحه', fields: [
            { path: 'profile.about_subtitle', label: 'عنوان', help: 'عنوان صفحه، و عنوان بخش درباره‌ی ما در صفحه‌ی اول.' },
            { path: 'site.about_page.intro', label: 'متن زیر عنوان', type: 'textarea', rows: 2 },
            { path: 'profile.about_title', label: 'عنوان تب مرورگر' },
            { type: 'row', fields: [{ path: 'site.about_page.accent', label: 'رنگ', type: 'color' }] },
            { path: 'site.about_page.banner', label: 'بنر', type: 'image', optional: true, help: '۱۹۲۰×۳۸۴' },
            { path: 'site.about_page.cover', label: 'عکس جایگزین (وقتی بنر نیست)', type: 'image' }
        ] },
        { type: 'group', title: 'متن صفحه', fields: [
            { path: 'profile.about_sections', type: 'blocks', note: 'پاراگراف‌های اول (قبل از اولین تیتر) در صفحه‌ی اول هم نشان داده می‌شوند.' }
        ] }
    ] },
    { key: 'stores', title: 'فروشگاه‌ها', page: 'index.html#stores', fields: [
        { type: 'list', path: 'site.stores', itemTitle: (g) => g.title || 'گروه جدید', addLabel: '+ گروه فروشگاه', newItem: () => ({ title: '', accent: '#e59a19', links: [] }), fields: [
            { type: 'row', fields: [{ path: 'title', label: 'عنوان گروه' }, { path: 'accent', label: 'رنگ', type: 'color' }] },
            { path: 'links', label: 'فروشگاه‌ها', type: 'pairs', keys: ['name', 'url'], labels: ['نام', 'لینک'], placeholders: ['ArtStation', 'https://…'], addLabel: '+ فروشگاه' }
        ] }
    ] },
    { key: 'contact', title: 'تماس و فوتر', page: 'index.html#contact', fields: [
        { type: 'group', title: 'تماس', fields: [
            { path: 'site.contact.title', label: 'عنوان' },
            { path: 'site.contact.text', label: 'متن', type: 'textarea', rows: 2 },
            { path: 'site.contact.email', label: 'ایمیل' },
            { path: 'site.contact.socials', label: 'شبکه‌های اجتماعی', type: 'pairs', keys: ['name', 'icon', 'url'], labels: ['نام', 'آیکون', 'لینک'], select: { icon: SOCIAL_ICONS }, placeholders: ['Instagram', '', 'https://…'], addLabel: '+ شبکه‌ی اجتماعی' }
        ] },
        { type: 'group', title: 'فوتر', fields: [{ path: 'site.footer.copyright', label: 'متن کپی‌رایت' }] }
    ] },
    { key: 'nav', title: 'منو و نام برند', page: 'index.html', fields: [
        { type: 'group', title: 'برند', fields: [
            { path: 'site.brand.name', label: 'نام' },
            { path: 'site.brand.logo', label: 'لوگو', type: 'image' }
        ] },
        { type: 'group', title: 'منوی بالا', fields: [
            { path: 'site.nav', label: 'گزینه‌ها', type: 'pairs', keys: ['label', 'href'], labels: ['متن', 'لینک'], placeholders: ['About', 'about.html'], addLabel: '+ گزینه' },
            { type: 'row', fields: [{ path: 'site.nav_button.label', label: 'دکمه‌ی کنار منو — متن' }, { path: 'site.nav_button.href', label: 'لینک آن' }] }
        ] }
    ] },
    { key: 'seo', title: 'جستجوی گوگل', page: 'index.html', fields: [
        { type: 'note', text: 'عنوان و توضیح هر صفحه خودکار از متن همان صفحه ساخته می‌شود. فایل <span class="ltr">sitemap.xml</span> هم با هر ذخیره خودکار به‌روز می‌شود.' },
        { path: 'site.seo.url', label: 'آدرس سایت', help: 'بدون / در آخر. فقط اگر دامنه عوض شد تغییرش دهید.' },
        { path: 'site.seo.description', label: 'توضیح صفحه‌ی اول در نتایج گوگل', type: 'textarea', rows: 3, help: 'حدود ۱۵۰ حرف، انگلیسی. زیر عنوان سایت در نتایج جستجو دیده می‌شود.' },
        { path: 'site.seo.image', label: 'عکس پیش‌فرض اشتراک‌گذاری', type: 'image', help: 'وقتی لینک سایت در تلگرام، واتس‌اپ و… فرستاده می‌شود. افقی، حدود ۱۲۰۰×۶۳۰.' }
    ] },
    { key: 'labels', title: 'متن دکمه‌ها و برچسب‌ها', page: 'index.html', fields: [
        { type: 'note', text: 'متن‌های کوچکی که در همه‌ی صفحه‌ها تکرار می‌شوند.' },
        { type: 'row', fields: [{ path: 'site.labels.buy', label: 'دکمه‌ی خرید (وقتی محصول متن خودش را ندارد)' }, { path: 'site.labels.view', label: 'دیدن جزئیات' }] },
        { type: 'row', fields: [{ path: 'site.labels.quick_view', label: 'نشانگر موس روی مدل‌ها' }, { path: 'site.labels.back', label: 'برگشت' }] },
        { type: 'row', fields: [{ path: 'site.labels.models', label: 'کلمه‌ی «models» کنار تعداد' }, { path: 'site.labels.empty', label: 'متن بخش خالی' }] },
        { type: 'row', fields: [{ path: 'site.labels.features', label: 'تیتر ویژگی‌ها' }, { path: 'site.labels.specs', label: 'تیتر مشخصات' }] },
        { type: 'row', fields: [{ path: 'site.labels.overview', label: 'تیتر توضیحات' }, { path: 'site.labels.video', label: 'تیتر ویدیو' }] },
        { type: 'row', fields: [{ path: 'site.labels.prev', label: 'عکس قبلی' }, { path: 'site.labels.next', label: 'عکس بعدی' }] },
        { type: 'row', fields: [{ path: 'site.labels.share', label: 'اشتراک‌گذاری' }, { path: 'site.labels.copy_link', label: 'کپی لینک' }] },
        { type: 'row', fields: [{ path: 'site.labels.link_copied', label: 'پیغام «لینک کپی شد»' }, { path: 'site.labels.back_to_top', label: 'دکمه‌ی بالای صفحه' }] }
    ] }
];

const splitPath = (p) => (Array.isArray(p) ? p : String(p).split('.'));
function getAt(obj, path) { return path.reduce((o, k) => (o == null ? undefined : o[k]), obj); }
function setAt(obj, path, value, optional) {
    let o = obj;
    for (let i = 0; i < path.length - 1; i++) {
        if (o[path[i]] == null) o[path[i]] = typeof path[i + 1] === 'number' ? [] : {};
        o = o[path[i]];
    }
    const last = path[path.length - 1];
    if (optional && (value === '' || value == null)) { if (Array.isArray(o)) o[last] = ''; else delete o[last]; }
    else o[last] = value;
}
const pathAttr = (path) => esc(JSON.stringify(path));

function renderContent(g) {
    const sec = g.section;
    if (!state.content || state.content.key !== sec.key) state.content = { key: sec.key, draft: clone(state.data), dirty: false, open: new Set() };
    const main = $('#main');
    main.style.setProperty('--c', '#9aa3b5');
    main.innerHTML = `
        <div class="main-head">
            <div><h1 class="fa-title">${esc(sec.title)}</h1><div class="sub">متن‌ها را عوض کنید و «ذخیره» را بزنید. متن‌های داخل سایت انگلیسی هستند.</div></div>
            <div class="main-tools"><a class="btn btn-ghost" href="../${esc(sec.page)}" target="_blank" rel="noopener">دیدن صفحه در سایت</a></div>
        </div>
        <form class="content-form form-plain" id="contentForm" autocomplete="off" novalidate>${sec.fields.map(f => cField(f, [])).join('')}</form>
        <div class="savebar" id="savebar">
            <span class="savebar-state" id="saveState"></span>
            <button class="btn btn-ghost" type="button" id="contentReset">برگرداندن تغییرات</button>
            <button class="btn btn-primary" type="button" id="contentSave">ذخیره</button>
        </div>`;
    bindContent(main);
    updateSaveState();
    loadContentImages(main);
}
function updateSaveState() {
    const c = state.content;
    const el = $('#saveState');
    if (!el || !c) return;
    el.textContent = c.dirty ? 'تغییرات ذخیره نشده' : 'همه‌چیز ذخیره است';
    el.classList.toggle('dirty', c.dirty);
    $('#contentSave').disabled = !c.dirty;
    $('#contentReset').disabled = !c.dirty;
}

function cField(f, base) {
    const draft = state.content.draft;
    if (f.type === 'group') return `<div class="fieldset"><div class="fieldset-title">${esc(f.title)}</div>${f.fields.map(x => cField(x, base)).join('')}</div>`;
    if (f.type === 'row') return `<div class="row">${f.fields.map(x => cField(x, base)).join('')}</div>`;
    if (f.type === 'note') return `<p class="help">${f.text}</p>`;
    const path = [...base, ...splitPath(f.path)];
    const val = getAt(draft, path);
    const label = f.label ? `<span>${f.label}${f.optional ? ' <small>(اختیاری)</small>' : ''}</span>` : '';
    const help = f.help ? `<span class="help">${f.help}</span>` : '';
    const common = `data-path="${pathAttr(path)}" data-type="${f.type || 'text'}"${f.optional ? ' data-optional' : ''} placeholder="${esc(f.placeholder || '')}"`;

    switch (f.type) {
        case 'textarea':
            return `<label class="field">${label}<textarea ${common} rows="${f.rows || 3}">${esc(val ?? '')}</textarea>${help}</label>`;
        case 'number':
            return `<label class="field">${label}<input type="number" min="0" ${common} value="${esc(val ?? '')}">${help}</label>`;
        case 'color':
            return `<label class="field">${label}<span class="color-row"><input type="color" ${common} value="${esc(/^#[0-9a-f]{6}$/i.test(val || '') ? val : '#000000')}"><input type="text" ${common} value="${esc(val ?? '')}"></span>${help}</label>`;
        case 'image':
        case 'file':
            return `<div class="field">${label}<div class="cover-row">${f.type === 'image' ? `<div class="cover-thumb" data-thumb="${pathAttr(path)}"></div>` : ''}
                <input type="text" ${common} value="${esc(val ?? '')}" data-accept="${esc(JSON.stringify(f.accept || null))}">
                ${state.root ? `<button class="btn btn-small" type="button" data-act="pick" data-path="${pathAttr(path)}" data-accept="${esc(JSON.stringify(f.accept || null))}">انتخاب فایل</button>` : ''}</div>${help}</div>`;
        case 'lines':
            return `<label class="field">${label}<textarea ${common} data-type="lines" rows="${Math.max(3, (val || []).length + 1)}">${esc((val || []).join('\n'))}</textarea>${help}</label>`;
        case 'strings': {
            const arr = Array.isArray(val) ? val : [];
            return `<div class="field">${label}<div class="strings">${arr.map((v, i) => {
                const p = [...path, i];
                return `<div class="str-row">${f.multiline ? `<textarea data-path="${pathAttr(p)}" data-type="text" rows="3">${esc(v)}</textarea>` : `<input type="text" data-path="${pathAttr(p)}" data-type="text" value="${esc(v)}">`}
                    ${moveButtons(path, i, arr.length)}</div>`;
            }).join('')}</div>
                <button class="btn btn-small" type="button" data-act="add" data-path="${pathAttr(path)}" data-new='""'>${esc(f.addLabel || '+ افزودن')}</button>${help}</div>`;
        }
        case 'pairs': {
            const arr = Array.isArray(val) ? val : [];
            const blank = Object.fromEntries(f.keys.map(k => [k, '']));
            return `<div class="field">${label}<div class="pairs">
                <div class="pair-row pair-head" style="--n:${f.keys.length}">${f.labels.map(l => `<span>${esc(l)}</span>`).join('')}<span></span></div>
                ${arr.map((item, i) => `<div class="pair-row" style="--n:${f.keys.length}">${f.keys.map((k, j) => {
                    const p = [...path, i, k];
                    if (f.select && f.select[k]) {
                        const opts = f.select[k].includes(item[k]) || !item[k] ? f.select[k] : [item[k], ...f.select[k]];
                        return `<select data-path="${pathAttr(p)}" data-type="text">${opts.map(o => `<option value="${esc(o)}"${o === item[k] ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
                    }
                    return `<input type="text" data-path="${pathAttr(p)}" data-type="text" value="${esc(item[k] ?? '')}" placeholder="${esc((f.placeholders || [])[j] || '')}">`;
                }).join('')}${moveButtons(path, i, arr.length)}</div>`).join('')}
                </div><button class="btn btn-small" type="button" data-act="add" data-path="${pathAttr(path)}" data-new="${esc(JSON.stringify(f.select && f.select.icon ? { ...blank, icon: f.select.icon[0] } : blank))}">${esc(f.addLabel || '+ افزودن')}</button>${help}</div>`;
        }
        case 'blocks': {
            const arr = Array.isArray(val) ? val : [];
            return `<div class="field">${label}<div class="blocks">${arr.map((b, i) => `
                <div class="block">
                    <select data-path="${pathAttr([...path, i, 'type'])}" data-type="text">${BLOCK_TYPES.map(([k, t]) => `<option value="${k}"${k === b.type ? ' selected' : ''}>${t}</option>`).join('')}</select>
                    <textarea data-path="${pathAttr([...path, i, 'content'])}" data-type="text" rows="${b.type === 'heading' ? 1 : 4}">${esc(b.content)}</textarea>
                    <div class="block-actions">${moveButtons(path, i, arr.length, true)}</div>
                </div>`).join('')}</div>
                <div class="add-blocks">${BLOCK_TYPES.map(([k, t]) => `<button class="btn btn-small" type="button" data-act="add" data-path="${pathAttr(path)}" data-new="${esc(JSON.stringify({ type: k, content: '' }))}">+ ${t}</button>`).join('')}</div>
                ${f.note ? `<span class="help">${f.note}</span>` : ''}</div>`;
        }
        case 'list': {
            const arr = Array.isArray(val) ? val : [];
            const c = state.content;
            return `<div class="list">${arr.map((item, i) => {
                const key = JSON.stringify([...path, i]);
                const open = c.open.has(key);
                return `<details class="list-card" data-key="${esc(key)}"${open ? ' open' : ''}>
                    <summary><span class="list-title" data-title="${esc(key)}">${esc(f.itemTitle(item) || '—')}</span>
                        <span class="list-actions">${moveButtons(path, i, arr.length, true, f.noDelete)}</span></summary>
                    <div class="list-body">${f.fields.map(x => cField(x, [...path, i])).join('')}</div>
                </details>`;
            }).join('')}</div>
            ${f.noAdd ? '' : `<button class="btn" type="button" data-act="add" data-path="${pathAttr(path)}" data-new="${esc(JSON.stringify(f.newItem()))}" data-open>${esc(f.addLabel || '+ افزودن')}</button>`}`;
        }
        default:
            return `<label class="field">${label}<input type="text" ${common} value="${esc(val ?? '')}">${help}</label>`;
    }
}
function moveButtons(path, i, n, icons = true, noDelete = false) {
    const p = pathAttr(path);
    return `<span class="mini-actions">
        <button class="icon-btn small" type="button" data-act="up" data-path="${p}" data-i="${i}" title="بالا"${i === 0 ? ' disabled' : ''}>▲</button>
        <button class="icon-btn small" type="button" data-act="down" data-path="${p}" data-i="${i}" title="پایین"${i === n - 1 ? ' disabled' : ''}>▼</button>
        ${noDelete ? '' : `<button class="icon-btn small" type="button" data-act="del" data-path="${p}" data-i="${i}" title="حذف">✕</button>`}</span>`;
}

function bindContent(main) {
    const c = state.content;
    const form = $('#contentForm', main);
    const markDirty = () => { c.dirty = true; updateSaveState(); };
    form.addEventListener('input', (e) => {
        const el = e.target.closest('[data-path]');
        if (!el || el.tagName === 'BUTTON') return;
        const path = JSON.parse(el.dataset.path);
        const type = el.dataset.type;
        let value = el.value;
        if (type === 'number') value = value === '' ? '' : Math.max(0, parseInt(value, 10) || 0);
        if (type === 'lines') value = lines(value);
        if (type === 'color') {
            $$(`[data-path='${CSS.escape(el.dataset.path)}']`, form).forEach(x => { if (x !== el) x.value = el.value; });
        }
        setAt(c.draft, path, value, el.hasAttribute('data-optional'));
        // Keep a list card's heading in step with its name
        for (let n = path.length - 1; n > 0; n--) {
            const t = $(`[data-title='${CSS.escape(JSON.stringify(path.slice(0, n)))}']`, form);
            if (t) { const sec = findListField(path.slice(0, n - 1)); if (sec) t.textContent = sec.itemTitle(getAt(c.draft, path.slice(0, n))) || '—'; break; }
        }
        if (el.closest('.cover-row')) loadContentImages(el.closest('.cover-row'));
        markDirty();
    });
    form.addEventListener('toggle', (e) => {
        const d = e.target;
        if (!d.matches || !d.matches('details.list-card')) return;
        if (d.open) c.open.add(d.dataset.key); else c.open.delete(d.dataset.key);
    }, true);
    form.addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-act]');
        if (!b) return;
        e.preventDefault();
        const path = JSON.parse(b.dataset.path);
        const arr = getAt(c.draft, path);
        const i = +b.dataset.i;
        switch (b.dataset.act) {
            case 'add': {
                const list = Array.isArray(arr) ? arr : (setAt(c.draft, path, []), getAt(c.draft, path));
                list.push(JSON.parse(b.dataset.new));
                if (b.hasAttribute('data-open')) c.open.add(JSON.stringify([...path, list.length - 1]));
                break;
            }
            case 'up': if (i > 0) arr.splice(i - 1, 0, arr.splice(i, 1)[0]); break;
            case 'down': if (i < arr.length - 1) arr.splice(i + 1, 0, arr.splice(i, 1)[0]); break;
            case 'del': {
                const item = arr[i];
                const isCard = b.closest('summary');
                if (isCard) {
                    const name = (item && (item.name || item.title)) || 'این مورد';
                    const ok = await ask('حذف شود؟', `«${esc(name)}» حذف می‌شود (بعد از ذخیره). فایل‌های عکس دست نمی‌خورند.`, [{ id: 'yes', label: 'حذف', danger: true }, { id: 'no', label: 'انصراف' }]);
                    if (ok !== 'yes') return;
                }
                arr.splice(i, 1);
                break;
            }
            case 'pick': return pickContentFile(b, path);
        }
        markDirty();
        rerenderContent();
    });
    $('#contentSave', main).onclick = saveContent;
    $('#contentReset', main).onclick = async () => {
        const ok = await ask('برگرداندن تغییرات؟', 'همه‌ی تغییرات ذخیره‌نشده‌ی این صفحه برمی‌گردند.', [{ id: 'yes', label: 'برگرداندن', danger: true }, { id: 'no', label: 'انصراف' }]);
        if (ok !== 'yes') return;
        state.content = null;
        renderMain();
    };
}
function findListField(path) {
    // Finds the schema of the list at this path, to name its cards
    const sec = state.group.section;
    let found = null;
    const walk = (fields, base) => fields.forEach(f => {
        if (f.fields && (f.type === 'group' || f.type === 'row')) return walk(f.fields, base);
        if (f.type === 'list') {
            const p = [...base, ...splitPath(f.path)];
            if (JSON.stringify(p) === JSON.stringify(path)) found = f;
            const arr = getAt(state.content.draft, p) || [];
            arr.forEach((_, i) => walk(f.fields, [...p, i]));
        }
    });
    walk(sec.fields, []);
    return found;
}
function rerenderContent() {
    const main = $('#main');
    const y = main.scrollTop;
    const form = $('#contentForm', main);
    form.innerHTML = state.group.section.fields.map(f => cField(f, [])).join('');
    main.scrollTop = y;
    loadContentImages(form);
}
async function loadContentImages(root) {
    for (const box of $$('[data-thumb]', root)) {
        const p = getAt(state.content.draft, JSON.parse(box.dataset.thumb));
        box.innerHTML = '';
        if (!p) { box.textContent = 'بدون عکس'; continue; }
        const url = await imgURL(p);
        if (url) { const img = new Image(); img.src = url; img.onerror = () => { box.textContent = 'پیدا نشد'; }; box.appendChild(img); }
        else box.textContent = 'پیدا نشد';
    }
}
async function pickContentFile(btn, path) {
    const accept = JSON.parse(btn.dataset.accept || 'null') || { 'image/*': ['.webp', '.jpg', '.jpeg', '.png', '.avif', '.svg'] };
    let h;
    try { [h] = await window.showOpenFilePicker({ startIn: state.lastDir || state.root, types: [{ description: 'Files', accept }] }); }
    catch (err) { if (err.name !== 'AbortError') toast(err.message, null, true); return; }
    const rel = await relPath(h);
    if (rel === null) { toast('این فایل بیرون از پوشه‌ی سایت است. اول آن را داخل پوشه‌ی public سایت بگذارید.', null, true); return; }
    setAt(state.content.draft, path, rel);
    state.content.dirty = true;
    const input = $(`#contentForm input[type="text"][data-path='${CSS.escape(JSON.stringify(path))}']`);
    if (input) { input.value = rel; loadContentImages(input.closest('.cover-row')); }
    updateSaveState();
}
async function saveContent() {
    const c = state.content;
    if (!c || !c.dirty) return true;
    // Tidy: drop empty paragraphs, empty list rows and blocks
    const d = c.draft;
    (d.site.team || []).forEach(m => { if (Array.isArray(m.bio)) m.bio = m.bio.map(s => s.trim()).filter(Boolean); if (Array.isArray(m.facts)) m.facts = m.facts.filter(f => f.label || f.value); });
    if (Array.isArray(d.profile.about_sections)) d.profile.about_sections = d.profile.about_sections.filter(b => String(b.content || '').trim());
    const problems = [];
    (d.site.team || []).forEach((m, i) => { if (!String(m.name || '').trim()) problems.push(`عضو شماره‌ی ${i + 1} نام ندارد.`); });
    if (problems.length) { await ask('چند مورد ناقص است', problems.map(esc).join('<br>'), [{ id: 'ok', label: 'باشه', primary: true }]); return false; }
    const title = state.group.section.title;
    const ok = await commit(d, `متن‌ها: ${title}`);
    return ok;
}

initStart();
