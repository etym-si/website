import { exampleLine } from '../ui/study';
// Character Explorer & Evolution Theater: search all 502 characters, inspect every historical stage
// side-by-side or animated, practice writing strokes, explore component breakdowns and character families.
import { h, s } from '../dom';
import { signText, t, tx } from '../i18n';
import { stagePresentation } from '../ui/stage-presentation';
import { header, mobileTabBar, scriptViewer, setPageTitle, siteFooter, speakerButton, timeline } from '../ui/common';
import { Stage } from '../engine/stage';
import { Player } from '../engine/player';
import { withoutNarration } from '../engine/narration';
import { CATALOG, defaultCollectionId, findSign, loadCollection, loadSign, stageMeta, system } from '../content';
import { chime, prepareSection, setSpeechSpeed, speakLine } from '../audio';
import { artifactCard, artifactList, cardItems } from '../ui/artifact';
import { buildCharLookup, characterFamilyBox, componentBreakdown, originBadge } from '../ui/etymology';
import { createWritingPad, type WritingPadHandle } from '../ui/writing-pad';
import { buildPicture } from '../picture';
import { staticGlyph } from '../glyphs';
import { matchesSignQuery } from '../pinyin';
import { addToDeck, cardOf, recordPractice, removeFromDeck } from '../progress';
import { isDue, masteryTier } from '../srs';
import { signGlyph, signSource } from '../play-source';
import type { CollectionBundle, SignBundle, Step, SystemB } from '../../shared/bundle-types.ts';

type FilterKind = 'all' | 'learned' | 'due' | 'pictogram' | 'compound' | 'phono' | 'ancient';

let narration = true;
let speed = 1;
let activeCollectionId: string | null = null;

function extractStoryBeats(steps: Step[]): string[] {
  const out: string[] = [];
  for (const st of steps) {
    if (st.do === 'caption' && st.text) {
      const line = tx(st.text).trim();
      if (line && out[out.length - 1] !== line) out.push(line);
    }
  }
  return out;
}

