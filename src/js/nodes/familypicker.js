// ── Choix du modèle d'un bloc Modèle (SPEC §23) ──────────────────────
// Carte en tête du bloc : la pastille du fabricant (sa couleur) et le nom de la
// famille (« MiniMax H3 », « Seedance 2.5 »), puis ce qu'elle sait faire en mots
// courts (« TEXTE · IMAGE · RÉFÉRENCES »). Au clic, un panneau (refait le 28/10,
// demande de l’utilisateur : favoris, couleur, navigation) :
// - en haut, la recherche, puis ce qu'on veut faire (Vidéo, Image, Animer,
//   Références…) en puces qui filtrent ;
// - à gauche, où chercher : Tout, Favoris, Récents, Sur ce PC, En ligne ;
// - au milieu, une ligne courte par famille : pastille colorée, nom, fabricant,
//   ce qu'elle sait faire, « dès … $ » en ligne, l'étoile des favoris ; les
//   variantes du PC (LTX Standard / Rapide) sous leur famille ;
// - en bas, la phrase entière de la famille survolée (une seule fois, plutôt
//   qu'un paragraphe par ligne qui ne laissait voir que cinq modèles).
// Sans compte Higgsfield relié, un bandeau dit où le relier ; le choix reste
// possible (le bloc le rappellera au lancement).
// Valeurs : « fam:<clé> » (une famille locale), l'id d'un modèle de
// l'inventaire (une variante précise), « hf:<famille> » (en ligne).
// Favoris et récents : prefs.favModels, prefs.recentModels (clés de famille).

import { t, tl } from '../i18n.js';
import { icon } from '../icons.js';
import { el } from '../util.js';
import { on, emit } from '../bus.js';
import { state } from '../state.js';
import { tip } from '../ui/tooltip.js';
import { setPrefs } from '../ui/settings.js';
import { fromText, askFromPrices } from '../ui/fromprices.js';
import { wordKey } from './waywords.js';
import { strings, num } from './media.js';
import { localCatalog, cloudCatalog, variantOf } from './profiles.js';
import { ghostOut } from '../ui/motion.js';
import { familyOf, localKeyOf, findModel, localModelFor } from './route.js';
import { needGB } from './memory.js';
import { modelName, memTip, machineTotal, isTooBig, partNoteOf, blockedWhy, resolveModel, modelChips } from './modelpicker.js';

