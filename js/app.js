/* ==========================================================================
   CGArc Studio — data loading and page rendering
   Edit data/portfolio.json to change any text, image, division or link.
   ========================================================================== */

const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

fetch('data/portfolio.json', { cache: 'no-cache' })
    .then(r => r.json())
    .then(data => {
        // Entries without a category are only labels (_note) and are skipped
        data.projects = data.projects.filter(p => p && p.category);
        const site = data.site;
        const projects = data.projects;
        window.__labels = site.labels;
        const helpers = makeHelpers(site, projects);

        let currentDivision = null;
        if (page === 'division') currentDivision = params.get('id');
        if (page === 'about') currentDivision = 'about';
        if (page === 'category') currentDivision = helpers.divisionOfCategory(params.get('id'))?.id;
        if (page === 'product') {
            const p = projects.find(x => x.id === params.get('id'));
            currentDivision = p ? helpers.divisionOfCategory(p.category)?.id : null;
        }

        $('siteHeader').innerHTML = Components.header(site, currentDivision);
        $('contact').innerHTML = Components.footer(site);
        initMenu();

        if (page === 'home') renderHome(data, helpers);
        if (page === 'division') renderDivision(data, helpers);
        if (page === 'category') renderCategory(data, helpers);
        if (page === 'product') renderProduct(data, helpers);
        if (page === 'about') renderAbout(data);

        initBackToTop(site);

        if (location.hash) {
            const target = document.querySelector(location.hash);
            if (target) requestAnimationFrame(() => target.scrollIntoView());
        }
        FX.bind(document);
    })
    .catch(err => {
        console.error('Could not load data/portfolio.json', err);
        $('main').innerHTML = '<p class="load-error wrap">The page could not load its content. Refresh to try again.</p>';
    });

/* --------------------------------------------------------------------------
   Helpers that understand the data model
   -------------------------------------------------------------------------- */
function makeHelpers(site, projects) {
    const byCategory = (cats) => projects.filter(p => cats.includes(p.category));
    return {
        division: (id) => site.divisions.find(d => d.id === id),
        divisionOfCategory(cat) {
            const direct = site.divisions.find(d => d.categories.includes(cat));
            if (direct) return direct;
            // ArchViz models live in sub-categories (lighting, kitchen, ...) linked from collection tiles
            return site.divisions.find(d => d.layout === 'collections' &&
                byCategory(d.categories).some(c => c.id === `cat_${cat}`));
        },
        items: (d) => byCategory(d.categories),
        modelsIn: (collection) => projects.filter(p => p.category === collection.id.replace(/^cat_/, '')),
        count(d) {
            const items = byCategory(d.categories);
            if (d.layout !== 'collections') return items.length;
            return items.reduce((sum, c) => sum + projects.filter(p => p.category === c.id.replace(/^cat_/, '')).length, 0);
        }
    };
}

/* --------------------------------------------------------------------------
   Home
   -------------------------------------------------------------------------- */
