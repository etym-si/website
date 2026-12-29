// "Real artifact" polaroid card + close-up dialog with red highlight circles & zoomed carving comparison.
// Cards are compiled (see tools/compile/cards.ts); the honesty badge and every text come from the bundle.
import { h, s, prefersReducedMotion } from '../dom';
import { signText, t, txShown, type L10n } from '../i18n';
import { chime } from '../audio';
import { buildHist, showInstant } from '../glyphs';
import type { CardB, MarkB, PhotoB, SignBundle } from '../../shared/bundle-types.ts';

/** What a card needs from its sign: the forms (comparison glyph) and the text that fills {shown}. */
export type CardSign = Pick<SignBundle, 'forms' | 'text'> | null;

const base = import.meta.env.BASE_URL;
const shownOf = (b: CardSign): string => (b ? signText(b.text) : '');

function badge(kind: CardB['kind']): HTMLElement {
  const label = { exact: t('artifactExact'), book: t('artifactBook'), appears: t('artifactAppears'), example: t('artifactExample') }[kind];
  const icon = { exact: '✔', book: '📖', appears: '🔍', example: '📷' }[kind];
  return h('span', { class: `a-badge a-${kind}` }, `${icon} ${label}`);
}

function photo(img: PhotoB, alt: string, cls = ''): HTMLImageElement {
  const el = h('img', { alt, width: img.w, height: img.h, loading: 'lazy', decoding: 'async', class: cls, referrerpolicy: 'no-referrer' });
  el.addEventListener('error', () => el.replaceWith(h('span', { role: 'status' }, t('photoUnavailable'))), { once: true });
  el.src = base + img.file;
  return el;
}

/** Never show a marker floating on an empty or broken image. */
function inscription(img: PhotoB): SVGImageElement {
  const el = s('image', { width: img.w, height: img.h });
  el.addEventListener('load', () => el.parentElement?.classList.add('is-loaded'), { once: true });
  el.addEventListener('error', () => {
    const d = el.closest('dialog');
    if (d) {
      d.querySelector('.a-compare')?.remove();
      d.querySelector('.a-full-svg')?.replaceWith(h('p', { role: 'status' }, t('photoUnavailable')));
    }
  }, { once: true });
  el.setAttribute('href', base + img.file);
  return el;
}

function drawMark(img: PhotoB, m: MarkB, dashed = false): SVGGElement {
  const cx = (m.x + m.w / 2) * img.w;
  const cy = (m.y + m.h / 2) * img.h;
  // Scale the margin to the ink, not to the whole scroll. A full-page margin
  // can enclose both neighbours of a small character on a dense rubbing.
  const w = m.w * img.w;
  const h = m.h * img.h;
  const rx = Math.min(cx, img.w - cx, Math.max(w * 0.65, h * 0.24));
  const ry = Math.min(cy, img.h - cy, Math.max(h * 0.65, w * 0.24));
  const ring = { cx, cy, rx, ry, fill: 'none', 'vector-effect': 'non-scaling-stroke' };
  return s('g', { class: 'a-mark' },
    s('ellipse', { ...ring, stroke: '#fff8e7', 'stroke-opacity': '0.9', 'stroke-width': 3 }),
    s('ellipse', { ...ring, stroke: '#d93222', 'stroke-width': 1.8, 'stroke-dasharray': dashed ? '4 3' : undefined, class: 'a-mark-ring' }));
}

/** Full artifact SVG with red circle overlay(s) in exact image coordinates. */
function markedPhotoSvg(img: PhotoB, alt: string, marks: MarkB[], cls = ''): SVGSVGElement {
  return s('svg', { viewBox: `0 0 ${img.w} ${img.h}`, class: `a-svg ${cls}`, role: 'img', 'aria-label': alt },
    inscription(img),
    ...marks.map((m) => drawMark(img, m)));
}

/** 4:3 thumbnail framed around the first marked character so the red circle is always in view. */
function markedThumbSvg(img: PhotoB, alt: string, marks: MarkB[], cls = '', aspect = 0.75): SVGSVGElement {
  const m = marks[0];
  const vw = Math.min(img.w, img.h / aspect, 2.55 * Math.max(m.w * img.w, m.h * img.h / aspect));
  const vh = vw * aspect;
  const cx = (m.x + m.w / 2) * img.w;
  const cy = (m.y + m.h / 2) * img.h;
  const vx = Math.max(0, Math.min(img.w - vw, cx - vw / 2));
  const vy = Math.max(0, Math.min(img.h - vh, cy - vh / 2));
  return s('svg', { viewBox: `${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`, preserveAspectRatio: 'xMidYMid slice', class: `a-svg ${cls}`, role: 'img', 'aria-label': alt },
    inscription(img),
    drawMark(img, m));
}

