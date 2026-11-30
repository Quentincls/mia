// ── Réglages d'un bloc ───────────────────────────────────────────────
// Une rangée par réglage du catalogue (SPEC §4) : étiquette grise à gauche,
// contrôle maison à droite (ui/controls.js de D). Les réglages `advanced`
// se replient sous « Avancé › » dans la carte ; l'inspecteur les montre tous.
//
// Cas particuliers :
// - `showIf` ({param, in|notIn|eq|ne}) : la rangée n'apparaît que si la
//   condition est vraie (carte et inspecteur, SPEC §12.2) ;
// - `prompt` relié à une entrée texte branchée : le champ cède la place à
//   « Vient de « <bloc> » » grisé, avec le début du texte reçu ; sous la
//   consigne, le mot déclencheur du LoRA choisi s'il manque (« ajouté
//   automatiquement ») ;
// - `frame` : curseur sur la timeline de la vidéo branchée (images
//   numérotées à partir de 0, comme les fichiers), raccourcis première /
//   dernière (-1 = la dernière) ; pendant le glisser, le corps du bloc montre
//   l'image visée dans le puits (onScrub) ;
// - `seed` : champ numérique + dé « au hasard » ;
// - `model` : sélecteur de modèle (modelpicker.js) ; pour un LoRA
//   (« Personnage ou lieu ») la rangée n'existe que si un LoRA compatible
//   avec le modèle du bloc existe (SPEC §12.1). Dans un bloc de génération,
//   le modèle est la **carte de tête** (SPEC §22) : première rangée, jamais
//   sous « Avancé » ;
// - `limit` ("seconds" | "fps" | "resolutions") : le réglage suit le profil du
//   modèle choisi (profiles.js) — curseur borné, choix filtrés, rangée cachée
//   s'il ne reste qu'un choix ; une valeur au-delà est signalée par une note.

import { t, tl } from '../i18n.js';
import { icon } from '../icons.js';
import { el, clamp, measureLater } from '../util.js';
import { on } from '../bus.js';
import { state } from '../state.js';
import { tip } from '../ui/tooltip.js';
import { segmented, dropdown, slider, toggle, textField, numberField } from '../ui/controls.js';
import { modelPicker, isLoraParam, resolveModel, baseKeyOf, loraKeyOf, loraChoices, familyLabel } from './modelpicker.js';
import { boundsFor, limitBounds, usesInput, familyName } from './profiles.js';
import { familyPicker, TASK_CAPS } from './familypicker.js';
import { blockWorkflow, portLabels, tierExclusion } from './ports.js';
import { localModelFor, needsOf, portsOfFamily, chooseWorkflow, tierOf, tierAllows, findModel } from './route.js';
import { wayWord } from './familypicker.js';
import { modeWordKeys } from './waywords.js';
import { localCatalog } from './profiles.js';
import * as runs from './runs.js';
import { strings, baseName } from './media.js';
import { toast } from '../ui/toasts.js';

strings({
  'node.adv': 'Avancé',
  'node.advTitle': 'Avancé',
  'node.from': 'Vient de « {name} »',
  'node.fromRewritten': 'Vient de « {name} », réécrite en anglais',
  'node.fromToRewrite': 'Vient de « {name} », réécrite en anglais au lancement',
  'node.fromEmpty': 'Le texte de « {name} » est vide.',
  'node.seedRandom': 'Au hasard',
  'node.frame.first': 'Première image (0)',
  'node.frame.last': 'Dernière image',
  'node.frame.lastShort': 'Dernière',
  'node.frame.of': '{f} / {n}',
  'node.frame.lastOf': 'Dernière · {f}',
  'node.frame.lastOn': 'Dernière image ({f}) : suit la longueur de la vidéo',
  'node.frame.tip': 'Images numérotées à partir de 0, comme les fichiers exportés',
  'node.frame.noVideo': 'Branche une vidéo',
  'node.frame.unknown': 'Durée inconnue',
  'node.lora.triggerAdded': '« {w} » ajouté automatiquement',
  'node.lora.triggerTip': 'Le mot déclencheur du LoRA « {name} » est ajouté en tête de la consigne au lancement.',
  'node.lora.wrongNow': 'Ce LoRA est fait pour {lora}, pas pour {base} : il sera ignoré.',
  'node.file.pick': 'Choisir…',
  'node.file.clear': 'Retirer',
  'node.file.tip': 'Choisir un fichier (ou le lâcher sur le bloc)',
  'node.file.wrongExt': 'Il faut un fichier {ext}.',
  'node.sound.noAudio': 'La vidéo n’a pas de son : seule la musique sera posée.',
  'node.limit.seconds': '{name} va jusqu’à {n} s : la vidéo fera {n} s.',
  'node.limit.res': '{name} travaille jusqu’à {n}.',
  'node.limit.unused': '« {port} » n’est pas utilisée par {name}.',
  'node.wf.missing': 'Il manque pour « {what} » : {ports}.',
  'node.wf.unused': 'Ignoré pour « {what} » : {ports}.',
  'node.wf.foreign': '{ports} : {family} ne s’en sert pas. {others} oui : change le modèle en tête du bloc.',
  'node.wf.foreignNone': '{ports} : {family} ne s’en sert pas.',
  'node.wf.hint': 'Avec {family}, ce que tu branches décide : {list}. Quand deux façons vont aussi bien, tu choisis ici.',
  'node.wf.nothing': 'rien',
  'node.wf.trial': 'À essayer',
  'node.wf.fresh': 'Nouveau',
  'node.wf.freshWhole': 'Nouveau chez Higgsfield, installé par la veille de Mia : pas encore essayé. Regarde le prix et le résultat.',
  'node.wf.trialWhole': 'Nouveau, pas encore validé au labo : regarde le résultat d’un œil critique.',
  'node.wf.trialPorts': '{ports} : nouveau, pas encore validé au labo. Regarde le résultat d’un œil critique.',
  'node.wf.mode': 'Mode',
  'node.wf.modeHint': 'Ce que fait {family}. « Auto » : Mia choisit d’après ce que tu branches ({list}). Un mode choisi passe devant : le bloc dit ce qui lui manque et ignore ce qui ne lui sert pas.',
  'node.wf.auto': 'Auto',
  'node.wf.autoTip': 'D’après ce qui est branché : {what}',
  'node.wf.autoNow': 'Auto : {what}.',
  'node.wf.modeLacks': '{what} · il manque : {ports}',
  'node.wf.lacksOnly': 'Il manque : {ports}',
  'node.wf.tierIgnored': '« {ports} » n’est pas prise en {tier} (seulement {tiers}) : elle est ignorée.',
  'node.wf.tierSwitch': 'Passer en {tier}',
  'node.wf.switch': 'Passer en « {what} »',
  'node.mode.fit': '« {v} » n’existe pas ici : ramené à {to}.',
  'node.mode.fitNum': '{v} est hors de ce que permet ce mode : ramené à {to}.',
  'node.mode.fromSource': 'Comme la source · {n} s',
  'node.mode.srcShort': 'La vidéo source dure {s} s : {family} en demande au moins {min}.',
  'node.mode.srcLong': 'La vidéo source dure {s} s : {family} en prend au plus {max}.',
  'node.mode.fromSourceTip': 'La vidéo branchée dure {s} s : la durée la suit (entre {min} et {max} s) tant que tu ne la changes pas.',
}, {
  'node.adv': 'Advanced',
  'node.advTitle': 'Advanced',
  'node.from': 'From “{name}”',
  'node.fromRewritten': 'From “{name}”, rewritten in English',
  'node.fromToRewrite': 'From “{name}”, rewritten in English when it runs',
  'node.fromEmpty': 'The text of “{name}” is empty.',
  'node.seedRandom': 'Random',
  'node.frame.first': 'First frame (0)',
  'node.frame.last': 'Last frame',
  'node.frame.lastShort': 'Last',
  'node.frame.of': '{f} / {n}',
  'node.frame.lastOf': 'Last · {f}',
  'node.frame.lastOn': 'Last frame ({f}): follows the video’s length',
  'node.frame.tip': 'Frames are numbered from 0, like exported files',
  'node.frame.noVideo': 'Connect a video',
  'node.frame.unknown': 'Unknown length',
  'node.lora.triggerAdded': '“{w}” added automatically',
  'node.lora.triggerTip': 'The trigger word of the LoRA “{name}” is put at the start of the prompt when it runs.',
  'node.lora.wrongNow': 'This LoRA is made for {lora}, not for {base}: it will be ignored.',
  'node.file.pick': 'Choose…',
  'node.file.clear': 'Remove',
  'node.file.tip': 'Choose a file (or drop it on the block)',
  'node.file.wrongExt': 'A {ext} file is needed.',
  'node.sound.noAudio': 'The video has no sound: only the music will be laid on it.',
  'node.limit.seconds': '{name} goes up to {n} s: the video will last {n} s.',
  'node.limit.res': '{name} works up to {n}.',
  'node.limit.unused': '“{port}” is not used by {name}.',
  'node.wf.missing': 'Missing for “{what}”: {ports}.',
  'node.wf.unused': 'Ignored for “{what}”: {ports}.',
  'node.wf.foreign': '{ports}: {family} does not use it. {others} does: change the model at the top of the block.',
  'node.wf.foreignNone': '{ports}: {family} does not use it.',
  'node.wf.hint': 'With {family}, what you connect decides: {list}. When two ways fit equally well, pick one here.',
  'node.wf.nothing': 'nothing',
  'node.wf.trial': 'To try',
  'node.wf.fresh': 'New',
  'node.wf.freshWhole': 'New at Higgsfield, installed by Mia’s watch: not tried yet. Check the price and the result.',
  'node.wf.trialWhole': 'New, not checked at the lab yet: look at the result with a critical eye.',
  'node.wf.trialPorts': '{ports}: new, not checked at the lab yet. Look at the result with a critical eye.',
  'node.wf.mode': 'Mode',
  'node.wf.modeHint': 'What {family} does. “Auto”: Mia picks from what you connect ({list}). A chosen mode wins: the block says what it lacks and ignores what it does not use.',
  'node.wf.auto': 'Auto',
  'node.wf.autoTip': 'From what is connected: {what}',
  'node.wf.autoNow': 'Auto: {what}.',
  'node.wf.modeLacks': '{what} · missing: {ports}',
  'node.wf.lacksOnly': 'Missing: {ports}',
  'node.wf.tierIgnored': '“{ports}” is not taken in {tier} (only {tiers}): it is ignored.',
  'node.wf.tierSwitch': 'Switch to {tier}',
  'node.wf.switch': 'Switch to “{what}”',
  'node.mode.fit': '“{v}” does not exist here: brought back to {to}.',
  'node.mode.fitNum': '{v} is outside what this mode allows: brought back to {to}.',
  'node.mode.fromSource': 'Like the source · {n} s',
  'node.mode.srcShort': 'The source video lasts {s} s: {family} needs at least {min}.',
  'node.mode.srcLong': 'The source video lasts {s} s: {family} takes at most {max}.',
  'node.mode.fromSourceTip': 'The connected video lasts {s} s: the length follows it (between {min} and {max} s) until you change it.',
});