strings({
  'node.fam.local': 'Sur ce PC',
  'node.fam.cloud': 'En ligne',
  'node.fam.all': 'Tout',
  'node.fam.favs': 'Favoris',
  'node.fam.recent': 'Récents',
  'node.fam.search': 'Chercher un modèle (LTX, Seedance, Kling…)',
  'node.fam.noMatch': 'Aucun modèle ne correspond à « {q} ».',
  'node.fam.noFilter': 'Aucun modèle ne fait ça ici. Essaie « Tout ».',
  'node.fam.favEmpty': 'Pas encore de favori : l’étoile au bout d’une ligne en ajoute un.',
  'node.fam.fav': 'Ajouter aux favoris',
  'node.fam.unfav': 'Retirer des favoris',
  'node.fam.from': 'dès {price}',
  'node.fam.priceTip': 'Le moins cher de ce modèle (plus petite définition, plus courte durée), donné par Higgsfield. « ≈ » : tarif public (sans compte relié), le prix exact est connu au lancement.',
  'node.fam.onPc': 'Sur ce PC',
  'node.fam.notInstalled': 'Non installé',
  'node.fam.install': 'Installer',
  'node.fam.installTip': 'Ouvre la bibliothèque sur ce qu’il faut télécharger pour ce modèle.',
  'node.fam.unknown': 'Modèle introuvable',
  'node.fam.unknownTip': 'Ce modèle n’existe plus dans Mia. Choisis-en un autre.',
  'node.fam.byWires': 'MiniMax prend lui-même le bon modèle selon ce que tu branches : références, image de début, vidéo à prolonger, vidéo guide ou texte seul.',
  'node.fam.cloudChecking': 'Vérification du compte Higgsfield…',
  'node.fam.online': 'En ligne',
  'node.fam.fresh': 'Nouveau',
  'node.fam.freshTip': 'Nouveau chez Higgsfield, installé par la veille de Mia : pas encore essayé.',
  'node.fam.tipLocal': 'Modèle · sur ce PC',
  'node.fam.tipCloud': 'Modèle · en ligne, payant',
  'node.fam.paid': 'Payant',
  'node.fam.cloudLink': 'Ces modèles calculent chez Higgsfield : payants, en $. Relie ton compte pour les lancer.',
  'node.fam.cloudLinkBtn': 'Relier mon compte',
  'node.fam.cloudLinked': 'Compte Higgsfield relié · chaque calcul est payant, en $.',
  'node.fam.video': 'Vidéo',
  'node.fam.image': 'Image',
  'node.fam.videoOnline': 'En ligne · vidéo',
  'node.fam.imageOnline': 'En ligne · image',
  'node.fam.keys': '↑ ↓ pour parcourir · Entrée pour choisir · Échap pour fermer',
  'node.fam.versions': 'Autres versions',
  'node.fam.best': 'Conseillée',
  'node.fam.w.text': 'Texte',
  'node.fam.w.image': 'Animer',
  'node.fam.w.refs': 'Références',
  'node.fam.w.guided': 'Guidée',
  'node.fam.w.real': '3D → réel',
  'node.fam.w.act': 'Personnage',
  'node.fam.w.sheet': 'Fiche',
  'node.fam.w.edit': 'Retouche',
  'node.fam.w.vedit': 'Modifier',
  'node.fam.w.extend': 'Prolonger',
  'node.fam.w.follow': 'Suivre une vidéo',
  'node.fam.w.swap': 'Remplacer',
  'node.fam.w.restyle': 'Restyler',
  'node.fam.w.cinema': 'Plan de cinéma',
}, {
  'node.fam.local': 'On this PC',
  'node.fam.cloud': 'Online',
  'node.fam.all': 'All',
  'node.fam.favs': 'Favourites',
  'node.fam.recent': 'Recent',
  'node.fam.search': 'Search a model (LTX, Seedance, Kling…)',
  'node.fam.noMatch': 'No model matches “{q}”.',
  'node.fam.noFilter': 'No model does that here. Try “All”.',
  'node.fam.favEmpty': 'No favourite yet: the star at the end of a row adds one.',
  'node.fam.fav': 'Add to favourites',
  'node.fam.unfav': 'Remove from favourites',
  'node.fam.from': 'from {price}',
  'node.fam.priceTip': 'This model’s cheapest run (smallest resolution, shortest length), as priced by Higgsfield. “≈”: public rate (no linked account); the exact price is known when it runs.',
  'node.fam.onPc': 'On this PC',
  'node.fam.notInstalled': 'Not installed',
  'node.fam.install': 'Install',
  'node.fam.installTip': 'Opens the library on what to download for this model.',
  'node.fam.unknown': 'Model not found',
  'node.fam.unknownTip': 'This model no longer exists in Mia. Choose another one.',
  'node.fam.byWires': 'MiniMax picks the right model itself from what you connect: references, a start image, a video to extend, a guide video or text alone.',
  'node.fam.cloudChecking': 'Checking the Higgsfield account…',
  'node.fam.online': 'Online',
  'node.fam.fresh': 'New',
  'node.fam.freshTip': 'New at Higgsfield, installed by Mia’s watch: not tried yet.',
  'node.fam.tipLocal': 'Model · on this PC',
  'node.fam.tipCloud': 'Model · online, paid',
  'node.fam.paid': 'Paid',
  'node.fam.cloudLink': 'These models run at Higgsfield: paid, in $. Link your account to run them.',
  'node.fam.cloudLinkBtn': 'Link my account',
  'node.fam.cloudLinked': 'Higgsfield account linked · each job is paid, in $.',
  'node.fam.video': 'Video',
  'node.fam.image': 'Image',
  'node.fam.videoOnline': 'Online · video',
  'node.fam.imageOnline': 'Online · image',
  'node.fam.keys': '↑ ↓ to browse · Enter to choose · Esc to close',
  'node.fam.versions': 'Other versions',
  'node.fam.best': 'Recommended',
  'node.fam.w.text': 'Text',
  'node.fam.w.image': 'Animate',
  'node.fam.w.refs': 'References',
  'node.fam.w.guided': 'Guided',
  'node.fam.w.real': '3D → real',
  'node.fam.w.act': 'Character',
  'node.fam.w.sheet': 'Sheet',
  'node.fam.w.edit': 'Edit',
  'node.fam.w.vedit': 'Edit video',
  'node.fam.w.extend': 'Extend',
  'node.fam.w.follow': 'Follow a video',
  'node.fam.w.swap': 'Swap',
  'node.fam.w.restyle': 'Restyle',
  'node.fam.w.cinema': 'Cinema shot',
});

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Le mot court d'une façon de faire (« Animer », « Modifier »…), sinon son libellé entier. */
export function wayWord(wf) {
  const k = wf ? wordKey(wf) : null;
  return k ? t(`node.fam.w.${k}`) : tl((wf && wf.label) || {});
}

/** Ce que sait faire une famille, en mots courts, sans doublon, toujours dans le même ordre (texte, image…). */
const WORD_ORDER = ['text', 'image', 'refs', 'sheet', 'guided', 'real', 'act', 'edit', 'vedit', 'extend', 'follow', 'swap', 'restyle', 'cinema'];
const wordKeys = (def) => [...new Set((def?.workflows || []).map((wf) => wordKey(wf) || `=${tl(wf.label || {})}`))]
  .sort((a, b) => (WORD_ORDER.indexOf(a) + 1 || 99) - (WORD_ORDER.indexOf(b) + 1 || 99));
export function familyWords(def) {
  return wordKeys(def).map((k) => (k.startsWith('=') ? k.slice(1) : t(`node.fam.w.${k}`)));
}

/**
 * La couleur d'un fabricant (sa pastille) : elle dit d'où vient un modèle d'un coup d'œil, à petite dose (la pastille
 * seule, teinte sourde). Demande de l’utilisateur du 28/10 (« amener de la couleur ») ; jusque-là, tout était gris.
 */
const MAKER_HUE = [
  [/lightricks/i, '#8f7cf7'], [/minimax|hailuo/i, '#f06b93'], [/kling/i, '#3cc28f'], [/bytedance/i, '#5fb4c9'],
  [/qwen/i, '#e9b23e'], [/alibaba|wan|happy ?horse/i, '#f0883e'], [/higgsfield/i, '#b9cf45'], [/black forest/i, '#a3adbf'],
  [/xai/i, '#c2c3cc'], [/pixverse/i, '#c879e3'], [/recraft/i, '#ef6352'], [/ideogram/i, '#dcc44b'], [/google/i, '#7c8fb0'],
  [/openai/i, '#5fc7b2'],
];
export function makerColor(def) {
  const who = `${def?.maker || ''} ${def?.name || ''}`;
  return (MAKER_HUE.find(([re]) => re.test(who)) || [null, '#9aa0aa'])[1];
}

