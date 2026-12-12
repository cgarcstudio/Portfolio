/* ==========================================================================
   CGArc Studio — HTML templates
   Every piece of text comes from data/portfolio.json.
   ========================================================================== */

function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

const ICONS = {
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H6M11 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    external: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 17 7M9 7h8v8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z M4 7l8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    telegram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.4 4.3 18.3 19c-.2 1-.8 1.3-1.7.8l-4.6-3.4-2.2 2.1c-.3.3-.5.5-1 .5l.3-4.7 8.6-7.8c.4-.3-.1-.5-.6-.2L6.5 13 2 11.6c-1-.3-1-1 .2-1.5L20.1 3c.8-.3 1.6.2 1.3 1.3z"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.2.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.6-1.3.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1.1 2.7.1.2 1.8 2.8 4.4 3.9 1.7.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>',
    instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.5v-9A4.5 4.5 0 0 1 7.5 3z"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="17.3" cy="6.7" r="1.1" fill="currentColor"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3z"/></svg>',
    up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L2 3h6.4l4.4 5.9zm-1.1 16.2h1.7L7.4 4.7H5.5z"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13.5 21v-7.5H16l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4A20 20 0 0 0 14.3 4c-2.2 0-3.7 1.3-3.7 3.8v2.7H8v3h2.6V21z"/></svg>',
    pinterest: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.6 19.3c-.1-.8-.2-2 0-2.9l1.2-5s-.3-.6-.3-1.5c0-1.4.8-2.5 1.8-2.5.9 0 1.3.7 1.3 1.5 0 .9-.6 2.2-.9 3.4-.2 1 .5 1.9 1.6 1.9 1.9 0 3.3-2 3.3-4.9 0-2.6-1.8-4.3-4.5-4.3a4.6 4.6 0 0 0-4.8 4.6c0 .9.3 1.9.8 2.4l.1.4-.3 1.2c0 .2-.2.3-.4.2-1.3-.6-2.1-2.5-2.1-4 0-3.3 2.4-6.3 6.9-6.3 3.6 0 6.4 2.6 6.4 6 0 3.6-2.3 6.5-5.4 6.5-1 0-2-.5-2.4-1.2l-.6 2.5c-.2.9-.9 2.1-1.3 2.8A10 10 0 1 0 12 2z"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l10.5-6.5z"/></svg>'
};