// Réglages qui ne valent que si la vidéo branchée a du son (bloc Son : garder / remplacer le son
// d'origine, son volume). Une vidéo sans piste son (meta.hasAudio === false) les cache, avec une note.
const NEEDS_SOURCE_AUDIO = { sound: { port: 'video', params: ['mode', 'origVolume'] } };

// « Avancé » ouvert ou fermé, par bloc, le temps de la session.
const advOpen = new Map();

const editor = () => window.__mia?.editor || null;

/** Le réglage est-il écrasé par un fil branché sur son entrée ? */
function portConnected(nodeId, port) {
  if (!port) return false;
  try { return !!editor()?.inputsOf?.(nodeId)?.[port]?.length; } catch { return false; }
}

const stop = (e) => e.stopPropagation();

/** Condition `showIf` d'un réglage, évaluée sur les valeurs du bloc. */
export function showIfOk(cond, node, type) {
  if (!cond || !cond.param) return true;
  const def = (type?.params || []).find((x) => x.id === cond.param);
  const raw = node?.params?.[cond.param];
  const v = raw === undefined ? (def ? def.default : undefined) : raw;
  const val = v === undefined ? null : v;
  if (Array.isArray(cond.notIn) && cond.notIn.includes(val)) return false;
  if (Array.isArray(cond.in) && !cond.in.includes(val)) return false;
  for (const k of ['eq', 'equals', 'is']) if (k in cond && val !== cond[k]) return false;
  for (const k of ['ne', 'not']) if (k in cond && val === cond[k]) return false;
  return true;
}

/**
 * Monte les réglages d'un bloc.
 * opts : { node, type, setParam(key, v), mode:'card'|'inspector', exclude?:[ids],
 *          onScrub?(paramId, frame|null), onChange?(key, v) }
 * Retour : { el, sync(node), refreshInputs(), destroy() }
 */
