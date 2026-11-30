---
name: mia-piloter
description: Piloter Mia, la planche nodale d'IA vidéo/image LOCALE (app Windows), par son serveur MCP (outils mia_*) - créer projets et planches, importer des fichiers, poser, relier et régler des blocs, lancer « Générer », lire et montrer les résultats. À utiliser dès que l'utilisateur demande de faire quelque chose « dans Mia » (planche, projet, blocs, Animer une image, Rendre photoréaliste, Finition…) ou quand des outils mia_* sont disponibles. Pour choisir la méthode vidéo, voir mia-recettes-video ; pour modifier le code de Mia, voir mia-developper.
---

# Piloter Mia par MCP

Mia = planche nodale noire où l'on relie des fichiers à des blocs simples (« Profondeur », « Animer une image »…)
qui tournent sur le GPU du PC (ComfyUI + worker Python). **Tout ce que tu fais est visible en direct** chez
l'utilisateur : un curseur à ton nom glisse vers chaque bloc posé, relié ou réglé ; chaque action entre dans
l'historique (Ctrl+Z). Parle-lui dans **sa langue** (l'interface de Mia est en français ou en anglais) : noms de
projets, planches, blocs et messages `mia_say` courts, sans jargon (« repeinte de ton rendu », pas « IC-LoRA »).

## Vocabulaire (les noms d'outils sont historiques)

| L'utilisateur dit | C'est | Id | Outils |
|---|---|---|---|
| **planche** (board) | une toile de blocs = un onglet | `p_…` (`boardId`) | `mia_create_project` (crée), `mia_open_project` (ouvre) |
| **projet** (project) | un dossier de planches = groupe d'onglets coloré | `f_…` (`folder`) | `mia_create_folder` |

`mia_list_projects` renvoie `{folders:[…], boards:[…]}` (les projets ET les planches). Un seul niveau : pas de
projet dans un projet. Une planche peut rester hors projet (`folderId: null`). `projectId` = ancien nom de
`boardId`, encore accepté : écris `boardId`.

## Avant de commencer
1. Outils `mia_*` absents ? Mia doit être déclarée auprès de l'assistant (`~/.claude.json` → `mcpServers.mia`,
   `~/.codex/config.toml` → `[mcp_servers.mia]`), puis l'assistant relancé : voir `mcp/README.md` de Mia. Ne
   modifie pas ces fichiers sans l'accord de l'utilisateur. Secours sans MCP : voir « Sans MCP » en bas.
2. `mia_status` : fenêtre, vue (`home`/`board`), planche ouverte, ComfyUI, GPU (`busyWith`, `busyOther`), file,
   capacités installées (`capabilities`). Si Mia est fermée, le serveur MCP la lance (25 s au plus).
3. `mia_catalog` **une fois** : chaque bloc (`type`, `inputs[].port`, `outputs[].port`, `params[]` avec `kind`,
   `default`, `options`, `min/max/step`, `choices` des modèles et LoRA, `showIf`, `overriddenByInput`), les
   recettes, les capacités et ce qui manque (`missing`). `mia_catalog {type:"i2v"}` pour un seul bloc.
4. Si l'utilisateur dit qu'il utilise le GPU, ou si `busyOther` / un verrou d'un autre outil est là : **ne lance
   aucun calcul lourd** ; prépare la planche et propose de lancer plus tard.

## Déroulé type
```
mia_status
mia_list_projects
mia_catalog
mia_create_project {folder:"Mon film", name:"Plan 05"}      // projet créé s'il manque, jamais de doublon
   (ou planche existante : mia_open_project {name:"Mon film / Plan 05"})
mia_import_media {paths:["C:\\Users\\<toi>\\Videos\\plan05_lighting.mp4"]}   // chemins ABSOLUS Windows → blocs Média
mia_add_block {type:"real", near:"<id du Média>", title:"Repeinte du plan 05"}
mia_connect {from:{node:"<Média>", port:"out"}, to:{node:"<real>", port:"video"}}
mia_set_params {nodeId:"<real>", params:{prompt:"photoreal, cinematic, natural skin", keepBlacks:true}}
mia_run {nodeId:"<real>"}  →  jobId             // « Générer » : ses réglages tels quels
mia_wait {jobId, timeoutS:600}               // timedOut:true → rappeler mia_wait
mia_get_output {nodeId:"<real>"}             // chemins absolus, méta
mia_snapshot {nodeId:"<real>"}               // regarder ; puis montrer à l'utilisateur
mia_say {text:"C’est prêt : regarde le bloc « Repeinte du plan 05 »."}
```

