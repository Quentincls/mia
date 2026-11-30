---
name: mia-recettes-video
description: Des méthodes de vidéo IA locale éprouvées, traduites en chaînes de blocs Mia avec les bons réglages - LTX + LoRA (Animer une image), Rendre photoréaliste un rendu 3D (Unreal, Blender), Vidéo guidée, Vidéo à partir de références (MiniMax), Animer un personnage (Wan Animate 2), Finition et looks, Son, montage, passes (profondeur, détourage). À utiliser pour choisir QUELLE méthode et QUELS blocs/réglages proposer pour un plan, avant de construire une planche ; à combiner avec mia-piloter pour la poser.
---

# Recettes vidéo dans Mia

Principe : **l'IA repeint, la 3D garde le contrôle** (cadrage, caméra et timing viennent du rendu Unreal ou
Blender). On juge à l'œil, en côte à côte avec la source, et sur l'écran où le film sera vu.

## Règles qui valent pour toutes les recettes
1. **Plan d'abord** : en 5-10 lignes, quelle méthode pour quel passage ; le faire valider par l'utilisateur. Une
   recette déjà validée se réapplique telle quelle. **Une seule méthode par passage** (changer en cours = saut
   visible).
2. **Aperçu avant rendu final** : `mia_run {mode:"preview"}`, ou le réglage « Rendu : Esquisse » du bloc (LTX :
   `render:"draft"`) : seulement le DÉBUT du plan (~2 s), en petite définition, en 1 à 2 min. Plusieurs graines
   (`seed`) si le résultat hésite. **Un aperçu bon ne garantit pas le final** (27/11 : aperçus 544p bons, finaux 1080p
   ratés) : rendre **UN plan en final**, le regarder image par image, puis seulement lancer les autres. Remettre
   « Rendu : Normal » (ou passer `mode:"final"`) avant un rendu entier : un bloc laissé sur Esquisse ne calcule
   que l'aperçu.
3. **Une clé sur la PREMIÈRE image** de chaque génération (image de début, image de look, image de départ) ; sinon
   le début est improvisé. Une seule clé de visage (plusieurs = le visage « morphe »).
4. **Pas de flou de mouvement** dans ce qu'on donne à l'IA (elle « bouillonne ») ; Mia n'en remet pas (aucune passe
   de mouvement) : à ajouter au montage si besoin.
5. **Image de fin** pour placer l'action : le texte seul ne la place pas.
6. **Jamais de fondu enchaîné** entre deux générations ou entre une génération et le décor (double exposition) :
   coupe franche ou passage au noir.
7. **Contrôler avant de montrer** : bloc Comparer A/B (source ↔ résultat), images consécutives autour des
   raccords (bloc Extraire une image), liste honnête des défauts. Rien de présenté comme sûr sans l'avoir vu.
8. Parler simplement : « repeinte de ton rendu », « génération guidée par la profondeur », jamais « méthode C »,
   « IC-LoRA », « Union ». Pour un envoi sur téléphone : Exporter en `phone` (< 30 Mo).
9. Un défaut ? Trouver l'étape qui le crée (rendu 3D, IA brute, finition, montage) avant de régénérer ; un seul
   réglage changé à la fois. Mia garde chaque version (v1, v2…) : ne rien supprimer, dire laquelle étoiler.

## Quelle méthode ?
| Ce que l'utilisateur a / veut | Bloc Mia (`type`) |
|---|---|
| Un rendu 3D animé à rendre « filmé », caméra et timing gardés | Rendre photoréaliste (`real`) |
| Un blockout / une vidéo dont on garde formes et mouvement, mais tout réinventer (matières, jeu) | Vidéo guidée (`guided`) |
| Une image clé à animer (élément, plan simple) | Animer une image (`i2v`) |
| Rien qu'une description (vague sur un écran, élément) | Vidéo depuis un texte (`t2v`) |
| Plusieurs références (personnage + objet + lieu) dans un plan inventé | Vidéo à partir de références (`ref2v`) |
| Son personnage (une image) qui rejoue une vidéo (selfie, mannequin) | Animer un personnage (`perform`) |
| Retoucher une image vite, en local | Retoucher une image (`edit`) ; une clé retouchée dans un autre outil s'importe aussi |
| Couleur, grain, look film | Essayer des looks (`looks`) puis Finition (`finish`) |
| Musique, bruitage | Son (`sound`) |
| Montage, export | Assembler (`sequence`), Couper (`trim`), Exporter (`export`) |