export function mountParams(host, opts) {
  // bloc Modèle (SPEC §23) : ses réglages changent avec son modèle et ce qui est branché
  if (opts.type?.ports === 'model' && !opts.inner) return mountModelParams(host, opts);
  const { type } = opts;
  let node = opts.node;
  const nodeId = node.id;
  const inspector = opts.mode === 'inspector';
  const exclude = new Set(opts.exclude || []);
  const params = (type.params || []).filter((p) => !exclude.has(p.id));
  // le modèle du bloc (pas le LoRA) ; dans un bloc de génération, il passe en tête (SPEC §22)
  const modelParam = (type.params || []).find((p) => p.kind === 'model' && !isLoraParam(p)) || null;
  const leadParam = type.category === 'generate' && modelParam && !exclude.has(modelParam.id) ? modelParam : null;
  const basic = params.filter((p) => !p.advanced && p !== leadParam);
  const adv = params.filter((p) => p.advanced && p !== leadParam);

  const root = el('div', { class: `np ${inspector ? 'np-insp' : 'np-card'}` });
  host.append(root);
  const ctrls = new Map();     // paramId → { set(v), owns(el), row, refresh?() }
  const rows = new Map();      // paramId → rangée (pour showIf)
  const cleanups = [];
  let advBtn = null;
  let advBox = null;

  const val = (p) => node.params?.[p.id] ?? p.default;
  const commit = (p, v) => {
    opts.setParam(p.id, v);
    opts.onChange?.(p.id, v);
    // une LoRA choisie avec une force conseillée (fiche <nom>.mia.json) : la force la suit ; une LoRA sans conseil
    // rend la force par défaut si celle d'avant venait d'un conseil
    if (loraParam && p === loraParam) {
      const l = findModel(state.inventory, v);
      const sp = (type.params || []).find((x) => x.id === `${loraParam.id}Strength`);
      const cur = sp ? Number(val(sp)) : null;
      const next = l && Number.isFinite(l.strength) ? l.strength
        : sp && prevLora && Number.isFinite(prevLora.strength) && cur === prevLora.strength ? sp.default : null;
      if (sp && next != null && next !== cur) {
        opts.setParam(sp.id, next);
        ctrls.get(sp.id)?.set(next);
      }
      prevLora = l || null;
    }
  };

  // ── LoRA : famille du modèle du bloc ─────────────────────────────────
  const loraParam = (type.params || []).find((p) => p.kind === 'model' && isLoraParam(p));
  /** Clé de famille du modèle réellement utilisé par le bloc (« auto » compris). */
  function baseKey() {
    if (!loraParam) return null;
    // loraFor = id du réglage de modèle à suivre (« model »), ou directement une famille (« wan »)
    const refId = loraParam.loraFor || 'model';
    const ref = (type.params || []).find((x) => x.id === refId && x.kind === 'model' && !isLoraParam(x));
    if (ref) return baseKeyOf(ref.gen ? chosenModel() : resolveModel(ref, node.params?.[ref.id]));
    return refId !== 'model' ? refId : null;
  }
  /** Entrée d'inventaire du LoRA choisi (ou null). */
  let prevLora = null;               // dernière LoRA choisie (sa force conseillée a-t-elle été posée ?)
  function chosenLora() {
    if (!loraParam) return null;
    const v = val(loraParam);
    if (!v || v === 'none' || v === 'auto') return null;
    return findModel(state.inventory, v);   // son id, ou celui d'avant un déménagement du dossier du moteur
  }

  // ── limites du modèle choisi (SPEC §22) ─────────────────────────────
  /** Modèle réellement utilisé par le bloc (Auto compris), ou null. */
  const chosenModel = () => {
    // bloc Modèle : le modèle du PC qui fera ce que demandent les fils (en ligne : aucun, ses réglages le disent)
    if (type._wf) return type._wf.fam.provider === 'local' ? localModelFor(type._wf.fam, type._wf.workflow, state.inventory) : null;
    return modelParam ? resolveModel(modelParam, node.params?.[modelParam.id]) : null;
  };
  /** Le réglage tel que le modèle choisi le permet : curseur borné, choix filtrés. */
  function effective(p) {
    if (!p.limit || !modelParam) return p;
    const m = chosenModel();
    // bloc Modèle sans modèle résolu (pas installé, inventaire pas encore lu) : les limites de sa famille, comme le moteur
    const b = boundsFor(p, m) || (!m && type._wf ? limitBounds(p, type._wf.fam.def.limits) : null);
    if (!b) return p;
    if (b.values) {
      const opts = (p.options || []).filter((o) => b.values.includes(String(o.value)));
      return opts.length ? { ...p, options: opts } : p;
    }
    const min = Math.max(p.min ?? b.min, b.min ?? p.min);
    const max = Math.min(p.max ?? b.max, b.max ?? p.max);
    return max >= min ? { ...p, min, max } : p;
  }
  const sigOf = (e) => JSON.stringify([e.min, e.max, (e.options || []).map((o) => o.value)]);
  const limitSig = new Map();          // paramId → bornes avec lesquelles la rangée a été construite
  /** Valeur montrée par un choix filtré : la plus grande permise sous la valeur gardée, sinon la première. */
  function fitValue(p, v) {
    const opts = p.options || [];
    // réglage en ligne gardé hors du mode : on montre ce qui partira (le plus proche), la note dit pourquoi
    if (p._noteOf && opts.length && v != null && !opts.some((o) => String(o.value) === String(v))) return nearestOption(p, v);
    if (!p.limit || !opts.length || opts.some((o) => String(o.value) === String(v))) return v;
    const n = Number(v);
    const below = opts.filter((o) => Number(o.value) <= n);
    return (below.length ? below[below.length - 1] : opts[0]).value;
  }

  // ── fabriques de rangées ────────────────────────────────────────────
  function label(p) {
    const l = el('span', { class: 'np-label' }, tl(p.label));
    // l'explication d'un réglage se lit au survol de son nom, jamais en phrase permanente dans le bloc (27/11/2026) :
    // ce que change chaque choix (`hint` des choix), puis la phrase du réglage (`say`, `hint`)
    const optHints = (p.options || []).filter((o) => o.hint);
    if (p.hint || p.say || optHints.length) {
      l.classList.add('has-hint');
      tip(l, () => ({ title: tl(p.label),
        body: [...optHints.map((o) => `${tl(o.label)} : ${tl(o.hint)}`), tl(p.say || {}), tl(p.hint || {})].filter(Boolean).join(' ') }));
    }
    return l;
  }

  function rowFor(p0) {
    const p = effective(p0);
    if (p0.limit) limitSig.set(p0.id, sigOf(p));
    let row;
    switch (p.kind) {
      case 'seg': row = segRow(p); break;
      case 'select': row = selectRow(p); break;
      case 'slider': row = sliderRow(p); break;
      case 'toggle': row = toggleRow(p); break;
      case 'prompt': row = promptRow(p); break;
      case 'text': row = textRow(p); break;
      case 'seed': row = seedRow(p); break;
      case 'frame': row = frameRow(p); break;
      case 'model': row = modelRow(p); break;
      case 'file': row = fileRow(p); break;
      case 'workflow': row = workflowRow(p); break;
      case 'number': row = numberRow(p); break;
      default: row = textRow(p);
    }
    rows.set(p.id, row);
    if (p._noteOf) modeNoted.set(p.id, p);
    return row;
  }

  // ── la conséquence d'un réglage, en clair sous sa rangée (catalogue : `say` du réglage, `hint` du choix en cours
  // d'un segmenté) : elle se lit sans survol et suit le choix (« Les volumes » → « Garde les volumes et la caméra… ») ──
  const said = new Map();              // paramId → définition qui porte une phrase
  function applySays() {
    for (const [id, p] of said) {
      const row = rows.get(id);
      if (!row) continue;
      const v = node.params?.[id] ?? p.default;
      const opt = (p.options || []).find((o) => String(o.value) === String(v));
      const text = tl((opt && opt.hint) || p.say || {}) || '';
      let note = row.querySelector(':scope > .np-say');
      if (!note) {
        if (!text) continue;
        note = el('div', { class: 'np-note np-say' });
        row.classList.add('np-wrap');
        row.append(note);
      }
      if (note.hidden === !!text) note.hidden = !text;
      if (text && note.textContent !== text) note.textContent = text;
    }
  }

  // ── réglage en ligne gardé hors de son mode, durée qui suit la source : une note sous la rangée ──
  const modeNoted = new Map();         // paramId → définition qui porte _noteOf
  function applyModeNotes() {
    for (const [id, p] of modeNoted) {
      const row = rows.get(id);
      if (!row) continue;
      const m = p._noteOf(node.params?.[id]);
      let note = row.querySelector(':scope > .np-modenote');
      if (m && !note) {
        note = el('div', { class: 'np-note np-modenote' });
        row.classList.add('np-wrap');
        row.append(note);
        tip(note, () => note.dataset.more || '');
      }
      if (!note) continue;
      note.hidden = !m;
      const key = m ? `${m.info ? 'i' : 'w'}|${m.text}` : '';
      if (m && note.dataset.msg !== key) {
        note.dataset.msg = key;
        note.dataset.more = m.tip || '';
        note.replaceChildren(el('span', { class: 'np-note-ico', html: icon('info', 12) }), el('span', {}, m.text));
      }
    }
  }

  function line(p, control, cls = '') {
    const row = el('div', { class: `np-row ${cls}`, 'data-param': p.id }, label(p), el('div', { class: 'np-ctl' }, control));
    return row;
  }

  // ── rangée trop étroite pour son contrôle : libellé au-dessus, contrôle sur toute la largeur ──
  // La place est lue sur une sonde (largeur de la rangée, hauteur nulle) : passer en pile change la
  // hauteur de la rangée, jamais la taille de la sonde, donc jamais de boucle de ResizeObserver. La
  // décision se prend dans les deux sens (rétrécir puis rélargir rend la disposition normale).
  function probeOf(row) {
    let pr = row.querySelector(':scope > .np-probe');
    if (!pr) { pr = el('i', { class: 'np-probe', 'aria-hidden': 'true' }); row.append(pr); }
    return pr;
  }
  // Classes posées par la mesure elle-même et qui changent les colonnes de la rangée : la colonne de
  // référence se lit sans elles (retirées le temps d'une lecture synchrone, sans peinture entre les deux),
  // sinon la place relue serait celle que la classe a laissée et la rangée ne reviendrait jamais.
  const TRACK_CLASSES = ['np-tgl-wide'];
  /** { inline : colonne du contrôle à côté du libellé, stacked : la rangée entière }, px de mise en page. */
  function roomOf(row) {
    const w = row.clientWidth;
    if (!w) return null;
    const off = TRACK_CLASSES.filter((c) => row.classList.contains(c));
    if (off.length) row.classList.remove(...off);
    const tracks = getComputedStyle(row).gridTemplateColumns.split(' ').map(parseFloat).filter(Number.isFinite);
    if (off.length) row.classList.add(...off);
    return { inline: tracks.length >= 2 ? tracks[tracks.length - 1] : w, stacked: w };
  }
  const setStack = (row, on, cls = 'np-stack') => { if (row.classList.contains(cls) !== !!on) row.classList.toggle(cls, !!on); };
  /** need() → largeur minimale du contrôle (px) ; la rangée s'empile quand la colonne est plus étroite. */
  function stackWhenNarrow(row, need, cls = 'np-stack') {
    // lu puis posé avec les autres rangées (util.measureLater) : pas de mise en page forcée rangée par rangée
    const job = {
      read() { const r = roomOf(row); const n = r && need(); return r && n ? n > r.inline + 0.5 : null; },
      write(on) { if (on != null) setStack(row, on, cls); },
    };
    const ro = new ResizeObserver(() => measureLater(job));
    ro.observe(probeOf(row));
    cleanups.push(() => ro.disconnect());
  }

  // Listes, curseurs, champs, graine, fichier, modèle : en pile quand la colonne du contrôle fait moins de
  // NARROW px (seulement sur une carte rétrécie à la poignée : à leur largeur par défaut, aucun bloc n'y est)
  const NARROW = 160;
  const narrowLine = (p, control, cls) => {
    const row = line(p, control, cls);
    stackWhenNarrow(row, () => NARROW);
    return row;
  };

  function segRow(p) {
    const c = segmented({
      options: (p.options || []).map((o) => ({ value: o.value, label: tl(o.label), tip: o.hint ? tl(o.hint) : undefined })),
      value: fitValue(p, val(p)), size: 'sm', onChange: (v) => commit(p, v),
    });
    ctrls.set(p.id, { set: (v) => c.setValue(fitValue(p, v)), owns: (x) => c.contains(x) });
    const row = line(p, c, 'np-seg');
    // pas la place à côté du libellé : en pile, puis libellés sur deux lignes, puis liste déroulante
    c.adapt({ watch: probeOf(row), room: () => roomOf(row), onLevel: (lvl) => setStack(row, lvl !== 'inline') });
    return row;
  }

  // Anciennes valeurs de format (projets d'avant les ratios « 16:9 »…) : affichées
  // sous leur nom actuel, sans réécrire le projet tant qu'on n'y touche pas.
  const LEGACY = { vertical: '9:16', portrait: '9:16', horizontal: '16:9', landscape: '16:9', wide: '21:9', square: '1:1' };
  function shownValue(p, v) {
    const opts = p.options || [];
    if (opts.some((o) => o.value === v)) return v;
    // une cadence gardée en texte (« 24 ») retrouve son option numérique, et inversement
    const loose = opts.find((o) => String(o.value) === String(v));
    if (loose) return loose.value;
    const alias = LEGACY[v];
    return alias && opts.some((o) => o.value === alias) ? alias : v;
  }

  function selectRow(p) {
    // une valeur gardée que la liste n'offre plus (bloc Modèle : « comme l'image de début » en références) : le défaut
    const shown = (v) => {
      const x = fitValue(p, shownValue(p, v));
      return (p.options || []).some((o) => String(o.value) === String(x)) || p.default === undefined ? x : p.default;
    };
    const c = dropdown({
      // la phrase de chaque choix (les looks de Finition) s'affiche sous son nom dans la liste ;
      // le bouton, étroit, montre la forme courte du catalogue (`short`) quand elle existe
      items: (p.options || []).map((o) => ({ value: o.value, label: tl(o.label), short: o.short ? tl(o.short) : undefined, hint: o.hint ? tl(o.hint) : undefined })),
      renderValue: (it) => it.short || it.label,
      value: shown(val(p)), onChange: (v) => commit(p, v),
    });
    ctrls.set(p.id, { set: (v) => c.setValue(shown(v)), owns: (x) => c.contains(x) });
    return narrowLine(p, c, 'np-select');
  }

  function sliderRow(p) {
    const c = slider({
      min: p.min, max: p.max, step: p.step ?? 1, value: val(p), unit: p.unit || '',
      reset: p.default,                  // double-clic : valeur par défaut
      onChange: (v) => commit(p, v),
    });
    const row = narrowLine(p, c, 'np-slider');
    // la force d'une LoRA : ses conseils (fiche <nom>.mia.json), sous le curseur
    let advice = null;
    if (loraParam && p.id === `${loraParam.id}Strength`) {
      advice = el('div', { class: 'np-note np-lora-advice', hidden: true });
      row.append(advice);
      row.classList.add('np-wrap');          // la note passe sous le curseur, comme les autres
    }
    const showAdvice = () => {
      if (!advice) return;
      const l = chosenLora();
      const text = l && l.advice ? tl(l.advice) : '';
      advice.hidden = !text;
      if (text) advice.replaceChildren(el('span', { class: 'np-note-ico', html: icon('info', 12) }), el('span', {}, text));
    };
    showAdvice();
    prevLora = chosenLora();
    ctrls.set(p.id, { set: (v) => c.setValue(v), owns: (x) => c.contains(x), advice: showAdvice });
    return row;
  }

  function toggleRow(p) {
    const c = toggle({ value: !!val(p), onChange: (v) => commit(p, !!v) });
    ctrls.set(p.id, { set: (v) => c.setValue(!!v), owns: (x) => c.contains(x) });
    const row = line(p, c, 'np-toggle');
    // carte étroite : pas de pile pour un interrupteur de 30 px, mais son libellé prend toute la largeur
    stackWhenNarrow(row, () => NARROW, 'np-tgl-wide');
    return row;
  }

  // ── bloc Modèle : ce qu'il fait avec ce qui est branché (SPEC §23) ──
  // « Animer une image », « Vidéo à partir de références »… ; deux façons qui vont aussi bien (modifier ou
  // prolonger une vidéo) : le choix ; rien de possible : ce qu'il faut brancher ; une entrée qui ne sert pas : dit.
  function workflowRow(p) {
    const wfInfo = type._wf;
    const value = el('span', { class: 'np-wf-name' });
    const trial = el('span', { class: 'mp-badge np-wf-trial', hidden: true }, t('node.wf.trial'));
    const box = el('div', { class: 'np-wf' }, value, trial);
    const note = el('div', { class: 'np-note', hidden: true });
    const row = el('div', { class: 'np-row np-wfrow np-wrap', 'data-param': p.id }, label(p), el('div', { class: 'np-ctl' }, box), note);
    const labels = wfInfo ? portLabels(wfInfo.fam) : {};
    const words = (ports) => ports.map((id) => tl(labels[id] || (type.inputs || []).find((i) => i.id === id)?.label || { fr: id })).join(', ');
    function paint() {
      if (!wfInfo) { value.textContent = '—'; return; }
      const { workflow, ties, missing, unused, blocked, trialPorts = [], connected = [] } = wfInfo;
      // une façon de faire qui n'exige rien (« … depuis un texte ») mais se sert de ce qui est branché le dit :
      // « Image depuis un texte + Images de référence » (SOUL, 25/10), pas seulement « depuis un texte »
      const extra = !blocked && !(workflow.required || []).length && !(workflow.oneOf || []).length
        ? connected.filter((id) => (workflow.ports || {})[id] && !(unused || []).includes(id)) : [];
      value.textContent = extra.length ? `${tl(workflow.label || {})} + ${words(extra)}` : tl(workflow.label || {});
      trial.hidden = !(workflow.trial || workflow.fresh || trialPorts.length) || !!blocked;
      trial.textContent = workflow.fresh ? t('node.wf.fresh') : t('node.wf.trial');
      row.classList.toggle('blocked', !!blocked);
      box.querySelector('.seg')?.remove();
      box.querySelector('.dd')?.remove();
      // modèle en ligne à plusieurs modes (30/10) : le mode se voit et se choisit toujours ; « Auto » = d'après les fils.
      // Un mode impossible avec les fils actuels reste cliquable, estompé : choisi, il montre ce qui lui manque.
      const modes = wfInfo.fam.provider !== 'local' ? (wfInfo.fam.def.workflows || []) : [];
      if (modes.length > 1) {
        const lacks = (w) => {
          const r = chooseWorkflow(wfInfo.fam, connected, w.id);
          return r && r.blocked ? r.missing : [];
        };
        const autoLabel = tl(wfInfo.auto?.label || workflow.label || {});
        const cur = wfInfo.forced ? workflow.id : '';
        // deux modes qui auraient le même mot court (« Auto · Texte · Texte ») prennent leur libellé entier
        const wordOk = modeWordKeys(modes);
        const opts = [{ value: '', label: t('node.wf.auto'), tip: t('node.wf.autoTip', { what: autoLabel }), dim: false },
          ...modes.map((w, i) => {
            const miss = lacks(w);
            const full = tl(w.label || {});
            return { value: w.id, label: wordOk[i] ? wayWord(w) : full, full, dim: miss.length > 0, miss,
              tip: miss.length ? t('node.wf.modeLacks', { what: full, ports: words(miss) }) : full };
          })];
        let c;
        if (modes.length <= 4) {
          c = segmented({ options: opts.map(({ value, label: l, tip: tp }) => ({ value, label: l, tip: tp })), value: cur, size: 'sm', onChange: (v) => commit(p, v) });
          c.querySelectorAll('.seg-opt').forEach((b, i) => b.classList.toggle('dim', !!opts[i]?.dim));
          box.append(c);
          c.adapt({ watch: probeOf(row), room: () => roomOf(row), onLevel: (lvl) => setStack(row, lvl !== 'inline') });
        } else {
          c = dropdown({
            // l'aide d'un mode impossible dit seulement ce qui manque (le libellé est juste au-dessus), estompé
            items: opts.map((o) => ({ value: o.value, label: o.full || o.label, dim: o.dim,
              hint: o.dim ? t('node.wf.lacksOnly', { ports: words(o.miss) }) : undefined })),
            value: cur, onChange: (v) => commit(p, v),
          });
          box.append(c);
          setStack(row, false);
        }
        value.hidden = true;
      } else if (ties && ties.length > 1) {
        const c = segmented({
          options: ties.map((w) => ({ value: w.id, label: tl(w.label || {}) })),
          value: workflow.id, size: 'sm', onChange: (v) => commit(p, v),
        });
        value.hidden = true;
        box.append(c);
        // comme tout choix segmenté : trop large pour sa place, il passe sous le libellé, puis sur deux lignes
        c.adapt({ watch: probeOf(row), room: () => roomOf(row), onLevel: (lvl) => setStack(row, lvl !== 'inline') });
      } else { value.hidden = false; setStack(row, false); }
      const msgs = [];
      if (blocked && missing.length) msgs.push(t('node.wf.missing', { ports: words(missing), what: tl(workflow.label || {}) }));
      // ignoré : soit la famille sait s'en servir autrement (façon de faire), soit elle ne le prend pas du tout (modèle)
      const famPorts = portsOfFamily(wfInfo.fam);
      const mine = (unused || []).filter((id) => famPorts[id]);
      const foreign = (unused || []).filter((id) => !famPorts[id]);
      if (mine.length) msgs.push(t('node.wf.unused', { ports: words(mine), what: tl(workflow.label || {}) }));
      // branchée, dans le mode, mais pas prise au palier choisi (Kling 3.0 Turbo : pas d'image de fin) : le dire, avec
      // le palier qui la prend en un clic
      let tierTo = null;
      if (wfInfo.fam.provider !== 'local') {
        const off = connected.filter((id) => !(unused || []).includes(id) && tierExclusion(node, workflow, id));
        const x = off.length ? tierExclusion(node, workflow, off[0]) : null;
        if (x) {
          msgs.push(t('node.wf.tierIgnored', { ports: words(off), tier: x.tierName, tiers: x.tiers.join(', ') }));
          tierTo = { value: x.first, name: x.tiers[0] };
        }
      }
      // en ligne : une entrée ignorée propose le mode qui s'en sert (« Passer en Animer une image »)
      let switchTo = null;
      if (modes.length > 1 && mine.length) {
        const takers = modes.filter((w) => w !== workflow && (w.ports || {})[mine[0]]);
        switchTo = takers.find((w) => !chooseWorkflow(wfInfo.fam, connected, w.id)?.blocked) || takers[0] || null;
      }
      // en ligne, auto : ce que Mia a retenu d'après les fils
      if (modes.length > 1 && !wfInfo.forced && !blocked) msgs.unshift(t('node.wf.autoNow', { what: value.textContent }));
      if (foreign.length) {
        const fams = Object.values(localCatalog().families || {}).filter((f) => Array.isArray(f.workflows) && f.workflows.length
          && f.name !== wfInfo.fam.def.name && foreign.some((id) => portsOfFamily({ def: f })[id]));
        msgs.push(t(fams.length ? 'node.wf.foreign' : 'node.wf.foreignNone',
          { ports: words(foreign), family: wfInfo.fam.def.name, others: fams.map((f) => f.name).join(', ') }));
      }
      // rien de branché : ce que fait le modèle, et quoi brancher pour le reste
      // (au survol de « Ce que fait le bloc », plus en paragraphe : les boutons « Partir de » disent déjà quoi brancher)
      box.dataset.tip = !connected.length && wfInfo.fam.def.emptyHint ? tl(wfInfo.fam.def.emptyHint) : '';
      if (!blocked && workflow.fresh) msgs.push(t('node.wf.freshWhole'));
      else if (!blocked && workflow.trial) msgs.push(t('node.wf.trialWhole'));
      else if (!blocked && trialPorts.length) msgs.push(t('node.wf.trialPorts', { ports: words(trialPorts) }));
      note.hidden = !msgs.length;
      if (msgs.length) {
        note.className = `np-note${blocked ? ' np-warn' : ''}`;
        const txt = el('span', {}, msgs.join(' '));
        if (tierTo) {
          const act = el('button', { class: 'np-note-act', type: 'button' }, t('node.wf.tierSwitch', { tier: tierTo.name }));
          act.addEventListener('pointerdown', stop);
          act.addEventListener('click', (e) => {
            e.stopPropagation();
            opts.setParam('hf.tier', tierTo.value);
            opts.onChange?.('hf.tier', tierTo.value);
            ctrls.get('hf.tier')?.set(tierTo.value);
          });
          txt.append(' ', act);
        }
        if (switchTo) {
          const act = el('button', { class: 'np-note-act', type: 'button' }, t('node.wf.switch', { what: tl(switchTo.label || {}) }));
          act.addEventListener('pointerdown', stop);
          act.addEventListener('click', (e) => { e.stopPropagation(); commit(p, switchTo.id); });
          txt.append(' ', act);
        }
        note.replaceChildren(el('span', { class: 'np-note-ico', html: icon(blocked ? 'warn' : 'info', 12) }), txt);
      }
    }
    paint();
    ctrls.set(p.id, { set: () => paint(), owns: () => false, refresh: paint });
    return row;
  }

  function numberRow(p) {
    const c = numberField({ value: Number(val(p)) || 0, min: p.min, max: p.max, step: p.step || 1, onChange: (v) => commit(p, Number(v)) });
    ctrls.set(p.id, { set: (v) => c.setValue(Number(v) || 0), owns: (x) => c.contains(x) });
    return narrowLine(p, c, 'np-numrow');
  }

  function textRow(p) {
    const c = textField({
      value: val(p) ?? '', placeholder: p.placeholder ? tl(p.placeholder) : '',
      onChange: (v) => commit(p, v),
    });
    ctrls.set(p.id, { set: (v) => c.setValue(v ?? ''), owns: (x) => c.contains(x) });
    return narrowLine(p, c, 'np-text');
  }

  function promptRow(p) {
    const wrap = el('div', { class: 'np-prompt' });
    const note = el('div', { class: 'np-note', hidden: true });
    const row = el('div', { class: 'np-row np-block', 'data-param': p.id }, label(p), wrap, note);
    let field = null;
    let fromEl = null;
    let noteSig = null;

    function render() {
      const linked = portConnected(nodeId, p.port);
      if (linked) {
        const src = runs.source(nodeId, p.port);
        const name = src ? runs.nodeLabel(src.node.id) : '';
        const text = (src?.text || '').trim();
        const body = el('div', { class: `np-from-text${text ? '' : ' empty'}` }, text || t('node.fromEmpty', { name }));
        // trois lignes au plus dans la carte : le texte entier au survol quand il est plus long
        tip(body, () => (text && body.scrollHeight > body.clientHeight + 1 ? text : ''));
        // « Réécrire en anglais » : le texte montré est celui que le modèle recevra
        const from = src?.rewrite ? (src.rewritten ? 'node.fromRewritten' : 'node.fromToRewrite') : 'node.from';
        fromEl = el('div', { class: `np-from${text ? '' : ' empty'}` },
          el('div', { class: 'np-from-head' }, t(from, { name })),
          body);
        wrap.replaceChildren(fromEl);
        field = null;
        row.classList.add('linked');
      } else {
        if (!field) {
          field = textField({
            value: val(p) ?? '', multiline: true, rows: inspector ? 4 : 2,
            placeholder: p.placeholder ? tl(p.placeholder) : '', maxRows: inspector ? 16 : 10,
            onChange: (v) => { commit(p, v); trigger(); },
          });
          field.addEventListener('input', () => trigger(field.querySelector('textarea, input')?.value));
        }
        if (wrap.firstChild !== field) wrap.replaceChildren(field);
        row.classList.remove('linked');
      }
      trigger();
    }

    /** Mot déclencheur du LoRA choisi, absent de la consigne → ajouté au lancement. */
    function trigger(typed) {
      let l = loraParam && p.id === 'prompt' ? chosenLora() : null;
      const key = l ? baseKey() : null;
      if (l && key && loraKeyOf(l) !== key) l = null;      // LoRA ignoré : pas de mot ajouté
      const w = (l?.trigger || '').trim();
      let text = typed;
      if (text == null) text = portConnected(nodeId, p.port) ? (runs.source(nodeId, p.port)?.text || '') : (val(p) || '');
      const show = !!w && !String(text).toLowerCase().includes(w.toLowerCase());
      const sig = show ? `${w}|${l.id}` : '';
      if (sig === noteSig) return;
      noteSig = sig;
      note.hidden = !show;
      if (show) {
        note.replaceChildren(el('span', { class: 'np-note-ico', html: icon('info', 12) }), el('span', {}, t('node.lora.triggerAdded', { w })));
        note.dataset.tip = t('node.lora.triggerTip', { name: tl(l.label || { fr: l.file || '' }) });
      }
    }

    render();
    ctrls.set(p.id, {
      set: (v) => { field?.setValue(v ?? ''); trigger(); },
      owns: (x) => wrap.contains(x),
      refresh: render,
      trigger: () => trigger(),
    });
    return row;
  }

  function seedRow(p) {
    // bornes du modèle (en ligne : SOUL 1 à 1 000 000, HappyHorse dès 1…) ; sinon celles d'un entier 32 bits
    const lo = Number.isFinite(Number(p.min)) ? Number(p.min) : 0;
    const hi = Number.isFinite(Number(p.max)) ? Number(p.max) : 2147483647;
    const n = numberField({ value: Number(val(p)) || 0, min: lo, max: hi, step: 1, onChange: (v) => commit(p, Math.round(Number(v) || 0)) });
    const dice = el('button', { class: 'np-icon-btn', html: icon('dice', 15), 'data-tip': t('node.seedRandom') });
    dice.addEventListener('pointerdown', stop);
    dice.addEventListener('click', (e) => {
      e.stopPropagation();
      const v = Math.max(lo, 0) + Math.floor(Math.random() * Math.min(1e9, hi - Math.max(lo, 0) + 1));
      n.setValue(v);
      commit(p, v);
    });
    ctrls.set(p.id, { set: (v) => n.setValue(Number(v) || 0), owns: (x) => n.contains(x) });
    return narrowLine(p, el('div', { class: 'np-seed' }, n, dice), 'np-seedrow');
  }

  // Un fichier du PC (la LUT .cube de la Finition) : son nom dans un bouton maison, le chemin complet en
  // info-bulle ; le sélecteur de Windows n'est qu'un secours (on peut lâcher le fichier sur le bloc, drop.js).
  function fileRow(p) {
    const accept = (p.accept || []).map((e) => String(e).toLowerCase());
    let cur = val(p) || '';
    const name = el('span', { class: 'np-file-name' });
    const btn = el('button', { class: 'np-file' }, el('span', { class: 'np-file-ico', html: icon('folder', 13) }), name);
    const clear = el('button', { class: 'np-icon-btn np-file-clear', html: icon('close', 12), 'data-tip': t('node.file.clear') });
    const paint = () => {
      name.textContent = cur ? baseName(cur) : (p.placeholder ? tl(p.placeholder) : t('node.file.pick'));
      btn.classList.toggle('empty', !cur);
      btn.dataset.tip = cur || t('node.file.tip');
      clear.hidden = !cur;
    };
    for (const b of [btn, clear]) b.addEventListener('pointerdown', stop);
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      let paths = [];
      try { paths = (await window.mia?.media?.pick?.({ kind: accept.includes('cube') ? 'lut' : 'media', multiple: false })) || []; } catch { paths = []; }
      const f = paths[0];
      if (!f) return;
      if (accept.length && !accept.some((x) => f.toLowerCase().endsWith(`.${x}`))) {
        toast(t('node.file.wrongExt', { ext: accept.map((x) => `.${x}`).join(', ') }), { kind: 'error' });
        return;
      }
      cur = f;
      paint();
      commit(p, f);
    });
    clear.addEventListener('click', (e) => {
      e.stopPropagation();
      cur = '';
      paint();
      commit(p, '');
    });
    paint();
    ctrls.set(p.id, { set: (v) => { cur = v || ''; paint(); }, owns: () => false });
    return narrowLine(p, el('div', { class: 'np-file-wrap' }, btn, clear), 'np-filerow');
  }

  function modelRow(p) {
    const lora = isLoraParam(p);
    const lead = p.id === leadParam?.id;
    // un seul menu de modèle partout (27/11/2026) : la carte de tête d'un bloc de tâche ouvre le même grand menu que le
    // bloc Modèle, filtré sur ce que le bloc fait ; les autres blocs (Profondeur, Agrandir, LoRA) gardent la liste simple
    const famTask = !p.gen && lead && !lora && (p.caps || []).some((k) => TASK_CAPS.includes(k));
    const c = p.gen
      ? familyPicker({ param: p, value: val(p), onChange: (v) => commit(p, v), model: chosenModel })
      : famTask ? familyPicker({ param: p, value: val(p), onChange: (v) => commit(p, v), model: chosenModel, task: true })
      : modelPicker({ param: p, value: val(p), onChange: (v) => commit(p, v), base: lora ? baseKey : undefined, lead });
    ctrls.set(p.id, { set: (v) => c.setValue(v), owns: (x) => c.contains(x), refresh: () => c.refresh?.() });
    cleanups.push(() => c.destroy?.());
    if (lead) {
      // carte de tête : pleine largeur, sans libellé (le nom du modèle se suffit) ; dessous, ce que le
      // modèle n'utilise pas parmi ce qui est branché (« Fiche de référence » avec MiniMax)
      const unused = el('div', { class: 'np-note', hidden: true });
      const row = el('div', { class: 'np-row np-lead np-wrap', 'data-param': p.id }, c, unused);
      ctrls.get(p.id).unused = unused;
      return row;
    }
    const row = narrowLine(p, c, `np-model${lora ? ' np-lora' : ''}`);
    if (lora) {
      // un LoRA choisi puis rendu inutilisable par un changement de modèle : on le dit
      const warn = el('div', { class: 'np-note np-warn', hidden: true });
      row.classList.add('np-wrap');
      row.append(warn);
      ctrls.get(p.id).warn = warn;
    }
    return row;
  }

  // Curseur d'image sur la vidéo branchée : exact à l'image, -1 = dernière.
  // Le compteur a une largeur réservée (selon le nombre d'images de la vidéo), la même pour toutes les
  // rangées d'un bloc : les rails de « Début » et « Fin » ont la même longueur. « Dernière » (-1, qui suit
  // la vidéo) se lit sur le bouton ⇥ allumé. Sans vidéo, le message passe dans une note sous le rail
  // (une seule fois par entrée), jamais dans la case du compteur.
  const frameNoteOwner = new Map();      // entrée → id du premier réglage frame qui la suit
  function frameRow(p) {
    const fill = el('div', { class: 'np-fr-fill' });
    const knob = el('div', { class: 'np-fr-knob' });
    const rail = el('div', { class: 'np-fr-rail' }, fill, knob);
    const track = el('div', { class: 'np-fr-track' }, rail);
    const num = el('span', { class: 'np-fr-num', 'data-tip': t('node.frame.tip') });
    const bFirst = el('button', { class: 'np-icon-btn', html: icon('to-start', 14), 'data-tip': t('node.frame.first') });
    const bLast = el('button', { class: 'np-icon-btn', html: icon('to-end', 14) });
    const box = el('div', { class: 'np-frame' }, bFirst, track, bLast, num);
    if (!frameNoteOwner.has(p.of)) frameNoteOwner.set(p.of, p.id);
    const why = frameNoteOwner.get(p.of) === p.id ? el('div', { class: 'np-note np-fr-why', hidden: true }) : null;
    let value = val(p);
    let total = 0;
    let dragging = false;
    let endTimer = 0;

    function info() {
      const src = runs.source(nodeId, p.of);
      const meta = src?.meta || null;
      if (!src) return { ok: false, why: t('node.frame.noVideo') };
      if (src.kind !== 'video') return { ok: false, why: '' };        // une image : la rangée est cachée (shown)
      const fps = meta?.fps || 24;
      const n = meta?.frames || (meta?.duration ? Math.round(meta.duration * fps) : 0);
      return n ? { ok: true, n } : { ok: false, why: t('node.frame.unknown') };
    }

    function paint() {
      const i = info();
      total = i.ok ? i.n : 0;
      box.classList.toggle('disabled', !i.ok);
      // « 1199 / 1200 » : 2 × chiffres + « / » ; 3 chiffres au moins, pour que rien ne bouge
      const digits = Math.max(3, String(Math.max(1, total)).length);
      num.style.width = `calc(${digits * 2 + 3}ch + 4px)`;
      if (why) {
        why.hidden = i.ok || !i.why;
        if (!why.hidden && why.dataset.why !== i.why) {
          why.dataset.why = i.why;
          why.replaceChildren(el('span', { class: 'np-note-ico', html: icon('info', 12) }), el('span', {}, i.why));
        }
      }
      const last = value === -1 || (value == null && p.default === -1);
      bLast.classList.toggle('on', i.ok && last);
      bLast.dataset.tip = i.ok && last ? t('node.frame.lastOn', { f: total - 1 }) : t('node.frame.last');
      if (!i.ok) {
        num.textContent = '';
        fill.style.transform = 'scaleX(0)';
        knob.style.left = '0%';
        return;
      }
      const f = last ? total - 1 : clamp(Number(value) || 0, 0, total - 1);
      const frac = total > 1 ? f / (total - 1) : 0;
      fill.style.transform = `scaleX(${frac})`;
      knob.style.left = `${frac * 100}%`;
      // numéros à partir de 0 (comme f0048.png) ; « / n » = nombre d'images
      num.textContent = t('node.frame.of', { f, n: total });
    }

    function frameAt(e) {
      const r = rail.getBoundingClientRect();
      const frac = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
      return Math.round(frac * (total - 1));
    }
    function preview(f) {
      clearTimeout(endTimer);
      opts.onScrub?.(p.id, f);
    }
    function endPreview() {
      clearTimeout(endTimer);
      endTimer = setTimeout(() => opts.onScrub?.(p.id, null), 1400);
    }

    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !total) return;
      e.stopPropagation();
      e.preventDefault();
      dragging = true;
      try { track.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
      box.classList.add('active');
      value = frameAt(e);
      paint();
      preview(value);
    });
    track.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const f = frameAt(e);
      if (f === value) return;
      value = f;
      paint();
      preview(value);
    });
    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      box.classList.remove('active');
      try { track.releasePointerCapture(e.pointerId); } catch { /* rien */ }
      // la dernière image glissée devient « -1 » : elle suit si la vidéo change
      const v = value >= total - 1 && total > 1 ? -1 : value;
      value = v;
      commit(p, v);
      endPreview();
      paint();
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    // survol = aperçu de l'image visée, sans rien changer
    track.addEventListener('pointerenter', () => { if (total) preview(value === -1 ? total - 1 : value); });
    track.addEventListener('pointerleave', () => { if (!dragging) endPreview(); });

    for (const [b, v] of [[bFirst, 0], [bLast, -1]]) {
      b.addEventListener('pointerdown', stop);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!total) return;
        value = v;
        paint();
        commit(p, v);
        preview(v === -1 ? total - 1 : 0);
        endPreview();
      });
    }

    paint();
    ctrls.set(p.id, {
      set: (v) => { if (!dragging) { value = v; paint(); } },
      owns: () => dragging,
      refresh: paint,
    });
    const row = line(p, box, 'np-framerow');
    if (why) { row.classList.add('np-wrap'); row.append(why); }
    // ⇤ rail ⇥ compteur : moins de place que ça à côté du libellé, la rangée passe en pile
    stackWhenNarrow(row, () => (num.offsetWidth ? bFirst.offsetWidth + bLast.offsetWidth + num.offsetWidth + 64 + 6 : 0));
    return row;
  }

  // ── visibilité (showIf, LoRA, son d'origine) ────────────────────────
  const audioRule = NEEDS_SOURCE_AUDIO[type.id] || null;
  /** La vidéo branchée est-elle muette ? (inconnu = non : on montre tout) */
  function sourceSilent() {
    if (!audioRule) return false;
    let src = null;
    try { src = runs.source(nodeId, audioRule.port); } catch { src = null; }
    return !!src && src.kind === 'video' && src.meta?.hasAudio === false;
  }
  let noAudioNote = null;
  function shown(p) {
    // `hidden` (catalogue) : un réglage gardé pour les planches et les assistants, mais pas montré (« Enrichir la
    // consigne » de LTX tant qu'aucun essai ne montre qu'il aide)
    if (p.hidden) return false;
    if (p.showIf && !showIfOk(p.showIf, node, type)) return false;
    // un réglage qui ne sert qu'avec certains modèles (catalogue : `families` / `notFamilies`, clés de famille « ltx »,
    // « minimax »…) ne s'affiche pas avec les autres : « Rendu » hors MiniMax, « Affinage » hors LTX, « À éviter » avec LTX
    if (p.families || p.notFamilies) {
      const k = baseKeyOf(chosenModel());
      if (k && p.families && !p.families.includes(k)) return false;
      if (k && p.notFamilies && p.notFamilies.includes(k)) return false;
    }
    // un choix que le modèle réduit à une seule valeur (MiniMax : 24 i/s) n'est plus un choix
    if (p.limit && (p.kind === 'select' || p.kind === 'seg')) {
      const e = effective(p);
      if (e !== p && (e.options || []).length <= 1) return false;
    }
    if (audioRule && audioRule.params.includes(p.id) && sourceSilent()) return false;
    // curseur d'image branché sur une IMAGE : il n'y a rien à choisir (« Branche une vidéo » serait faux)
    if (p.kind === 'frame' && p.of) {
      let src = null;
      try { src = runs.source(nodeId, p.of); } catch { src = null; }
      if (src && src.kind !== 'video') return false;
    }
    if (p.kind === 'model' && isLoraParam(p)) {
      const v = val(p);
      if (v && v !== 'none' && v !== 'auto') return true;      // choisi : on le montre toujours
      if (!state.inventory) return false;
      return loraChoices(baseKey()).compatible.length > 0;
    }
    return true;
  }

  /** Le modèle a changé (ou ses profils sont arrivés) : rangées bornées reconstruites, notes à jour. */
  function applyLimits() {
    if (!modelParam) return;
    const m = chosenModel();
    const name = m ? (familyName(m) || tl(m.label || {})) : '';
    for (const p of params) {
      if (!p.limit) continue;
      let row = rows.get(p.id);
      if (!row) continue;
      const e = effective(p);
      if (sigOf(e) !== limitSig.get(p.id)) {
        const fresh = rowFor(p);
        row.replaceWith(fresh);
        row = fresh;
      }
      // valeur gardée au-delà de ce que fait le modèle : on le dit (le moteur la ramène aussi)
      let msg = '';
      const v = val(p);
      if (p.kind === 'slider' && e !== p && Number(v) > e.max) msg = t('node.limit.seconds', { name, n: e.max });
      else if ((p.kind === 'seg' || p.kind === 'select') && e !== p && p.limit === 'resolutions'
        && !(e.options || []).some((o) => String(o.value) === String(v))
        // seulement au-delà de ce que fait le modèle (un 720p de vidéo sur un modèle d'image passe en 1K sans rien dire)
        && Number(v) > Math.max(...(e.options || []).map((o) => Number(o.value)))) {
        const fv = fitValue(e, v);
        const opt = (e.options || []).find((o) => String(o.value) === String(fv));
        msg = t('node.limit.res', { name, n: opt ? tl(opt.label || {}) || fv : fv });
      }
      let note = row.querySelector(':scope > .np-limit');
      if (msg && !note) {
        note = el('div', { class: 'np-note np-limit' });
        row.classList.add('np-wrap');
        row.append(note);
      }
      if (note) {
        note.hidden = !msg;
        if (msg && note.dataset.msg !== msg) {
          note.dataset.msg = msg;
          note.replaceChildren(el('span', { class: 'np-note-ico', html: icon('info', 12) }), el('span', {}, msg));
        }
      }
    }
    // entrées branchées que le modèle n'utilise pas
    const c = leadParam && !type._wf ? ctrls.get(leadParam.id) : null;   // bloc Modèle : sa ligne « Ce que fait le bloc » le dit
    if (c?.unused) {
      const unused = m ? (type.inputs || []).filter((i) => !usesInput(m, i.id) && portConnected(nodeId, i.id)) : [];
      const msg = unused.map((i) => t('node.limit.unused', { port: tl(i.label || { fr: i.id }), name })).join(' ');
      c.unused.hidden = !msg;
      if (msg && c.unused.dataset.msg !== msg) {
        c.unused.dataset.msg = msg;
        c.unused.replaceChildren(el('span', { class: 'np-note-ico', html: icon('info', 12) }), el('span', {}, msg));
      }
    }
  }

  function applyVisibility() {
    applyLimits();
    applyModeNotes();
    applySays();
    if (noAudioNote) {
      const silent = sourceSilent();
      if (noAudioNote.hidden === silent) noAudioNote.hidden = !silent;
    }
    for (const p of params) {
      const row = rows.get(p.id);
      if (!row) continue;
      const vis = shown(p);
      if (row.hidden === vis) row.hidden = !vis;
    }
    if (advBtn) {
      const any = adv.some((p) => !rows.get(p.id)?.hidden);
      advBtn.hidden = !any;
      if (!any && advBox) advBox.hidden = true;
      else if (advBox) advBox.hidden = !advBtn.classList.contains('open');
    }
    // LoRA devenu incompatible avec le modèle choisi
    if (loraParam) {
      const c = ctrls.get(loraParam.id);
      const l = chosenLora();
      const key = baseKey();
      const wrong = l && key && loraKeyOf(l) !== key;
      if (c?.warn) {
        c.warn.hidden = !wrong;
        // même gabarit que la note du mot déclencheur (icône + texte) ; seule la couleur l'en distingue
        if (wrong) {
          c.warn.replaceChildren(el('span', { class: 'np-note-ico', html: icon('warn', 12) }),
            el('span', {}, t('node.lora.wrongNow', { lora: familyLabel(loraKeyOf(l)), base: familyLabel(key) })));
        }
      }
      for (const x of ctrls.values()) { x.trigger?.(); x.advice?.(); }
    }
  }

  // ── assemblage ──────────────────────────────────────────────────────
  if (audioRule) {
    noAudioNote = el('div', { class: 'np-note np-noaudio', hidden: true },
      el('span', { class: 'np-note-ico', html: icon('info', 12) }), el('span', {}, t('node.sound.noAudio')));
    root.append(noAudioNote);
  }
  if (leadParam) root.append(rowFor(leadParam));
  for (const p of basic) root.append(rowFor(p));

  if (adv.length) {
    if (inspector) {
      advBtn = el('div', { class: 'np-section' }, t('node.advTitle'));
      advBtn.classList.add('open');
      root.append(advBtn);
      for (const p of adv) root.append(rowFor(p));
    } else {
      const open = advOpen.get(nodeId) === true;
      const chev = el('span', { class: 'np-adv-chev', html: icon('chevron-right', 12) });
      advBtn = el('button', { class: 'np-adv' }, el('span', {}, t('node.adv')), chev);
      advBox = el('div', { class: 'np-adv-box', hidden: !open });
      for (const p of adv) advBox.append(rowFor(p));
      advBtn.classList.toggle('open', open);
      advBtn.addEventListener('pointerdown', stop);
      advBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const now = advBox.hidden;
        advBox.hidden = !now;
        advBtn.classList.toggle('open', now);
        advOpen.set(nodeId, now);
      });
      root.append(advBtn, advBox);
    }
  }
  applyVisibility();

  // Un LoRA ajouté ou retiré (glisser un fichier, bibliothèque) fait apparaître la rangée.
  cleanups.push(on('models:updated', () => {
    for (const x of ctrls.values()) x.refresh?.();
    applyVisibility();
  }));
  // Les profils des modèles (limites) arrivent un peu après le premier dessin.
  cleanups.push(on('profiles:ready', () => applyVisibility()));

  // Les champs gardent le clavier : pas de raccourci de planche pendant la saisie.
  root.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, [contenteditable="true"]')) e.stopPropagation();
  });
  // Cliquer dans un champ ne doit pas déplacer le bloc.
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input, textarea, button, [role="slider"], .np-ctl, .np-prompt')) e.stopPropagation();
  });

  return {
    el: root,
    /** Reporte les valeurs du nœud (annuler, inspecteur) sans toucher au champ en cours d'édition. */
    sync(next) {
      if (next) node = next;
      const active = document.activeElement;
      for (const p of params) {
        const c = ctrls.get(p.id);
        if (!c) continue;
        if (active && c.owns(active)) continue;
        c.set(val(p));
      }
      applyVisibility();
    },
    /** Fils branchés ou débranchés : « Vient de … », curseurs d'image. */
    refreshInputs() {
      for (const c of ctrls.values()) c.refresh?.();
      applyVisibility();
    },
    destroy() {
      for (const fn of cleanups) { try { fn(); } catch { /* rien */ } }
      root.remove();
    },
  };
}