function renderHome(data, h) {
    const { site, profile } = data;
    const hero = site.hero;
    seo(site, {
        title: `${site.brand.name} | ${site.divisions.map(d => d.name).join(', ')}`,
        description: (site.seo && site.seo.description) || site.hero.text,
        path: '',
        schema: [organizationSchema(site), { '@context': 'https://schema.org', '@type': 'WebSite', name: site.brand.name, url: siteURL(site) + '/' }]
    });

    // Hero video: falls back to the poster image if the file is missing
    const video = $('heroVideo');
    $('heroPoster').src = hero.poster;
    if (hero.video) {
        video.innerHTML = `<source src="${esc(hero.video)}" type="video/mp4">`;
        video.load();
    }

    // Title is split into words for the one load-in sequence
    $('heroTitle').innerHTML = hero.title.split(' ')
        .map((w, i) => `<span class="word"><span style="--i:${i}">${esc(w)}</span></span>`).join(' ');
    $('heroText').textContent = hero.text;
    $('heroActions').innerHTML = Components.button(hero.primary, 'primary') + Components.button(hero.secondary, 'ghost');
    $('heroStats').innerHTML = site.divisions.filter(d => h.count(d) > 0).map(d =>
        `<li style="--accent:${esc(d.accent)}"><a href="division.html?id=${esc(d.id)}"><strong>${h.count(d)}</strong><span>${esc(d.stat_label)}</span></a></li>`).join('');
    if (hero.credit) {
        const credit = $('heroCredit');
        credit.href = hero.credit.href;
        credit.innerHTML = `${ICONS.play}<span>${esc(hero.credit.label)}</span>`;
    }
    requestAnimationFrame(() => document.body.classList.add('is-loaded'));

    // Division panels
    $('divisionsTitle').textContent = site.home.divisions_title;
    $('divisionsText').textContent = site.home.divisions_text;
    $('divisionPanels').innerHTML = site.divisions.map(d => Components.divisionPanel(d, h.count(d))).join('');
    $('divisionPanels').style.setProperty('--n', site.divisions.length);

    // One preview row per division
    $('homeDivisions').innerHTML = site.divisions.map(d => {
        const items = h.items(d).slice(0, d.home_limit || 4);
        if (!items.length) return '';
        const isCollections = d.layout === 'collections';
        const cards = items.map(p => cardFor(p, d, h, site)).join('');
        return `
            <section class="section division-row" style="--accent:${esc(d.accent)}" id="${esc(d.id)}">
                <div class="wrap">
                    <div class="section-head">
                        <div>
                            <h2 class="section-title"><span class="dot"></span>${esc(d.home_title || d.name)}</h2>
                            <p class="section-text">${esc(d.description)}</p>
                        </div>
                        <a class="link-more" href="division.html?id=${esc(d.id)}" data-magnet><span>${esc(d.all_label)}</span>${ICONS.arrow}</a>
                    </div>
                    <div class="grid ${isCollections ? 'grid-collections' : ''}">${cards}</div>
                </div>
            </section>`;
    }).join('');

    // About
    const paragraphs = profile.about_sections.filter(s => s.type === 'paragraph');
    $('aboutCopy').innerHTML = `
        <h2 class="section-title">${esc(profile.about_subtitle)}</h2>
        <p class="about-lead">${esc(paragraphs[0]?.content || '')}</p>
        <a class="btn btn-ghost" href="about.html"><span>${esc(site.home.about_button)}</span>${ICONS.arrow}</a>`;

    // Stores
    $('storesTitle').textContent = site.home.stores_title;
    $('storesText').textContent = site.home.stores_text;
    $('storeGroups').innerHTML = site.stores.map(g => `
        <div class="store-group" style="--accent:${esc(g.accent)}">
            <h3>${esc(g.title)}</h3>
            <ul>${g.links.map(l => `<li><a class="store-link" href="${esc(l.url)}" target="_blank" rel="noopener" data-light><span>${esc(l.name)}</span>${ICONS.external}</a></li>`).join('')}</ul>
        </div>`).join('');
}

/* --------------------------------------------------------------------------
   About page (about.html): full story and the team
   -------------------------------------------------------------------------- */
function renderAbout(data) {
    const { site, profile } = data;
    seo(site, {
        title: `${profile.about_title} | ${site.brand.name}`,
        description: site.about_page.intro || textOf((profile.about_sections || []).find(b => b.type === 'paragraph')?.content),
        path: 'about.html',
        image: site.about_page.banner || site.about_page.cover,
        crumbs: [['About', 'about.html']]
    });
    $('pageHero').innerHTML = Components.pageHero(
        { accent: site.about_page.accent, cover: site.about_page.cover, banner: site.about_page.banner }, profile.about_subtitle, site.about_page.intro);
    $('aboutStory').innerHTML = Components.richText(profile.about_sections);
    const team = site.team || [];
    $('team').innerHTML = team.length ? `
        <h2 class="section-title team-title">${esc(site.about_page.team_title)}</h2>
        <div class="team-list">${team.map(m => Components.teamMember(m)).join('')}</div>` : '';
}

/* --------------------------------------------------------------------------
   Division page (division.html?id=courses)
   -------------------------------------------------------------------------- */