## 1. Rendre photoréaliste un rendu 3D (`real`)
Recette prête : `unreal-to-real`. Chaîne : Média (rendu) → Extraire une image (`at:0`) → Retoucher une image →
`real.look` ; Média → `real.video` ; `real` → Comparer A/B (`a` = rendu) → Exporter (`format:"phone"`).
- Source : la passe **Lumière seule** (Lighting Only), **sans motion blur**. L'image 0 des ProRes d'Unreal est
  souvent fausse → réglage avancé du Média `skipFirst:true`.
- Look : l'image 0 retouchée. La meilleure = une clé retouchée avec soin et importée (même cadrage et même format
  que l'image 0 : Mia la remplit au centre, elle ne recale pas une retouche décalée). Retoucher une image (`edit`,
  `speed:"fast"`) pour itérer.
- Réglages : `prompt` court en anglais (« photoreal, cinematic, natural skin… »), `keepBlacks:true` (l'IA rallume
  les noirs), `lora` du personnage si son visage est grand, `loraStrength:1`.
- Aperçu (« Rendu : Esquisse ») : 544 px, 49 premières images (~2 min). Final : taille source (≤ 1920), fenêtres de
  97 images raccordées à l'image la plus ressemblante, ≈ 11 min pour 5 s.
- `passes` (« Affinage », Avancé) : laisser `auto` = **une passe**, la recette validée sur les rendus 3D. `2`
  (Double) essayé le 27/11 sur un plan : objets un peu plus nets, mais les couleurs bougent (nuages qui virent au
  rose) : pas retenu.
- Pièges : recopie un mesh faible (visage carré, cheveux « spaghettis ») → personnage au mesh pauvre : Vidéo
  guidée + LoRA, ou Animer un personnage ; rien ne bouge au vent si rien ne bouge en 3D (animer dans la 3D) ;
  ce qui n'existe pas en 3D (lunettes, frange) est inventé et dérive ; un survol aérien ou une surface d'eau
  « tremble » de partout : préférer une autre méthode.

### Un humain qui bouge dans le plan
- Méthode qui marche : **blockout crédible repeint en UNE passe** : vrai corps humain habillé en volumes,
  mouvement de capture (ou texte → mouvement) pieds au sol, blockout **éclairé comme le look voulu** ; puis Rendre
  photoréaliste sur tout le plan (décor + personnage) avec la clé et le LoRA. Lumière, ombres, contact et
  occultation viennent de la 3D.
- Visage petit (30-40 px) : aucun LoRA ne le sauve (LTX travaille 32× plus petit) → le générer **grand** (2e caméra
  serrée sur lui) ; identité prioritaire → Animer un personnage.
- Recoller un personnage généré à part (Détourer + Superposer) = effet « autocollant » (pas d'ombre, lumière de
  face) : seulement en secours.