// rangs des définitions (une résolution hors mode est ramenée à la plus proche par rang, comme le moteur)
const RES_RANK = ['480p', '540p', '720p', '768p', '1k', '1080p', '2k', '1440p', '4k'];
/** L'option la plus proche d'une valeur gardée hors du mode : par rang pour une définition, par écart pour un nombre. */
function nearestOption(p, v) {
  const opts = p.options || [];
  if (!opts.length) return p.default;
  const rank = (x) => RES_RANK.indexOf(String(x).toLowerCase());
  if (rank(v) >= 0 && opts.some((o) => rank(o.value) >= 0)) {
    return opts.reduce((a, o) => (Math.abs(rank(o.value) - rank(v)) < Math.abs(rank(a.value) - rank(v)) ? o : a)).value;
  }
  const n = Number(v);
  if (Number.isFinite(n) && opts.every((o) => Number.isFinite(Number(o.value)))) {
    return opts.reduce((a, o) => (Math.abs(Number(o.value) - n) < Math.abs(Number(a.value) - n) ? o : a)).value;
  }
  return opts.some((o) => String(o.value) === String(p.default)) ? p.default : opts[0].value;
}

/**
 * Réglages d'un bloc Modèle (SPEC §23) : le modèle (carte de famille), « Ce que fait le bloc », puis seulement
 * les réglages de ce que fait le bloc — ceux du catalogue pour un modèle du PC (la liste de son workflow dans
 * model-families.json), ceux du schéma Higgsfield pour un modèle en ligne (cloud-higgsfield.json : genre,
 * qualité, son…, nommés en français). Changer de modèle ou brancher autre chose refait les rangées.
 */
