/* ==========================================================================
   CGArc Studio — pointer effects
   The idea: the visitor's cursor is the key light of the page.
   It lights the hero render, catches the edges of cards and pulls buttons.
   Everything is skipped for touch screens and for "reduce motion".
   ========================================================================== */

const FX = (() => {
    const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const live = finePointer && !reduced;
    const lerp = (a, b, t) => a + (b - a) * t;

    /* ---- Hero: cursor as a moving key light, render drifts slightly ---- */
    function hero() {
        const el = document.getElementById('hero');
        if (!el || el.dataset.fx) return;
        el.dataset.fx = '1';
        const target = { x: 0.68, y: 0.5 };
        const pos = { ...target };
        const home = { x: 0.68, y: 0.5 };

        if (finePointer) {
            el.addEventListener('pointermove', (e) => {
                const r = el.getBoundingClientRect();
                target.x = (e.clientX - r.left) / r.width;
                target.y = (e.clientY - r.top) / r.height;
            });
            el.addEventListener('pointerleave', () => Object.assign(target, home));
        }

        const tick = () => {
            const t = reduced ? 1 : 0.08;
            pos.x = lerp(pos.x, target.x, t);
            pos.y = lerp(pos.y, target.y, t);
            el.style.setProperty('--lx', `${(pos.x * 100).toFixed(2)}%`);
            el.style.setProperty('--ly', `${(pos.y * 100).toFixed(2)}%`);
            requestAnimationFrame(tick);
        };
        tick();
    }

    /* ---- Custom cursor: a small ring that eases after the pointer ---- */
    function cursor() {
        const c = document.querySelector('.cursor');
        if (!c || !live) return;
        document.documentElement.classList.add('has-cursor');
        const label = document.createElement('span');
        label.className = 'cursor-label';
        c.appendChild(label);
        const target = { x: -100, y: -100 };
        const pos = { x: -100, y: -100 };
        addEventListener('pointermove', (e) => {
            target.x = e.clientX;
            target.y = e.clientY;
            c.classList.add('visible');
        }, { passive: true });
        document.addEventListener('pointerleave', () => c.classList.remove('visible'));

        document.addEventListener('pointerover', (e) => {
            const hit = e.target.closest('[data-cursor], a, button');
            c.classList.toggle('hover', !!hit);
            const text = hit && hit.dataset.cursor && hit.matches('.card, .collection, .model, .division-panel') ? hit.dataset.cursor : '';
            if (text) label.textContent = text;
            c.classList.toggle('label', !!text);
            const accent = hit ? getComputedStyle(hit).getPropertyValue('--accent').trim() : '';
            c.style.setProperty('--c', accent || '#ffffff');
        });

        const tick = () => {
            pos.x = lerp(pos.x, target.x, 0.22);
            pos.y = lerp(pos.y, target.y, 0.22);
            c.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
            requestAnimationFrame(tick);
        };
        tick();
    }

    /* ---- Cards: tilt toward the cursor, specular highlight follows it ---- */
    function tilt(root) {
        root.querySelectorAll('.tilt, .tilt-soft, [data-light]').forEach(el => {
            if (el.dataset.fx) return;
            el.dataset.fx = '1';
            const max = el.classList.contains('tilt') ? 7 : el.classList.contains('tilt-soft') ? 2.5 : 0;
            let frame = 0;
            el.addEventListener('pointermove', (e) => {
                if (!finePointer) return;
                const r = el.getBoundingClientRect();
                const x = (e.clientX - r.left) / r.width;
                const y = (e.clientY - r.top) / r.height;
                cancelAnimationFrame(frame);
                frame = requestAnimationFrame(() => {
                    el.style.setProperty('--px', `${(x * 100).toFixed(1)}%`);
                    el.style.setProperty('--py', `${(y * 100).toFixed(1)}%`);
                    if (live && max) {
                        el.style.setProperty('--rx', `${((0.5 - y) * max).toFixed(2)}deg`);
                        el.style.setProperty('--ry', `${((x - 0.5) * max).toFixed(2)}deg`);
                    }
                });
            });
            el.addEventListener('pointerleave', () => {
                cancelAnimationFrame(frame);
                el.style.setProperty('--rx', '0deg');
                el.style.setProperty('--ry', '0deg');
            });
        });
    }

    cursor();
    return {
        bind(root) {
            hero();
            tilt(root);
        }
    };
})();