## Les outils (paramètres exacts)
- `mia_create_folder {name, color?}` → `{folderId, name, color, existed, boards}`. Couleurs : grey, blue, teal,
  green, yellow, orange, red, pink. Un nom existant (casse, accents, espaces ignorés) est **repris** (`existed:true`).
- `mia_create_project {name?, folder?, color?, recipe?}` → `{boardId, name, dir, folder:{id,name,created}, blocks}`.
  `folder` = nom ou `f_…` ; `recipe` pré-remplit la planche (ids des blocs et ce qu'attendent les Média vides).
- `mia_open_project {id? | boardId? | name? | folder?}` : `"p_…"`, `"Plan 05"`, `"Mon film / Plan 05"`,
  `{folder, name}`, ou un projet seul (`f_…` / `folder`) = sa dernière planche. Plusieurs correspondances → erreur
  qui les liste.
- `mia_get_board {boardId?}` : blocs (id, type, titre, position, réglages, entrées branchées, sorties, état,
  périmé ou non, résultat courant avec chemins absolus), fils, sections.
- `mia_add_block {type, params?, title?, near?, at?}` → `{nodeId, inputs, outputs, params, notes}`. `type` = id
  du catalogue (`i2v`, `real`…) ou son nom français.
- `mia_connect {from:{node, port?}, to:{node, port?}}` → `{wireId, type, replaced}`. Port omis = premier
  compatible (entrée requise vide d'abord). Une entrée simple déjà branchée est **remplacée**.
- `mia_set_params {nodeId, params}` (une seule étape d'annulation) · `mia_rename_block {nodeId, title}` (vide =
  nom du type) · `mia_remove_blocks {nodeIds}` (aucun fichier effacé).
- `mia_import_media {paths, into?, near?}` → `{blocks:[{nodeId, kind, path, meta}]}`. Images, vidéos, sons
  (wav/mp3/m4a/aac/flac/ogg/opus). Le fichier est **copié** dans `media\` de la planche. `into` = remplir un
  Média vide (recette) ; `near` = poser à droite d'un bloc.
- `mia_insert_recipe {recipe, at?}` : recettes `unreal-to-real`, `animate-image`, `character-performance`,
  `depth-video`, `cutout-character`.
- `mia_arrange` (gauche → droite selon les fils, puis cadre tout) · `mia_add_section {nodeIds, title, tone?}`
  (tons : grey, teal, green, yellow, orange, red ; défaut = bleu d'accent) · `mia_focus {nodeIds}` (montre à
  l'utilisateur) · `mia_say {text}` (bulle 6 s, 400 caractères max, 1-2 phrases).
- `mia_run {nodeId, mode?, boardId?}` → `{jobId, mode, note?}` ; `already:true` si le bloc calcule déjà.
- `mia_wait {jobId | nodeId, timeoutS ≤ 600, boardId?}` → `state` (`done`/`error`/`cancelled`) + `run.outputs`,
  ou `timedOut:true` avec la progression. `mia_jobs` : file (état, progression, `etaS`, `waitingFor`).
  `mia_cancel {jobId}`.
- `mia_get_output {nodeId, port?}` → `outputs[{port, path, kind, meta, poster}]`, `stale`, `busy`.
- `mia_snapshot {nodeId?}` : capture PNG de la fenêtre (ou centrée sur un bloc).

## Placement et rangement
- Pose chaque bloc avec `near` = le bloc qui l'alimente : chaîne lisible de gauche à droite, jamais de
  chevauchement. `at {x,y}` = coin haut-gauche en coordonnées monde (blocs ~288-336 de large ; un pas de 432 entre
  colonnes).
- Plusieurs sources d'une entrée multiple : pose-les **de haut en bas dans l'ordre voulu** (l'ordre des fils =
  ordre vertical des blocs sources : « Image 1 », « Image 2 »…, clips d'Assembler).
- Fin de montage : `mia_arrange`, puis `mia_add_section` pour regrouper (« Sources », « Essais LTX »…).
- Organisation : **un projet par film ou sujet, une planche par plan ou idée** (« Mon film » → « Plan 01 »,
  « Plan 02 »). Quand l'utilisateur nomme un projet, crée les planches dedans (`folder`).

## Réglages : ce qui est accepté
- Les valeurs sont vérifiées contre le catalogue ; l'erreur liste les valeurs permises : lis-la et corrige.
- `select`/`seg` : la `value` (`"16:9"`, `"720"`) ou son libellé ; `slider` : nombre dans `[min,max]`, arrondi au
  pas ; `toggle` : booléen ; `frame` : numéro d'image **à partir de 0**, `-1` = dernière ; `seed` : entier.
- `model` : `"auto"` (conseillé), un `value` de `choices` (id dépendant du PC) ou le libellé (`"MiniMax H3"`).
  `lora` : `"none"`, l'id ou le nom donné par l'utilisateur (`"mon_perso"`) ; le mot déclencheur est ajouté
  **tout seul** en tête de la consigne.
- Réglage masqué par `showIf` (ex. `loraStrength` sans LoRA, `lutFile` hors `look:"file"`) : enregistré, mais
  `notes` le signale.
- `overriddenByInput:"prompt"` : un bloc **Consigne** (`text`) relié à l'entrée `prompt` remplace le champ.
- Consignes LTX : en **anglais** (« sujet + action + caméra + lumière + photoreal, cinematic »). Traduis et dis-le
  à l'utilisateur dans sa langue.

### Noms à l'écran et identifiants (30/11)
Les identifiants et les valeurs n'ont pas changé : règle toujours par identifiant, avec les valeurs de
`mia_catalog`. Ce que l'utilisateur lit à l'écran :

| Identifiant | À l'écran | Valeurs |
|---|---|---|
| `render` (LTX : i2v, t2v, guided, real, bloc Modèle) | Rendu | `normal` (défaut) · `draft` = Esquisse |
| `h3mode` (MiniMax : animer, texte) | Rendu | `draft` Esquisse · `fast` Rapide · `standard` Normal (défaut) |
| `pika` (MiniMax) | Style Pika | `true` / `false` ; allumé, il remplace « Rendu » |
| `speed` (Retoucher une image) | Rendu | `fast` Rapide (défaut) · `quality` Normal |
| `passes` (LTX, Avancé) | Affinage | `auto` · `1` Simple · `2` Double |
| `follow` (Vidéo guidée) | Ce que Mia garde du guide | `depth` Les volumes · `edges` Les volumes et les traits |
| `strength` (Vidéo guidée, Avancé) | Coller au guide | 0,3 à 1,5 (1 = normal) |
| `loraStrength` (Avancé) | Présence du LoRA | 0 à 2 ; suit seule la valeur conseillée du LoRA |
| `lora` | Personnage ou lieu | id du LoRA, `none` |
| `resolution` | Résolution | vidéo `540` `720` `768` `1080` ; image `1024` (1K) `1440` (1,5K) `2048` (2K) |
| `prompt` | Consigne (sur tous les blocs) | texte |
| `enhance` (LTX) | Enrichir la consigne — **plus affiché à l'écran** | accepté par `mia_set_params`, à laisser éteint (voir mia-recettes-video §12) |

- **« Affinage : Auto »** fait, selon le bloc : Vidéo depuis un texte = Double ; Vidéo guidée = deux étapes en rendu
  final (une passe avec une Zone libre) ; Animer une image = Double seulement avec une image de fin ou des
  images-clés ; Rendre photoréaliste = Simple. Laisse `auto` sauf demande.
- Un réglage sans effet avec le modèle choisi est **masqué** à l'écran, et le régler ne change rien : `h3mode` et
  `pika` seulement avec MiniMax ; `passes`, `render`, `enhance` seulement avec LTX ; `negative` (« À éviter ») pas
  avec LTX.
- Le menu de modèle est le même partout ; dans un bloc de tâche il ne montre que les modèles qui savent faire le
  bloc, avec « Choisir pour moi » en tête (= `auto`). Versions de LTX : « Normale » (conseillée, celle d'`auto`),
  « Plus rapide », « Pour entraîner » : laisse `auto`.
- L'écran n'affiche plus de phrase sous les réglages (elles sont en infobulle sur le nom du réglage) : dis toi-même
  à l'utilisateur, dans `mia_say`, ce que ton choix change.

## Calculs
- Chaque bloc a **un seul bouton « Générer »** à l'écran (depuis le 28/10) : `mia_run` sans mode
  calcule ses réglages tels quels ; ce sont eux (définition, durée, rendu) qui décident du temps, affiché à côté du
  bouton. **Attention à « Rendu »** : un bloc LTX laissé sur Esquisse (`render:"draft"`) ne calcule que l'aperçu
  (le DÉBUT du plan, ~2 s, en petit), avec le bouton comme avec `mia_run` sans mode. Pour le plan entier :
  `mia_set_params {render:"normal"}` ou `mia_run {mode:"final"}`. `mode:"preview"` demande le même aperçu sans
  toucher au réglage. Un aperçu bon ne garantit pas le final : un plan en final, regardé, avant les autres.
- `mia_run` calcule aussi l'amont périmé. Un bloc en aval prend la **version courante** de l'amont : étoile ›
  dernier rendu final › dernier aperçu ; sans version, l'amont est calculé avec ses réglages
  tels quels (`final`), même depuis Finition, Son ou Exporter ; en aperçu seulement si tu demandes `preview`. (Pas d'outil pour épingler : l'utilisateur met l'étoile.)
- Lourds (GPU, verrou partagé, un seul à la fois) : tous les blocs IA + `finish`, `composite`, `cutout`.
  Légers : `frame`, `trim`, `resize`, `sequence`, `sound`, `looks`, `export`. Un job peut attendre le GPU
  (`waiting-gpu`, `waitingFor` = qui le tient) : ne force rien, préviens l'utilisateur.
- Durées (rendu final 1080p, PC d’essai, pour 5 s) : Animer une image et Vidéo depuis un texte ≈ 4 à 7 min, Vidéo
  guidée ≈ 9 min, Rendre photoréaliste ≈ 11 min, Animer un personnage ≈ 14 min. Donne l'heure de fin prévue (« fin vers 20 h 45 »,
  depuis `etaS`) et ne reste jamais muet plus de 5 minutes.

## Regarder et montrer
- `mia_get_output` donne les chemins : ouvre les PNG ; pour une vidéo, regarde le `poster` ou extrais des images
  avec un bloc **Extraire une image** (`frame`, léger, `at` = n° d'image) à plusieurs moments.
- `mia_snapshot` pour vérifier la mise en page. Montre à l'utilisateur ce que tu as regardé, avec la liste
  honnête des défauts vus ; `mia_focus` + `mia_say` pour lui montrer le bloc dans Mia.

## Le feu vert d'abord (depuis le 17/11)
Rien ne bouge dans Mia sans le clic de l'utilisateur.
1. **Lis d'abord** (libre) : `mia_status`, `mia_catalog`, `mia_list_projects`, `mia_get_board`.
2. **`mia_request {title, summary, steps, runs}`** avant toute action qui modifie Mia, une fois par chose demandée :
   une carte « Claude attend ton feu vert » apparaît dans Mia. `title` = la demande en quelques mots, `summary` = une
   phrase simple (combien de fichiers, de blocs), `steps` = lignes courtes pour « Détail », `runs` = nombre de
   calculs que tu proposeras. Réponse : `accepted` (agis), `declined` (n'agis pas), `pending` (pas encore répondu :
   dis-lui que tu attends son feu vert dans Mia, puis rappelle avec `requestId`).
3. Sans feu vert, les outils qui modifient répondent « appelle d'abord mia_request » : fais-le, ne contourne pas.
4. **`mia_run` ne lance plus les calculs lourds ou payants** : il les propose dans sa liste « À générer »
   (`awaitingUser: true`). C'est lui qui coche et démarre. Ne relance pas, n'attends pas : dis-lui que c'est prêt à
   cocher. `mia_pending` dit ce que chaque demande est devenue (`launched` + `jobId` → `mia_wait`). Les calculs
   légers (extraire une image, couper…) partent tout de suite.
5. `mia_pending` → `paused: true` : il a mis les assistants en pause, attends.
6. En parallèle (ci-dessous) : **toi seul** demandes le feu vert, puis tu lances les sous-agents.
Réglage coupé (Réglages → Assistants → « Demander mon feu vert ») : `mia_request` répond `accepted` tout de suite
et `mia_run` lance comme avant.

## Plusieurs à la fois (sous-agents, « as »)
Quand l'utilisateur demande plusieurs plans ou images d'un coup, travaille en parallèle : il voit alors un curseur de
couleur par plan, comme si plusieurs personnes étaient sur la planche.
- **Les appels d'un même assistant s'exécutent l'un après l'autre** : le vrai parallèle, c'est **un sous-agent par
  plan** (outil Agent, tous lancés dans le même message). Sans sous-agents, fais les plans à la suite.
- **Toi d'abord, seul** : `mia_status`, `mia_catalog`, la planche (créée ou ouverte), le choix de la méthode. Puis
  donne à chaque sous-agent : l'id de la planche, son fichier source (chemin complet), la chaîne de blocs et les
  réglages exacts, et **son « as »** (1, 2, 3… ou un nom court comme « Plan 02 »).
- **Chaque sous-agent met son `as` sur tous ses appels** qui l'acceptent (`mia_import_media`, `mia_add_block`,
  `mia_connect`, `mia_set_params`, `mia_run`, `mia_say`…). Curseurs « Claude 1 », « Claude 2 », « Claude · Plan 02 ».
- **Tous sur la même planche** : le premier bloc de chacun ouvre sa propre rangée, la suite se pose avec `near`. Un
  sous-agent n'ouvre ni ne crée de planche et ne lance pas `mia_arrange` (cela changerait la planche des autres).
- **Calculs** : chaque sous-agent lance son `mia_run` puis attend (`mia_wait`). Sur le PC les calculs lourds se
  suivent dans la file ; en ligne ils partent ensemble.
- L'utilisateur choisit dans la barre de titre quel Claude sa caméra suit : n'appelle pas `mia_focus` pendant le
  travail en parallèle.
- À la fin, toi seul (sans `as`) : `mia_add_section` par plan si utile, puis un `mia_say` de bilan.

## Savoir ce qui est ouvert
`mia_status` → `mia.tabs` (planches ouvertes en onglets, `active` = celle à l'écran) et `mia.selection`.
`mia_list_projects` → `open` / `active` sur chaque planche. `mia_get_board` → `selection` (quand l'utilisateur dit
« ce bloc », c'est le plus souvent sa sélection), `inView` (les blocs qu'il a à l'écran) et `tabs`.

## Pièges
- **Les ids sont ceux de la planche ouverte** : après `mia_open_project` / `mia_create_project`, les ids d'une autre
  planche échouent (« Le bloc … n'existe pas sur la planche »). `mia_run` / `mia_wait` / `mia_get_board` acceptent
  `boardId` pour rouvrir la bonne planche.
- Chemins d'import : absolus, existants, côté Windows (`C:\\…`), 64 fichiers au plus par appel. Un dossier ou
  une URL est refusé.
- Le son (Média audio) ne va que dans le bloc **Son** (`sound.audio`).
- Recette : remplis ses Média vides avec `mia_import_media {into}`. Un Média vide sur une entrée **requise** bloque
  le calcul (« Glisse un fichier dans « … » ») ; sur une entrée facultative, il est ignoré.
- LoRA : un LoRA ne sert que sur le modèle pour lequel il a été entraîné (`loraFor` dans `mia_catalog`). Un LoRA
  LTX va sur les blocs LTX (`i2v`, `t2v`, `real`, `guided`) et est **refusé** sur MiniMax, Wan ou Qwen ; un LoRA
  MiniMax (`loraFor:"minimax"`) va sur les blocs MiniMax qui ont le réglage `lora` (animer, texte, guidée,
  prolonger ; pas Références) ; de même pour Wan, Qwen Image Edit, Klein et Qwen-Image 2.1. Le message d'erreur dit
  pour quel modèle le LoRA est fait. Non vérifié à ce jour : un LoRA MiniMax sorti de l'entraîneur de Mia, chargé
  dans un bloc de génération.
- Capacité absente (`capabilities[x] = false`, `missing`) : le bloc ne partira pas ; dis à l'utilisateur ce qui
  manque (il l'installe depuis la bibliothèque de Mia), ne télécharge rien toi-même.
- Ne déplace, renomme, vide ni supprime **jamais** ses planches ou ses blocs sans qu'il le demande ; ne retire
  que tes propres blocs.
- Un message d'erreur de Mia est clair et dit quoi faire (ports compatibles, valeurs permises) : suis-le au lieu
  de deviner.
- Nouveau type de bloc ajouté au code : le serveur MCP lit le catalogue à son démarrage → relancer l'assistant.
- **Ne ferme ni ne relance Mia pendant un calcul ou un entraînement**, et ne le demande pas à l'utilisateur sans
  le prévenir : un calcul en cours dans sa fenêtre est perdu. Le code changé sur le disque ne prend effet qu'au
  démarrage suivant de Mia.
- **MiniMax** donne une belle image et suit bien le mouvement, mais sans LoRA MiniMax du personnage il perd son
  identité (un LoRA LTX ne va pas sur lui) : pour un personnage connu, LTX + son LoRA LTX (voir mia-recettes-video §3).

## Entraîner un LoRA (outils `mia_train_*`)
`mia_train_options` (lecture) → `mia_request {training:true}` → `mia_train_prepare` (chemins absolus, une légende
par image ; décris la scène, jamais les traits fixes du personnage ; ne mets PAS le mot déclencheur, Mia l'ajoute) →
`mia_train_start` (en « Je valide » ce n'est qu'une proposition que l'utilisateur lance) → `mia_train_status` ou un
`mia_train_wait` à la fois. **Un seul entraînement à la fois** ; il dure des heures.

| Base (`base`) | Modèle | Rythme mesuré ici | À savoir |
|---|---|---|---|
| `ltx25` | LTX 2.5 | ≈ 5,8 s par pas | la base des LoRA vidéo de l'utilisateur |
| `qwen21` | Qwen-Image 2.1 | ≈ 13,5 s par pas (lot de 2) | LoRA d'images |
| `minimaxh3` | MiniMax H3 | ≈ 4 s par pas (images en 768, rang 16) | voir ci-dessous |

Avec `minimaxh3` :
- la **préparation** lit chaque image avec un gros lecteur de texte AVANT le pas 1 : environ 30 à 35 min pour 130
  images, journal presque muet. C'est normal : ne l'arrête pas, ne le relance pas ;
- **aucun aperçu** pendant l'entraînement (`sampleEvery` 0, jamais essayé : ne l'active pas) ;
- la mémoire du PC est **presque pleine** : rien d'autre ne doit calculer pendant ce temps (Mia libère le moteur
  avant de commencer) ; préviens l'utilisateur ;
- une LoRA MiniMax faite dans Mia n'a pas encore été comparée à la LoRA LTX : ne promets pas qu'elle est meilleure.
Une base qui n'est pas prête dit pourquoi (`ready:false`, `why`, `missing`).

## Sans MCP (secours)
Le pont local de Mia : `%APPDATA%\Mia\data\bridge.json` = `{port, token, pid}` (127.0.0.1 seulement, effacé à la
fermeture). `POST http://127.0.0.1:<port>/call`, en-tête `Authorization: Bearer <token>`, corps
`{"method":"add_block","params":{…},"client":"Claude"}` → `{ok, result}` / `{ok:false, error}`. Méthode = nom
de l'outil sans `mia_` (`status`, `catalog`, `create_project`, `run`, `wait`…). Ou lancer
`node <Mia>\mcp\mia-mcp.js` comme client stdio. Mode d'emploi : `mcp/README.md` de Mia.

## Bloc Modèle : un bloc par modèle, sur le PC ou en ligne (depuis le 24/10)
- `mia_add_block {type:"gen", params:{model:"fam:minimax"}}` pose un bloc au nom du modèle (« MiniMax H3 »).
  Familles du PC : `fam:ltx`, `fam:minimax`, `fam:wan`, `fam:qwen` (ou l'id d'une variante de l'inventaire) ;
  en ligne (Higgsfield, **payant**) : `hf:seedance-2-5`, `hf:kling-3-0`, `hf:minimax-h3`… — `mia_catalog {type:"gen"}`
  les donne toutes (`choices` : ce qu'elles font, leurs entrées et maximums, leurs réglages `hf.*`).
- Ses entrées sont celles de la famille ; **ce qui est branché décide de ce qu'il fait** : rien → vidéo depuis le
  texte ; `start` (+ `end`) → animer une image ; `refs` / `refVideos` / `refAudios` → références (citées « Image 1 »,
  « Vidéo 2 » dans la consigne) ; `guide` → vidéo guidée ; `video` (rendu 3D) → photoréaliste ; `character` +
  `motion` → faire jouer un personnage ; une `video` dans MiniMax → la prolonger. Deux façons qui vont aussi
  bien : `params.workflow` choisit (`mia_get_board` → `model.otherWays`).
- **Lis `mia_catalog {type:"gen"}` une fois** : `params[model].choices[].ways` donne, pour chaque modèle, chaque façon
  de faire avec `needs` (à brancher), `needsOneOf`, `takes` (entrées et combien), `settings` (ses réglages) et
  `trial` (« à essayer »). `howItWorks` résume la règle. Les réglages hors de la façon choisie sont ignorés.
- **À l'écran, un bloc Modèle vide n'impose rien** (depuis le 25/10) : LTX, MiniMax et la plupart des modèles en
  ligne montrent la Consigne et une ligne « Partir de : » (un bouton par point de départ : image de début,
  références, rendu 3D, vidéo guide, fiche…). Wan et Qwen, qui ne font qu'une chose, montrent leurs entrées. Tu ne
  cliques pas ces boutons : tu relies le port.
- **Relie en nommant le port** (`mia_connect … to:{node, port:"keys"}`) : c'est le port qui décide. Toutes les
  entrées du modèle se branchent, même celles que l'interface range derrière « Partir de » ou « + Ajouter » (le fil
  les montre). Sans port, le fil va à l'entrée principale tant qu'elle a de la place (MiniMax : `refs`, aussi pour la
  2e et la 3e image ; LTX : `start`), puis à une entrée qui sert seule (un son dans MiniMax → `audio`, le son à
  suivre). Un modèle qui ne sait pas partir de la consigne (Genjutsu, en ligne) montre ce qui lui manque.
  Une entrée multiple numérote ses fils dans l'ordre vertical des blocs sources (le plus haut = 1).
- **Une entrée seule qui a besoin d'une autre bloque le bloc** (image de fin, images-clés ou fiche sans image de début
  sur LTX…) : il affiche « Il manque pour « … » : … » et ne part plus du texte en silence. Branche ce qui manque.
- **Vérifie avec `mia_get_board`** : chaque bloc Modèle a `model` = {family, does, workflow, otherWays, uses (ce
  qu'il prend de ce qui est branché), connect (ce qui manque), ignored (branché mais pas pris), trial, startFrom (bloc
  vide : ses points de départ, port et ce qu'il ferait)}. `does` doit être ce que tu voulais avant de lancer.
- Ce que savent les modèles du PC (entrées du bloc Modèle) :
  - **LTX 2.5** : `start` (+ `end`, + `keys` jusqu'à 4 images-clés réparties à intervalles égaux entre début et
    fin, + `sheet`) → animer ; rien → depuis le texte ; `guide` (+ `start`, qui sert de look) → guidée ; `video`
    (rendu 3D, + `start` comme look) → photoréaliste ; `sheet` seule → vidéo depuis une fiche personnage (à
    essayer). LTX ne mélange PAS plusieurs références séparées : c'est MiniMax.
    Images-clés : **même cadrage que l'image de début** (cadrée autrement, le plan coupe vers elle).
  - **MiniMax H3** (15 s, 24 i/s, `resolution` jusqu'à `768`) : `refs` (9 images) / `refVideos` (3) /
    `refAudios` (3 sons) → références, citées « Image 1 », « Vidéo 2 », « Son 1 » (les sons comptés à part) ;
    `start`/`end`/`keys` + `audio` (un son à suivre : la vidéo se cale dessus) → animer ; `keys` ou `audio` sans
    image → depuis le texte ; `guide` → guidée ; `video` → **prolonger** (le résultat est la vidéo entière, rallongée
    de `duration` secondes).
  - **Wan Animate 2** : `character` + `motion` ; réglages `motionFidelity` (« Fidélité au geste ») et `likeness`
    (« Ressemblance »), 0 à 2, 1 = normal.
  - **Qwen Image Edit** : `image` + `ref` (jusqu'à 2 images d'appui) ; la consigne les cite « image 2 », « image 3 »
    (l'image à retoucher est l'image 1).
  - **FLUX.2 Klein 9B** (`fam:klein`) : rien → une image depuis la consigne (`format`, `resolution` 1024 = 1K ou
    1440 = 1,5K), en quelques secondes ; `image` → la retouche en gardant son cadrage. **Qwen-Image 2.1 Turbo**
    (`fam:qwen21`) : une image depuis la consigne, très bon pour les textes écrits dans l'image (jusqu'à 2048 = 2K) ;
    une image branchée sur `layout` (« Cadrage ») lui fait garder sa composition (sa profondeur), la LoRA gardant son
    style (`layoutFollow` : `strict`, `balanced` par défaut, `loose`) ; le format suit alors cette image. Une LoRA
    peut avoir des conseils (`advice`) et une force conseillée (`strength`) dans `mia_catalog` : suis-les.
    **Retoucher une zone** (Qwen 2.1) : l'image sur `image` et un bloc **Masque** (`mask`, son entrée `image` =
    la même image) sur `mask`. La zone se peint dans Mia (bouton « Dessiner la zone » du Masque) : tu ne peux pas
    peindre, demande-le à l'utilisateur, ou mets dans `drawing` le chemin absolu d'un PNG noir et blanc que tu as fait
    (blanc = la zone ; `mode` `change` / `protect`, `feather` en px). Seule la zone est recalculée
    (`zoneStrength` 0,3 à 1, 0,7 par défaut) et recollée : le reste reste identique au pixel ; une zone de moins
    de 300 px est zoomée toute seule. Recette `retouch-zone`.
    Pour faire apparaître un objet absent (une épave dans la mer) : `zoneStrength` 0,9 à 1 et une consigne qui
    décrit l'objet (« an old wooden shipwreck… », pas « add a boat ») ; à 0,7 la zone garde trop de l'image.
    **Réécrire en anglais** (Consigne, `params.rewrite: true`) : avant le calcul, le lecteur de consignes de Qwen
    (sur ce PC) corrige les fautes, traduit et décrit dans l'ordre (sujet, décor, fond, lumière, ce qu'on ne
    veut pas). Le texte compris est une version de la Consigne, refaite seulement quand le texte change :
    `mia_run` sur la Consigne le fait tout de suite, `mia_get_output` le donne (`rewritten`). Le mot déclencheur
    de la LoRA reste ajouté par le bloc image. **4 variantes** : `mia_run {nodeId, variants: 4}` sur un bloc
    Modèle qui fait des images sur ce PC → 4 versions à graines différentes (`jobIds`, `seeds`) ; l'utilisateur met
    l'étoile sur celle à garder ; `mia_wait` sur le dernier `jobId`.
    Licences non commerciales (essais, projets perso) : dis-le. Une LoRA n'est proposée que sur le modèle pour lequel
    elle a été entraînée (une LoRA Klein 9B sur Klein, une LoRA Qwen-Image 2.1 sur Qwen 2.1, jamais l'une sur l'autre).
- **« À essayer » (`trial`)** : images-clés de LTX, son à suivre, sons de référence, 768p n'ont
  pas encore été validés à l'œil au labo (prolonger et images-clés de MiniMax : validés le 24/10). Utilise-les quand on te le demande, dis-le, et fais juger
  le résultat à l'œil (côte à côte avec la source).
- Un modèle en ligne ne se lance **que si l'utilisateur l'a demandé** (crédits) ; son compte se relie dans Réglages →
  Comptes en ligne (jamais par l'assistant : la clé ne passe pas par toi). Un bloc en ligne n'a qu'un bouton
  « Générer » (ses réglages tels quels) et affiche son prix, donné par Higgsfield ; « + Bloc » montre « dès … $ ».
  `mia_run` le lance en `final` par défaut ; `mode: "preview"` (plus petite résolution, durée la plus courte, moins
  cher) seulement si l'utilisateur veut un essai.