function mountModelParams(host, opts) {
  const wrap = el('div', { class: 'np-gen' });
  host.append(wrap);
  let node = opts.node;
  let inner = null;
  let sig = null;
  const base = opts.type;
  const P = (id) => (base.params || []).find((p) => p.id === id) || null;
  const connected = () => {
    let m = {};
    try { m = window.__mia?.editor?.inputsOf?.(node.id) || {}; } catch { m = {}; }
    return Object.keys(m).filter((k) => m[k] && m[k].length);
  };
  const plan = () => {
    const conn = connected();
    const r = blockWorkflow(node, conn);
    // entrées branchées encore « à essayer » pour cette façon de faire (images-clés, son à suivre…)
    if (r) { r.trialPorts = conn.filter((id) => r.workflow.ports?.[id]?.trial); r.connected = conn.filter((id) => id !== 'prompt'); }
    return r;
  };
  // en ligne : le palier (Kling 3.0 Turbo n'a ni son ni image de fin), le mode choisi et la durée de la vidéo branchée
  // (montage Kling 4.0 : la durée suit la source) refont aussi les rangées
  const signature = (r) => (r ? `${r.fam.provider}:${r.fam.key}:${r.workflow.id}:${r.ties.map((w) => w.id).join('|')}:${r.blocked ? 1 : 0}:${r.unused.join(',')}:${r.trialPorts.join(',')}:${[...r.connected].sort().join(',')}:${r.forced ? 1 : 0}:${r.auto?.id || ''}`
    + (r.fam.provider !== 'local' ? `:${tierOf(r.workflow, node.params || {}) || ''}:${sourceSeconds(r) ?? ''}` : '') : 'none');

  /** Durée (s) de la vidéo branchée quand le mode en ligne prend sa durée sur elle (`durationFromSource`), sinon null. */
  function sourceSeconds(r) {
    const port = r?.workflow?.durationFromSource;
    if (!port) return null;
    let src = null;
    try { src = runs.source(node.id, port); } catch { src = null; }
    const m = src?.meta || null;
    const d = Number(m?.duration) || (m?.frames && m?.fps ? m.frames / m.fps : 0);
    return d > 0 ? Math.round(d * 10) / 10 : null;
  }

  /**
   * Un réglage en ligne tel que le mode et le palier le permettent (30/10) : null s'il n'existe pas à ce palier
   * (`onlyTiers`), choix restreints (`tierOptions`), rangée à un seul choix ou « Format du fichier » cachés (rien à
   * choisir dans Mia), durée qui suit la source, et `_noteOf(v)` : la phrase sous la rangée quand la valeur gardée
   * sort de ce mode (le moteur la ramène aussi, avec une note dans la version).
   */
  function cloudParam(p0, r) {
    const tier = tierOf(r.workflow, node.params || {});
    if (!tierAllows(p0, tier)) return null;
    let p = p0;
    const restrict = p.tierOptions && tier != null ? p.tierOptions[tier] : null;
    if (Array.isArray(restrict) && p.options) p = { ...p, options: p.options.filter((o) => restrict.map(String).includes(String(o.value))) };
    if (p.id === 'hf.output_format') return null;
    if ((p.kind === 'seg' || p.kind === 'select') && (p.options || []).length <= 1) return null;
    if (p.id === 'hf.tier') return p;
    // durée prise sur la vidéo branchée (montage Kling 4.0) tant que l’utilisateur ne l'a pas réglée
    const sec = p.id === 'hf.duration' ? sourceSeconds(r) : null;
    const set = node.params?.[p.id];
    if (sec != null && (set === undefined || set === null || set === '')) {
      let d = Math.round(sec);
      if (p.kind === 'slider') d = clamp(d, p.min ?? d, p.max ?? d);
      else if (p.options?.length) d = p.options.map((o) => Number(o.value)).reduce((a, b) => (Math.abs(b - sec) < Math.abs(a - sec) ? b : a));
      p = { ...p, default: d, _fromSource: { s: sec, n: d, min: p.min, max: p.max } };
    }
    // la vidéo branchée hors des bornes du mode (Kling 4.0 : 3 à 30 s) : la durée ne peut pas « suivre la source »,
    // la raison en rouge sous la rangée (le pied et le puits la disent aussi ; rien n'est envoyé)
    const srcDef = sec != null ? ((r.workflow.ports || {})[r.workflow.durationFromSource] || {}) : null;
    const srcOut = srcDef && ((srcDef.minSeconds > 0 && sec < srcDef.minSeconds - 0.05) || (srcDef.maxSeconds > 0 && sec > srcDef.maxSeconds + 0.05))
      ? { s: sec, min: srcDef.minSeconds, max: srcDef.maxSeconds, family: r.fam.def.name } : null;
    const label = (v) => { const o = (p.options || []).find((x) => String(x.value) === String(v)); return o ? tl(o.label || {}) || String(v) : String(v); };
    p = { ...p, _noteOf: (v) => {
      if (srcOut) return { text: t(srcOut.min > 0 && srcOut.s < srcOut.min ? 'node.mode.srcShort' : 'node.mode.srcLong', srcOut) };
      if (v === undefined || v === null || v === '') {
        return p._fromSource ? { info: true, text: t('node.mode.fromSource', { n: p._fromSource.n }), tip: t('node.mode.fromSourceTip', p._fromSource) } : null;
      }
      if ((p.kind === 'seg' || p.kind === 'select') && p.options?.length && !p.options.some((o) => String(o.value) === String(v))) {
        return { text: t('node.mode.fit', { v: String(v), to: label(nearestOption(p, v)) }) };
      }
      if ((p.kind === 'slider' || p.kind === 'seed' || p.kind === 'number') && Number.isFinite(Number(v))) {
        const n = Number(v);
        if ((p.min != null && n < p.min) || (p.max != null && n > p.max)) return { text: t('node.mode.fitNum', { v: n, to: clamp(n, p.min ?? n, p.max ?? n) }) };
      }
      return null;
    } };
    return p;
  }

  function effectiveType(r) {
    const list = [P('model'), workflowParam(r)];
    if (r && r.fam.provider === 'local') {
      for (const id of r.workflow.params || []) {
        let p = P(id);
        // réglage ajusté pour cette façon de faire (« Durée ajoutée » pour prolonger, exemple de consigne des références)
        // un réglage lié à une entrée (« Respect du cadrage ») ne se montre que si elle est branchée
        if (p && p.onlyWith && !(r.connected || []).includes(p.onlyWith)) continue;
        const ov = (r.workflow.paramOverrides || {})[id];
        if (p && ov) p = { ...p, ...ov };
        // et un réglage qu'une entrée branchée remplace (Format quand l'image de cadrage impose le sien) se tait
        if (p && p.hideWith && (r.connected || []).includes(p.hideWith)) continue;
        // consigne obligatoire quand la façon de faire l'exige : marquée, et dite avant le lancement (body.js)
        if (p && id === 'prompt' && r.workflow.promptRequired) p = { ...p, required: true };
        // « Comme l'image de début » n'a de sens qu'avec une image de début : sans elle, 16:9 (le moteur fait de même)
        if (p && id === 'format' && !(r.workflow.ports || {}).start) {
          list.push({ ...p, default: '16:9', options: (p.options || []).filter((o) => o.value !== 'auto') });
        } else list.push(p);
      }
    } else if (r) {
      // consigne obligatoire selon le mode, ou seulement à certains paliers (Kling 3.0 Turbo)
      const tier = tierOf(r.workflow, node.params || {});
      const need = r.workflow.promptRequired || (Array.isArray(r.workflow.promptRequiredTiers) && r.workflow.promptRequiredTiers.includes(tier));
      const pp = P('prompt');
      list.push(pp && need ? { ...pp, required: true } : pp);
      // définitions du catalogue en ligne, au mode et au palier choisis
      for (const p of r.workflow.params || []) { const e = cloudParam(p, r); if (e) list.push(e); }
    } else list.push(P('prompt'));
    return { ...base, params: list.filter(Boolean), _wf: r };
  }

  /** « Ce que fait le bloc » avec l'aide de SA famille : « rien → Vidéo depuis un texte · Image de début → Animer… ». */
  function workflowParam(r) {
    const p = P('workflow');
    if (!p || !r) return p;
    const labels = portLabels(r.fam);
    const word = (id) => tl(labels[id] || (base.inputs || []).find((i) => i.id === id)?.label || { fr: id });
    const seen = new Set();
    const parts = [];
    for (const w of r.fam.def.workflows || []) {
      const what = tl(w.label || {});
      if (seen.has(what)) continue;
      seen.add(what);
      const needs = needsOf(w);
      parts.push(`${needs.length ? needs.map(word).join(' + ') : t('node.wf.nothing')} → ${what}`);
    }
    const online = r.fam.provider !== 'local' && (r.fam.def.workflows || []).length > 1;
    const hint = t(online ? 'node.wf.modeHint' : 'node.wf.hint', { family: r.fam.def.name, list: parts.join(' · ') });
    const lab = online ? t('node.wf.mode') : null;
    return { ...p, hint: { fr: hint, en: hint }, ...(lab ? { label: { fr: lab, en: lab } } : {}) };
  }

  function build() {
    const r = plan();
    sig = signature(r);
    inner?.destroy();
    wrap.replaceChildren();
    inner = mountParams(wrap, { ...opts, node, type: effectiveType(r), inner: true });
  }
  build();
  const again = () => { if (signature(plan()) !== sig) { build(); return true; } return false; };
  const offs = [on('profiles:ready', again)];
  return {
    el: wrap,
    sync(next) { if (next) node = next; if (!again()) inner.sync(node); },
    refreshInputs() { if (!again()) inner.refreshInputs(); },
    destroy() { offs.forEach((f) => f()); inner?.destroy(); wrap.remove(); },
  };
}

/**
 * Hauteur d'un textarea qui suit son contenu (bornée par le CSS max-height). Électron 38 sait `field-sizing: content` :
 * aucune lecture de scrollHeight, donc aucune mise en page forcée à l'ouverture d'une planche (≈ 100 ms pour 26
 * Consignes, rapport perf du 30/10). Repli : les lectures groupées dans une seule image (util.measureLater).
 */
export function autoGrow(fieldEl) {
  const ta = fieldEl.matches?.('textarea') ? fieldEl : fieldEl.querySelector?.('textarea');
  if (!ta) return;
  if (globalThis.CSS?.supports?.('field-sizing', 'content')) { ta.style.fieldSizing = 'content'; return; }
  const job = { read: () => ta.scrollHeight, write: (h) => { ta.style.height = `${h + 2}px`; } };
  const fit = () => { ta.style.height = 'auto'; measureLater(job); };
  ta.addEventListener('input', fit);
  fit();
  // setValue() externe : réajuster aussi
  const set = fieldEl.setValue;
  if (typeof set === 'function') fieldEl.setValue = (v) => { set.call(fieldEl, v); fit(); };
}