function renderDivision(data, h) {
    const { site } = data;
    const d = h.division(params.get('id')) || site.divisions[0];
    seo(site, {
        title: `${d.name} | ${site.brand.name}`,
        description: d.description,
        path: `division.html?id=${d.id}`,
        image: d.cover,
        crumbs: [[d.name, `division.html?id=${d.id}`]]
    });
    document.body.style.setProperty('--accent', d.accent);
    $('pageHero').innerHTML = Components.pageHero(d, d.name, d.description);
    const items = h.items(d);
    const grid = $('pageGrid');
    if (d.layout === 'collections') grid.classList.add('grid-collections');
    grid.innerHTML = items.length
        ? items.map(p => cardFor(p, d, h, site)).join('')
        : `<p class="empty">${esc(d.empty_label || site.labels.empty)}</p>`;
}

function cardFor(p, d, h, site) {
    if (d.layout === 'collections') return Components.collectionTile(p, h.modelsIn(p).length, site.labels.models, d.accent);
    return Components.productCard(p, d.accent);
}

/* --------------------------------------------------------------------------
   ArchViz collection page (category.html?id=lighting)
   -------------------------------------------------------------------------- */
function renderCategory(data, h) {
    const { site, projects } = data;
    const catId = params.get('id');
    const d = h.divisionOfCategory(catId) || site.divisions.find(x => x.layout === 'collections');
    const collection = projects.find(p => p.id === `cat_${catId}`);
    const title = collection ? collection.title : catId;
    const catModels = projects.filter(p => p.category === catId);
    seo(site, {
        title: `${title} | ${d.name} | ${site.brand.name}`,
        description: `${title} 3D models for architectural visualization by ${site.brand.name}: ${catModels.slice(0, 6).map(p => p.title).join(', ')}${catModels.length > 6 ? ' and more' : ''}.`,
        path: `category.html?id=${encodeURIComponent(catId)}`,
        image: collection ? collection.image : d.cover,
        crumbs: [[d.name, `division.html?id=${d.id}`], [title, `category.html?id=${encodeURIComponent(catId)}`]]
    });
    document.body.style.setProperty('--accent', d.accent);

    const models = projects.filter(p => p.category === catId);
    $('pageHero').innerHTML = Components.pageHero(
        { ...d, cover: collection ? collection.image : d.cover, banner: collection ? collection.banner : d.banner }, title,
        `${models.length} ${site.labels.models}`, `division.html?id=${d.id}`, d.name);

    const grid = $('pageGrid');
    grid.innerHTML = models.length
        ? models.map(p => Components.modelCard(p, d.accent)).join('')
        : `<p class="empty">${esc(site.labels.empty)}</p>`;
    grid.addEventListener('click', (e) => {
        const card = e.target.closest('.model');
        if (!card) return;
        const index = models.findIndex(p => p.id === card.dataset.id);
        openQuickView(models, index, site, d);
    });
    const shared = models.findIndex(p => p.id === params.get('model'));
    if (shared >= 0) openQuickView(models, shared, site, d);
}

function modelLink(p) {
    const url = new URL('category.html', location.href);
    url.searchParams.set('id', p.category);
    url.searchParams.set('model', p.id);
    return url.href;
}

function bindShare(root) {
    root.querySelectorAll('.share').forEach(box => {
        const url = box.dataset.url;
        const title = box.dataset.title;
        const done = box.querySelector('.share-done');
        const native = box.querySelector('.share-native');
        if (navigator.share && matchMedia('(pointer: coarse)').matches) {
            native.hidden = false;
            native.addEventListener('click', () => navigator.share({ title, url }).catch(() => {}));
        }
        box.querySelector('.share-copy').addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(url);
            } catch {
                const tmp = Object.assign(document.createElement('textarea'), { value: url });
                document.body.appendChild(tmp); tmp.select(); document.execCommand('copy'); tmp.remove();
            }
            done.textContent = (window.__labels && window.__labels.link_copied) || 'Link copied';
            box.classList.add('copied');
            setTimeout(() => { box.classList.remove('copied'); done.textContent = ''; }, 2200);
        });
    });
}