/** Familles locales qui ont des façons de faire, avec leurs modèles prêts sur ce PC. */
function localFamilies() {
  const fams = localCatalog().families || {};
  const all = state.inventory?.models || [];
  const models = all.filter((m) => m.status === 'ready' && !m.hidden && m.license !== 'forbidden' && m.role !== 'lora');
  return Object.entries(fams).filter(([, f]) => Array.isArray(f.workflows) && f.workflows.length).map(([key, def]) => {
    const mine = models.filter((m) => localKeyOf(m, fams) === key);
    // des variantes au choix seulement si elles savent toutes la même chose (LTX Compacte / Pleine). Seuls comptent les
    // modèles qui font une des façons de faire de la famille : « LTX · détails » (un agrandisseur, rangé dans la famille
    // par son nom) n'est pas une version de LTX, et sa présence cachait toutes les variantes.
    const wfCaps = new Set(def.workflows.map((wf) => wf.cap).filter(Boolean));
    const able = mine.filter((m) => (m.caps || []).some((c) => wfCaps.has(c)));
    const capsSig = (m) => [...(m.caps || [])].sort().join(',');
    const same = able.length > 1 && able.every((m) => capsSig(m) === capsSig(able[0]));
    // de la plus légère à la plus lourde (Compacte, Compacte · RTX 50, Pleine), l'ordre de l'inventaire à mémoire égale
    const byMem = [...able].sort((a, b) => (needGB(a) ?? 0) - (needGB(b) ?? 0));
    // reconnus mais pas proposés (le modèle complet, non distillé : recette non validée) : montrés grisés sous la famille
    const blocked = all.filter((m) => m.blocked && !m.hidden && localKeyOf(m, fams) === key);
    return { key, def, models: mine, able, variants: same ? byMem : [], blocked, installed: mine.length > 0 };
  });
}

/** Une famille (ou un de ses modes) installée par la veille de Mia et jamais essayée (SPEC §23.8). */
export const isFresh = (def) => !!(def && (def.fresh || (def.workflows || []).some((w) => w.fresh)));

/** Toutes les familles en une liste : { fam (« fam:ltx » | « hf:… »), def, cloud, kind, words, installed, variants, hay } */
function allFamilies() {
  const local = localFamilies().map((f) => ({
    fam: `fam:${f.key}`, def: f.def, cloud: false, kind: f.def.kind === 'image' ? 'image' : 'video',
    installed: f.installed, variants: f.variants, blocked: f.blocked, models: f.models, able: f.able,
  }));
  const cloud = (cloudCatalog().families || []).map((def) => ({
    fam: def.key, def, cloud: true, kind: def.kind === 'image' ? 'image' : 'video', installed: true, variants: [], blocked: [], models: [], able: [],
  })).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'video' ? -1 : 1) || a.def.name.localeCompare(b.def.name));
  return [...local, ...cloud].map((e) => ({
    ...e, keys: wordKeys(e.def), words: familyWords(e.def),
    hay: fold(`${e.def.name} ${e.def.maker || ''} ${familyWords(e.def).join(' ')} ${tl(e.def.desc || {})}`),
  }));
}

const favList = () => (Array.isArray(state.prefs?.favModels) ? state.prefs.favModels : []);
const recentList = () => (Array.isArray(state.prefs?.recentModels) ? state.prefs.recentModels : []);

let openPop = null;
function closePop() {
  if (!openPop) return;
  const p = openPop;
  openPop = null;
  p.cleanup();
  ghostOut(p.el);   // la liste s'efface à sa place (SPEC §20.1)
  p.el.remove();
}

/** Un mot qui ne se coupe pas (espaces insécables) ; une puce longue (« Complète (non distillée) ») garde ses espaces, sinon elle sort d'un bloc étroit. */
const nb = (w) => (String(w).length > 16 ? String(w) : String(w).replace(/ /g, '\u00a0'));

