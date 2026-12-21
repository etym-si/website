// Live Pack & Lazy-Load Inspector: native <dialog> visualizing multi-member .pack.gz shards,
// Protobuf + gzip compression savings, and every HTTP 206 byte-range slice lazy-loaded in the session.
import { h, s } from '../dom';
import { CATALOG } from '../content';
import { chime } from '../audio';
import { packTelemetry } from '../pack-loader';
import { t } from '../i18n';

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

function shortShard(file: string): string {
  const base = file.split('/').pop() ?? file;
  return base.replace(/\.[0-9a-f]{10}\.pack\.gz$/, '.pack.gz');
}

export function attachLightDismiss(dialog: HTMLDialogElement): void {
  dialog.setAttribute('closedby', 'any');
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
    dialog.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e)) dialog.close(); });
  }
}

let activeDialog: HTMLDialogElement | null = null;
let unsubscribeModal: (() => void) | null = null;

function cleanupInspector(): void {
  if (unsubscribeModal) {
    unsubscribeModal();
    unsubscribeModal = null;
  }
  if (activeDialog) {
    activeDialog.remove();
    activeDialog = null;
  }
}

export function openPackInspector(): void {
  cleanupInspector();
  const packs = CATALOG.packs ?? [];
  const body = h('div', { class: 'pack-dialog-body' });

  const render = () => {
    const sum = packTelemetry.summary(packs);
    const savedPct = sum.totalPackRawBytes > 0
      ? Math.round((1 - sum.totalPackGzBytes / sum.totalPackRawBytes) * 100)
      : 0;
    const fetchedPct = sum.totalPackGzBytes > 0
      ? ((sum.fetchedGzBytes / sum.totalPackGzBytes) * 100).toFixed(2)
      : '0.00';

    const kpis = h('div', { class: 'pack-kpis' },
      h('div', { class: 'pack-kpi' },
        h('span', { class: 'pack-kpi-label' }, 'Batched Shards (≤20 MiB cap)'),
        h('strong', { class: 'pack-kpi-val num' }, `${sum.shardCount} .pack.gz files`),
        h('span', { class: 'pack-kpi-sub' }, '502 signs + 6 stories + audio clips')),
      h('div', { class: 'pack-kpi' },
        h('span', { class: 'pack-kpi-label' }, 'Protobuf + Gzip Corpus'),
        h('strong', { class: 'pack-kpi-val num' }, `${fmtBytes(sum.totalPackGzBytes)}`),
        h('span', { class: 'pack-kpi-sub num' }, `from ${fmtBytes(sum.totalPackRawBytes)} raw (−${savedPct}%)`)),
      h('div', { class: 'pack-kpi accent' },
        h('span', { class: 'pack-kpi-label' }, 'Lazy-Loaded This Session'),
        h('strong', { class: 'pack-kpi-val num' }, `${fmtBytes(sum.fetchedGzBytes)} (${sum.slices} slices)`),
        h('span', { class: 'pack-kpi-sub num' }, `${fmtBytes(sum.fetchedRawBytes)} gunzipped · ${fetchedPct}% of corpus`)),
    );

    const shardRows = packs.map((p) => {
      const hits = packTelemetry.entries.filter((e) => e.file === p.file);
      const hitBytes = hits.reduce((acc, e) => acc + e.gzBytes, 0);
      const rects = hits.map((e) => {
        const [start, len] = e.range;
        const x = Math.max(0, Math.min(996, (start / Math.max(1, p.bytes)) * 1000));
        const w = Math.max(4, Math.min(1000 - x, (len / Math.max(1, p.bytes)) * 1000));
        return s('rect', {
          x: x.toFixed(1),
          y: '2',
          width: w.toFixed(1),
          height: '14',
          rx: '3',
          class: e.kind === 'proto' ? 'slice-proto' : 'slice-audio',
        });
      });
      const bar = s('svg', { viewBox: '0 0 1000 18', class: 'pack-bar', role: 'img', 'aria-label': shortShard(p.file) },
        s('rect', { x: '0', y: '2', width: '1000', height: '14', rx: '4', class: 'slice-bg' }),
        ...rects,
      );
      return h('div', { class: `pack-shard-row ${hits.length ? 'active' : ''}` },
        h('div', { class: 'pack-shard-meta' },
          h('code', { class: 'pack-shard-name' }, shortShard(p.file)),
          h('span', { class: 'pack-shard-size num' }, `${fmtBytes(p.bytes)} gz / ${fmtBytes(p.rawBytes)} raw · ${p.items} members`),
          h('span', { class: 'pack-shard-hits num' }, hits.length ? `${hits.length} slice(s) · ${fmtBytes(hitBytes)}` : 'idle')),
        bar,
      );
    });

    const logRows = packTelemetry.entries.slice(0, 40).map((e) => {
      const [start, len] = e.range;
      return h('tr', { class: 'pack-log-row' },
        h('td', { class: 'num' }, `#${e.id}`),
        h('td', {}, h('span', { class: `pack-tag ${e.kind}` }, e.kind === 'proto' ? 'Protobuf.gz' : 'MP3.gz')),
        h('td', {}, h('code', {}, e.label)),
        h('td', {}, h('code', {}, shortShard(e.file))),
        h('td', { class: 'num' }, h('code', {}, `${start}..${start + len - 1}`)),
        h('td', { class: 'num' }, `${fmtBytes(e.gzBytes)} → ${fmtBytes(e.rawBytes)}`),
        h('td', { class: 'num' }, h('span', { class: 'pack-status' }, `HTTP ${e.status}`)),
        h('td', { class: 'num' }, `${e.ms} ms`),
      );
    });

    body.replaceChildren(
      kpis,
      h('section', { class: 'pack-section' },
        h('h2', {}, 'Shard Map (RFC 1952 Multi-Member .pack.gz · ≤20 MiB per file)'),
        h('div', { class: 'pack-shards' }, ...shardRows)),
      h('section', { class: 'pack-section' },
        h('h2', {}, 'Live HTTP 206 Byte-Range & DecompressionStream("gzip") Log'),
        h('div', { class: 'pack-table-wrap' },
          h('table', { class: 'pack-table' },
            h('caption', { class: 'visually-hidden' }, 'HTTP 206 range requests log'),
            h('thead', {},
              h('tr', {},
                h('th', { scope: 'col' }, '#'),
                h('th', { scope: 'col' }, 'Format'),
                h('th', { scope: 'col' }, 'Bundle / Section'),
                h('th', { scope: 'col' }, 'Shard'),
                h('th', { scope: 'col' }, 'Range (bytes)'),
                h('th', { scope: 'col' }, 'Gzip → Gunzipped'),
                h('th', { scope: 'col' }, 'Status'),
                h('th', { scope: 'col' }, 'Time'))),
            h('tbody', {}, ...logRows)))),
    );
  };

  render();
  unsubscribeModal = packTelemetry.subscribe(render);

  const titleId = 'pack-dialog-title';
  const dialog = h('dialog', { class: 'pack-dialog', 'aria-labelledby': titleId },
    h('div', { class: 'pack-dialog-head' },
      h('div', {},
        h('h1', { id: titleId, class: 'pack-dialog-title' }, '📦 Pack & Lazy-Load Inspector'),
        h('p', { class: 'pack-dialog-sub' },
          'Every sign, story, collection (proto3), and audio section is gzipped as an independent RFC 1952 member inside <=20 MiB .pack.gz shards, fetched via HTTP 206 byte ranges.')),
      h('button', {
        type: 'button',
        class: 'icon-close',
        'aria-label': t('close'),
        autofocus: true,
        onclick: () => { chime('tap'); dialog.close(); },
      }, '✕')),
    body,
  );
  attachLightDismiss(dialog);
  dialog.addEventListener('close', cleanupInspector);
  activeDialog = dialog;
  document.body.appendChild(dialog);
  dialog.showModal();
}

/** Subtle status pill (placed in footer) showing lazy-loaded slices and opening the Pack Inspector modal. */
export function packPill(): HTMLButtonElement {
  const packs = CATALOG.packs ?? [];
  const btn = h('button', {
    type: 'button',
    class: 'chip pack-pill num',
    'aria-label': 'Inspect Protobuf and .pack.gz lazy-loaded shards',
    onclick: () => { chime('tap'); openPackInspector(); },
  });
  const update = () => {
    const sum = packTelemetry.summary(packs);
    btn.textContent = `📦 ${sum.slices} slices · ${fmtBytes(sum.fetchedGzBytes)}`;
  };
  update();
  const unsub = packTelemetry.subscribe(() => {
    if (!btn.isConnected && activeDialog === null) {
      unsub();
      return;
    }
    update();
  });
  return btn;
}