function openQuickView(models, index, site, d, dark = false) {
    const p = models[index];
    const det = p.details || {};
    const gallery = det.gallery && det.gallery.length ? det.gallery : [p.image];
    let current = 0;
    const specs = (det.description || '').split('\n').filter(Boolean).map(line => {
        const [k, ...rest] = line.split(':');
        return rest.length ? `<div><dt>${esc(k.trim())}</dt><dd>${esc(rest.join(':').trim())}</dd></div>` : `<div class="full"><dd>${esc(line)}</dd></div>`;
    }).join('');

    openModal(`
        <div class="qv${dark ? ' qv-dark' : ''}" style="--accent:${esc(d.accent)}">
            <div class="qv-gallery">
                <div class="qv-stage">
                    <img id="qvMain" src="${esc(gallery[0])}" alt="${esc(p.title)}">
                    ${gallery.length > 1 ? `
                    <button class="qv-nav prev" type="button" aria-label="${esc(site.labels.prev)}">${ICONS.prev}</button>
                    <button class="qv-nav next" type="button" aria-label="${esc(site.labels.next)}">${ICONS.next}</button>` : ''}
                </div>
                <div class="qv-thumbs">${gallery.map((g, i) => `<button type="button" class="qv-thumb${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="Image ${i + 1}"><img src="${esc(g)}" alt=""></button>`).join('')}</div>
            </div>
            <div class="qv-info">
                <p class="qv-sub">${esc(det.page_subtitle || p.type)}</p>
                <h2 class="modal-title" id="modalTitle">${esc(det.page_title || p.title)}</h2>
                ${specs ? `<dl class="spec-list">${specs}</dl>` : ''}
                ${det.buy_link ? `<a class="btn btn-primary" href="${esc(det.buy_link)}" target="_blank" rel="noopener" data-magnet><span>${esc(det.button_text || site.labels.buy)}</span>${ICONS.external}</a>` : ''}
                ${Components.share(modelLink(p), det.page_title || p.title, gallery[0], site.labels)}
            </div>
        </div>`, 'modal-wide');
    bindShare($('modal'));

    const modal = $('modal');
    const show = (i) => {
        current = (i + gallery.length) % gallery.length;
        modal.querySelector('#qvMain').src = gallery[current];
        modal.querySelectorAll('.qv-thumb').forEach((t, n) => t.classList.toggle('active', n === current));
        scrollThumbIntoView(modal.querySelector('.qv-thumbs'), modal.querySelector('.qv-thumb.active'));
    };
    wheelToHorizontal(modal.querySelector('.qv-thumbs'));
    modal.querySelector('.prev')?.addEventListener('click', () => show(current - 1));
    modal.querySelector('.next')?.addEventListener('click', () => show(current + 1));
    modal.querySelectorAll('.qv-thumb').forEach(t => t.addEventListener('click', () => show(+t.dataset.i)));
    if (gallery.length > 1) onSwipe(modal.querySelector('.qv-stage'), (dir) => show(current + dir));
    modal.onkeydown = (e) => {
        if (e.key === 'ArrowLeft') show(current - 1);
        if (e.key === 'ArrowRight') show(current + 1);
    };
}

/* --------------------------------------------------------------------------
   Product page (product.html?id=8) — courses and game assets
   -------------------------------------------------------------------------- */
function renderProduct(data, h) {
    const { site, projects } = data;
    const p = projects.find(x => x.id === params.get('id'));
    const root = $('product');
    if (!p || !p.details) {
        root.innerHTML = `<p class="empty">${esc(site.labels.empty)}</p>`;
        return;
    }
    const det = p.details;
    const d = h.divisionOfCategory(p.category) || site.divisions[0];
    const firstPara = (det.overview || []).find(b => b.type === 'paragraph');
    const collection = projects.find(x => x.id === `cat_${p.category}`);
    const path = p.url || `product.html?id=${encodeURIComponent(p.id)}`;
    seo(site, {
        title: `${p.title} | ${site.brand.name}`,
        description: [det.page_subtitle, textOf(firstPara && firstPara.content) || `${p.title} by ${site.brand.name}.`].filter(Boolean).join(' — '),
        path,
        image: p.image,
        crumbs: [[d.name, `division.html?id=${d.id}`], ...(collection ? [[collection.title, collection.url]] : []), [p.title, path]]
    });
    document.body.style.setProperty('--accent', d.accent);
    const gallery = det.gallery && det.gallery.length ? det.gallery : [p.image];
    const list = (arr) => (arr || []).map(x => `<li>${x}</li>`).join('');
    const buy = det.buy_link ? `<a class="btn btn-primary btn-wide" href="${esc(det.buy_link)}" target="_blank" rel="noopener" data-magnet><span>${esc(det.button_text || site.labels.buy)}</span>${ICONS.external}</a>` : '';
    const related = h.items(d).filter(x => x.id !== p.id).slice(0, 4);

    root.style.setProperty('--accent', d.accent);
    const hasVideo = !!det.video_link;
    const hasOverview = det.overview && det.overview.length;
    // Personal projects are a showcase: no side panel, no buy button
    const showcase = d.layout === 'gallery';
    root.classList.toggle('is-showcase', showcase);
    root.innerHTML = `
        <a class="back-link" href="division.html?id=${esc(d.id)}">${ICONS.back}<span>${esc(d.name)}</span></a>
        ${showcase ? `<header class="showcase-head">
            <h1 class="product-title">${esc(det.page_title || p.title)}</h1>
            ${det.page_subtitle || p.type ? `<p class="product-sub">${esc(det.page_subtitle || p.type)}</p>` : ''}
            ${Components.share(location.href, det.page_title || p.title, gallery[0], site.labels)}
        </header>` : ''}
        <div class="product-layout">
            <div class="product-main">
                <div class="product-gallery">
                    <div class="product-stage" id="stage" style="--stage-bg:url('${esc(new URL(gallery[0], location.href).href)}')">
                        <img id="stageImg" src="${esc(gallery[0])}" alt="${esc(p.title)}">
                        ${gallery.length > 1 ? `
                        <button class="qv-nav prev" type="button" aria-label="${esc(site.labels.prev)}">${ICONS.prev}</button>
                        <button class="qv-nav next" type="button" aria-label="${esc(site.labels.next)}">${ICONS.next}</button>
                        <span class="stage-count" id="stageCount">1 / ${gallery.length}</span>` : ''}
                    </div>
                    <div class="product-thumbs${gallery.length < 2 ? ' is-single' : ''}" id="productThumbs">${gallery.map((g, i) => `<button type="button" class="thumb${i === 0 ? ' active' : ''}" data-i="${i}" aria-label="Image ${i + 1}"><img src="${esc(g)}" alt="" loading="lazy"></button>`).join('')}</div>
                </div>
                ${hasVideo ? `<section class="product-block"><h2 class="product-h">${esc(site.labels.video)}</h2><div class="video-frame"><iframe src="${esc(det.video_link)}" title="${esc(p.title)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div></section>` : ''}
                ${hasOverview ? `<section class="product-block">${showcase ? '' : `<h2 class="product-h">${esc(site.labels.overview)}</h2>`}<div class="rich">${Components.richText(det.overview)}</div></section>` : ''}
            </div>
            ${showcase ? '' : `<aside class="product-info">
                <p class="product-sub">${esc(det.page_subtitle || p.type)}</p>
                <h1 class="product-title">${esc(det.page_title || p.title)}</h1>
                ${buy}
                ${Components.share(location.href, det.page_title || p.title, gallery[0], site.labels)}
                ${det.features && det.features.length ? `<h2 class="product-h">${esc(site.labels.features)}</h2><ul class="facts">${list(det.features)}</ul>` : ''}
                ${det.specifications && det.specifications.length ? `<h2 class="product-h">${esc(site.labels.specs)}</h2><ul class="facts">${list(det.specifications)}</ul>` : ''}
            </aside>`}
        </div>
        ${related.length ? `
        <section class="related">
            <div class="section-head"><h2 class="section-title"><span class="dot"></span>${esc(d.home_title || d.name)}</h2>
            <a class="link-more" href="division.html?id=${esc(d.id)}" data-magnet><span>${esc(d.all_label)}</span>${ICONS.arrow}</a></div>
            <div class="grid">${related.map(x => Components.productCard(x, d.accent)).join('')}</div>
        </section>` : ''}`;

    bindShare(root);

    // Gallery: arrows loop, thumbnails, keyboard
    const stage = $('stageImg');
    const thumbs = $('productThumbs');
    let current = 0;
    const show = (i) => {
        current = (i + gallery.length) % gallery.length;
        stage.src = gallery[current];
        $('stage').style.setProperty('--stage-bg', `url('${new URL(gallery[current], location.href).href}')`);
        thumbs.querySelectorAll('.thumb').forEach((t, n) => t.classList.toggle('active', n === current));
        scrollThumbIntoView(thumbs, thumbs.querySelector('.thumb.active'));
        const count = $('stageCount');
        if (count) count.textContent = `${current + 1} / ${gallery.length}`;
    };
    thumbs.querySelectorAll('.thumb').forEach(t => t.addEventListener('click', () => show(+t.dataset.i)));
    root.querySelector('.product-stage .prev')?.addEventListener('click', () => show(current - 1));
    root.querySelector('.product-stage .next')?.addEventListener('click', () => show(current + 1));
    document.addEventListener('keydown', (e) => {
        if (!$('modal').hidden) return;
        if (e.key === 'ArrowLeft') show(current - 1);
        if (e.key === 'ArrowRight') show(current + 1);
    });
    wheelToHorizontal(thumbs);
    if (gallery.length > 1) onSwipe($('stage'), (dir) => show(current + dir));
}

/* --------------------------------------------------------------------------
   Touch: swipe a gallery left or right to change the image
   -------------------------------------------------------------------------- */
function onSwipe(el, cb) {
    if (!el) return;
    let x0 = null, y0 = 0;
    el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
        if (x0 === null) return;
        const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
        x0 = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) cb(dx < 0 ? 1 : -1);
    }, { passive: true });
}

/* --------------------------------------------------------------------------
   Thumbnail strips: no scrollbar, mouse wheel moves them sideways
   -------------------------------------------------------------------------- */
function wheelToHorizontal(el) {
    if (!el) return;
    el.addEventListener('wheel', (e) => {
        if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        e.preventDefault();
        el.scrollBy({ left: e.deltaY, behavior: 'auto' });
    }, { passive: false });
}
function scrollThumbIntoView(strip, thumb) {
    if (!strip || !thumb) return;
    const left = thumb.offsetLeft - (strip.clientWidth - thumb.clientWidth) / 2;
    strip.scrollTo({ left, behavior: 'smooth' });
}

/* --------------------------------------------------------------------------
   Back to top: a circle that fills as you scroll
   -------------------------------------------------------------------------- */
function initBackToTop(site) {
    const btn = document.createElement('button');
    btn.className = 'to-top';
    btn.type = 'button';
    btn.setAttribute('aria-label', site.labels.back_to_top || 'Back to top');
    btn.innerHTML = `<svg class="to-top-ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22"/></svg>${ICONS.up}`;
    document.body.appendChild(btn);
    const ring = btn.querySelector('circle');
    const len = 2 * Math.PI * 22;
    ring.style.strokeDasharray = len;
    const update = () => {
        const max = document.documentElement.scrollHeight - innerHeight;
        const progress = max > 0 ? scrollY / max : 0;
        ring.style.strokeDashoffset = len * (1 - progress);
        btn.classList.toggle('show', scrollY > innerHeight * 0.6);
    };
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    update();
    btn.addEventListener('click', () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
}

/* --------------------------------------------------------------------------
   Modal, mobile menu
   -------------------------------------------------------------------------- */
let lastFocus = null;
function openModal(html, extraClass = '') {
    const modal = $('modal');
    lastFocus = document.activeElement;
    modal.className = `modal ${extraClass}`;
    modal.innerHTML = `
        <div class="modal-backdrop" data-close></div>
        <div class="modal-panel">
            <button class="modal-close" type="button" data-close aria-label="Close">${ICONS.close}</button>
            ${html}
        </div>`;
    modal.hidden = false;
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => modal.classList.add('open'));
    modal.querySelector('.modal-close').focus({ preventScroll: true, focusVisible: false });
    modal.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', closeModal));
    FX.bind(modal);
}
function closeModal() {
    const modal = $('modal');
    modal.classList.remove('open');
    document.body.classList.remove('no-scroll');
    modal.onkeydown = null;
    setTimeout(() => { modal.hidden = true; modal.innerHTML = ''; }, 250);
    if (lastFocus) lastFocus.focus();
}
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('modal').hidden) closeModal();
});

function initMenu() {
    const btn = $('menuToggle');
    const header = $('siteHeader');
    btn.addEventListener('click', () => {
        const open = header.classList.toggle('menu-open');
        btn.setAttribute('aria-expanded', open);
        btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
        document.body.classList.toggle('no-scroll', open);
    });
    header.querySelectorAll('.main-nav a').forEach(a => a.addEventListener('click', () => {
        header.classList.remove('menu-open');
        btn.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('no-scroll');
    }));

    // Header: transparent over the hero, solid after scrolling, hides while scrolling down
    let lastY = scrollY;
    const onScroll = () => {
        const y = scrollY;
        header.classList.toggle('is-solid', y > 40 || page !== 'home');
        header.classList.toggle('is-hidden', y > 400 && y > lastY && !header.classList.contains('menu-open'));
        lastY = y;
    };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
}

/* --------------------------------------------------------------------------
   Images: no right-click menu, no dragging
   -------------------------------------------------------------------------- */
document.addEventListener('contextmenu', (e) => { if (e.target.closest('img, .product-stage, .qv-stage')) e.preventDefault(); });
document.addEventListener('dragstart', (e) => { if (e.target.tagName === 'IMG') e.preventDefault(); });

/* --------------------------------------------------------------------------
   Search engines: title, description, canonical address, share tags and
   structured data for each page. The site address is site.seo.url.
   -------------------------------------------------------------------------- */
function siteURL(site) {
    return String((site.seo && site.seo.url) || 'https://cgarc.xyz').replace(/\/+$/, '');
}
function absURL(site, path) {
    if (!path) return siteURL(site) + '/';
    return /^https?:/i.test(path) ? path : `${siteURL(site)}/${String(path).replace(/^\/+/, '')}`;
}
function textOf(html) {
    const div = document.createElement('div');
    div.innerHTML = String(html || '');
    return div.textContent.replace(/\s+/g, ' ').trim();
}
function shorten(text, max = 160) {
    text = textOf(text);
    if (text.length <= max) return text;
    const cut = text.slice(0, max - 1);
    return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).replace(/[\s,.;:—-]+$/, '') + '…';
}
function setHead(selector, create, attr, value) {
    let el = document.head.querySelector(selector);
    if (!el) { el = create(); document.head.appendChild(el); }
    el.setAttribute(attr, value);
}
function setMeta(key, value, prop) {
    const attr = prop ? 'property' : 'name';
    setHead(`meta[${attr}="${key}"]`, () => { const m = document.createElement('meta'); m.setAttribute(attr, key); return m; }, 'content', value);
}
function organizationSchema(site) {
    const c = site.contact || {};
    return {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: site.brand.name,
        url: siteURL(site) + '/',
        logo: absURL(site, site.brand.logo || 'public/logo.png'),
        ...(c.email ? { email: c.email } : {}),
        sameAs: (c.socials || []).map(x => x.url).filter(u => /^https?:/i.test(u || ''))
    };
}
function seo(site, { title, description, path, image, crumbs, schema }) {
    const desc = shorten(description || (site.seo && site.seo.description) || '');
    const url = absURL(site, path);
    const img = absURL(site, image || (site.seo && site.seo.image) || 'public/image/hub/hero_poster.webp');
    document.title = title;
    if (desc) { setMeta('description', desc); setMeta('og:description', desc, true); }
    setMeta('og:title', title, true);
    setMeta('og:url', url, true);
    setMeta('og:image', img, true);
    setHead('link[rel="canonical"]', () => { const l = document.createElement('link'); l.rel = 'canonical'; return l; }, 'href', url);
    const data = [...(schema || [])];
    if (crumbs && crumbs.length) data.push({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [['Home', ''], ...crumbs].map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name: textOf(name), item: absURL(site, href) }))
    });
    document.querySelectorAll('script[data-seo]').forEach(x => x.remove());
    data.forEach(obj => {
        const sc = document.createElement('script');
        sc.type = 'application/ld+json';
        sc.dataset.seo = '';
        sc.textContent = JSON.stringify(obj);
        document.head.appendChild(sc);
    });
}