const markOfDef = (def) => def.mark || String(def.maker || def.name || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
const markEl = (def, size = '') => el('span', { class: `mp-mark${size ? ` ${size}` : ''}`, style: `--mk:${makerColor(def)}`, 'aria-hidden': 'true' }, markOfDef(def));

/** Ce que font les blocs de tâche (Animer une image, Vidéo guidée…) : les capacités que le grand menu sait filtrer. */
export const TASK_CAPS = ['image-to-video', 'text-to-video', '3d-to-real', 'guided-video', 'reference-to-video',
  'character-performance', 'image-edit', 'text-to-image'];

/**
 * `task` (27/11/2026, « un seul menu partout ») : le même menu dans un bloc de tâche. Il ne montre que les familles du
 * PC qui savent faire le bloc (`param.caps`), avec « Choisir pour moi » en tête. La valeur gardée reste celle des
 * blocs de tâche — "auto" ou l'id d'un modèle — : choisir une famille garde l'id de sa version conseillée.
 *
 * Sélecteur de famille d'un bloc Modèle. opts : { param, value, onChange(v), model?() → le modèle du PC qui fera ce
 * que demandent les fils du bloc : sa version et sa mémoire se lisent sur la carte }.
 * Retour : élément avec .setValue(v), .refresh(), .setDisabled(b, why?), .destroy()
 */
export function familyPicker({ param, value, onChange, model, task = false }) {
  const DEF = task ? 'auto' : 'fam:ltx';
  let current = value ?? param.default ?? DEF;
  const taskCaps = task ? (param.caps || []) : [];
  const hasCap = (m) => (m.caps || []).some((c) => taskCaps.includes(c));
  const isAuto = () => task && (current === 'auto' || current == null || current === '');
  /** La version qu'une famille donne à un bloc de tâche : la conseillée, sinon la première qui sait faire le bloc. */
  const pickOf = (f) => { const a = (f.able || []).filter(hasCap); return (a.find((m) => m.version && m.version.recommended) || a[0] || {}).id || null; };
  let disabled = false;
  let disabledWhy = '';
  let linked = null;                          // compte Higgsfield relié ? (demandé à l'ouverture)

  const mark = el('span', { class: 'mp-mark lg', 'aria-hidden': 'true' });
  const txt = el('span', { class: 'mp-text' });
  const where = el('span', { class: 'mp-auto', hidden: true });
  const chips = el('span', { class: 'mp-chips' });
  const trigger = el('button', { class: 'mp-trigger mp-card' }, mark,
    el('span', { class: 'mp-card-main' }, el('span', { class: 'mp-card-line' }, txt, where), chips),
    el('span', { class: 'mp-chev', html: icon('chevron', 12) }));
  const root = el('div', { class: 'mp mp-lead mp-famcard' }, trigger);

  const famNow = () => {
    let v = current;
    if (isAuto()) { const m = typeof model === 'function' ? model() : null; if (!m) return null; v = m.id; }
    return familyOf(v, localCatalog(), cloudCatalog(), state.inventory);
  };
  /** La famille d'une valeur (une variante du PC compte pour sa famille) : sa clé de favori. */
  const famKeyOf = (v) => {
    if (String(v).startsWith('hf:') || String(v).startsWith('fam:')) return String(v);
    const f = familyOf(v, localCatalog(), cloudCatalog(), state.inventory);
    return f ? (f.provider === 'local' ? `fam:${f.key}` : f.def.key) : String(v);
  };

  /**
   * Le modèle du PC dont la carte montre la version et la mémoire : celui qui fera ce que demandent les fils (donné par
   * le bloc), sinon la variante choisie, sinon le défaut de la première façon de faire de la famille. En ligne : aucun.
   */
  const shownModel = (fam) => {
    if (!fam || fam.provider !== 'local') return null;
    const wf = (fam.def.workflows || [])[0];
    return (typeof model === 'function' ? model() : null) || fam.variant || (wf ? localModelFor(fam, wf, state.inventory) : null);
  };
  /** La variante gardée est-elle reconnue mais pas proposée (le modèle complet : recette non validée) ? */
  const blockedOf = (fam) => (fam && fam.variant && fam.variant.blocked ? fam.variant : null);

  function paint() {
    const fam = famNow();
    if (!fam) {
      txt.textContent = isAuto() ? t('node.model.pickForMe') : t('node.fam.unknown');
      mark.textContent = '·';
      mark.style.removeProperty('--mk');
      chips.textContent = '';
      where.hidden = true;
      trigger.classList.toggle('warn', !isAuto());
      return;
    }
    const stop = blockedOf(fam);
    trigger.classList.toggle('warn', !!stop);
    const def = fam.def;
    txt.textContent = def.name;
    mark.textContent = markOfDef(def);
    mark.style.setProperty('--mk', makerColor(def));
    const words = familyWords(def);
    // la version qui calculera et la mémoire qu'elle prendra ici (« PLEINE · ≈ 71 GO »), puis ce que la famille sait
    // faire ; une variante reconnue mais pas proposée : sa version et la raison, en alerte
    const m = stop || shownModel(fam);
    const v = m && (stop || (m.version && !m.version.recommended)) ? variantOf(m)?.tag : '';
    // dans un bloc de tâche : les limites utiles au bloc (« 10 S · 1080P · SON »), pas la liste de ce que la famille sait faire
    const lead = stop ? [v, t('node.model.blockedNote')]
      : [v, m && isTooBig(m) ? t('node.model.tooBig') : '', ...(task ? (m ? modelChips(m, param, { short: true }) : []) : words)];
    // espaces insécables dans chaque mot et devant « · » : « 3D → réel » ne se coupe plus en « 3D → » / « RÉEL »
    chips.textContent = lead.filter(Boolean).map(nb).join('\u00a0· ');
    where.hidden = task ? !isAuto() : fam.provider === 'local';
    where.textContent = task ? t('node.model.chip.auto') : t('node.fam.online');
  }
  // au survol : où il calcule, son nom, à quoi il sert, ce qu'il sait faire (infobulle riche)
  tip(trigger, () => {
    if (disabled && disabledWhy) return disabledWhy;
    if (openPop?.owner === root) return '';
    const fam = famNow();
    if (!fam) return t('node.fam.unknownTip');
    const stop = blockedOf(fam);
    if (stop) return { kicker: t('node.model.blockedTitle'), title: modelName(stop), body: blockedWhy(stop) };
    const m = shownModel(fam);
    const v = m ? variantOf(m)?.tag : '';
    return {
      kicker: fam.provider === 'local' ? t('node.fam.tipLocal') : t('node.fam.tipCloud'),
      title: v ? `${fam.def.name} · ${v}` : fam.def.name,
      // à quoi sert la famille, puis la mémoire que cette version prendra sur cette machine et la pièce assortie
      body: [tl(fam.def.desc || {}), m ? memTip(m) : '', partNoteOf(m)].filter(Boolean).join(' '),
      meta: familyWords(fam.def).join(' · '),
    };
  });

  trigger.addEventListener('pointerdown', (e) => e.stopPropagation());
  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    if (disabled) return;
    if (openPop?.owner === root) { closePop(); return; }
    open();
  });

  function choose(v) {
    closePop();
    // récents : les cinq dernières familles choisies, la plus récente d'abord
    const key = famKeyOf(v);
    const rec = v === 'auto' ? recentList() : [key, ...recentList().filter((k) => k !== key)].slice(0, 5);
    if (rec.join() !== recentList().join()) setPrefs({ recentModels: rec }).catch?.(() => {});
    if (v === current) return;
    current = v;
    paint();
    onChange?.(v);
  }

  function open() {
    closePop();
    // bloc de tâche : seulement les familles du PC qui savent faire le bloc ; leurs versions aussi
    const fams = allFamilies().filter((f) => !task || (!f.cloud && (f.def.workflows || []).some((w) => taskCaps.includes(w.cap))))
      .map((f) => {
        if (!task) return f;
        const pick = pickOf(f);
        return { ...f, pick, installed: f.installed && !!pick, variants: f.variants.filter(hasCap), blocked: [] };
      });
    // où chercher (colonne de gauche) et ce qu'on veut faire (puces) ; les dernières vues retenues pour la session
    const view = { scope: openView.scope, kind: null, task: null };
    if (view.scope === 'favs' && !favList().length) view.scope = 'all';
    if (task && view.scope === 'cloud') view.scope = 'all';

    const search = el('input', { class: 'mp-search-in', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: t('node.fam.search') });
    const head = el('div', { class: 'fp-head' },
      el('label', { class: 'mp-search' }, el('span', { class: 'mp-search-ico', html: icon('search', 14) }), search));

    // ce qu'on veut faire : Vidéo, Image, puis les façons de faire que plusieurs modèles savent (Texte, Animer,
    // Références…) ; celles d'un seul modèle (Plan de cinéma…) se trouvent par la recherche
    const taskKeys = WORD_ORDER.filter((k) => fams.filter((f) => f.keys.includes(k)).length >= 2).slice(0, 8);
    const chipRow = el('div', { class: 'fp-chips', role: 'toolbar' });
    const chipEls = [];
    const addChip = (label, isOn, toggle, extra = '') => {
      const c = el('button', { class: `fp-chip${extra}`, type: 'button' }, label);
      c.addEventListener('pointerdown', (e) => e.stopPropagation());
      c.addEventListener('click', (e) => { e.stopPropagation(); toggle(); renderAll(); search.focus(); });
      chipEls.push([c, isOn]);
      chipRow.append(c);
    };
    addChip(t('node.fam.video'), () => view.kind === 'video', () => { view.kind = view.kind === 'video' ? null : 'video'; }, ' fp-kind');
    addChip(t('node.fam.image'), () => view.kind === 'image', () => { view.kind = view.kind === 'image' ? null : 'image'; }, ' fp-kind');
    chipRow.append(el('span', { class: 'fp-chip-sep', 'aria-hidden': 'true' }));
    for (const k of taskKeys) addChip(t(`node.fam.w.${k}`), () => view.task === k, () => { view.task = view.task === k ? null : k; });
    if (task) chipRow.hidden = true;                 // déjà filtré sur ce que fait le bloc
    head.append(chipRow);

    const nav = el('div', { class: 'fp-nav', role: 'tablist' });
    const list = el('div', { class: 'fp-list', role: 'listbox' });
    const detail = el('div', { class: 'fp-detail' });
    const pop = el('div', { class: 'mp-pop fp' }, head, el('div', { class: 'fp-body' }, nav, list), detail);

    const matches = (f, q) => (!q || f.hay.includes(q)) && (!view.kind || f.kind === view.kind) && (!view.task || f.keys.includes(view.task));
    const isSel = (f) => !isAuto() && (current === f.fam || famKeyOf(current) === f.fam);
    // bloc de tâche : la version conseillée EST le choix de la famille (sa ligne ne se coche pas à part)
    const ownRow = (f, m, cur) => m.id === cur && !(task && m.id === f.pick);

    function renderNav(q) {
      nav.replaceChildren();
      const favs = new Set(favList());
      const count = (pred) => fams.filter((f) => pred(f) && matches(f, q)).length;
      const items = [
        ['all', t('node.fam.all'), count(() => true), 'grid'],
        ['favs', t('node.fam.favs'), count((f) => favs.has(f.fam)), 'star'],
        ['local', t('node.fam.local'), count((f) => !f.cloud), 'gpu'],
        ['cloud', t('node.fam.cloud'), count((f) => f.cloud), 'globe'],
      ];
      for (const [id, label, n, ico] of items.filter(([k]) => !(task && k === 'cloud'))) {
        const b = el('button', { class: `fp-nav-it${view.scope === id ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(view.scope === id) },
          el('span', { class: 'fp-nav-ico', html: icon(ico, 14) }), el('span', { class: 'fp-nav-lbl' }, label), el('span', { class: 'fp-nav-n' }, String(n)));
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
        b.addEventListener('click', (e) => { e.stopPropagation(); view.scope = id; openView.scope = id; renderAll(); search.focus(); });
        nav.append(b);
      }
    }

    function row(f, { variant = null } = {}) {
      // une variante reconnue mais pas proposée (le modèle complet) : montrée grisée avec sa raison, jamais choisissable
      const stop = !!(variant && variant.blocked);
      const v = variant ? (stop ? null : variant.id) : (f.installed ? (task ? f.pick : f.fam) : null);
      // la valeur gardée peut être l'id d'avant un déménagement du dossier du moteur : comparée par son id d'aujourd'hui
      const cur = findModel(state.inventory, current)?.id || current;
      const sel = variant ? ownRow(f, variant, cur) : (isSel(f) && !f.variants.some((m) => ownRow(f, m, cur)));
      const fav = favList().includes(f.fam);
      const r = el('div', { class: `fp-row${sel ? ' sel' : ''}${!f.installed || stop ? ' greyed' : ''}${variant ? ' fp-variant' : ''}`, role: 'option',
        'aria-selected': String(sel), 'aria-disabled': stop ? 'true' : null });
      if (stop) {
        const why = blockedWhy(variant);
        r.append(el('span', { class: 'fp-name' }, variantOf(variant)?.tag || modelName(variant)),
          el('span', { class: 'fp-meta' }, why),
          el('span', { class: 'fp-side' }, el('span', { class: 'fp-note' }, t('node.model.blockedNote'))));
        tip(r, () => why);                        // la raison, coupée sur une ligne, se lit en entier au survol
      } else if (variant) {
        // nom = la version (« Pleine ») ; à droite, la mémoire qu'elle prendra ici, « Trop lourd » si elle dépasse la machine
        const vv = variantOf(variant);
        const big = isTooBig(variant);
        // la mémoire ne se dit que quand elle bloque (le chiffre reste dans la fiche du modèle, en bibliothèque)
        r.append(...[el('span', { class: 'fp-name' }, vv?.tag || modelName(variant)),
          variant.version && variant.version.recommended ? el('span', { class: 'mp-badge fp-best' }, t('node.fam.best')) : null,
          el('span', { class: 'fp-meta' }, [vv?.desc, partNoteOf(variant)].filter(Boolean).join(' ')),
          el('span', { class: `fp-side${big ? ' over' : ''}` }, big ? t('node.model.tooBig') : '')].filter(Boolean));
      } else {
        const side = el('span', { class: 'fp-side' });
        if (f.cloud) {
          side.dataset.fam = f.fam;
          side.dataset.tip = t('node.fam.priceTip');
          const p = fromText(f.fam);
          side.textContent = p != null ? t('node.fam.from', { price: p }) : '';
        } else if (!f.installed) {
          const caps = (f.def.workflows || []).map((w) => w.cap).filter(Boolean);
          const inst = el('button', { class: 'fp-install', type: 'button', 'data-tip': t('node.fam.installTip') }, t('node.fam.install'));
          inst.addEventListener('pointerdown', (e) => e.stopPropagation());
          inst.addEventListener('click', (e) => { e.stopPropagation(); closePop(); emit('installer:open', { caps }); });
          side.append(el('span', { class: 'fp-note' }, t('node.fam.notInstalled')), inst);
        }
        const star = el('button', { class: `fp-star${fav ? ' on' : ''}`, type: 'button', html: icon(fav ? 'star-fill' : 'star', 14),
          'aria-label': t(fav ? 'node.fam.unfav' : 'node.fam.fav'), 'data-tip': t(fav ? 'node.fam.unfav' : 'node.fam.fav') });
        star.addEventListener('pointerdown', (e) => e.stopPropagation());
        star.addEventListener('click', (e) => { e.stopPropagation(); toggleFav(f.fam); });
        r.append(markEl(f.def),
          el('span', { class: 'fp-main' },
            el('span', { class: 'fp-line' }, el('span', { class: 'fp-name' }, f.def.name), el('span', { class: 'fp-maker' }, f.def.maker || ''),
              isFresh(f.def) ? el('span', { class: 'mp-badge fp-new', 'data-tip': t('node.fam.freshTip') }, t('node.fam.fresh')) : null),
            el('span', { class: 'fp-words' }, f.words.join(' · '))),
          side, star);
      }
      r.append(el('span', { class: 'fp-check', html: sel ? icon('check', 13) : '' }));
      r._fam = f;
      if (v) {
        r.dataset.value = v;
        r.addEventListener('click', (e) => { e.stopPropagation(); choose(v); });
      }
      r.addEventListener('pointerenter', () => { if (mouseMoved) showDetail(f, variant); });
      return r;
    }

    const versOpen = new Set();      // familles dont « Autres versions » est déplié (le temps du panneau)
    const group = (label, extra = null) => el('div', { class: 'fp-group' }, label, extra);
    function section(label, items, { banner = null, variants = false } = {}) {
      if (!items.length && !banner) return 0;
      list.append(group(label));
      if (banner) list.append(banner);
      for (const f of items) {
        list.append(row(f));
        // les versions d'une famille du PC, repliées sous elle (dans « Sur ce PC » seulement) : choisir la famille
        // suffit, Mia prend la conseillée. « Autres versions » les déplie ; elles restent dépliées si l'une est choisie.
        if (!variants || !f.variants.length) continue;
        const cur = findModel(state.inventory, current)?.id || current;
        const open = versOpen.has(f.fam) || f.variants.some((m) => ownRow(f, m, cur));
        const more = el('button', { class: `fp-more${open ? ' open' : ''}`, type: 'button', 'aria-expanded': String(open) },
          el('span', {}, t('node.fam.versions')), el('span', { class: 'fp-more-chev', html: icon('chevron-right', 12) }));
        more.addEventListener('pointerdown', (e) => e.stopPropagation());
        more.addEventListener('click', (e) => {
          e.stopPropagation();
          if (versOpen.has(f.fam)) versOpen.delete(f.fam); else versOpen.add(f.fam);
          renderAll({ keepScroll: true });
        });
        list.append(more);
        if (!open) continue;
        // la conseillée d'abord, puis les autres de la plus légère à la plus lourde
        const best = (m) => (m.version && m.version.recommended ? 0 : 1);
        for (const m of [...f.variants].sort((a, b) => best(a) - best(b))) list.append(row(f, { variant: m }));
        // ce que Mia reconnaît sans le proposer (le modèle complet, non distillé) ne se montre plus ici (27/11/2026 :
        // une ligne grisée qu'on ne peut pas choisir) : il reste dans la bibliothèque des modèles, avec sa raison
      }
      return items.length;
    }
    function cloudBanner() {
      const banner = el('div', { class: 'mp-cloudbar' });
      if (linked === false) {
        const btn = el('button', { class: 'mp-cloud-btn on', type: 'button' }, t('node.fam.cloudLinkBtn'));
        btn.addEventListener('pointerdown', (e) => e.stopPropagation());
        btn.addEventListener('click', (e) => { e.stopPropagation(); closePop(); emit('settings:open', { section: 'cloud' }); });
        banner.append(el('span', {}, t('node.fam.cloudLink')), btn);
        return banner;
      }
      return null;                              // relié : rien à dire de plus (le prix est sur chaque ligne)
    }

    /** « Choisir pour moi » (bloc de tâche) : Mia prend le meilleur modèle installé pour ce bloc, et dit lequel. */
    function autoRow() {
      const m = resolveModel(param, 'auto');
      const sel = isAuto();
      const r = el('div', { class: `fp-row fp-autorow${sel ? ' sel' : ''}`, role: 'option', 'aria-selected': String(sel) },
        el('span', { class: 'mp-mark', 'aria-hidden': 'true' }, '·'),
        el('span', { class: 'fp-main' },
          el('span', { class: 'fp-line' }, el('span', { class: 'fp-name' }, t('node.model.pickForMe'))),
          el('span', { class: 'fp-words fp-autosub' }, m ? t('node.model.pickForMeSub', { name: modelName(m) }) : t('node.model.pickForMeNone'))),
        el('span', { class: 'fp-check', html: sel ? icon('check', 13) : '' }));
      r._fam = null;
      r.dataset.value = 'auto';
      r.addEventListener('click', (e) => { e.stopPropagation(); choose('auto'); });
      return r;
    }

    function renderList(q) {
      list.replaceChildren();
      if (task && !q && view.scope !== 'favs') list.append(autoRow());
      const shown = fams.filter((f) => matches(f, q));
      const favs = favList();
      const byFav = (f) => favs.includes(f.fam);
      const local = shown.filter((f) => !f.cloud);
      const cloudV = shown.filter((f) => f.cloud && f.kind === 'video');
      const cloudI = shown.filter((f) => f.cloud && f.kind === 'image');
      let n = 0;
      if (view.scope === 'favs') {
        const mine = favs.map((k) => shown.find((f) => f.fam === k)).filter(Boolean);
        n += section(t('node.fam.favs'), mine);
        if (!favs.length) list.append(el('div', { class: 'mp-empty' }, t('node.fam.favEmpty')));
      } else if (view.scope === 'local') {
        n += section(t('node.fam.local'), local, { variants: true });
      } else if (view.scope === 'cloud') {
        const b = cloudBanner();
        n += section(t('node.fam.videoOnline'), cloudV, { banner: b });
        n += section(t('node.fam.imageOnline'), cloudI);
      } else {
        // Tout : les favoris et les derniers choisis d'abord (sans recherche ni filtre), puis le PC, puis en ligne
        if (!q && !view.kind && !view.task) {
          section(t('node.fam.favs'), favs.map((k) => shown.find((f) => f.fam === k)).filter(Boolean));
          section(t('node.fam.recent'), recentList().filter((k) => !byFav({ fam: k }))
            .map((k) => shown.find((f) => f.fam === k)).filter(Boolean).slice(0, 4));
        }
        n += section(t('node.fam.local'), local, { variants: true });
        n += section(t('node.fam.videoOnline'), cloudV, { banner: cloudV.length ? cloudBanner() : null });
        n += section(t('node.fam.imageOnline'), cloudI);
      }
      if (!n && view.scope !== 'favs') {
        list.append(el('div', { class: 'mp-empty' }, q ? t('node.fam.noMatch', { q: search.value.trim() }) : t('node.fam.noFilter')));
      }
    }

    function renderAll({ keepScroll = false } = {}) {
      const q = fold(search.value.trim());
      const top = list.scrollTop;
      renderNav(q);
      for (const [c, isOn] of chipEls) c.classList.toggle('on', isOn());
      renderList(q);
      if (keepScroll) list.scrollTop = top;
      focus = -1;
      paintFocus(false);
      // les prix « dès » des familles en ligne montrées : demandés une fois, puis posés sur leur ligne
      const cloudShown = [...list.querySelectorAll('.fp-side[data-fam]')].map((s) => s.dataset.fam);
      if (cloudShown.length) askFromPrices(cloudShown).then((fresh) => { if (fresh && pop.isConnected) paintPrices(); });
    }
    function paintPrices() {
      for (const s of list.querySelectorAll('.fp-side[data-fam]')) {
        const p = fromText(s.dataset.fam);
        s.textContent = p != null ? t('node.fam.from', { price: p }) : '';
      }
    }

    async function toggleFav(key) {
      const favs = favList();
      const next = favs.includes(key) ? favs.filter((k) => k !== key) : [...favs, key];
      await setPrefs({ favModels: next });
      if (pop.isConnected) renderAll({ keepScroll: true });
    }

    // la phrase entière : de la ligne survolée ou parcourue au clavier, sinon du modèle du bloc
    function showDetail(f, variant = null) {
      detail.replaceChildren();
      if (!f) { detail.append(el('div', { class: 'fp-keys' }, t('node.fam.keys'))); return; }
      const price = f.cloud ? fromText(f.fam) : undefined;
      const whereTxt = f.cloud ? [t('node.fam.cloud'), price != null ? t('node.fam.from', { price }) : ''].filter(Boolean).join(' · ')
        : (f.installed ? t('node.fam.onPc') : t('node.fam.notInstalled'));
      const vv = variant ? variantOf(variant) : null;
      // la mémoire que prendra la version survolée (ou le seul modèle de la famille) sur cette machine ; pour une
      // version reconnue mais pas proposée, sa raison à la place
      const one = variant || (!f.cloud && f.able.length === 1 ? f.able[0] : null);
      const stop = one && one.blocked ? blockedWhy(one) : '';
      const need = one && !stop ? needGB(one) : null;
      const total = machineTotal();
      const mem = need == null ? '' : [
        total == null ? t('node.model.memOfNoTotal', { n: num(need) }) : t('node.model.memOf', { n: num(need), total: num(total) }),
        partNoteOf(one),
      ].filter(Boolean).join(' · ').replace(/\.$/, '');
      detail.append(markEl(f.def, 'lg'), el('div', { class: 'fp-d-main' },
        el('div', { class: 'fp-d-title' },
          el('span', { class: 'fp-d-name' }, vv ? `${f.def.name} · ${vv.tag || modelName(variant)}` : f.def.name),
          el('span', { class: 'fp-d-where' }, [f.def.maker, whereTxt].filter(Boolean).join(' · '))),
        el('div', { class: 'fp-d-desc' }, (vv && vv.desc) || tl(f.def.desc || {})),
        f.fam === 'fam:minimax' ? el('div', { class: 'fp-d-hint' }, t('node.fam.byWires')) : null,
        stop || mem ? el('div', { class: 'fp-d-hint' }, stop || mem) : null,
        el('div', { class: 'fp-d-words' }, f.words.join(' · '))));
    }

    let focus = -1;
    const rows = () => [...list.querySelectorAll('.fp-row[data-value]')];
    function paintFocus(scroll = true) {
      const all = rows();
      if (focus < 0 || focus >= all.length) focus = Math.max(0, all.findIndex((r) => r.classList.contains('sel')));
      all.forEach((r, i) => r.classList.toggle('focus', i === focus));
      const r = all[focus];
      if (r && scroll) r.scrollIntoView({ block: 'nearest' });
      if (r) showDetail(r._fam, r.classList.contains('fp-variant') ? r._fam.variants.find((m) => m.id === r.dataset.value) : null);
      else showDetail(null);
    }
    // la souris ne prend la main qu'une fois bougée : le panneau ouvert sous un pointeur immobile garde le modèle du bloc
    let mouseMoved = false;
    pop.addEventListener('pointermove', () => { mouseMoved = true; }, { once: true });
    search.addEventListener('input', () => renderAll());
    search.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) return;
      e.stopPropagation();
    });

    renderAll();
    document.body.append(pop);
    place(pop, trigger);
    // le modèle du bloc, visible dès l'ouverture
    list.querySelector('.fp-row.sel')?.scrollIntoView({ block: 'center' });
    // le compte en ligne : demandé une fois, puis la liste se redessine (bandeau, prix)
    Promise.resolve(window.mia?.cloud?.status?.()).then((s) => {
      linked = !!(s && s.linked);
      if (openPop?.owner === root) renderAll({ keepScroll: true });
    }).catch(() => { linked = false; if (openPop?.owner === root) renderAll({ keepScroll: true }); });

    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); trigger.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const n = rows().length;
        focus = (focus + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(n, 1);
        paintFocus();
      } else if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        const r = rows()[focus];
        if (r) choose(r.dataset.value);
      }
    };
    const onDown = (e) => { if (!pop.contains(e.target) && !trigger.contains(e.target)) closePop(); };
    const onWheel = (e) => { if (!pop.contains(e.target)) closePop(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('wheel', onWheel, true);
    window.addEventListener('blur', closePop);
    trigger.classList.add('open');
    openPop = {
      el: pop, owner: root,
      cleanup() {
        trigger.classList.remove('open');
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('wheel', onWheel, true);
        window.removeEventListener('blur', closePop);
      },
    };
    requestAnimationFrame(() => search.focus());
  }

  const offs = [on('models:updated', paint), on('profiles:ready', paint)];
  paint();
  root.setValue = (v) => { current = v ?? param.default ?? DEF; paint(); };
  root.refresh = paint;
  root.setDisabled = (b, why = '') => {
    disabled = !!b;
    disabledWhy = why || '';
    trigger.disabled = disabled;
    root.classList.toggle('disabled', disabled);
    if (disabled && openPop?.owner === root) closePop();
  };
  root.destroy = () => { if (openPop?.owner === root) closePop(); offs.forEach((f) => f()); };
  return root;
}

// où le panneau s'était arrêté (Tout, Favoris, Sur ce PC, En ligne) : il rouvre au même endroit pendant la session
const openView = { scope: 'all' };

function place(pop, anchor) {
  const r = anchor.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(vw - 16, 720);
  pop.style.width = `${w}px`;
  pop.classList.toggle('narrow', w < 600);
  const h = pop.offsetHeight;
  const left = Math.min(Math.max(8, r.left), vw - w - 8);
  let top = r.bottom + 6;
  if (top + h > vh - 10 && r.top - h - 6 > 54) top = r.top - h - 6;
  top = Math.max(54, Math.min(top, vh - h - 10));
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}