const Components = {
    header(site, current) {
        const links = site.nav.map(item => {
            const active = current && (item.href.includes(`id=${current}`) || item.href === `${current}.html`) ? ' aria-current="page"' : '';
            return `<li><a href="${esc(item.href)}"${active}>${esc(item.label)}</a></li>`;
        }).join('');
        return `
            <div class="header-inner wrap">
                <a class="brand" href="index.html" aria-label="${esc(site.brand.name)} home">
                    <img src="${esc(site.brand.logo)}" alt="" width="36" height="36">
                    <span>${esc(site.brand.name)}</span>
                </a>
                <nav class="main-nav" id="mainNav" aria-label="Main">
                    <ul>${links}</ul>
                    <a class="btn btn-small btn-ghost nav-button" href="${esc(site.nav_button.href)}" data-magnet>${esc(site.nav_button.label)}</a>
                </nav>
                <button class="menu-toggle" id="menuToggle" aria-expanded="false" aria-controls="mainNav" aria-label="Open menu">
                    <span></span><span></span>
                </button>
            </div>`;
    },

    footer(site) {
        const c = site.contact;
        const aboutLink = site.nav.find(n => n.href.includes('about'));
        const socials = c.socials.map(s => `
            <a class="social" href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="${esc(s.name)}" data-magnet>${ICONS[s.icon] || ''}</a>`).join('');
        const divisionLinks = site.divisions.map(d =>
            `<li><a href="division.html?id=${esc(d.id)}" style="--accent:${esc(d.accent)}"><span class="dot"></span>${esc(d.name)}</a></li>`).join('');
        const storeLinks = site.stores.flatMap(g => g.links).map(l =>
            `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a></li>`).join('');
        return `
            <div class="wrap footer-grid">
                <div class="footer-contact">
                    <h2 class="footer-title">${esc(c.title)}</h2>
                    <p>${esc(c.text)}</p>
                    <a class="footer-mail" href="mailto:${esc(c.email)}" data-magnet>${ICONS.mail}<span>${esc(c.email)}</span></a>
                    <div class="socials">${socials}</div>
                </div>
                <div class="footer-col">
                    <h3>${esc(site.brand.name)}</h3>
                    <ul>${divisionLinks}${aboutLink ? `<li><a href="${esc(aboutLink.href)}">${esc(aboutLink.label)}</a></li>` : ''}</ul>
                </div>
                <div class="footer-col">
                    <h3>${esc(site.nav_button.label)}</h3>
                    <ul>${storeLinks}</ul>
                </div>
            </div>
            <div class="wrap footer-base">
                <img src="${esc(site.brand.logo)}" alt="" width="22" height="22">
                <span>${esc(site.footer.copyright)}</span>
            </div>`;
    },

    button(item, kind = 'primary') {
        if (!item) return '';
        return `<a class="btn btn-${kind}" href="${esc(item.href)}" data-magnet><span>${esc(item.label)}</span>${kind === 'primary' ? ICONS.arrow : ''}</a>`;
    },

    divisionPanel(d, count) {
        return `
            <a class="division-panel" href="division.html?id=${esc(d.id)}" style="--accent:${esc(d.accent)}" data-light data-cursor="${esc(d.name)}">
                <img class="division-img" src="${esc(d.cover)}" alt="" loading="lazy" style="--ox:${esc((d.cover_position || '50%').split(' ')[0])};object-position:${esc(d.cover_position || '50% 50%')}">
                <span class="division-shade" aria-hidden="true"></span>
                <span class="division-body">
                    <span class="division-count">${count ? `${count} ${esc(d.stat_label)}` : esc(d.empty_label || '')}</span>
                    <span class="division-name">${esc(d.name)}</span>
                    <span class="division-tagline">${esc(d.tagline)}</span>
                    <span class="division-desc">${esc(d.description)}</span>
                </span>
            </a>`;
    },

    productCard(p, accent) {
        const d = p.details || {};
        return `
            <a class="card tilt" href="${esc(p.url || `product.html?id=${p.id}`)}" style="--accent:${esc(accent)}" data-cursor="View">
                <span class="card-media"><img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy"></span>
                <span class="card-body">
                    <span class="card-title">${esc(p.title)}</span>
                    <span class="card-type">${esc(d.page_subtitle || p.type)}</span>
                </span>
            </a>`;
    },

    collectionTile(c, count, label, accent) {
        return `
            <a class="collection tilt" href="${esc(c.url)}" style="--accent:${esc(accent)}" data-cursor="Open">
                <span class="collection-media"><img src="${esc(c.image)}" alt="" loading="lazy"></span>
                <span class="collection-body">
                    <span class="collection-name">${esc(c.title)}</span>
                    <span class="collection-meta">${count} ${esc(label)}</span>
                </span>
            </a>`;
    },

    modelCard(p, accent) {
        return `
            <button class="model tilt" type="button" data-id="${esc(p.id)}" style="--accent:${esc(accent)}" data-cursor="Quick view">
                <span class="model-media"><img src="${esc(p.image)}" alt="" loading="lazy"></span>
                <span class="model-title">${esc(p.title)}</span>
            </button>`;
    },

    teamMember(m) {
        const facts = (m.facts || []).map(f => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('');
        const software = (m.software || []).map(x => `<li>${esc(x)}</li>`).join('');
        return `
            <article class="member">
                <div class="member-photo" data-initials="${esc(String(m.name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase())}">${m.photo ? `<img src="${esc(m.photo)}" alt="${esc(m.name)}" loading="lazy" onerror="this.remove()">` : ''}</div>
                <div class="member-copy">
                    <h3 class="member-name">${esc(m.name)}</h3>
                    <p class="member-role">${esc(m.role)}</p>
                    <div class="member-bio">${(m.bio || []).map(b => `<p>${b}</p>`).join('')}</div>
                    ${facts ? `<dl class="member-facts">${facts}</dl>` : ''}
                    ${software ? `<h4 class="member-h">${esc(m.software_title || 'Software')}</h4><ul class="chips">${software}</ul>` : ''}
                </div>
            </article>`;
    },

    // Share links; on phones the native share sheet is offered first
    share(url, title, image, labels) {
        const u = encodeURIComponent(url);
        const t = encodeURIComponent(title);
        const img = encodeURIComponent(new URL(image || '', location.href).href);
        const links = [
            ['telegram', 'Telegram', `https://t.me/share/url?url=${u}&text=${t}`],
            ['whatsapp', 'WhatsApp', `https://wa.me/?text=${t}%20${u}`],
            ['x', 'X', `https://twitter.com/intent/tweet?url=${u}&text=${t}`],
            ['facebook', 'Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
            ['pinterest', 'Pinterest', `https://pinterest.com/pin/create/button/?url=${u}&media=${img}&description=${t}`]
        ];
        return `
            <div class="share" data-url="${esc(url)}" data-title="${esc(title)}">
                <span class="share-label">${esc(labels.share)}</span>
                <div class="share-buttons">
                    <button type="button" class="share-btn share-native" aria-label="${esc(labels.share)}" hidden>${ICONS.share}</button>
                    <button type="button" class="share-btn share-copy" aria-label="${esc(labels.copy_link)}">${ICONS.link}</button>
                    ${links.map(([icon, name, href]) => `<a class="share-btn" href="${href}" target="_blank" rel="noopener" aria-label="${name}">${ICONS[icon]}</a>`).join('')}
                </div>
                <span class="share-done" role="status" aria-live="polite"></span>
            </div>`;
    },

    pageHero(d, title, text, backHref, backLabel) {
        return `
            <div class="page-hero-bg${d.banner ? '' : ' is-fallback'}" style="--accent:${esc(d.accent)}">
                <img src="${esc(d.banner || d.cover)}" data-fallback="${esc(d.cover)}" alt="" aria-hidden="true" onerror="this.onerror=null;this.parentNode.classList.add('is-fallback');this.src=this.dataset.fallback">
            </div>
            <div class="wrap page-hero-inner" style="--accent:${esc(d.accent)}">
                ${backHref ? `<a class="back-link" href="${esc(backHref)}">${ICONS.back}<span>${esc(backLabel)}</span></a>` : ''}
                <h1 class="page-title">${esc(title)}</h1>
                ${text ? `<p class="page-text">${esc(text)}</p>` : ''}
            </div>`;
    },

    // Long texts may contain simple HTML from the JSON file (<strong>, <br>, links)
    richText(sections) {
        return (sections || []).map(s => {
            if (s.type === 'heading') return `<h3>${s.content}</h3>`;
            if (s.type === 'quote') return `<blockquote>${s.content}</blockquote>`;
            if (s.type === 'warning') return `<p class="note">${s.content}</p>`;
            return `<p>${s.content}</p>`;
        }).join('');
    }
};