/** A tracing, never an unrelated photograph, stands in for unlocated ink. */
function referenceGlyph(a: CardB, b: CardSign, cls: string): SVGSVGElement {
  const ref = a.form;
  const form = ref && b ? b.forms.filter(f => f.stage === ref.stage)[ref.index] : undefined;
  return s('svg', { viewBox: '-65 -65 130 130', class: cls + ' a-tracing', 'aria-hidden': 'true' },
    form ? showInstant(buildHist(form, 100)).wrap
      : s('text', { 'text-anchor': 'middle', y: 34, 'font-size': 96 }, shownOf(b)));
}

function thumbnail(a: CardB, b: CardSign, row = false): SVGSVGElement {
  const cls = row ? 'a-row-thumb' : 'a-thumb';
  if (!a.marks?.length) return referenceGlyph(a, b, cls);
  const thumb = markedThumbSvg(a.img, txShown(a.title, shownOf(b)), a.marks, cls, row ? 1 : 0.75);
  thumb.querySelector('image')?.addEventListener('error', () => thumb.replaceWith(referenceGlyph(a, b, cls)), { once: true });
  return thumb;
}

/** Close-up square crop around each marked character + side-by-side comparison with our glyph. */
function buildCompare(a: CardB, b: CardSign, fullSvg: SVGSVGElement): HTMLElement {
  const T = (x: L10n) => txShown(x, shownOf(b));
  const marks = a.marks ?? [];
  let hidden = false;
  const toggleBtn = h('button', {
    type: 'button', class: 'a-circle-toggle',
    onclick: () => {
      hidden = !hidden;
      fullSvg.closest('dialog')?.classList.toggle('hide-marks', hidden);
      toggleBtn.textContent = `⭕ ${hidden ? t('showCircle') : t('hideCircle')}`;
    },
  }, `⭕ ${t('hideCircle')}`);
  const items = marks.map((m) => {
    const { img } = a;
    const mw = m.w * img.w;
    const mh = m.h * img.h;
    const span = Math.min(Math.min(img.w, img.h), Math.max(mw, mh) * 2.6);
    const cx = (m.x + m.w / 2) * img.w;
    const cy = (m.y + m.h / 2) * img.h;
    const vx = Math.max(0, Math.min(img.w - span, cx - span / 2));
    const vy = Math.max(0, Math.min(img.h - span, cy - span / 2));
    const zoomSvg = s('svg', { viewBox: `${vx.toFixed(1)} ${vy.toFixed(1)} ${span.toFixed(1)} ${span.toFixed(1)}`, class: 'a-zoom-svg', role: 'img', 'aria-label': m.label ? T(m.label) : T(a.title) },
      inscription(img),
      drawMark(img, m, true));
    const glyphNode = referenceGlyph(a, b, 'a-compare-glyph');
    return h('div', { class: 'a-zoom-item' },
      h('div', { class: 'a-zoom-pair' }, zoomSvg, h('span', { class: 'a-zoom-arrow', 'aria-hidden': 'true' }, '→'), h('div', { class: 'a-zoom-glyph-box' }, glyphNode)),
      m.label ? h('span', { class: 'a-zoom-label' }, T(m.label)) : null);
  });
  return h('div', { class: 'a-compare' },
    h('div', { class: 'a-compare-head' }, h('span', { class: 'a-compare-title' }, `🔍 ${t('compareGlyph')}`), toggleBtn),
    h('div', { class: 'a-zoom-list' }, ...items));
}

function creditLine(img: PhotoB): HTMLElement {
  // TODO(kids-safety): put a parental gate in front of external links in the real app.
  return h('p', { class: 'a-credit' },
    `${t('photo')}: ${img.author} · ${img.license} · `,
    h('a', { href: img.page, target: '_blank', rel: 'noopener noreferrer' }, `${t('viewSource')} ↗`));
}

let dialog: HTMLDialogElement | null = null;