/** `#/theater/<system>/<id>` — Character Explorer & Evolution Theater. */
export function renderTheater(root: HTMLElement, param: string | null): () => void {
  let alive = true;
  let current = '';
  let currentColl: CollectionBundle | null = null;
  let currentLookup = new Map<string, CollectionBundle['signs'][string]>();
  let searchQuery = '';
  let activeFilter: FilterKind = 'all';
  let viewMode: 'evolution' | 'write' = 'evolution';
  let writePad: WritingPadHandle | null = null;

  // --- sidebar picker ------------------------------------------------------
  const pickerTitle = h('h2', {}, t('pickChar'));
  const pickerCount = h('span', { class: 'picker-count num' });
  const searchInput = h('input', {
    type: 'search',
    class: 'picker-search',
    placeholder: t('searchPlaceholder'),
    'aria-label': t('searchPlaceholder'),
    autocomplete: 'off',
  });
  const filterDefs: { id: FilterKind; label: string }[] = [
    { id: 'all', label: t('filterAll') },
    { id: 'learned', label: t('filterLearned') },
    { id: 'due', label: t('filterDue') },
    { id: 'pictogram', label: t('originPictogram') },
    { id: 'compound', label: t('originCompound') },
    { id: 'phono', label: t('originPhonoSemantic') },
    { id: 'ancient', label: t('filterAncient') },
  ];
  const filterBtns = filterDefs.map((f) =>
    h('button', {
      type: 'button',
      class: `filter-pill ${f.id === activeFilter ? 'on' : ''}`,
      'aria-pressed': String(f.id === activeFilter),
      onclick: () => {
        activeFilter = f.id;
        filterBtns.forEach((b, i) => {
          const on = filterDefs[i].id === f.id;
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
        });
        if (currentColl) renderPickerList(currentColl);
      },
    }, f.label),
  );
  const pickerScroll = h('div', { class: 'picker-scroll' });
  const picker = h('aside', { class: 'picker', 'aria-label': t('pickChar') },
    h('div', { class: 'picker-head' }, pickerTitle, pickerCount),
    searchInput,
    h('div', { class: 'picker-filters', role: 'group', 'aria-label': t('pickChar') }, ...filterBtns),
    pickerScroll);
  const pickBtns = new Map<string, HTMLButtonElement>();

  // --- main stage & panels -------------------------------------------------
  const collTabs = h('div', { class: 'tabs', role: 'tablist' });
  const topicBar = h('div', { class: 'story-topic' });
  const evoTabBtn = h('button', { type: 'button', class: 'mode-tab on', 'aria-pressed': 'true', onclick: () => setViewMode('evolution') }, `🎬 ${t('tabEvolution')}`);
  const writeTabBtn = h('button', { type: 'button', class: 'mode-tab', 'aria-pressed': 'false', onclick: () => setViewMode('write') }, `✍️ ${t('tabWrite')}`);
  const modeTabs = h('div', { class: 'mode-tabs', role: 'group', 'aria-label': t('theaterTitle') }, evoTabBtn, writeTabBtn);
  const prevBtn = h('button', { type: 'button', class: 'btn btn-secondary small', 'aria-label': t('prevChar'), onclick: () => stepNeighbor(-1) }, `← ${t('prevChar')}`);
  const nextBtn = h('button', { type: 'button', class: 'btn btn-secondary small', 'aria-label': t('nextChar'), onclick: () => stepNeighbor(1) }, `${t('nextChar')} →`);
  const charHeaderBar = h('div', { class: 'char-header-bar' }, modeTabs, h('div', { class: 'char-nav-btns' }, prevBtn, nextBtn));

  const stageBox = h('div', { class: 'stage-box' });
  const caption = h('div', { class: 'caption', 'aria-live': 'polite' });
  const startOverlay = h('button', { type: 'button', class: 'start-overlay', 'aria-label': t('play') }, h('span', {}, '▶'));
  stageBox.append(startOverlay);
  const tlHost = h('div', { class: 'tl-host' });
  const evoStripHost = h('div', { class: 'evo-strip-host' });
  const writeHost = h('div', { class: 'write-host', hidden: true });
  const viewer = scriptViewer(false);

  const speedBtns = [0.5, 1, 1.5, 2].map((x) =>
    h('button', { type: 'button', class: `chip num ${x === speed ? 'on' : ''}`, onclick: () => setSpeed(x) }, `${x}×`),
  );
  const narrBtn = h('button', {
    type: 'button',
    class: `chip ${narration ? 'on' : ''}`,
    'aria-pressed': String(narration),
    onclick: () => {
      narration = !narration;
      narrBtn.classList.toggle('on', narration);
      narrBtn.setAttribute('aria-pressed', String(narration));
      void load(current);
    },
  }, `🗣️ ${t('narration')}`);
  const controls = h('div', { class: 'controls' },
    h('div', { class: 'seg', role: 'group', 'aria-label': t('speed') }, ...speedBtns),
    narrBtn);

  const evoPane = h('div', { class: 'evo-pane' }, stageBox, caption, controls, tlHost, evoStripHost);
  const infoCard = h('div', { class: 'info-card' });

  setPageTitle(t('theaterTitle'));
  root.replaceChildren(
    header({ active: 'theater' }),
    h('main', { id: 'main-content', class: 'theater', tabindex: '-1' },
      h('div', { class: 'theater-top' },
        h('h1', { class: 'page-title' }, `🎭 ${t('theaterTitle')}`),
        collTabs),
      h('div', { class: 'theater-grid' },
        picker,
        h('section', { class: 'theater-main' },
          topicBar,
          charHeaderBar,
          evoPane,
          writeHost,
          infoCard))),
    siteFooter(),
    mobileTabBar('theater'),
  );

  // --- animation engine ----------------------------------------------------
  const stage = new Stage(stageBox, { label: t('theaterTitle') });
  stageBox.insertBefore(stage.svg, startOverlay);
  let pausedByModal = false;
  let bundle: SignBundle | null = null;
  let seen: Record<string, number> = {};
  let tl: ReturnType<typeof timeline> | null = null;
  const onModal = (open: boolean) => {
    if (open && !player.paused) { player.pause(); pausedByModal = true; }
    else if (!open && pausedByModal) { pausedByModal = false; player.resume(); }
  };
  const card = artifactCard(onModal);
  stageBox.insertBefore(card.el, startOverlay);

  const setActiveEvoCard = (stageId: string) => {
    evoStripHost.querySelectorAll('.evo-card').forEach((el) => {
      el.classList.toggle('active', (el as HTMLElement).dataset.stage === stageId);
    });
  };

  const player = new Player(stage, {
    onStep: (i) => { presentation.step(i); viewer.highlight(i); },
    onCaption: (text) => {
      caption.textContent = text ?? '';
      caption.classList.toggle('show', !!text);
    },
    onStage: (id, variant) => {
      tl?.set(id, variant);
      setActiveEvoCard(id);
      caption.textContent = '';
      caption.classList.remove('show');
      const n = seen[id] ?? 0;
      seen[id] = n + 1;
      card.show(bundle?.cards[id]?.[n] ?? null, bundle);
    },
  });
  player.setSpeed(speed);
  const presentation = stagePresentation(stageBox, stage, player, () => select(current));
  controls.prepend(presentation.play, presentation.replay);
  writeTabBtn.disabled = true;

  function setSpeed(x: number) {
    speed = x;
    player.setSpeed(x);
    speedBtns.forEach((b, i) => b.classList.toggle('on', [0.5, 1, 1.5, 2][i] === x));
  }

  function setViewMode(mode: 'evolution' | 'write') {
    viewMode = mode;
    evoTabBtn.classList.toggle('on', mode === 'evolution');
    evoTabBtn.setAttribute('aria-pressed', String(mode === 'evolution'));
    writeTabBtn.classList.toggle('on', mode === 'write');
    writeTabBtn.setAttribute('aria-pressed', String(mode === 'write'));
    evoPane.hidden = mode !== 'evolution';
    writeHost.hidden = mode !== 'write';
    if (mode === 'write') {
      player.pause();
      presentation.sync();
      mountWritingPad();
    } else {
      writePad?.destroy();
      writePad = null;
      writeHost.replaceChildren();
    }
  }

  function mountWritingPad() {
    writePad?.destroy();
    writePad = null;
    writeHost.replaceChildren();
    if (!bundle) return;
    const disp = signText(bundle.text);
    const strokes = bundle.strokes[disp] ?? Object.values(bundle.strokes)[0];
    if (!strokes) return;
    const b = bundle;
    writePad = createWritingPad({
      char: disp,
      strokes,
      size: 270,
      allowRecallToggle: true,
      onComplete: (mistakes) => {
        recordPractice(b.key, mistakes === 0 ? 'good' : 'hard', { xp: 3 });
        void prepareSection(b.audio).then((sec) => speakLine(sec, b.clip, disp, 'zh'));
        if (currentColl) renderPickerList(currentColl);
      },
    });
    writeHost.appendChild(writePad.el);
  }

  /** Jump straight to inspect a single historical stage statically on the stage canvas. */
  function inspectStage(stageId: string) {
    if (!bundle) return;
    startOverlay.remove();
    player.stop();
    const sys = system(bundle.system);
    const b = bundle;
    const meta = stageMeta(b.system, stageId);
    const step: Step[] = [{ do: 'place', actor: 'hero', at: [500, 320], size: 340 }];
    if (meta?.kind === 'picture' && b.picture) {
      step.push({ do: 'picture', actor: 'hero', pic: b.key, ms: 300 });
    } else {
      const glyph = signGlyph(b, sys, { stage: stageId });
      if (glyph) step.push({ do: 'show', actor: 'hero', glyph: { sign: b.key, stage: stageId } });
    }
    const form = b.forms.find((f) => f.stage === stageId);
    tl?.set(stageId, form?.variant);
    setActiveEvoCard(stageId);
    card.show(b.cards[stageId]?.[0] ?? null, b);
    presentation.inspect();
    void player.play(step, signSource(b, sys, { audio: false }));
    caption.textContent = meta ? `${meta.icon} ${tx(meta.name)} — ${tx(meta.era)}` : '';
    caption.classList.toggle('show', !!caption.textContent);
  }

  function renderEvoStrip(b: SignBundle, sys: SystemB) {
    const cards = b.stages.map((stId) => {
      const meta = stageMeta(b.system, stId);
      const box = h('div', { class: 'evo-glyph-box' });
      if (meta?.kind === 'picture' && b.picture) {
        box.appendChild(s('svg', { viewBox: '0 0 300 300', width: 56, height: 56, 'aria-hidden': 'true' }, buildPicture(b.picture.tree)));
      } else {
        const g = signGlyph(b, sys, { stage: stId });
        if (g) box.appendChild(staticGlyph(g, 56));
      }
      return h('button', {
        type: 'button',
        class: 'evo-card',
        'data-stage': stId,
        onclick: () => { chime('tap'); inspectStage(stId); },
      },
        box,
        h('span', { class: 'evo-stage-name' }, meta ? tx(meta.name) : stId),
        h('span', { class: 'evo-stage-icon', 'aria-hidden': 'true' }, meta?.icon ?? ''));
    });
    evoStripHost.replaceChildren(
      h('div', { class: 'evo-strip-wrap' },
        h('p', { class: 'evo-strip-title' }, t('evolutionStrip')),
        h('div', { class: 'evo-strip' }, ...cards)),
    );
  }

  function renderCollTabs(activeId: string) {
    activeCollectionId = activeId;
    if (CATALOG.collections.length < 2) {
      collTabs.replaceChildren();
      return;
    }
    collTabs.replaceChildren(
      ...CATALOG.collections.map((c) => {
        const count = c.id === 'first-500' ? '502' : c.id === 'film-36' ? '36' : '';
        return h('button', {
          type: 'button',
          role: 'tab',
          class: `tab ${c.id === activeId ? 'on' : ''}`,
          'aria-selected': String(c.id === activeId),
          onclick: () => {
            chime('tap');
            activeCollectionId = c.id;
            void loadCollection(c.id).then((coll) => {
              if (!alive) return;
              setCollection(coll);
              const firstKey = coll.units[0]?.signs[0] ?? '';
              if (firstKey) select(firstKey);
            });
          },
        }, count ? `${tx(c.title)} (${count})` : tx(c.title));
      }),
    );
  }

  function matchesFilter(key: string, sum: CollectionBundle['signs'][string]): boolean {
    if (searchQuery && !matchesSignQuery(sum, searchQuery)) return false;
    const c = cardOf(key);
    switch (activeFilter) {
      case 'learned': return !!c;
      case 'due': return isDue(c);
      case 'pictogram': return sum.originType === 'pictogram' || sum.originType === 'ideogram';
      case 'compound': return sum.originType === 'compound-ideogram';
      case 'phono': return sum.originType === 'phono-semantic';
      case 'ancient': return (sum.ancientCount ?? 0) > 0;
      default: return true;
    }
  }

  function visibleSignKeys(coll: CollectionBundle): string[] {
    const out: string[] = [];
    for (const u of coll.units) {
      for (const key of u.signs) {
        const sum = coll.signs[key];
        if (sum && matchesFilter(key, sum)) out.push(key);
      }
    }
    return out;
  }

  function renderPickerList(coll: CollectionBundle) {
    pickBtns.clear();
    const groups: HTMLElement[] = [];
    let matchedCount = 0;
    const totalCount = Object.keys(coll.signs).length;

    for (const u of coll.units) {
      const unitMatches = u.signs.filter((k) => coll.signs[k] && matchesFilter(k, coll.signs[k]));
      if (unitMatches.length === 0) continue;
      matchedCount += unitMatches.length;
      const row = h('div', { class: 'pick-row' });
      for (const key of unitMatches) {
        const sum = coll.signs[key];
        const c = cardOf(key);
        const dotCls = c ? (isDue(c) ? 'tier-due' : `tier-${masteryTier(c)}`) : '';
        const b = h('button', {
          type: 'button',
          class: `pick ${key === current ? 'on' : ''}`,
          style: { '--u': u.color },
          'aria-label': `${signText(sum.text)} ${sum.reading} ${tx(sum.meaning)}`,
          onclick: () => select(key),
        },
          signText(sum.text),
          dotCls ? h('span', { class: `pick-dot ${dotCls}`, 'aria-hidden': 'true' }) : null);
        pickBtns.set(key, b);
        row.appendChild(b);
      }
      groups.push(
        h('div', { class: 'pick-group' },
          h('div', { class: 'pick-unit-head' }, `${u.n}. ${tx(u.title)}`),
          h('div', { class: 'pick-unit', style: { '--u': u.color } },
            h('span', { class: 'pick-unit-n' }, String(u.n)),
            row)),
      );
    }

    pickerTitle.textContent = tx(coll.title);
    pickerCount.textContent = `${matchedCount} / ${totalCount}`;
    pickerScroll.replaceChildren(
      ...(groups.length ? groups : [h('p', { class: 'credits' }, t('noSearchResults'))]),
    );
  }

  function setCollection(coll: CollectionBundle) {
    currentColl = coll;
    currentLookup = buildCharLookup(coll);
    renderCollTabs(coll.id);
    renderPickerList(coll);
  }

  function stepNeighbor(delta: number) {
    if (!currentColl) return;
    const keys = visibleSignKeys(currentColl);
    const idx = keys.indexOf(current);
    if (idx < 0) return;
    const nextKey = keys[(idx + delta + keys.length) % keys.length];
    if (nextKey) select(nextKey);
  }

  // IME-safe search filtering
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    if (currentColl) renderPickerList(currentColl);
  });
  searchInput.addEventListener('keydown', (ev: KeyboardEvent) => {
    if (ev.key === 'Enter') {
      if (ev.isComposing || ev.keyCode === 229) return;
      ev.preventDefault();
      if (!currentColl) return;
      const first = visibleSignKeys(currentColl)[0];
      if (first) select(first);
    }
  });

  function renderInfo(b: SignBundle) {
    const disp = signText(b.text);
    setPageTitle(`${disp} (${b.reading}) · ${t('theaterTitle')}`);
    topicBar.textContent = b.topic ? `📖 ${disp} · ${tx(b.topic)}` : `📖 ${disp} · ${tx(b.meaning)}`;

    const hans = b.text.Hans;
    const hant = b.text.Hant;
    const altScript = hans && hant && hans !== hant
      ? disp === hans
        ? `${t('traditionalLabel')}: ${hant}`
        : `${t('simplifiedLabel')}: ${hans}`
      : '';

    const inDeckNow = !!cardOf(b.key);
    const deckBtn = h('button', {
      type: 'button',
      class: `btn small ${inDeckNow ? 'btn-secondary' : 'btn-primary'}`,
      onclick: () => {
        chime('tap');
        if (cardOf(b.key)) removeFromDeck(b.key);
        else addToDeck(b.key);
        renderInfo(b);
        if (currentColl) renderPickerList(currentColl);
      },
    }, cardOf(b.key) ? `✔ ${t('inDeck')}` : t('addToDeck'));

    const breakdown = componentBreakdown(b.origin, disp, currentLookup);
    const beats = extractStoryBeats(b.scripts.full);
    const transcript = beats.length > 0 || b.sources?.length
      ? h('details', { class: 'story-transcript' },
        h('summary', {}, `📖 ${t('fullStory')}`),
        beats.length ? h('ol', { class: 'story-beats' }, ...beats.map((line) => h('li', {}, line))) : null,
        b.sources?.length
          ? h('div', { class: 'sources-row' },
            h('span', {}, `${t('sourcesTitle')}:`),
            ...b.sources.map((src) => h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, `${/^\p{Script=Han}$/u.test(src.title) ? t('dictionaryEntry') + ': ' : ''}${src.title} ↗`)))
          : null)
      : null;

    const lessonMatch = currentColl?.lessons.find((l) => l.kind === 'learn' && l.signs.includes(b.key));
    const lessonBtn = lessonMatch && currentColl
      ? h('a', {
        href: `#/lesson/${currentColl.id}/${lessonMatch.id.slice(currentColl.id.length + 1)}`,
        class: 'btn btn-secondary small',
      }, `🧭 ${t('practiceLesson')}`)
      : null;

    const speakChar = (slow = false) => {
      if (slow) setSpeechSpeed(0.7);
      void prepareSection(b.audio)
        .then((sec) => speakLine(sec, b.clip, disp, 'zh'))
        .finally(() => { if (slow) setSpeechSpeed(1); });
    };

    const family = currentColl ? characterFamilyBox(b, currentColl) : null;
    const items = cardItems(b, (st) => stageMeta(b.system, st)?.icon ?? '');

    infoCard.replaceChildren(
      h('div', { class: 'info-char-col' },
        h('div', { class: 'info-char', lang: 'zh' }, disp),
        altScript ? h('span', { class: 'info-alt-script', lang: 'zh' }, altScript) : null),
      h('div', { class: 'info-body' },
        h('div', { class: 'info-head' },
          h('span', { class: 'info-pinyin' }, b.reading),
          h('span', { class: 'info-meaning' }, tx(b.meaning)),
          speakerButton(() => speakChar(false)),
          h('button', {
            type: 'button',
            class: 'btn btn-secondary small',
            'aria-label': t('listenSlow'),
            onclick: () => speakChar(true),
          }, t('listenSlow')),
          originBadge(b.origin?.type)),
        h('div', { class: 'info-actions' }, deckBtn, lessonBtn),
        h('p', { class: 'info-fact' }, tx(b.fact)),
        exampleLine(b),
        breakdown
          ? h('div', { class: 'parts-box' }, h('h3', {}, `🧩 ${t('componentsTitle')}`), breakdown)
          : null),
      ...(family ? [family] : []),
      ...(items.length ? [artifactList(items, b, onModal)] : []),
      ...(transcript ? [transcript] : []),
    );
  }

  let sequence = 0;
  function load(key: string) {
    const request = ++sequence;
    if (key) void prepare(key, request).catch(() => { if (alive && request === sequence) presentation.fail(); });
  }
  async function prepare(key: string, request: number) {
    presentation.loading();
    bundle = null;
    writeTabBtn.disabled = true;
    current = key;
    pickBtns.forEach((b, k) => b.classList.toggle('on', k === key));
    const slash = key.indexOf('/');
    history.replaceState(null, '', `#/theater/${key.slice(0, slash)}/${encodeURIComponent(key.slice(slash + 1))}`);
    player.stop();
    card.show(null, null);
    const found = await findSign(key);
    if (!found) throw new Error(t('studyError'));
    if (!currentColl) setCollection(found.collection);
    const b = await loadSign(found.summary);
    if (!alive || request !== sequence) return;
    writeTabBtn.disabled = false;
    bundle = b;
    seen = {};
    const sys = system(b.system);
    const hasStrokes = Object.keys(b.strokes).length > 0;
    writeTabBtn.hidden = !hasStrokes;
    if (!hasStrokes && viewMode === 'write') setViewMode('evolution');

    renderInfo(b);
    tl = timeline(b.stages, sys, (stId) => inspectStage(stId));
    tlHost.replaceChildren(tl.el);
    renderEvoStrip(b, sys);

    let steps = b.scripts.full;
    if (!narration) steps = withoutNarration(steps);
    viewer.load(steps);

    if (startOverlay.isConnected || viewMode === 'write') presentation.preview(b);
    if (startOverlay.isConnected) return;
    if (viewMode === 'write') {
      mountWritingPad();
      return;
    }
    presentation.begin(b, steps);
    await player.play(steps, signSource(b, sys));
  }

  function select(key: string) {
    startOverlay.remove();
    void load(key);
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === '[') stepNeighbor(-1);
    else if (e.key === ']') stepNeighbor(1);
  };
  window.addEventListener('keydown', onKey);

  const ready = (async () => {
    const rawSlug = param?.includes('/') ? param.slice(param.indexOf('/') + 1) : param;
    const matchedColl = rawSlug ? CATALOG.collections.find((c) => c.id === rawSlug) : undefined;
    if (matchedColl) {
      const coll = await loadCollection(matchedColl.id);
      if (!alive) return '';
      setCollection(coll);
      current = coll.units[0]?.signs[0] ?? '';
      return current;
    }
    if (param && activeCollectionId) {
      const prefColl = await loadCollection(activeCollectionId).catch(() => null);
      const prefSum = prefColl?.signs[param];
      if (prefColl && prefSum) {
        if (!alive) return '';
        setCollection(prefColl);
        current = prefSum.key;
        return current;
      }
    }
    const found = param ? await findSign(param) : null;
    const coll = found?.collection ?? (await loadCollection(activeCollectionId ?? defaultCollectionId()));
    if (!alive) return '';
    setCollection(coll);
    current = found ? found.summary.key : coll.units[0]?.signs[0] ?? '';
    return current;
  })().catch(() => { if (alive) presentation.fail(); return ''; });

  startOverlay.addEventListener('click', () => {
    startOverlay.remove();
    presentation.loading();
    void ready.then((key) => { if (alive && key) select(key); });
  });
  void ready.then((key) => {
    if (!key || !startOverlay.isConnected) return;
    const activated = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? true;
    if (activated) select(key);
    else void load(key);
  });

  return () => {
    alive = false;
    window.removeEventListener('keydown', onKey);
    writePad?.destroy();
    player.stop();
  };
}