## 2. Animer une image avec LTX + LoRA (`i2v`)
Recette : `animate-image`. Média → `start` (requis) ; Média → `end` (conseillé) ; Consigne → `prompt`.
- `duration` 2-15 s (5 ; LTX 10 s au plus, MiniMax H3 15 s : le moteur ramène à la limite du modèle), `format` (`auto` = comme l'image, `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`),
  `resolution` `540`/`720`/`1080` (côté court, rendu final seulement), avancé `fps` 24/25/30, `seed`.
- `lora` = un personnage ou un lieu de l'utilisateur (par exemple `mon_perso`, déclencheur « mnprs woman ») ; le
  mot déclencheur est ajouté en tête de la consigne. Le LoRA aide l'identité **quand le visage est grand** ; il ne
  sauve pas un petit visage ; pas de LoRA visage sur un travelling vers l'œil guidé par des clés.
- `sheet` (Fiche de référence) : planche du personnage (plusieurs vues), LTX s'en inspire tout le plan ; ignorée
  avec MiniMax.
- `model` : `auto` = LTX 2.5 ; « MiniMax H3 » (début + fin, 24 i/s ; licence **R&D seulement**, Mia l'indique :
  pas pour un travail payé ; un LoRA LTX est refusé sur lui). Durées : LTX, aperçu ≈ 1 min, final ≈ 7 min pour 5 s en
  1080p ; MiniMax (768p au plus), ≈ 10 min pour 5 s en 1344 × 768 (Rendu : Normal).
- MiniMax dans Animer une image : très belle image et bon mouvement, mais il **perd l'identité du visage** sans
  LoRA MiniMax du personnage. Pour un personnage connu : LTX + son LoRA.
- « Rendu » : avec LTX `render` `normal` / `draft` (Esquisse = aperçu) ; avec MiniMax `h3mode` `draft` / `fast` /
  `standard` (Normal) et l'interrupteur `pika` (Style Pika), voir §11.
- `passes` (« Affinage », Avancé, LTX) : `auto` = une passe, deux seulement si une image de fin ou des images-clés
  sont branchées. Double sans image de fin essayé le 27/11 en 1080p : même netteté, pas de gain : laisser `auto`.
- `enhance` (« Enrichir la consigne », LTX) : **masqué à l'écran depuis le 30/11**, toujours accepté par
  `mia_set_params`. Essai du 25/10 : le lecteur de texte compressé du PC réécrivait la consigne en charabia. À
  réessayer avec le lecteur de texte non compressé ; d'ici là, le laisser éteint. Si on l'active quand même, LIRE
  la consigne réécrite dans les notes de la version avant de juger la vidéo, et dire à l'utilisateur que l'écran
  ne montre pas ce réglage.
- Consigne : sujet + action + caméra (« static locked-off camera », « no cuts, no text ») + lumière +
  « photoreal, cinematic ».
- Piège : la clé de fin LTX peut figer les ~0,8 dernière seconde : regarder la fin.
- `t2v` (texte seul) : mêmes réglages, `prompt` requis. `passes` `auto` = **Double** depuis le 27/11 (deux essais
  côte à côte en 1080p : image plus détaillée, scène plus riche et plus conforme, ≈ 4 min au lieu de 6 pour 5 s) ;
  `1` (Simple) = l'ancienne méthode. `negative` (« À éviter ») : sans effet avec LTX, masqué à l'écran.

## 3. Vidéo guidée (`guided`) — recette « block out → vidéo » validée le 27/11
Entrées : `guide` (vidéo, requis : block out, rendu, ou sortie d'un bloc Profondeur), `look` (Image de début = la
1re image du plan, elle donne le look), `mask` (Zone libre : blanc = l'IA invente, noir = elle suit), `prompt`
(requis).

**La recette qui a marché** (8 plans, mannequins Blender → personnages filmés, LTX 2.5 + LoRA du personnage) :
1. Le block out découpé plan par plan (bloc Couper), sans flou de mouvement.
2. Pour chaque plan, une **clé** = l'image de début : une image faite à part, **au même cadrage que la 1re image du
   block out**, personnages finis, sur un fond **gris moyen neutre et uni** (pas noir quand un personnage est en
   noir). ChatGPT Images a donné les meilleures clés ; Qwen Image Edit sans LoRA a donné un mauvais cadrage et un
   autre visage. Elle va dans `look`.
3. `follow:"depth"` (« Les volumes »), `strength:0.75` (« Coller au guide », Avancé), `lora` du personnage,
   `resolution:"1080"`, `passes:"auto"`.
4. Un aperçu (« Rendu : Esquisse »), puis **UN plan en final**, regardé image par image ; les autres ensuite.

Réglages :
- `follow` (« Ce que Mia garde du guide ») : `depth` = « Les volumes » (volumes + caméra, l'IA invente les
  détails : le bon choix le plus souvent) ; `edges` = « Les volumes et les traits » (si le guide est déjà détaillé).
- `strength` (« Coller au guide », Avancé) 0,3-1,5, 1 = normal. 0,75 avec un mannequin : l'IA a la place de faire
  un vrai corps.
- `passes` (« Affinage », Avancé) : `auto` = **deux étapes** en rendu final depuis le 27/11 (recette officielle
  LTX : formes et mouvement en demi-définition, puis ×2 et affinage). En une passe (`1`), le 1080p recopiait les
  volumes du mannequin (cou en cylindre, corps en bloc gris). Avec une Zone libre branchée : une passe.
- `render` (« Rendu ») : `normal` / `draft` (Esquisse = aperçu 544 px, 49 images). `resolution` 540/720/1080.
- `model` : `auto` = LTX. MiniMax H3 suit bien le mouvement mais **perd l'identité du personnage** sans LoRA
  MiniMax de ce personnage (un LoRA LTX est refusé sur lui ; l'entraînement MiniMax existe dans Mia depuis le 27/11,
  aucun LoRA MiniMax de personnage n'a encore été essayé ici) ; son masque est ignoré.

Leçons (27/11) :
- **L'IA recopie tout volume du block out.** Ne rien y laisser qui ne doit pas se voir tel quel : pas de flammes en
  volumes, pas d'yeux en boule, pas de socle. Ce qui n'est pas dans le guide, la clé et la consigne l'apportent.
- La profondeur ne porte **aucune lumière** : sans image de début, la lumière pompe et le décor s'invente.
- Défauts qui restent en deux étapes : image un peu douce, fond uni légèrement marbré, parfois de petites taches
  sombres dans le fond en fin de tranche (regarder les dernières images, surtout les coins).
- Pas de squelette / pose dans Mia. Final ≈ 9 min pour 5 s en 1080p (tranches de 97 images).

## 4. Vidéo à partir de références (`ref2v`, MiniMax H3)
- `refs` : jusqu'à **9 images** (requis), `refVideos` : jusqu'à **3 vidéos** de 2 à 15 s (mouvement, ambiance,
  voix). Numérotées dans l'ordre des fils = ordre vertical des blocs sources.
- `prompt` (requis) cite « Image 1 », « Vidéo 2 »… (Mia traduit pour le modèle). `format`, `resolution`
  `540`/`720`/`768` (768 = la taille native de MiniMax, à essayer : mémoire), avancé `fidelity` `match`/`max`.
  24 i/s. Aperçu ≈ 2 min ; final ≈ 6 min pour 5 s.
- `refAudios` : jusqu'à **3 sons** (voix, musique, bruitage ; 15 s au plus), cités « Son 1 »… (à essayer). Le son
  d'une vidéo de référence est déjà pris avec elle.
- Licence du modèle : R&D seulement (comme MiniMax H3 dans Animer une image).

## 5. Animer un personnage (`perform`, Wan Animate 2)
Recette : `character-performance`. `character` (une image, requis) + `motion` (vidéo, requis) + `prompt`
(Consigne).
- Meilleure identité à ce jour (même visage du début à la fin). Image de référence idéale : le personnage **dans
  son décor**. Vidéo : quelqu'un filmé au téléphone, ou le mannequin du blockout **en cadre serré** (un petit
  personnage dans un plan large n'a pas les pixels pour un visage : le générer grand).
- Mia passe le mouvement à 16 i/s (cadence de Wan) ; **le résultat reste à 16 i/s** (pas d'interpolation
  d'images dans Mia). Aperçu 480p, 3 premières secondes (~4 min) ; final 720×1280, ~14 min par 5 s, 30 s au plus.
- Limites : fond inventé et lumière de face → recomposer (Détourer sur SON image + Superposer) ou demander le
  contre-jour ; sortie ~720p. LoRA : seulement un LoRA Wan (un LoRA LTX est refusé).
- Avancé : `motionFidelity` (« Fidélité au geste », 0-2, 1 = normal : plus haut = colle au geste) et `likeness`
  (« Ressemblance », 0-2 : plus bas = la consigne peut changer son allure).

## 6. Finition et looks
1. **Essayer des looks** (`looks`, léger, quelques secondes) : une image (`at` = n° d'image) passée par chaque
   look, en planche contact. On choisit à l'œil.
2. **Finition** (`finish`, GPU, quelques secondes par plan, son gardé) : `look` = `etalo-doux`, `etalo-nuit`,
   `pellicule-chaude`, `pellicule-froide`, `sans-blanchiment`, `crepuscule`, `nb-argentique`, `none`, ou `file` +
   `lutFile` (ta propre LUT .cube). `lutStrength` 0-150 (100), `grain` 0-6 (**2** : discret), `vignette` 0-30
   (**6**) ; avancé `warm` (garder les rouges saturés), `film` (optique de cinéma : courbe douce, léger halo,
   franges).
- Même look sur tous les plans d'un film. Finition **après** le rendu final de la génération, avant Son/Exporter.

## 7. Son (`sound`, léger)
Média audio → `audio` ; vidéo → `video`. `mode` `mix` (garder le son d'origine, `origVolume`) ou `replace` ;
`volume` 0-200 % ; `fadeIn` / `fadeOut` (0,5 s) ; `loop` (ambiance courte) ; `fit` (couper à la fin de la
vidéo, sinon la dernière image tient) ; avancé `start` (image de départ), `level` (égaliser à RMS −20 dB, activé).

## 8. Montage et livraison
- **Couper** (`trim`) : `start` / `end` en n° d'image (0 = première, −1 = dernière, incluses).
- **Assembler** (`sequence`) : `clips` dans l'ordre vertical des blocs ; `transition` `cut` ou `black` (jamais de
  fondu enchaîné). Tout est ramené au format et à la cadence du **premier** clip.
- **Exporter** (`export`) → dossier `A_regarder\` de la planche : `mp4` (haute qualité), `phone` (< 30 Mo),
  `png` (suite d'images pour une vidéo) ; `name` facultatif, jamais d'écrasement.
- Raccord entre deux générations : la suivante **part de la dernière image** de la précédente (Extraire une image
  `at:-1` → image de début), puis coupe nette vérifiée image par image.

## 9. Passes et outils
- **Profondeur** (`depth`) : Video Depth Anything Small (clair = proche, stable), `detail` `fast`/`fine`, avancé
  `invert`. Sert aussi de guide à la Vidéo guidée.
- **Détourer** (`cutout`, BiRefNet) : sorties `mask` et `cut` ; `background` `black`/`green`/`alpha`
  (PNG / WebM transparents), `feather`, `grow`. Détourer sur l'image générée elle-même, pas avec un masque 3D élargi.
- **Superposer** (`composite`) : `bg`, `fg`, `mask` (sinon la transparence du calque) ; `feather`, `match`
  (accorder les couleurs au fond).
- **Agrandir** (`upscale`, SeedVR2) : `target` `1440`/`2160` ; utile pour sortir du 720p de Wan ; décevant sur les
  visages (lisse à 1080, durcit à 1440).
- **Redimensionner** (`resize`) : jamais de changement de cadence (pas d'images répétées).
- **Comparer A/B** (`compare`, `mode` `slider`/`side`/`diff`) : systématique, source en A.

## 10. Nouveautés du bloc Modèle (24/10 ; « à essayer » sauf prolonger et images-clés MiniMax, validés)
Toutes passent par un bloc Modèle (`type:"gen"`, voir mia-piloter) ; le moteur les note dans le résultat.
- **Images-clés** (`keys`, LTX et MiniMax, jusqu'à 4) : des images par où le plan passe entre le début et la fin,
  réparties à intervalles égaux dans l'ordre vertical des fils. Pour tenir une action longue sans dériver.
  **Même cadrage que l'image de début** : essai GPU du 24/10 (MiniMax), une image-clé cadrée autrement fait couper
  le plan vers elle ; au même cadrage, le plan reste continu et passe par la pose (≈ 6 min pour 5 s).
- **Son à suivre** (`audio`, MiniMax) : une voix ou une musique sur laquelle la vidéo se cale (lèvres, rythme).
- **Prolonger une vidéo** (`video` dans MiniMax) : reprend les ~1,6 s de fin (et leur son) et continue le plan de
  `duration` secondes ; le résultat est la vidéo entière. La consigne dit ce qui se passe ensuite. Essai GPU du
  24/10 : raccord invisible, son continu (≈ 9 min pour 3 s + 4 s).
- **LTX en deux temps (`passes`, « Affinage »)** : jugé au cas par cas, essais côte à côte du 27/11 en 1080p.
  Gardé par défaut : Vidéo guidée (indispensable) et Vidéo depuis un texte (plus détaillé et plus rapide). Pas
  gardé : Animer une image sans image de fin (pas de gain) et Rendre photoréaliste (couleurs qui bougent). Voir le
  tableau du §12.
- **Images depuis un texte (Qwen-Image 2.1 Turbo, FLUX.2 Klein 9B)** : avec une LoRA de style, image finale = **1K**
  (ex. 832×1024) puis **Agrandir** (SeedVR2 7B, petit côté 2048) : le 2K direct de Qwen 2.1 fait plus « IA » (essai
  côte à côte, 25/10). Composition imposée (Qwen 2.1) : brancher l'image sur **Cadrage** (sa profondeur
  tient la composition, la LoRA garde son style) ; repartir de l'image elle-même efface le style de la LoRA. Suivre les
  conseils de force de la LoRA (`advice` / `strength` dans `mia_catalog`).
- **Corriger un détail d'une image (Qwen-Image 2.1, « Retoucher une zone »)** : recette `retouch-zone` (Média →
  Masque → Modèle Qwen-Image 2.1 → Comparer). L'utilisateur peint la zone ; la consigne dit ce qu'il faut y mettre, LoRA
  comprise. Ampleur 0,6 à 0,75 (0,7 par défaut) ; le reste de l'image ne change pas d'un pixel. Une petite zone
  (pieds, mains, un œil) est calculée dans une fenêtre zoomée en 1024 : inutile de l'agrandir soi-même.
  Ajouter un objet absent : ampleur 0,9 à 1 et une consigne qui le décrit (pas « add … ») ; 0,6 à 0,75 corrige
  ce qui est déjà là (à confirmer à l'œil, 26/10).
- **Consigne en français, avec des fautes, et LoRA de style (Qwen 2.1, Klein)** : cocher « Réécrire en anglais » sur
  la Consigne (le lecteur de Qwen corrige, traduit, met « no people » s'il n'y a personne). Essai du 26/10 hors Mia :
  la même idée en anglais clair a donné bien mieux qu'en français fautif (sépia, orque absente, personnages
  inventés). Puis « 4 variantes » (4 graines) et l'utilisateur choisit à l'étoile.
- **LTX « Enrichir la consigne »** (`enhance`) : **pas gardé, masqué à l'écran** (30/11). Essai GPU du 25/10 : le
  lecteur de texte compressé du PC réécrivait la consigne en charabia et la vidéo partait de ce charabia. À
  réessayer avec le lecteur de texte non compressé.
- **Qwen Image Edit** : jusqu'à 2 images d'appui (`ref`), citées « image 2 », « image 3 ».
- **LTX « Vidéo depuis une fiche personnage »** (`sheet` seule, à essayer) : une image qui réunit le personnage,
  ses tenues, ses objets ou le lieu ; la consigne désigne chaque élément par sa place (« l'homme à gauche »). Gabarit
  officiel Ingredients ; au labo, visage moyen (moins bon que Wan Animate 2). Pour des références séparées, MiniMax.
- **Recette « Vidéo à partir de mes références »** : 2 Médias (Personnage = Image 1, Lieu = Image 2) + une Consigne
  qui les cite + « Vidéo à partir de références » (MiniMax).
- **MiniMax 768p** : la taille native (1344 × 768) au lieu de 704 px ; si la mémoire manque, revenir en 720p.

## 11. Aller plus vite avec MiniMax, ou suivre précisément une action avec PAN 2 (25/11)

- **Rendu** de MiniMax (`h3mode`, « Animer une image », « Vidéo depuis un texte » et bloc Modèle) : `draft`
  (Esquisse, 2 étapes) pour chercher le mouvement et le cadrage, `fast` (Rapide, 4 étapes) pour un plan presque
  final, `standard` (Normal, 8 étapes) pour le rendu final. Le style de Pika H3 Flex est un interrupteur à part :
  `pika:true` (« Style Pika », 6 étapes, remplace « Rendu » tant qu'il est allumé). Sur le PC d’essai, 5 s en
  704 × 1248 : 143 s, 267 s, 487 s et 354 s ; en 1344 × 768, Normal ≈ 10 min. La démarche conseillée : plusieurs
  Esquisses (graines différentes), puis la meilleure en Normal. Avec peu d'étapes, le son peut être moins bon.
  Prolonger une vidéo, Références et Vidéo guidée n'ont pas de « Rendu ».
  Essais du 27/11 (animer, 1344 × 768) : 20 étapes sans la version rapide = même image, deux fois plus long ; la
  version rapide « 768p » = fond qui change de couleur. « Normal » reste le mieux connu.
- **PAN 2** (`fam:pan2`, bloc Modèle) : à garder pour les plans où l'action et la caméra doivent suivre exactement
  ce qui est décrit (« elle avance à 2 s, la caméra la suit »). Pas de son (ajouter un bloc Son ensuite), lent : environ
  30 min pour 5 s en 720p, 3 à 4 min en aperçu. Écrire une consigne qui dit **quoi, quand et ce que fait la caméra** ;
  Mia en fait une description détaillée (visible dans la version). Un assistant peut aussi écrire directement la
  légende JSON de PAN 2 dans la consigne (sept clés, voir mia-piloter / mcp README). Commencer par un aperçu.

## 12. Essayé, gardé, pas gardé (essais côte à côte regardés image par image)
Avant de proposer « mieux », lire ce tableau : ne pas refaire un essai déjà fait sans raison nouvelle.

| Date | Modèle · bloc | Ce qui a été essayé | Verdict | Dans Mia |
|---|---|---|---|---|
| 27/11 | LTX · Vidéo guidée, 1080p | Deux étapes officielles contre une passe | Deux étapes nettement mieux (corps justes) | **Gardé**, par défaut |
| 27/11 | LTX · Vidéo depuis un texte, 1080p | Double contre Simple, deux sujets | Double plus détaillé et plus rapide | **Gardé**, « Affinage : Auto » |
| 27/11 | LTX · Animer une image, 1080p | Double contre Simple | Pas de gain net | Pas gardé |
| 27/11 | LTX · Animer une image, 1080p | Recette « DFR » (demi-taille + LoRA de détail) | Plus doux que la recette de Mia | Pas gardé |
| 27/11 | LTX · Rendre photoréaliste | Double contre Simple | Un peu plus net, couleurs qui bougent | Pas gardé |
| 18 et 27/11 | LTX · versions | « Pour entraîner » contre « Normale » | Même image, plus lent | « Normale » conseillée |
| 27/11 | MiniMax · Animer, 768p | 20 étapes sans version rapide | Même image, deux fois plus long | Pas gardé |
| 27/11 | MiniMax · Animer, 768p | Version rapide « 768p » | Fond qui change de couleur | Pas gardé |
| 27/11 | MiniMax · Vidéo guidée | Sans LoRA du personnage | Bon mouvement, identité perdue | LTX + LoRA préféré |
| 27/11 | Qwen-Image 2.1 | Réglage de bruit officiel | Plus lisse ; celui de Mia a plus de matière | Pas changé (goût) |
| 24/10 | MiniMax · Images-clés | Clé au même cadrage que le début | Plan continu | Gardé |
| 25/10 | LTX · Enrichir la consigne | Lecteur de texte compressé | Consigne réécrite en charabia | À essayer seulement |

Pas encore essayé : une LoRA MiniMax du personnage (l'entraînement MiniMax existe dans Mia depuis le 27/11) comparée
à LTX + LoRA sur un même plan guidé ; « Les volumes et les traits » et une Zone libre en deux étapes.

## Durées indicatives (PC d’essai, 1080p sauf mention, un calcul lourd à la fois)
Retoucher une image ≈ 15 s (Rapide) / ≈ 3 min (Normal) · Animer une image et Vidéo depuis un texte : aperçu ≈ 1 à
2 min, final ≈ 4 à 7 min pour 5 s · Rendre photoréaliste : aperçu ≈ 2 min, ≈ 11 min pour 5 s · Vidéo guidée ≈ 9 min
pour 5 s · Références ≈ 6 min pour 5 s · MiniMax animer 768p ≈ 10 min pour 5 s · Animer un personnage ≈ 14 min pour
5 s · Agrandir ≈ 6 s par image · Profondeur, Détourer : rapides. Dès que les entrées sont branchées, le pied du bloc
affiche l'estimation des réglages choisis.