/** Full-size view with the whole story, red circle overlay, zoomed comparison, and attribution. */
export function openArtifact(a: CardB, b: CardSign, onModal?: (open: boolean) => void): void {
  const T = (x: L10n) => txShown(x, shownOf(b));
  dialog?.remove();
  const close = h('button', { type: 'button', class: 'a-close', 'aria-label': t('close') }, '✕');
  const marks = a.marks ?? [];
  const marked = marks.length ? markedPhotoSvg(a.img, T(a.title), marks, 'a-full-svg') : null;
  const compareBox = marked ? buildCompare(a, b, marked) : null;
  const contextOnly = !marked && (a.kind === 'example' || a.kind === 'book');
  const mainVisual = marked ?? (contextOnly ? referenceGlyph(a, b, 'a-source-glyph') : photo(a.img, T(a.title)));
  const titleId = 'artifact-dialog-title';
  dialog = h('dialog', { class: 'a-dialog', 'aria-labelledby': titleId },
    close,
    h('div', { class: 'a-dialog-body' },
      h('div', { class: 'a-dialog-photos' }, mainVisual, a.img2 ? photo(a.img2, T(a.title)) : null),
      h('div', { class: 'a-dialog-text' },
        badge(a.kind),
        h('h1', { id: titleId, class: 'a-dialog-heading' }, T(a.title)),
        h('p', {}, T(a.text)),
        compareBox,
        a.source ? h('p', { class: 'a-source' }, `${t(a.kind === 'appears' ? 'tracedGlyphRef' : 'catalogue')}: ${a.source}`) : null,
        a.glyphPage ? h('a', { class: 'a-glyph-source', href: a.glyphPage, target: '_blank', rel: 'noopener noreferrer' }, t('viewGlyph') + ' ↗') : null,
        contextOnly ? h('details', { class: 'a-context' },
          h('summary', {}, t('contextPhoto')), photo(a.img, T(a.title)), creditLine(a.img)) : creditLine(a.img),
        a.img2 ? creditLine(a.img2) : null)));
  const d = dialog;
  close.addEventListener('click', () => d.close());
  d.setAttribute('closedby', 'any');
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e: PointerEvent) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    d.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
    d.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e)) d.close(); });
  }
  d.addEventListener('close', () => { d.remove(); onModal?.(false); });
  document.body.appendChild(d);
  onModal?.(true);
  d.showModal();
  chime('pop');
}

/** Small polaroid that slides in next to the animation whenever the journey reaches a new stage. */
export function artifactCard(onModal?: (open: boolean) => void): { el: HTMLElement; show: (a: CardB | null, b: CardSign) => void } {
  const el = h('button', { type: 'button', class: 'artifact-card hidden', 'aria-haspopup': 'dialog' });
  let current: { a: CardB; b: CardSign } | null = null;
  el.addEventListener('click', () => { if (current) openArtifact(current.a, current.b, onModal); });
  return {
    el,
    show(a, b) {
      current = a ? { a, b } : null;
      if (!a) { el.classList.add('hidden'); return; }
      const title = txShown(a.title, shownOf(b));
      const thumb = thumbnail(a, b);
      el.replaceChildren(thumb, h('span', { class: 'a-meta' }, badge(a.kind), h('span', { class: 'a-title' }, title), h('span', { class: 'a-more' }, `${t('lookCloser')} →`)));
      el.classList.remove('hidden');
      el.setAttribute('aria-label', `${title}. ${t('lookCloser')}`);
      if (prefersReducedMotion()) return;
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    },
  };
}

/** Compact list of every artifact on a sign's journey. */
export function artifactList(items: { icon: string; a: CardB }[], b: CardSign, onModal?: (open: boolean) => void): HTMLElement {
  return h('div', { class: 'a-list' },
    h('h3', {}, `🏺 ${t('realArtifacts')}`),
    h('ul', {}, ...items.map(({ icon, a }) => {
      const rowThumb = thumbnail(a, b, true);
      return h('li', {}, h('button', { type: 'button', class: 'a-row', onclick: () => openArtifact(a, b, onModal) },
        rowThumb,
        h('span', { class: 'a-row-text' }, h('span', { class: 'a-row-title' }, `${icon} ${txShown(a.title, shownOf(b))}`), badge(a.kind))));
    })));
}

/** Show all independent witnesses, not just the first result used during playback. */
export function cardItems(b: SignBundle, icon: (stage: string) => string): { icon: string; a: CardB }[] {
  const shown = new Set<string>();
  return b.stages.flatMap(stage => (b.cards[stage] ?? []).flatMap(a => {
    if (!a) return [];
    const key = a.marks?.length ? a.img.file : a.glyphPage ?? a.img.file;
    if (shown.has(key)) return [];
    shown.add(key);
    return [{ icon: icon(stage), a }];
  }));
}
