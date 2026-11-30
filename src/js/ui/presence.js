/**
 * Mia — the assistant at work on the board (SPEC §13).
 *
 * The main process relays the assistant's calls (`bridge:call`, from electron/bridge.js); this module
 * runs them through the very same API as the user’s clicks (window.__mia.app / editor), so every action
 * lands in the undo history, saves like any other, and the blocks arrive with their usual fade.
 *
 * What the user sees:
 *  - a presence cursor, Figma-like: an arrow and a label with the assistant's name, one neutral tone,
 *    no glow; it glides (300 ms, ease-out) to the block it places, the ports it wires, the setting it
 *    changes, and fades after 4 s of quiet;
 *  - the camera following gently when the action is off-screen;
 *  - a short bubble near the cursor for mia_say (6 s);
 *  - a discreet pill in the title bar, « Claude pilote Mia », while the assistant is active.
 * Actions are paced (~350 ms apart) so they can be followed with the eye.
 * The user's green light (SPEC §13.7, greenlight.js): nothing that changes Mia runs before « C'est parti », a
 * « Pause » holds the actions, and a heavy or paid run is listed in « À générer » instead of started.
 * Several at once (SPEC §13.5): a call may say who makes it (« as »); each « who » has its own coloured cursor,
 * bubble and queue, a chip in the title bar, and the user picks which one the camera follows.
 *
 * mountPresence() is called once by app.js (D). Errors go back to the assistant as readable sentences.
 *
 * Projects and boards (SPEC §18): what the code calls a project (p_…, mia.projects.*) is a « planche »
 * (board) for the user and for the assistant; a « projet » is a folder of boards (f_…, mia.folders.*).
 * create_project files the new board into a project (created when missing), open_project understands
 * « Projet / Planche », create_folder makes a project. Without mia.folders (an older preload) the rest
 * works as before and only the folder options fail, with a sentence that says why.
 */
import { on, once, emit } from '../bus.js';
import { state } from '../state.js';
import { t, tl, register, has } from '../i18n.js';
import { tip } from './tooltip.js';
import {
  typeOf, types as allTypes, defaults, compatible, recipe as recipeById, recipes as allRecipes
} from '../catalog.js';
import { nodeInputs, nodeOutputs, isModelBlock, blockWorkflow, startPoints, mainPorts, blockFamily } from '../nodes/ports.js';
import { familyOf, localKeyOf, chooseWorkflow, tierOf, tierAllows } from '../nodes/route.js';
import { modePorts } from '../nodes/ports.js';
import { localCatalog, cloudCatalog } from '../nodes/profiles.js';
import GL from './greenlight.js';

register({
  fr: {
    'presence.pill': '{name} pilote Mia',
    'presence.pillMany': '{n} {name} pilotent Mia',
    'presence.pillMixed': '{n} assistants pilotent Mia',
    'presence.follow': 'Suivre {name} avec la caméra',
    'presence.following': 'La caméra suit {name}. Clique encore pour revoir tout le monde.',
    'presence.pillTip': '{name} pilote Mia par le pont des assistants. Chacune de ses actions s’annule avec Ctrl+Z.',
    'presence.err.unknownMethod': 'Action inconnue : « {method} ».',
    'presence.err.noEditor': 'La planche de Mia n’est pas disponible.',
    'presence.err.noProject': 'Aucune planche n’est ouverte dans Mia. Crées-en une (mia_create_project) ou ouvres-en une (mia_open_project).',
    'presence.err.readOnly': 'Cette planche est ouverte en lecture seule : impossible de la modifier.',
    'presence.err.createFailed': 'La planche n’a pas pu être créée : {why}',
    'presence.err.tabsFull': 'Trop d’onglets ouverts dans Mia : ferme une planche (ou demande à l’utilisateur) avant d’en ouvrir une autre.',
    'presence.err.openFailed': 'La planche n’a pas pu s’ouvrir.',
    'presence.err.noProjectFound': 'Aucune planche ne correspond à « {q} ». Planches : {list}.',
    'presence.err.manyProjects': 'Plusieurs planches correspondent à « {q} » : {list}. Donne l’id (p_…) ou « Projet / Planche ».',
    'presence.err.needProject': 'Donne l’id de la planche (p_…), son nom, ou « Projet / Planche ».',
    'presence.err.noFolders': 'Cette version de Mia ne range pas encore les planches dans des projets : relance Mia, ou crée la planche sans « folder ».',
    'presence.err.noFolderFound': 'Aucun projet ne correspond à « {q} ». Projets : {list}.',
    'presence.err.manyFolders': 'Plusieurs projets correspondent à « {q} » : {list}. Donne l’id (f_…).',
    'presence.err.emptyFolder': 'Le projet « {folder} » n’a encore aucune planche : crées-en une avec mia_create_project (folder « {folder} »).',
    'presence.err.noBoardInFolder': 'Le projet « {folder} » n’a pas de planche « {q} ». Ses planches : {list}.',
    'presence.err.folderFailed': 'Le projet « {name} » n’a pas pu être créé : {why}',
    'presence.err.needFolderName': 'Donne le nom du projet.',
    'presence.err.badColor': 'Couleur « {color} » inconnue. Couleurs : {list}.',
    'presence.note.folderCreated': 'Projet « {folder} » créé pour cette planche.',
    'presence.note.folderIgnored': 'Mia n’a pas rangé la planche dans « {folder} » (version sans projets ?) : elle est restée hors projet.',
    'presence.note.folderExisted': 'Un projet « {folder} » existait déjà : c’est lui qui est renvoyé (rien n’a été créé).',
    'presence.note.boardSameName': 'Une planche hors projet s’appelle aussi « {board} » ({id}) : elle n’a pas été déplacée dans le projet « {folder} ». Demande à l’utilisateur s’il veut l’y ranger.',
    'presence.note.latestBoard': 'Planche la plus récente du projet « {folder} ». Ses planches : {list}.',
    'presence.err.unknownType': 'Type de bloc inconnu : « {type} ». Types possibles : {list}.',
    'presence.err.noNode': 'Le bloc « {id} » n’existe pas sur la planche. Blocs présents : {list}.',
    'presence.err.noNodes': 'La planche est vide.',
    'presence.err.needNode': 'Donne l’id du bloc (nodeId).',
    'presence.err.addFailed': 'Le bloc n’a pas pu être posé.',
    'presence.err.selfWire': 'Un bloc ne peut pas se brancher sur lui-même.',
    'presence.err.wouldReplace': 'Toutes les entrées compatibles de « {b} » sont déjà branchées : le fil remplacerait celui de « {port} ». Nomme l’entrée (to.port) pour le remplacer exprès. Entrées : {list}.',
    'presence.err.noOutputs': 'Le bloc « {block} » n’a pas de sortie.',
    'presence.err.noInputs': 'Le bloc « {block} » n’a pas d’entrée.',
    'presence.err.noOutPort': 'Le bloc « {block} » n’a pas de sortie « {port} ». Sorties : {list}.',
    'presence.err.noInPort': 'Le bloc « {block} » n’a pas d’entrée « {port} ». Entrées : {list}.',
    'presence.err.incompatible': 'La sortie « {out} » ({outType}) de « {a} » ne peut pas aller dans l’entrée « {in} » ({inType}) de « {b} ». Entrées compatibles : {list}.',
    'presence.err.noCompatible': 'Aucune entrée de « {b} » n’accepte la sortie {outType} de « {a} ». Entrées de « {b} » : {list}.',
    'presence.err.unknownKind': ' Le type de « {a} » n’est pas encore connu : remplis ou lance d’abord ce bloc.',
    'presence.err.full': 'L’entrée « {in} » de « {b} » accepte {max} fils au plus.',
    'presence.err.refused': 'Fil refusé : il créerait une boucle.',
    'presence.err.none': 'aucune',
    'presence.err.unknownParam': 'Le bloc « {block} » n’a pas de réglage « {key} ». Réglages : {list}.',
    'presence.err.badOption': '« {label} » ({key}) : valeur « {value} » refusée. Valeurs permises : {list}.',
    'presence.err.badRange': '« {label} » ({key}) : de {min} à {max}{unit}.',
    'presence.err.badNumber': '« {label} » ({key}) : un nombre est attendu.',
    'presence.err.badBool': '« {label} » ({key}) : true ou false.',
    'presence.err.badModel': '« {label} » ({key}) : « {value} » introuvable ou indisponible. Choix : {list}.',
    'presence.online': 'en ligne, payant',
    'presence.err.noRecipe': 'Recette inconnue : « {q} ». Recettes : {list}.',
    'presence.err.notRunnable': 'Le bloc « {block} » ne se calcule pas (il n’a pas de bouton Lancer).',
    'presence.err.noVariants': '« {block} » n’a pas de bouton « 4 variantes » : seulement un bloc Modèle qui fait des images sur ce PC (Qwen-Image 2.1, FLUX.2 Klein, Qwen Image Edit).',
    'presence.err.badMode': 'Mode « {mode} » inconnu pour ce bloc. Modes : {list}.',
    'presence.err.runFailed': 'Le calcul n’a pas pu partir : {why}',
    'presence.err.missing': ' À faire : {list}.',
    'presence.err.noResult': 'Le bloc « {block} » n’a pas encore de résultat : lance-le (mia_run) puis attends (mia_wait).',
    'presence.err.noMedia': 'Le bloc « {block} » attend encore son fichier : importe-le avec mia_import_media (into).',
    'presence.err.noOutPortResult': 'Le résultat de « {block} » n’a pas de sortie « {port} ». Sorties : {list}.',
    'presence.err.notImport': '« into » doit être un bloc Média (type import).',
    'presence.err.importFailed': 'Aucun fichier n’a pu être importé (voir le message dans Mia).',
    'presence.err.emptyText': 'Le texte est vide.',
    'presence.err.needIds': 'Donne au moins un id de bloc.',
    'presence.err.needMoves': 'Donne moves : [{nodeId, x, y}] (coin haut-gauche, coordonnées de la planche), ou nodeIds avec dx / dy.',
    'presence.err.badMove': 'Position invalide pour « {block} » : x et y doivent être des nombres.',
    'presence.err.moveOverlap': 'Rien n’a bougé : « {a} » serait posé sur « {b} ». Choisis une place libre (mia_get_board donne x, y, w, h de chaque bloc ; garde 48 d’écart) ou range-les avec mia_arrange {nodeIds, layout: "grid"}.',
    'presence.err.unknownSection': 'Section inconnue : « {id} ». Sections de la planche : {list}.',
    'presence.err.badLayout': 'layout : « flow » (de gauche à droite selon les fils) ou « grid » (en grille).',
    'presence.err.busy': 'Mia n’a pas pu finir cette action (fenêtre réduite ou occupée). Réessaie.',
    'presence.err.needGo': 'L’utilisateur n’a pas encore donné son feu vert. Appelle d’abord mia_request {title, summary, steps, runs} : il voit ta demande dans Mia et clique « C’est parti ». Rien ne bouge avant.',
    'presence.err.declined': 'L’utilisateur a refusé cette demande dans Mia. N’agis pas ; demande-lui ce qu’il préfère.',
    'presence.err.paused': 'L’utilisateur a mis les assistants en pause dans Mia. Attends qu’il clique « Reprendre », puis réessaie cette action.',
    'presence.note.goPending': 'L’utilisateur n’a pas encore répondu. Dis-lui que tu attends son feu vert dans Mia, puis rappelle mia_request {requestId} pour continuer d’attendre.',
    'presence.note.goAccepted': 'Feu vert donné : tu peux agir. Les calculs lourds ou payants que tu lances (mia_run) vont dans sa liste « À générer » : c’est lui qui les coche et les démarre.',
    'presence.note.goOff': 'Mode « Auto » (choisi par l’utilisateur en bas à gauche de la planche) : tu peux agir sans demander. Tes calculs partent aussitôt, y compris les calculs lourds du PC et les calculs en ligne payants. S’il repasse en « Je valide », tes actions suivantes redemandent son feu vert (mia_request).',
    'presence.note.autoBefore': 'Mode « Auto » : les calculs encore « waiting » ont été proposés avant le passage. Ils restent dans sa liste « À générer » jusqu’à ce qu’il les coche, ou que tu les relances avec mia_run (ils partent alors aussitôt).',
    'presence.note.toGenerate': 'Pas lancé : ajouté à la liste « À générer » de l’utilisateur, qui coche ce qu’il veut et le démarre lui-même. Ne relance pas. mia_pending dit ce que chaque demande est devenue (jobId une fois lancée, à suivre avec mia_wait).',
    'presence.note.goTraining': 'Feu vert donné : prépare l’entraînement avec mia_train_prepare. mia_train_start ne fera que le proposer : c’est l’utilisateur qui le lance dans Mia.',
    'presence.err.noTrain': 'L’entraînement de LoRA n’est pas disponible dans cette Mia.',
    'presence.err.trainNeed': 'Pour un nouvel entraînement, donne name, base (mia_train_options → bases[].id) et trigger (le mot déclencheur).',
    'presence.err.trainNoBase': 'Modèle « {base} » inconnu. Modèles : {list}.',
    'presence.err.trainBaseNotReady': '« {base} » ne peut pas être entraîné sur cette machine pour l’instant : {why}',
    'presence.err.trainBadKind': 'Genre « {kind} » inconnu. Genres : character, place, style.',
    'presence.err.trainBadLength': 'Durée « {length} » inconnue. Durées : short, normal, long.',
    'presence.err.trainNeedId': 'Indique trainingId.',
    'presence.err.trainBadAction': 'Action « {action} » refusée. mia_train_control ne sait que « pause » et « add_to_loras » : pour reprendre, propose-le avec mia_train_start {resume:true} ; arrêter et supprimer restent à l’utilisateur, dans Mia.',
    'presence.note.trainImporting': 'L’import des images continue dans Mia : suis-le avec mia_train_status (importing). Les légendes données ici ne sont pas encore écrites : rappelle mia_train_prepare {trainingId, captions} quand l’import est fini.',
    'presence.note.trainCaptions': 'Légendes ignorées, image introuvable dans le jeu : {list}.',
    'presence.note.trainReady': 'Brouillon prêt. mia_train_start ne fera que le proposer : l’utilisateur le lance lui-même dans Mia.',
    'presence.note.trainReadyAuto': 'Brouillon prêt. Mode « Auto » : mia_train_start le lance aussitôt, sans attendre le clic de l’utilisateur. Un entraînement tient le GPU pendant des heures : ne le lance que s’il te l’a demandé.',
    'presence.note.trainNotReady': 'Le brouillon ne peut pas encore partir : {why}',
    'presence.note.trainPause': 'Pause demandée : l’outil écrit un point de contrôle puis rend le GPU (après l’essai en cours s’il y en a un). L’entraînement ne repart pas seul : pour reprendre, mia_train_start {resume:true}.',
    'presence.pause': 'Pause',
    'presence.resume': 'Reprendre',
    'presence.pauseTip': 'Arrêter les assistants là où ils en sont. Rien n’est annulé.',
    'presence.resumeTip': 'Laisser les assistants continuer.',
    'presence.pillPaused': 'Assistants en pause',
    'presence.note.hidden': 'Réglage enregistré mais masqué tant que « {param} » ne le permet pas.',
    'presence.note.partial': '{n} fichier(s) n’ont pas pu être importés : voir le message dans Mia.',
    'presence.note.preview': 'Aperçu lancé : regarde le résultat, puis relance en mode « final » si c’est bon.',
    'presence.note.otherMode': '{key} : pas utilisé par « {mode} » (mode actuel) ; gardé pour {others}.',
    'presence.note.outOfMode': '{key} = {value} : hors de « {mode} » ; Mia l’envoie ramené à la valeur permise la plus proche (ou passe le bloc dans {others}).',
    'presence.note.tierOnly': '{key} : pas envoyé au palier « {tier} » (seulement {tiers}).',
    'presence.note.wireIgnored': 'Fil branché, mais « {mode} » (mode actuel) n’utilise pas « {port} » : il est ignoré. {hint}',
    'presence.note.wireHint': 'Le mode « {mode} » s’en sert : params.workflow = "{id}".',
    'presence.note.wireTier': 'Fil branché, mais « {port} » n’est pas prise en {tier} (seulement {tiers}) : elle est ignorée. Pour s’en servir : params["hf.tier"] = "{value}".',
    'presence.err.badWorkflow': '« {block} » : mode « {value} » inconnu. Modes permis : {list} (ou "auto").'
  },
  en: {
    'presence.pill': '{name} is driving Mia',
    'presence.pillMany': '{n} {name} are driving Mia',
    'presence.pillMixed': '{n} assistants are driving Mia',
    'presence.follow': 'Follow {name} with the camera',
    'presence.following': 'The camera follows {name}. Click again to see everyone.',
    'presence.pillTip': '{name} drives Mia through the assistant bridge. Every action can be undone with Ctrl+Z.',
    'presence.err.unknownMethod': 'Unknown action: “{method}”.',
    'presence.err.noEditor': 'Mia’s board is not available.',
    'presence.err.noProject': 'No board is open in Mia. Create one (mia_create_project) or open one (mia_open_project).',
    'presence.err.readOnly': 'This board is open read-only: it cannot be changed.',
    'presence.err.createFailed': 'The board could not be created: {why}',
    'presence.err.tabsFull': 'Too many tabs open in Mia: close a board (or ask the user) before opening another one.',
    'presence.err.openFailed': 'The board could not be opened.',
    'presence.err.noProjectFound': 'No board matches “{q}”. Boards: {list}.',
    'presence.err.manyProjects': 'Several boards match “{q}”: {list}. Give the id (p_…) or “Project / Board”.',
    'presence.err.needProject': 'Give the board id (p_…), its name, or “Project / Board”.',
    'presence.err.noFolders': 'This version of Mia cannot file boards into projects yet: restart Mia, or create the board without “folder”.',
    'presence.err.noFolderFound': 'No project matches “{q}”. Projects: {list}.',
    'presence.err.manyFolders': 'Several projects match “{q}”: {list}. Give the id (f_…).',
    'presence.err.emptyFolder': 'Project “{folder}” has no board yet: create one with mia_create_project (folder “{folder}”).',
    'presence.err.noBoardInFolder': 'Project “{folder}” has no board “{q}”. Its boards: {list}.',
    'presence.err.folderFailed': 'Project “{name}” could not be created: {why}',
    'presence.err.needFolderName': 'Give the project name.',
    'presence.err.badColor': 'Unknown colour “{color}”. Colours: {list}.',
    'presence.note.folderCreated': 'Project “{folder}” created for this board.',
    'presence.note.folderIgnored': 'Mia did not file the board into “{folder}” (a version without projects?): it stayed outside any project.',
    'presence.note.folderExisted': 'A project “{folder}” already existed: it is returned (nothing was created).',
    'presence.note.boardSameName': 'A board outside any project is also called “{board}” ({id}): it was not moved into project “{folder}”. Ask the user whether they want it filed there.',
    'presence.note.latestBoard': 'Most recent board of project “{folder}”. Its boards: {list}.',
    'presence.err.unknownType': 'Unknown block type: “{type}”. Possible types: {list}.',
    'presence.err.noNode': 'Block “{id}” is not on the board. Blocks: {list}.',
    'presence.err.noNodes': 'The board is empty.',
    'presence.err.needNode': 'Give the block id (nodeId).',
    'presence.err.addFailed': 'The block could not be placed.',
    'presence.err.selfWire': 'A block cannot be wired to itself.',
    'presence.err.wouldReplace': 'Every compatible input of “{b}” is already wired: this wire would replace the one in “{port}”. Name the input (to.port) to replace it on purpose. Inputs: {list}.',
    'presence.err.noOutputs': 'Block “{block}” has no output.',
    'presence.err.noInputs': 'Block “{block}” has no input.',
    'presence.err.noOutPort': 'Block “{block}” has no output “{port}”. Outputs: {list}.',
    'presence.err.noInPort': 'Block “{block}” has no input “{port}”. Inputs: {list}.',
    'presence.err.incompatible': 'Output “{out}” ({outType}) of “{a}” cannot go into input “{in}” ({inType}) of “{b}”. Compatible inputs: {list}.',
    'presence.err.noCompatible': 'No input of “{b}” accepts the {outType} output of “{a}”. Inputs of “{b}”: {list}.',
    'presence.err.unknownKind': ' The type of “{a}” is not known yet: fill or run that block first.',
    'presence.err.full': 'Input “{in}” of “{b}” takes {max} wires at most.',
    'presence.err.refused': 'Wire refused: it would create a loop.',
    'presence.err.none': 'none',
    'presence.err.unknownParam': 'Block “{block}” has no setting “{key}”. Settings: {list}.',
    'presence.err.badOption': '“{label}” ({key}): value “{value}” refused. Allowed values: {list}.',
    'presence.err.badRange': '“{label}” ({key}): from {min} to {max}{unit}.',
    'presence.err.badNumber': '“{label}” ({key}): a number is expected.',
    'presence.err.badBool': '“{label}” ({key}): true or false.',
    'presence.err.badModel': '“{label}” ({key}): “{value}” not found or unavailable. Choices: {list}.',
    'presence.online': 'online, paid',
    'presence.err.noRecipe': 'Unknown recipe: “{q}”. Recipes: {list}.',
    'presence.err.notRunnable': 'Block “{block}” does not compute (it has no Run button).',
    'presence.err.noVariants': '“{block}” has no “4 variations” button: only a Model block making images on this PC (Qwen-Image 2.1, FLUX.2 Klein, Qwen Image Edit).',
    'presence.err.badMode': 'Unknown mode “{mode}” for this block. Modes: {list}.',
    'presence.err.runFailed': 'The job could not start: {why}',
    'presence.err.missing': ' To do: {list}.',
    'presence.err.noResult': 'Block “{block}” has no result yet: run it (mia_run) then wait (mia_wait).',
    'presence.err.noMedia': 'Block “{block}” still waits for its file: import it with mia_import_media (into).',
    'presence.err.noOutPortResult': 'The result of “{block}” has no output “{port}”. Outputs: {list}.',
    'presence.err.notImport': '“into” must be a Media block (type import).',
    'presence.err.importFailed': 'No file could be imported (see the message in Mia).',
    'presence.err.emptyText': 'The text is empty.',
    'presence.err.needIds': 'Give at least one block id.',
    'presence.err.needMoves': 'Give moves: [{nodeId, x, y}] (top-left corner, board coordinates), or nodeIds with dx / dy.',
    'presence.err.badMove': 'Invalid position for “{block}”: x and y must be numbers.',
    'presence.err.moveOverlap': 'Nothing moved: “{a}” would sit on “{b}”. Pick a free place (mia_get_board gives x, y, w, h of each block; keep a 48 gap) or tidy them with mia_arrange {nodeIds, layout: "grid"}.',
    'presence.err.unknownSection': 'Unknown section: “{id}”. Sections of the board: {list}.',
    'presence.err.badLayout': 'layout: “flow” (left to right following the wires) or “grid” (in a grid).',
    'presence.err.busy': 'Mia could not finish this action (window minimised or busy). Try again.',
    'presence.err.needGo': 'The user has not given the go-ahead yet. Call mia_request {title, summary, steps, runs} first: they see your request in Mia and click “Go ahead”. Nothing moves before that.',
    'presence.err.declined': 'The user declined this request in Mia. Do not act; ask them what they prefer.',
    'presence.err.paused': 'The user paused the assistants in Mia. Wait until they click “Resume”, then try this action again.',
    'presence.note.goPending': 'The user has not answered yet. Tell them you are waiting for their go-ahead in Mia, then call mia_request {requestId} again to keep waiting.',
    'presence.note.goAccepted': 'Go-ahead given: you may act. Heavy or paid computations you start (mia_run) go to their “To generate” list: they tick and start them themselves.',
    'presence.note.goOff': 'Mode “Auto” (chosen by the user at the bottom left of the board): you may act without asking. Your computations start at once, heavy ones on this PC and paid online ones included. If they switch back to “I approve”, your next actions need their go-ahead again (mia_request).',
    'presence.note.autoBefore': 'Mode “Auto”: the computations still “waiting” were proposed before the switch. They stay in the user’s “To generate” list until they tick them, or until you run them again with mia_run (they then start at once).',
    'presence.note.toGenerate': 'Not started: added to the user’s “To generate” list; they tick what they want and start it themselves. Do not run it again. mia_pending tells what became of each one (jobId once started, to follow with mia_wait).',
    'presence.note.goTraining': 'Go-ahead given: prepare the training with mia_train_prepare. mia_train_start will only suggest it: the user starts it in Mia.',
    'presence.err.noTrain': 'LoRA training is not available in this Mia.',
    'presence.err.trainNeed': 'For a new training, give name, base (mia_train_options → bases[].id) and trigger (the trigger word).',
    'presence.err.trainNoBase': 'Unknown model “{base}”. Models: {list}.',
    'presence.err.trainBaseNotReady': '“{base}” cannot be trained on this machine for now: {why}',
    'presence.err.trainBadKind': 'Unknown kind “{kind}”. Kinds: character, place, style.',
    'presence.err.trainBadLength': 'Unknown length “{length}”. Lengths: short, normal, long.',
    'presence.err.trainNeedId': 'Give trainingId.',
    'presence.err.trainBadAction': 'Action “{action}” refused. mia_train_control only knows “pause” and “add_to_loras”: to resume, suggest it with mia_train_start {resume:true}; stopping and deleting stay with the user, in Mia.',
    'presence.note.trainImporting': 'The images are still being imported in Mia: follow it with mia_train_status (importing). The captions given here are not written yet: call mia_train_prepare {trainingId, captions} again once the import is over.',
    'presence.note.trainCaptions': 'Captions skipped, image not found in the set: {list}.',
    'presence.note.trainReady': 'Draft ready. mia_train_start will only suggest it: the user starts it in Mia.',
    'presence.note.trainReadyAuto': 'Draft ready. Mode “Auto”: mia_train_start starts it at once, without waiting for the user’s click. A training holds the GPU for hours: start it only if they asked you to.',
    'presence.note.trainNotReady': 'The draft cannot start yet: {why}',
    'presence.note.trainPause': 'Pause asked: the tool writes a checkpoint, then releases the GPU (after the running sample, if any). The training does not resume by itself: to resume, mia_train_start {resume:true}.',
    'presence.pause': 'Pause',
    'presence.resume': 'Resume',
    'presence.pauseTip': 'Stop the assistants where they are. Nothing is undone.',
    'presence.resumeTip': 'Let the assistants carry on.',
    'presence.pillPaused': 'Assistants paused',
    'presence.note.hidden': 'Setting saved but hidden while “{param}” does not allow it.',
    'presence.note.partial': '{n} file(s) could not be imported: see the message in Mia.',
    'presence.note.preview': 'Preview started: look at the result, then run again in “final” mode if it is good.',
    'presence.note.otherMode': '{key}: not used by “{mode}” (current mode); kept for {others}.',
    'presence.note.outOfMode': '{key} = {value}: outside “{mode}”; Mia sends it brought back to the nearest allowed value (or switch the block to {others}).',
    'presence.note.tierOnly': '{key}: not sent in tier “{tier}” (only {tiers}).',
    'presence.note.wireIgnored': 'Wire connected, but “{mode}” (current mode) does not use “{port}”: it is ignored. {hint}',
    'presence.note.wireHint': 'The “{mode}” mode uses it: params.workflow = "{id}".',
    'presence.note.wireTier': 'Wire connected, but “{port}” is not taken in {tier} (only {tiers}): it is ignored. To use it: params["hf.tier"] = "{value}".',
    'presence.err.badWorkflow': '“{block}”: unknown mode “{value}”. Allowed modes: {list} (or "auto").'
  }
});

// ── timing (SPEC §13.1) ─────────────────────────────────────────────────
const GLIDE_MS = 300;
const PACE_MS = 350;
const IDLE_MS = 4000;
const SAY_MS = 6000;
const PILL_MS = 9000;
const CAMERA_MS = 460;
const STUCK_MS = 50000;          // under the bridge's 60 s
const STUCK_IMPORT_MS = 110000;  // big videos take a while to copy (the bridge waits 120 s)
const STUCK_TRAIN_MS = 134000;   // mia_train_prepare: the bridge waits 140 s…
const TRAIN_IMPORT_WAIT_MS = 120000;   // …and past 120 s of import the answer says « importing » instead of failing
const TRAIN_KINDS = ['character', 'place', 'style'];
const TRAIN_LENGTHS = ['short', 'normal', 'long'];
const GAP_X = 96;            // recipes: 336-wide blocks every 432
const GAP_Y = 48;
const GRID = 24;
const LANE_H = 960;          // several at once: the height kept for one worker's chain (a Model block is that tall)
// the board's useful area: floating title bar on top, docks below (same as the editor)
const INSETS = { top: 92, right: 56, bottom: 104, left: 56 };
const ACTIVE = new Set(['queued', 'waiting-gpu', 'running']);

// cubic-bezier(0.16, 1, 0.3, 1) — the --ease-out of tokens.css
const EASE_OUT = bezier(0.16, 1, 0.3, 1);

let mounted = false;
let dom = null;
let runsMod = null;

// Several assistants at once (SPEC §13.5): each call may say who makes it (« as »); every « who » is an actor
// with its own cursor, colour, bubble, queue of actions and place on the board. Without « as »: one actor per
// assistant, exactly as before. Each actor keeps: lastPlaced (the block it placed last: the next one goes to
// its right), lastMedia (the media it imported last: the next one goes below), box (where it works).
const MAX_ACTORS = 8;
const COLORS = 8;                   // presence.css: .pr-cursor[data-c="1"…"8"]
const ACTOR_TTL_MS = 90000;         // forgotten after 90 s without a call
const LIVE_MS = 12000;              // « at work » for the title bar: a call in the last 12 s
const actors = new Map();           // key « Claude#2 » → actor
const pending = new Set();          // places taken by blocks about to arrive (two actors never pick the same)
let follow = 'auto';                // who the camera follows: 'auto' (alone: it; several: all in view) or a key
let pillClient = 'Assistant';
let holdUntil = 0;                  // a capture is being taken: cursors and bubbles stay
let raf = 0;
let sweepT = 0;
// Board changes (another tab opened, a board created, tidying) run alone; everything else runs side by side.
let excl = Promise.resolve();
const running = new Set();
let switching = false;
let lastSwitch = null;              // key of the actor that changed the open board last (null: the user did)
const EXCLUSIVE = new Set(['create_project', 'open_project', 'arrange', 'move_blocks']);
// Green light (SPEC §13.7): what an assistant may not do before the user said « C'est parti » (reading and
// talking stay free), and the pause of the title bar.
const NEEDS_GO = new Set(['create_project', 'open_project', 'create_folder', 'add_block', 'connect', 'set_params', 'rename_block',
  'remove_blocks', 'import_media', 'insert_recipe', 'arrange', 'move_blocks', 'run', 'focus', 'add_section',
  // a LoRA training: preparing, suggesting a start, pausing, filing a checkpoint (reading and noting stay free)
  'train_prepare', 'train_start', 'train_control']);
const PAUSE_WAIT_MS = 40000;        // a paused action waits that long for « Reprendre », then says so
let paused = false;
let resumeWaiters = [];
const BOARD_METHODS = new Set(['get_board', 'add_block', 'connect', 'set_params', 'rename_block', 'remove_blocks',
  'import_media', 'insert_recipe', 'arrange', 'move_blocks', 'run', 'get_output', 'focus', 'add_section']);

// ── public ──────────────────────────────────────────────────────────────

export function mountPresence() {
  if (mounted) return;
  mounted = true;
  ensureCss();
  buildDom();
  GL.mountGreenlight({ editor: () => ed(), runs: () => runsMod, launch: launchPending });
  getRuns();
  on('view:changed', ({ view } = {}) => { if (view !== 'board') hideAll(true); });
  on('project:closing', () => {
    hideAll(true);
    // the user changed board himself: nobody is sent back to « its » board
    if (!switching) lastSwitch = null;
    for (const A of actors.values()) {
      A.world = null; A.lastPlaced = null; A.lastMedia = null; A.box = null; A.lane = null; A.mine.clear();
      if (!switching) A.boardId = null;
    }
    pending.clear();
  });

  const bridge = window.mia?.bridge;
  if (!bridge || typeof bridge.onCall !== 'function') {
    console.warn('[presence] pont des assistants absent (preload)');
    return;
  }
  bridge.onCall((msg) => enqueue(msg));
  whenAppReady().then(() => reply('__ready__', { ok: true, result: { ready: true } }));
}

export default { mountPresence };

// ── calls ───────────────────────────────────────────────────────────────

function enqueue(msg) {
  if (!msg || typeof msg.method !== 'string') return;
  if (msg.method === 'activity') {                                // a main-side call: no answer expected
    if (msg.params?.method === 'snapshot_done') holdUntil = 0;      // the capture is taken: back to normal
    touch(msg.client, null);
    return;
  }
  // one queue per actor: its own actions stay in order, two actors work at the same time
  const A = actorFor(msg.client, msg.params?.as);
  A.busy++;
  A.chain = A.chain.then(() => gated(msg, A)).catch((err) => console.error('[presence]', err)).finally(() => { A.busy--; });
}

/**
 * Runs a call beside the others, or alone when it changes the open board (the others finish first, the next
 * ones wait). An actor whose board was replaced by another actor goes back to its own board first.
 */
async function gated(msg, A) {
  const { as: _as, ...params } = msg.params && typeof msg.params === 'object' ? msg.params : {};
  const onBoard = BOARD_METHODS.has(msg.method);
  if (NEEDS_GO.has(msg.method)) {
    // nothing moves before the user's green light; a paused assistant waits a little, then is told
    if (!GL.allowed(A.name)) { touch(msg.client, null); if (msg.id != null) reply(msg.id, { ok: false, error: t('presence.err.needGo') }); return; }
    if (paused) {
      await Promise.race([new Promise((r) => resumeWaiters.push(r)), sleep(PAUSE_WAIT_MS)]);
      if (paused) { if (msg.id != null) reply(msg.id, { ok: false, error: t('presence.err.paused') }); return; }
      // the mode may have changed during the pause (« Auto » → « Je valide »): the green light is
      // looked at again, an action held by the pause never passes without it
      if (!GL.allowed(A.name)) { touch(msg.client, null); if (msg.id != null) reply(msg.id, { ok: false, error: t('presence.err.needGo') }); return; }
    }
  }
  for (;;) {
    const g = excl;
    await g;
    if (g !== excl) continue;
    const open = state.project?.id || null;
    if (onBoard && !params.boardId && !params.projectId && A.boardId && open !== A.boardId && lastSwitch && lastSwitch !== A.key) params.boardId = A.boardId;
    const want = params.boardId || params.projectId;
    if (!(EXCLUSIVE.has(msg.method) || (onBoard && want && want !== open))) {
      const run = handle(msg, params, A);
      running.add(run);
      try { await run; } finally { running.delete(run); }
      return;
    }
    let release;
    excl = new Promise((r) => { release = r; });
    await Promise.allSettled([...running]);
    switching = true;
    try { await handle(msg, params, A); } finally {
      switching = false;
      if ((state.project?.id || null) !== open) lastSwitch = A.key;
      release();
    }
    return;
  }
}

async function handle({ id, method, client }, params, A) {
  touch(client, A);
  const fn = Object.prototype.hasOwnProperty.call(METHODS, method) ? METHODS[method] : null;
  let payload;
  if (!fn) payload = { ok: false, error: t('presence.err.unknownMethod', { method }) };
  else {
    let watchdog = 0;
    try {
      // one stuck action (an animation in a window that draws nothing) never blocks the ones after it
      const stuck = new Promise((_, reject) => { watchdog = setTimeout(() => reject(Object.assign(new Error(t('presence.err.busy')), { user: true })), method === 'import_media' ? STUCK_IMPORT_MS : method === 'train_prepare' ? STUCK_TRAIN_MS : STUCK_MS); });
      const result = await Promise.race([fn(params, A), stuck]);
      payload = { ok: true, result: result === undefined ? null : result };
      if (BOARD_METHODS.has(method) || EXCLUSIVE.has(method)) A.boardId = state.project?.id || null;
    } catch (err) {
      if (!err?.user) console.error(`[presence] ${method}`, err);
      payload = { ok: false, error: err?.message || String(err) };
    } finally {
      clearTimeout(watchdog);
    }
  }
  if (id != null) reply(id, payload);
}

function reply(id, payload) {
  try {
    window.mia.bridge.reply(id, JSON.parse(JSON.stringify(payload ?? null)));
  } catch (err) {
    console.error('[presence] reply', err);
  }
}

function fail(key, vars) {
  const e = new Error(t(`presence.err.${key}`, vars));
  e.user = true;
  throw e;
}

// ── access to the app ───────────────────────────────────────────────────

const appApi = () => window.__mia?.app || null;
const ed = () => window.__mia?.editor || window.__mia?.app?.editor || null;

let appReadyP = null;
function whenAppReady() {
  if (!appReadyP) {
    appReadyP = new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; clearInterval(iv); clearTimeout(cap); resolve(); } };
      const ok = () => !!(appApi()?.home && ed());
      once('app:ready', fin);
      const iv = setInterval(() => { if (ok()) setTimeout(fin, 300); }, 250);
      const cap = setTimeout(fin, 20000);
    });
  }
  return appReadyP;
}

async function getRuns() {
  if (!runsMod) {
    try {
      const m = await import('../nodes/runs.js');
      runsMod = m.runs || m.default || m;
    } catch { runsMod = {}; }
  }
  return runsMod;
}

/** The editor with a project open (another one first if projectId says so). */
async function board(p = {}, { write = false } = {}) {
  await whenAppReady();
  const e = ed();
  const app = appApi();
  if (!e || !app) fail('noEditor');
  const want = p.boardId || p.projectId;
  if (want && want !== state.project?.id) {
    const ok = await app.openProject(String(want));
    if (!ok) fail('openFailed');
  }
  if (!state.project || !e.loaded) fail('noProject');
  if (write && state.readOnly) fail('readOnly');
  return e;
}

function nodeOf(e, id) {
  if (!id) fail('needNode');
  const n = e.getNode(String(id));
  if (!n) fail('noNode', { id, list: nodeList(e) });
  return n;
}

function nodeList(e) {
  const g = e.getGraph();
  if (!g?.nodes?.length) return t('presence.err.none');
  const list = g.nodes.slice(0, 14).map((n) => `${n.id} (${blockName(n)})`);
  if (g.nodes.length > 14) list.push('…');
  return list.join(', ');
}

function blockName(n) {
  const def = typeOf(n?.type);
  return n?.title || (def ? tl(def.label) : n?.type || '?');
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** A block type by id, or by its name in French or English (« Profondeur »). */
function findType(q) {
  const s = String(q || '').trim();
  const direct = typeOf(s);
  if (direct) return direct;
  const n = norm(s);
  return (allTypes() || []).find((d) => norm(d.id) === n || norm(d.label?.fr) === n || norm(d.label?.en) === n) || null;
}

function typeList() {
  return (allTypes() || []).map((d) => `${d.id} « ${d.label?.fr || d.id} »`).join(', ');
}

function findRecipe(q) {
  if (!q) return null;
  if (typeof q === 'object' && q.nodes) return q;
  const s = String(q?.id ?? q);
  const r = recipeById(s);
  if (r) return r;
  const n = norm(s);
  return (allRecipes() || []).find((x) => norm(x.id) === n || norm(x.label?.fr) === n || norm(x.label?.en) === n) || null;
}

function recipeList() {
  return (allRecipes() || []).map((r) => `${r.id} « ${r.label?.fr || r.id} »`).join(', ');
}

// ── projects (folders) and boards (SPEC §18) ────────────────────────────
// In the interface a « planche » (board) is what the API still calls a project (p_…, mia.projects.*);
// a « projet » is a folder of boards (f_…, mia.folders.*). One level only.

const FOLDER_COLORS = ['grey', 'blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink'];
const COLOR_WORDS = {
  gris: 'grey', gray: 'grey', bleu: 'blue', accent: 'blue', sarcelle: 'teal', 'bleu-vert': 'teal', turquoise: 'teal',
  vert: 'green', jaune: 'yellow', rouge: 'red', rose: 'pink'
};

/** mia.folders from the preload, or null on a Mia that does not have projects yet. */
function foldersApi() {
  const f = window.mia?.folders;
  return f && typeof f.list === 'function' && typeof f.create === 'function' ? f : null;
}

const answerFailed = (r) => !r || r.ok === false;
const why = (r) => (r && r.error) || '?';

/** Every project (folder): [{id, name, color, boards, …}] — [] when this Mia has none. */
async function listFolders() {
  const api = foldersApi();
  if (!api) return [];
  let r;
  try { r = await api.list(); } catch { r = null; }
  const arr = Array.isArray(r) ? r : Array.isArray(r?.folders) ? r.folders : [];
  return arr.filter((f) => f && f.id);
}

/** Every board: [{id, name, folderId, dir, nodes, updated, opened}]. */
async function listBoards() {
  let r;
  try { r = await window.mia.projects.list(); } catch { r = null; }
  const arr = Array.isArray(r) ? r : Array.isArray(r?.projects) ? r.projects : [];
  return arr.filter((b) => b && b.id);
}

/** A board's folder id, whatever the store calls it. */
function folderIdOf(b) {
  const v = b?.folderId ?? b?.folder ?? null;
  return v && typeof v === 'object' ? v.id ?? null : v || null;
}

/** « Court métrage / Plan 05 », or the board's name alone when it is outside any project. */
function boardLabel(b, folders) {
  const f = folders.find((x) => x.id === folderIdOf(b));
  return f ? `${f.name} / ${b.name}` : b.name;
}

function boardListText(boards, folders, max = 12) {
  if (!boards.length) return t('presence.err.none');
  const list = boards.slice(0, max).map((b) => `${b.id} (${boardLabel(b, folders)})`);
  if (boards.length > max) list.push('…');
  return list.join(', ');
}

function folderListText(folders, max = 12) {
  if (!folders.length) return t('presence.err.none');
  const list = folders.slice(0, max).map((f) => `${f.id} (${f.name})`);
  if (folders.length > max) list.push('…');
  return list.join(', ');
}

/** What a tool accepts for a project: "Court métrage", "f_…", {id}, {name}. */
function folderQuery(v) {
  if (v == null) return '';
  if (typeof v === 'object') return String(v.id || v.folderId || v.name || '').trim();
  return String(v).trim();
}

/** A project by id or by name (accents and case ignored); a partial name only when asked. */
function matchFolder(folders, q, { partial = false } = {}) {
  const s = folderQuery(q);
  if (!s) return { hit: null, many: [] };
  const byId = folders.find((f) => f.id === s);
  if (byId) return { hit: byId, many: [] };
  const exact = folders.filter((f) => norm(f.name) === norm(s));
  if (exact.length === 1) return { hit: exact[0], many: [] };
  if (exact.length > 1 || !partial) return { hit: null, many: exact };
  const part = folders.filter((f) => norm(f.name).includes(norm(s)));
  return part.length === 1 ? { hit: part[0], many: [] } : { hit: null, many: part };
}

/** A board by name among `boards`: exact name first, then partial. */
function matchBoard(boards, q) {
  const s = String(q ?? '').trim();
  if (!s) return { hit: null, many: [] };
  const exact = boards.filter((b) => norm(b.name) === norm(s));
  if (exact.length === 1) return { hit: exact[0], many: [] };
  if (exact.length > 1) return { hit: null, many: exact };
  const part = boards.filter((b) => norm(b.name).includes(norm(s)));
  return part.length === 1 ? { hit: part[0], many: [] } : { hit: null, many: part };
}

/** The board of a project the user (or the assistant) used last. */
function latestBoard(boards) {
  return boards.slice().sort((a, b) => (Number(b.opened) || 0) - (Number(a.opened) || 0) || (Number(b.updated) || 0) - (Number(a.updated) || 0))[0] || null;
}

function cleanColor(c) {
  if (c == null || c === '') return null;
  const s = norm(c);
  const key = FOLDER_COLORS.includes(s) ? s : COLOR_WORDS[s];
  if (!key) fail('badColor', { color: c, list: FOLDER_COLORS.join(', ') });
  return key;
}

/** The answer of mia.folders.create: {id, name, color} (alone or under .folder). */
function folderFrom(r, name, color) {
  const f = r && typeof r === 'object' ? (r.folder && typeof r.folder === 'object' ? r.folder : r) : null;
  if (!f || !f.id) return null;
  return { id: f.id, name: f.name || name, color: f.color ?? color ?? null };
}

/**
 * The key two project names share when Mia would give them the same folder on disk: case, accents,
 * runs of spaces, what Windows forbids in a name and trailing dots ignored (« Court  Métrage. » = « court metrage »).
 */
const folderKey = (s) => norm(String(s ?? '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ')).replace(/[. ]+$/g, '');

/**
 * Looking up then creating a project is one step: two calls in a row (create_folder then create_project,
 * or two assistants at once) must never both create « Court métrage ».
 */
let folderQueue = Promise.resolve();
function oneFolderAtATime(fn) {
  const run = folderQueue.then(fn, fn);
  folderQueue = run.catch(() => {});
  return run;
}

/** An existing project with this name (see folderKey), or null. The store's own lookup when it has one. */
async function findFolderByName(name, folders) {
  const api = foldersApi();
  const finder = api && ['findByName', 'findFolderByName'].map((k) => api[k]).find((fn) => typeof fn === 'function');
  if (finder) {
    try {
      const r = await finder.call(api, name);
      const f = r && typeof r === 'object' ? (r.folder && typeof r.folder === 'object' ? r.folder : r) : null;
      if (f && f.id && f.ok !== false) return f;
    } catch { /* the list below decides */ }
  }
  const list = folders || await listFolders();
  return list.find((f) => norm(f.name) === norm(name))
    || list.find((f) => folderKey(f.name) === folderKey(name))
    || null;
}

/**
 * A new project, named exactly as asked — or the one of that name when the store finds it first
 * (`reuse`, one step inside the store; an older store ignores it). An older store also numbered a name
 * whose folder was taken on disk — by a board outside any project (« Court métrage » was a board before
 * projects existed) or a stray folder: the project is then renamed back to the name asked for (only
 * its folder on disk keeps a suffix), never « Court métrage 2 ».
 * → { folder: {id, name, color}, existed, notes: [] }
 */
async function makeFolder(name, color) {
  const api = foldersApi();
  let r;
  try { r = await api.create({ name, reuse: true, ...(color ? { color } : {}) }); } catch (err) { r = { ok: false, error: err?.message }; }
  let f = answerFailed(r) ? null : folderFrom(r, name, color);
  if (!f) fail('folderFailed', { name, why: why(r) });
  const existed = !!(r.existed ?? r.folder?.existed);
  const notes = [];
  if (!existed) {
    if (folderKey(f.name) !== folderKey(name) && typeof api.rename === 'function') {
      let r2;
      try { r2 = await api.rename(f.id, name); } catch (err) { r2 = { ok: false, error: err?.message }; }
      if (!answerFailed(r2)) f = { ...f, name: folderFrom(r2, name, f.color)?.name || name };
    }
    // his old board of that name stays where it is: the assistant should ask before filing it
    const twin = (await listBoards()).find((b) => !folderIdOf(b) && folderKey(b.name) === folderKey(name));
    if (twin) notes.push(t('presence.note.boardSameName', { folder: f.name, board: twin.name, id: twin.id }));
  }
  return { folder: { id: f.id, name: f.name, color: f.color ?? null }, existed, notes };
}

/** The project named (or with this id), created when no project has that name. */
function ensureFolder(q, color) {
  const api = foldersApi();
  if (!api) fail('noFolders');
  return oneFolderAtATime(async () => {
    const folders = await listFolders();
    const { hit, many } = matchFolder(folders, q);
    if (hit) return { folder: { id: hit.id, name: hit.name, color: hit.color ?? null }, created: false, notes: [] };
    if (many.length) fail('manyFolders', { q, list: folderListText(many) });
    const name = folderQuery(q).slice(0, 120).trim();
    // an id nobody has is a mistake, not a name for a new project
    if (/^f_[\w-]+$/.test(name)) fail('noFolderFound', { q: name, list: folderListText(folders) });
    const same = await findFolderByName(name, folders);
    if (same) return { folder: { id: same.id, name: same.name, color: same.color ?? null }, created: false, notes: [] };
    const { folder, existed, notes } = await makeFolder(name, cleanColor(color));
    return { folder, created: !existed, notes };
  });
}

/** {id, name} of the project holding this board, or null. */
async function folderOfBoard(boardId) {
  if (!boardId) return null;
  if (state.project?.id === boardId && state.project.folder?.id) return { id: state.project.folder.id, name: state.project.folder.name };
  const [boards, folders] = await Promise.all([listBoards(), listFolders()]);
  const b = boards.find((x) => x.id === boardId);
  const f = b ? folders.find((x) => x.id === folderIdOf(b)) : null;
  return f ? { id: f.id, name: f.name } : null;
}

/**
 * The board an assistant names: an id (p_…), a project id (f_… → its latest board), a name, « Projet /
 * Planche », or {folder, name}. Returns {board, folder, latest} or fails with the candidates.
 */
function resolveBoard(p, boards, folders) {
  const idQ = String(p.id || p.boardId || p.projectId || '').trim();
  const folderQ = folderQuery(p.folder ?? p.folderId);
  let nameQ = String(p.name ?? '').trim();
  const inFolder = (f) => boards.filter((b) => folderIdOf(b) === f.id);
  const fromFolder = (f, q) => {
    const mine = inFolder(f);
    if (!q) {
      const b = latestBoard(mine);
      if (!b) fail('emptyFolder', { folder: f.name });
      return { board: b, folder: f, latest: true };
    }
    const { hit, many } = matchBoard(mine, q);
    if (hit) return { board: hit, folder: f, latest: false };
    if (many.length) fail('manyProjects', { q: `${f.name} / ${q}`, list: boardListText(many, folders) });
    return fail('noBoardInFolder', { folder: f.name, q, list: mine.map((b) => b.name).join(', ') || t('presence.err.none') });
  };

  if (idQ) {
    const b = boards.find((x) => x.id === idQ);
    if (b) return { board: b, folder: folders.find((f) => f.id === folderIdOf(b)) || null, latest: false };
    const f = folders.find((x) => x.id === idQ);
    if (f) return fromFolder(f, nameQ);
    if (/^[pf]_[\w-]+$/.test(idQ)) fail('noProjectFound', { q: idQ, list: boardListText(boards, folders) });
    if (!nameQ) nameQ = idQ;                       // a name given as id
  }

  if (folderQ) {
    const { hit, many } = matchFolder(folders, folderQ, { partial: true });
    if (!hit) {
      if (many.length) fail('manyFolders', { q: folderQ, list: folderListText(many) });
      fail('noFolderFound', { q: folderQ, list: folderListText(folders) });
    }
    return fromFolder(hit, nameQ);
  }
  if (!nameQ) fail('needProject');

  // the whole name first: a board may well be called « A / B »
  const exact = boards.filter((b) => norm(b.name) === norm(nameQ));
  if (exact.length === 1) return { board: exact[0], folder: folders.find((f) => f.id === folderIdOf(exact[0])) || null, latest: false };
  if (exact.length > 1) fail('manyProjects', { q: nameQ, list: boardListText(exact, folders) });

  // « Projet / Planche » (also › > \ as separators)
  const parts = nameQ.split(/\s*[/›>\\]\s*/).filter(Boolean);
  for (let k = parts.length - 1; k >= 1; k--) {
    const { hit } = matchFolder(folders, parts.slice(0, k).join(' / '), { partial: true });
    if (hit) return fromFolder(hit, parts.slice(k).join(' / '));
  }

  // a project's name alone: its latest board
  const fx = matchFolder(folders, nameQ);
  if (fx.hit) return fromFolder(fx.hit, '');

  const { hit, many } = matchBoard(boards, nameQ);
  if (hit) return { board: hit, folder: folders.find((f) => f.id === folderIdOf(hit)) || null, latest: false };
  if (many.length) fail('manyProjects', { q: nameQ, list: boardListText(many, folders) });
  const fp = matchFolder(folders, nameQ, { partial: true });
  if (fp.hit) return fromFolder(fp.hit, '');
  return fail('noProjectFound', { q: nameQ, list: boardListText(boards, folders) });
}

/** Absolute Windows path of a project file (rel uses '/'). */
function abs(rel) {
  if (!rel) return null;
  const s = String(rel);
  if (/^[a-zA-Z]:[\\/]/.test(s) || s.startsWith('\\\\')) return s;
  const dir = state.project?.dir;
  return dir ? `${String(dir).replace(/[\\/]+$/, '')}\\${s.replace(/\//g, '\\')}` : s;
}

function compactMeta(m) {
  if (!m || typeof m !== 'object') return null;
  const out = {};
  for (const k of ['w', 'h', 'fps', 'frames', 'duration', 'alpha']) if (m[k] != null) out[k] = m[k];
  return out;
}

// ── geometry ────────────────────────────────────────────────────────────

function boxOf(e, n) {
  const el = e.nodeEl(n.id);
  const h = el?.offsetHeight || estimateH(typeOf(n.type));
  return { x: n.x, y: n.y, w: n.w || el?.offsetWidth || 288, h };
}

function estimateH(def) {
  if (!def) return 240;
  if (def.id === 'text' || def.id === 'note') return 220;
  if (def.id === 'import') return 300;
  return def.engine ? 380 : 300;
}

function union(boxes) {
  const list = boxes.filter(Boolean);
  if (!list.length) return null;
  const x0 = Math.min(...list.map((b) => b.x)), y0 = Math.min(...list.map((b) => b.y));
  const x1 = Math.max(...list.map((b) => b.x + b.w)), y1 = Math.max(...list.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const centerOf = (b) => (b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: 0, y: 0 });

/** Blocks that cover each other now (real heights): [{a, b, blocks: [name, name]}]. */
function overlapsOf(e) {
  const pairs = typeof e.overlapping === 'function' ? safe(() => e.overlapping()) || [] : [];
  return pairs.map(([a, b]) => ({ a, b, blocks: [blockName(e.getNode(a)), blockName(e.getNode(b))] }));
}

const snapUp = (v) => Math.ceil(v / GRID) * GRID;
const snapNear = (v) => Math.round(v / GRID) * GRID;

/** Slide down from (x, y) until the w×h box touches no block. */
function freeSpot(boxes, x, y, w, h, skip = null) {
  let px = snapNear(x), py = snapNear(y);
  for (let i = 0; i < 80; i++) {
    const hit = boxes.find((b) => b.id !== skip && px < b.x + b.w + GRID && px + w + GRID > b.x && py < b.y + b.h + GRID && py + h + GRID > b.y);
    if (!hit) break;
    py = snapUp(hit.y + hit.h + GAP_Y);
  }
  return { x: px, y: py };
}

function allBoxes(e) {
  const g = e.getGraph();
  return (g?.nodes || []).map((n) => ({ id: n.id, ...boxOf(e, n) }));
}

/**
 * Where a new block goes: to the right of `near` (or of the assistant's last block), a media below the
 * last imported media, else beside everything; never on top of another block.
 */
function placeFor(e, A, { w, h, near, media = false }) {
  // the places other actors are about to fill count as taken
  const boxes = [...allBoxes(e), ...pending];
  let anchor = null;
  if (near) anchor = nodeOf(e, near);
  let x, y;
  if (anchor) {
    const b = boxOf(e, anchor);
    x = b.x + b.w + GAP_X; y = b.y;
  } else if (media && A.lastMedia && e.getNode(A.lastMedia)) {
    const b = boxOf(e, e.getNode(A.lastMedia));
    x = b.x; y = b.y + b.h + GAP_Y;
  } else if (!media && A.lastPlaced && e.getNode(A.lastPlaced)) {
    const b = boxOf(e, e.getNode(A.lastPlaced));
    x = b.x + b.w + GAP_X; y = b.y;
  } else if (!media && A.tag != null && A.lastMedia && e.getNode(A.lastMedia)) {
    const b = boxOf(e, e.getNode(A.lastMedia));
    x = b.x + b.w + GAP_X; y = b.y;
  } else if (!boxes.length) {
    const c = viewCenter(e);
    x = c.x - w / 2; y = c.y - h / 2;
  } else if (A.tag != null) {
    // one of several (« as »): its first block opens a row of its own, under everything and under the rows
    // the others keep for their chains (their tall blocks are not there yet)
    const bb = union([...boxes, ...[...actors.values()].filter((a) => a !== A && a.lane).map((a) => laneBox(e, a))]);
    x = bb.x; y = bb.y + bb.h + GAP_Y * 3;
  } else {
    const bb = union(boxes);
    if (media) { x = bb.x - w - GAP_X; y = bb.y; } else { x = bb.x + bb.w + GAP_X; y = bb.y; }
  }
  const spot = freeSpot(boxes, x, y, w, h);
  if (A.tag != null && !A.lane) A.lane = { x: spot.x, y: spot.y };
  return spot;
}

/** The band a worker keeps for its chain: from its first block, LANE_H tall at least, and around what it placed. */
function laneBox(e, a) {
  const own = [...a.mine].map((id) => e.getNode(id)).filter(Boolean).map((n) => boxOf(e, n));
  return union([{ x: a.lane.x, y: a.lane.y, w: 336, h: LANE_H }, ...own]);
}

function stageRect() {
  const st = document.getElementById('stage');
  const r = st?.getBoundingClientRect();
  return r && r.width ? r : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

function viewCenter(e) {
  const r = stageRect();
  return e.screenToWorld({
    x: r.left + INSETS.left + (r.width - INSETS.left - INSETS.right) / 2,
    y: r.top + INSETS.top + (r.height - INSETS.top - INSETS.bottom) / 2
  });
}

/** Bring a world box into the useful part of the view: a gentle camera move, only when needed. */
async function ensureVisible(e, box, A) {
  if (A && box) A.box = box;
  if (!box || typeof e.camera !== 'function' || typeof e.setCamera !== 'function') return;
  if (A) {
    // several at work: the camera moves only for the one the user follows; nobody chosen = all of them in view
    if (!cameraFollows(A)) return;
    if (follow === 'auto') {
      const others = [...actors.values()].filter((a) => a !== A && a.box && (a.visible || a.busy));
      if (others.length) box = union([box, ...others.map((a) => a.box)]);
    }
  }
  const r = stageRect();
  const cam = e.camera() || { x: 0, y: 0, z: 1 };
  const uw = r.width - INSETS.left - INSETS.right;
  const uh = r.height - INSETS.top - INSETS.bottom;
  const v = { x: cam.x + INSETS.left / cam.z, y: cam.y + INSETS.top / cam.z, w: uw / cam.z, h: uh / cam.z };
  const inside = box.x >= v.x && box.y >= v.y && box.x + box.w <= v.x + v.w && box.y + box.h <= v.y + v.h;
  if (inside) return;
  let z = cam.z < 0.35 ? 0.7 : cam.z;
  const fitZ = Math.min(uw / Math.max(1, box.w + 80), uh / Math.max(1, box.h + 80));
  if (fitZ < z) z = Math.max(0.2, fitZ);
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  e.setCamera({ x: cx - (INSETS.left + uw / 2) / z, y: cy - (INSETS.top + uh / 2) / z, z }, { animate: true });
  await sleep(CAMERA_MS);
}

/** World point of a port's dot (the cursor's tip goes there). */
function portPoint(e, id, port, dir) {
  const n = e.getNode(id);
  const el = e.nodeEl(id);
  const dot = el?.querySelector(`.n-port.${dir}[data-port="${cssEscape(port)}"] .dot`);
  const p = n && dot ? localPoint(e, n, dot, 0.5, 0.5) : null;
  if (p) return p;
  const b = boxOf(e, n);
  return { x: dir === 'out' ? b.x + b.w : b.x, y: b.y + 48 };
}

/** World point of an element inside a block (a button, the settings), else of the block itself. */
function elPoint(e, n, selector, fx = 0.5, fy = 0.5) {
  const el = e.nodeEl(n.id);
  const target = selector instanceof Element ? selector : selector ? el?.querySelector(selector) : el;
  const p = target ? localPoint(e, n, target, fx, fy) : null;
  if (p) return p;
  const b = boxOf(e, n);
  return { x: b.x + b.w * fx, y: b.y + Math.min(b.h, 80) * fy };
}

/**
 * Where an element sits inside its block, in world units: measured relative to the block itself, so it
 * stays right even when the page has not drawn the camera's latest move yet.
 */
function localPoint(e, n, target, fx, fy) {
  const host = e.nodeEl(n.id);
  if (!host) return null;
  const hr = host.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  if (!hr.width || (!r.width && !r.height)) return null;
  const k = (n.w || host.offsetWidth) / hr.width;
  return { x: n.x + (r.left - hr.left + r.width * fx) * k, y: n.y + (r.top - hr.top + r.height * fy) * k };
}

function cssEscape(s) {
  return window.CSS?.escape ? window.CSS.escape(String(s)) : String(s).replace(/["\\]/g, '\\$&');
}

// ── pacing ──────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * The next frame — or 34 ms, whichever comes first: a minimised or hidden window gets no frames, and an
 * assistant must never wait forever on an animation nobody can see.
 */
const nextFrame = () => new Promise((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(go);
  setTimeout(go, 34);
});

/** At least PACE_MS between two visible actions of the same actor. */
async function pace(A) {
  const wait = PACE_MS - (performance.now() - (A?.lastAction || 0));
  await sleep(Math.max(90, wait));
}
function acted(A) { if (A) A.lastAction = performance.now(); }

// ── the cursors: one per assistant at work (SPEC §13.5) ─────────────────

function ensureCss() {
  if (document.querySelector('link[data-presence]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/presence.css', import.meta.url).href;
  link.dataset.presence = '';
  document.head.append(link);
}

function buildDom() {
  const pill = document.createElement('div');
  pill.className = 'pr-pill';
  pill.setAttribute('role', 'status');
  pill.innerHTML = '<i class="pr-pill-dot"></i><span class="pr-pill-txt"></span><span class="pr-who"></span>'
    + '<button type="button" class="pr-pause" hidden><svg viewBox="0 0 20 20" width="11" height="11" aria-hidden="true"><path d=""/></svg><span></span></button>';
  const host = document.getElementById('tb-actions');
  if (host) host.prepend(pill);
  else document.getElementById('titlebar')?.append(pill);
  const pillTxt = pill.querySelector('.pr-pill-txt');
  try { tip(pillTxt, () => t('presence.pillTip', { name: pillClient }), { placement: 'bottom' }); } catch { /* tooltips not ready */ }
  const pause = pill.querySelector('.pr-pause');
  pause.addEventListener('click', (ev) => { ev.stopPropagation(); setPaused(!paused); });
  try { tip(pause, () => t(paused ? 'presence.resumeTip' : 'presence.pauseTip'), { placement: 'bottom' }); } catch { /* tooltips not ready */ }
  dom = { pill, pillTxt, who: pill.querySelector('.pr-who'), pause, pillT: 0 };
}

const cleanName = (client) => String(client || '').trim() || 'Assistant';

/** « as » of a call: a number (Claude 2) or a few words (Claude · Plan 02); nothing = the assistant itself. */
function tagOf(as) {
  if (as == null || as === '') return null;
  if (typeof as === 'number') return Number.isFinite(as) ? String(Math.max(1, Math.min(99, Math.round(as)))) : null;
  return String(as).replace(/\s+/g, ' ').trim().slice(0, 24).trim() || null;
}

/**
 * A colour that no cursor has. A number asks for its own (Claude 2 is the same colour every time) and names
 * take theirs from the other end, so the two rarely meet; a colour already taken is never given twice.
 */
function slotFor(tag) {
  if (tag == null) return 0;                                   // the assistant alone: the neutral tone
  const used = new Set([...actors.values()].map((a) => a.slot));
  const num = /^\d+$/.test(tag);
  const own = num ? ((Number(tag) - 1) % COLORS) + 1 : 0;
  if (own && !used.has(own)) return own;
  for (let k = 0; k < COLORS; k++) { const i = num ? k + 1 : COLORS - k; if (!used.has(i)) return i; }
  return own || (actors.size % COLORS) + 1;
}

/** The cursor of this call — made on its first action, forgotten after a while without any. */
function actorFor(client, as) {
  const name = cleanName(client);
  const tag = tagOf(as);
  const key = `${name}#${tag == null ? '' : tag.toLowerCase()}`;
  let A = actors.get(key);
  if (A) return A;
  sweep();
  if (actors.size >= MAX_ACTORS) {
    // too many at once: the quietest idle one leaves; if all are at work, this call shares a cursor
    const idle = [...actors.values()].filter((a) => !a.busy).sort((a, b) => a.seen - b.seen)[0];
    if (idle) dropActor(idle);
    else return actors.get(`${name}#`) || [...actors.values()][0];
  }
  A = {
    key, name, tag, slot: slotFor(tag),
    label: tag == null ? name : /^\d+$/.test(tag) ? `${name} ${tag}` : `${name} · ${tag}`,
    el: null, bubble: null, chip: null,
    world: null, visible: false, anim: null, idleT: 0, hideT: 0, sayT: 0,
    lastAction: 0, lastPlaced: null, lastMedia: null, box: null, boardId: null,
    lane: null, mine: new Set(),          // several at once: where its row starts, the blocks it placed
    chain: Promise.resolve(), busy: 0, seen: performance.now()
  };
  buildCursor(A);
  actors.set(key, A);
  refreshPill();
  return A;
}

function buildCursor(A) {
  const el = document.createElement('div');
  el.className = 'pr-cursor';
  el.setAttribute('aria-hidden', 'true');
  if (A.slot) el.dataset.c = String(A.slot);
  el.innerHTML = '<svg class="pr-arrow" viewBox="0 0 20 20" width="22" height="22"><path d="M3.2 2.4 17 9.3l-6.6 1.5-3.1 6.4z"/></svg>'
    + '<span class="pr-label"></span><div class="pr-bubble"></div>';
  el.querySelector('.pr-label').textContent = A.label;
  document.body.append(el);
  A.el = el;
  A.labelEl = el.querySelector('.pr-label');
  A.bubble = el.querySelector('.pr-bubble');

  // its chip in the title bar: a click makes the camera follow this one (again: back to the overview)
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'pr-chip';
  if (A.slot) chip.dataset.c = String(A.slot);
  chip.innerHTML = '<i></i><span></span>';
  chip.querySelector('span').textContent = A.tag ?? A.name;
  chip.addEventListener('click', (ev) => { ev.stopPropagation(); setFollow(A.key); });
  try { tip(chip, () => t(follow === A.key ? 'presence.following' : 'presence.follow', { name: A.label }), { placement: 'bottom' }); } catch { /* tooltips not ready */ }
  A.chip = chip;
  dom?.who.append(chip);
}

function dropActor(A) {
  clearTimeout(A.idleT); clearTimeout(A.hideT); clearTimeout(A.sayT);
  if (A.anim) A.anim.done();
  A.el?.remove();
  A.chip?.remove();
  actors.delete(A.key);
  if (follow === A.key) follow = 'auto';
}

/** Cursors that did nothing for a while leave (their colour is free again). */
function sweep() {
  const now = performance.now();
  for (const A of [...actors.values()]) {
    if (A.busy || A.visible || now - A.seen < ACTOR_TTL_MS) continue;
    dropActor(A);
  }
  refreshPill();                                   // who is still at work (LIVE_MS)
  clearTimeout(sweepT);
  sweepT = actors.size ? setTimeout(sweep, 4000) : 0;
}

/** « Claude pilote Mia », or « 3 Claude pilotent Mia » with one chip each. */
function refreshPill() {
  if (!dom) return;
  const now = performance.now();
  const live = [...actors.values()].filter((a) => a.visible || (a.tag != null && (a.busy || now - a.seen < LIVE_MS)) || follow === a.key);
  if (follow !== 'auto' && !actors.has(follow)) follow = 'auto';
  let text;
  if (live.length <= 1) text = t('presence.pill', { name: live[0]?.name || pillClient });
  else if (new Set(live.map((a) => a.name)).size === 1) text = t('presence.pillMany', { n: live.length, name: live[0].name });
  else text = t('presence.pillMixed', { n: live.length });
  if (paused) text = t('presence.pillPaused');
  if (dom.pillTxt.textContent !== text) dom.pillTxt.textContent = text;
  // « Pause » while someone works — under a green light or in « Auto », where it is the only brake — and
  // « Reprendre » for as long as it is paused
  const working = live.some((a) => a.busy || a.visible);
  dom.pause.hidden = !(paused || working);
  dom.pause.setAttribute('aria-pressed', paused ? 'true' : 'false');
  dom.pause.querySelector('path').setAttribute('d', paused ? 'M6 3.5v13l10-6.5z' : 'M5 3.5h3.4v13H5zM11.6 3.5H15v13h-3.4z');
  dom.pause.querySelector('span').textContent = t(paused ? 'presence.resume' : 'presence.pause');
  dom.who.hidden = live.length < 2;
  // chips in a steady order: numbers first (1, 2, 3…), then names
  const rank = (a) => (a.tag == null ? -1 : /^\d+$/.test(a.tag) ? Number(a.tag) : 1000);
  const order = [...actors.values()].filter((a) => a.chip).sort((a, b) => rank(a) - rank(b));
  if (order.some((a, i) => dom.who.children[i] !== a.chip)) for (const a of order) dom.who.append(a.chip);
  for (const A of order) {
    A.chip.hidden = !live.includes(A);
    A.chip.setAttribute('aria-pressed', follow === A.key ? 'true' : 'false');
  }
}

/** « Pause » of the title bar: actions wait where they are; « Reprendre » lets them go on. */
function setPaused(v) {
  paused = !!v;
  if (!paused) for (const r of resumeWaiters.splice(0)) r();
  refreshPill();
  if (paused && dom) { dom.pill.classList.add('on'); clearTimeout(dom.pillT); }
  else if (dom) { clearTimeout(dom.pillT); dom.pillT = setTimeout(() => dom.pill.classList.remove('on'), PILL_MS); }
}

/** The user picks who the camera follows (a chip of the title bar); the same chip again = the overview. */
function setFollow(key) {
  follow = follow === key || !actors.has(key) ? 'auto' : key;
  refreshPill();
  const A = actors.get(follow);
  const e = ed();
  if (A && A.box && e && boardShown()) ensureVisible(e, A.box, A).catch(() => { /* view stays */ });
}

/** Does the camera move for this one? Alone: yes. Several: the one the user chose, else all of them in view. */
function cameraFollows(A) {
  return follow === 'auto' || follow === A.key || !actors.has(follow);
}

/** A call arrived: show the pill, keep the cursor awake. */
function touch(client, A) {
  if (!dom) return;
  pillClient = cleanName(client);
  const now = performance.now();
  if (A) A.seen = now;
  refreshPill();
  if (!dom.pill.isConnected) {
    const host = document.getElementById('tb-actions');
    if (host) host.prepend(dom.pill);
  }
  dom.pill.classList.add('on');
  clearTimeout(dom.pillT);
  dom.pillT = setTimeout(() => { if (!paused) dom.pill.classList.remove('on'); }, PILL_MS);
  if (A) { if (A.visible) wake(A); }
  else for (const a of actors.values()) if (a.name === pillClient && a.visible) { a.seen = now; wake(a); }
  if (!sweepT && actors.size) sweepT = setTimeout(sweep, 4000);
}

function boardShown() { return state.view === 'board' && !!ed()?.loaded; }

function wake(A) {
  if (!boardShown()) return;
  clearTimeout(A.idleT);
  clearTimeout(A.hideT);
  if (!A.visible) {
    A.visible = true;
    A.el.classList.add('on');
    void getComputedStyle(A.el).opacity;   // start the fade now, even if no frame is drawn yet
  }
  loop();
  A.idleT = setTimeout(() => {
    if (!actors.has(A.key)) return;
    if (A.busy || A.bubble.classList.contains('on') || performance.now() < holdUntil) { wake(A); return; }
    hideCursor(A, false);
  }, IDLE_MS);
}

function hideCursor(A, now) {
  clearTimeout(A.idleT);
  A.el?.classList.remove('on');
  if (now) { A.bubble?.classList.remove('on'); clearTimeout(A.sayT); }
  clearTimeout(A.hideT);
  A.hideT = setTimeout(() => { A.visible = false; }, now ? 0 : 450);
}

function hideAll(now) { for (const A of actors.values()) hideCursor(A, now); }

function loop() {
  if (!raf) raf = requestAnimationFrame(frame);
}

function frame(now) {
  raf = 0;
  let more = false;
  for (const A of actors.values()) {
    const a = A.anim;
    if (a) {
      const k = Math.min(1, (now - a.t0) / a.ms);
      const q = EASE_OUT(k);
      A.world = { x: a.from.x + (a.to.x - a.from.x) * q, y: a.from.y + (a.to.y - a.from.y) * q };
      if (k >= 1) { A.anim = null; a.done(); }
    }
    place(A);
    if (A.anim || A.visible) more = true;
  }
  if (more) loop();
}

/** World → screen every frame: the cursor stays on its block while the camera moves. */
function place(A) {
  const e = ed();
  const el = A.el;
  if (!el) return;
  if (!e || !A.world || !boardShown()) { el.style.visibility = 'hidden'; return; }
  const s = e.worldToScreen(A.world);
  el.style.visibility = '';
  el.style.transform = `translate3d(${Math.round(s.x * 2) / 2}px, ${Math.round(s.y * 2) / 2}px, 0)`;
  // Près du bord droit ou bas de la fenêtre, la bulle (et l'étiquette) passent de l'autre côté de la pointe
  // au lieu de sortir de l'écran. Tailles de mise en page (offsetWidth : la bulle naît à scale .88).
  const M = 8;
  const bubbleOn = A.bubble.classList.contains('on') || !!A.bubble.textContent;
  const bw = bubbleOn ? A.bubble.offsetWidth : 0, bh = bubbleOn ? A.bubble.offsetHeight : 0;
  const lw = A.labelEl.offsetWidth;
  const flipX = s.x + 13 + Math.max(bw, lw) > innerWidth - M && s.x - 6 - Math.max(bw, lw) >= M;
  const flipY = bubbleOn && s.y + 42 + bh > innerHeight - M && s.y - 6 - bh >= M;
  if (el.classList.contains('pr-flip-x') !== flipX) el.classList.toggle('pr-flip-x', flipX);
  if (el.classList.contains('pr-flip-y') !== flipY) el.classList.toggle('pr-flip-y', flipY);
}

/** Glide a cursor's tip to a world point. */
function glideTo(A, world, ms = GLIDE_MS) {
  if (!world || !boardShown() || !A?.el) return Promise.resolve();
  const e = ed();
  if (!A.world || !A.visible) {
    // it comes in from a little up-left of its target, like a hand entering the frame
    const z = e?.camera?.()?.z || 1;
    A.world = { x: world.x - 70 / z, y: world.y - 46 / z };
  }
  wake(A);
  if (A.anim) A.anim.done();
  return new Promise((resolve) => {
    const a = { from: { ...A.world }, to: { ...world }, t0: performance.now(), ms, done: null, timer: 0 };
    let settled = false;
    // ends on its last frame, or on time when no frame comes (minimised window)
    a.done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(a.timer);
      if (A.anim === a) { A.anim = null; A.world = { ...a.to }; place(A); }
      resolve();
    };
    a.timer = setTimeout(a.done, ms + 120);
    A.anim = a;
    loop();
  });
}

/** The little press of a click (run, wire dropped, block placed). */
function press(A) {
  const el = A?.el;
  if (!el) return;
  el.classList.remove('press');
  void el.offsetWidth;
  el.classList.add('press');
  setTimeout(() => el.classList.remove('press'), 220);
}

function say(A, text) {
  A.bubble.textContent = text;
  A.bubble.classList.add('on');
  void getComputedStyle(A.bubble).opacity;
  clearTimeout(A.sayT);
  const ms = Math.min(12000, SAY_MS + Math.max(0, text.length - 120) * 25);
  const end = () => {
    if (performance.now() < holdUntil) { A.sayT = setTimeout(end, 500); return; }   // a capture is being taken
    A.bubble.classList.remove('on');
    if (actors.has(A.key)) wake(A);
  };
  A.sayT = setTimeout(end, ms);
  wake(A);
}


// ── reading the board ───────────────────────────────────────────────────

function describeNode(e, n, R) {
  const def = typeOf(n.type);
  const box = boxOf(e, n);
  const o = { id: n.id, type: n.type, block: def ? tl(def.label) : n.type, title: n.title || null, x: n.x, y: n.y, w: box.w, h: box.h };
  if (n.bypass) o.bypass = true;
  if (n.collapsed) o.collapsed = true;
  if (def) {
    const ins = e.inputsOf(n.id) || {};
    // bloc Modèle (SPEC §23) : les entrées de son modèle (rangées ou non), et ce qu'il fait avec ce qui est branché
    const model = isModelBlock(n);
    const conn = Object.keys(ins).filter((k) => ins[k] && ins[k].length);
    o.inputs = (model ? nodeInputs(n, conn, { all: true }) : (def.inputs || [])).map((i) => {
      const p = { port: i.id, type: i.type, label: tl(i.label) };
      if (i.required) p.required = true;
      if (i.multi) { p.multi = true; if (i.max) p.max = i.max; }
      if (i.unused) p.ignored = true;
      if (i.trial) p.trial = true;
      p.from = (ins[i.id] || []).map((s) => ({ node: s.node, port: s.port }));
      return p;
    });
    o.outputs = (model ? nodeOutputs(n) : (def.outputs || [])).map((p) => ({ port: p.id, type: e.portType(n.id, p.id, 'out') || p.type, label: tl(p.label) }));
    if (model) o.model = modelInfo(n, conn);
    o.params = shownParams(n, { ...defaults(n.type), ...(n.params || {}) });
  }
  if (n.type === 'import') o.media = mediaOf(n);
  if (def?.engine) {
    const st = safe(() => R.state?.(n.id)) || { kind: 'idle' };
    o.state = { kind: st.kind, progress: st.progress ?? null, message: st.message || null, jobId: st.jobId || null };
    o.stale = !!safe(() => R.isStale?.(n.id));
    const run = safe(() => R.current?.(n.id));
    o.result = run ? runInfo(run) : null;
    o.versions = (safe(() => R.list?.(n.id)) || []).length;
  }
  return o;
}

/**
 * Réglages montrés à un assistant : tous pour un bloc ordinaire ; pour un bloc Modèle, ceux de son modèle seulement
 * (les façons de faire de sa famille, ses réglages en ligne hf.*), plus model et workflow.
 */
function shownParams(n, params) {
  if (!isModelBlock(n)) return params;
  const r = safe(() => blockWorkflow(n, connOf(n)));
  if (!r) return params;
  const keep = new Set(['model', 'workflow', 'prompt']);
  if (r.fam.provider !== 'local') {
    // en ligne (30/10) : les réglages du mode retenu, au palier choisi, avec leurs défauts (hf.* non posés compris)
    const tier = tierOf(r.workflow, { ...(n.params || {}), ...params });
    const out = {};
    for (const k of keep) if (k in params) out[k] = params[k];
    for (const pd of r.workflow.params || []) {
      if (!tierAllows(pd, tier)) continue;
      out[pd.id] = pd.id in params ? params[pd.id] : pd.default;
    }
    return out;
  }
  for (const wf of r.fam.def.workflows || []) for (const p of wf.params || []) keep.add(typeof p === 'string' ? p : p.id);
  return Object.fromEntries(Object.entries(params).filter(([k]) => keep.has(k) || k.startsWith('hf.')));
}

/** Entrées reliées d'un bloc (ids). */
function connOf(n) {
  const ins = safe(() => ed()?.inputsOf?.(n.id)) || {};
  return Object.keys(ins).filter((k) => ins[k] && ins[k].length);
}

/** « 4 variantes » : un bloc Modèle qui fait des images sur ce PC, avec une graine (la règle de son bouton, nodes/body.js). */
function variantsOk(e, n) {
  if (!isModelBlock(n)) return false;
  const ins = safe(() => e.inputsOf(n.id)) || {};
  const r = safe(() => blockWorkflow(n, Object.keys(ins).filter((k) => ins[k] && ins[k].length)));
  if (!r || r.blocked || r.fam.provider !== 'local' || r.fam.def?.kind !== 'image') return false;
  return (r.workflow.params || []).some((p) => (typeof p === 'string' ? p : p.id) === 'seed');
}

/** Bloc Modèle : sa famille, ce qu'il fait avec ses fils, les autres façons possibles, ce qui manque ou est ignoré. */
function modelInfo(n, conn) {
  const r = safe(() => blockWorkflow(n, conn));
  if (!r) return { family: null, problem: 'unknown model: set params.model (mia_catalog → types[gen] params.model.choices)' };
  const ports = r.workflow.ports || {};
  const info = { family: r.fam.def.name, where: r.fam.provider === 'local' ? 'local' : 'online (paid)', does: tl(r.workflow.label || {}),
    workflow: r.workflow.id };
  const others = (r.ties || []).filter((w) => w.id !== r.workflow.id);
  if (others.length) info.otherWays = others.map((w) => ({ workflow: w.id, does: tl(w.label || {}) }));
  if (r.blocked) info.connect = r.missing;
  const uses = conn.filter((id) => id !== 'prompt' && ports[id] && !(r.unused || []).includes(id));
  if (uses.length) info.uses = uses;
  if (r.unused?.length) info.ignored = r.unused;
  // rien de branché : ce dont il peut partir (la ligne « Partir de : » de l'écran), port par port
  const starts = safe(() => startPoints({ ...n, data: { ...(n.data || {}), shown: [] } }, conn)) || [];
  if (starts.length) info.startFrom = starts.map((s) => ({ port: s.id, label: tl(s.label), for: s.what.map((w) => tl(w)), ...(s.trial ? { trial: true } : {}) }));
  const trial = conn.filter((id) => ports[id]?.trial);
  if (r.workflow.trial || trial.length) info.trial = r.workflow.trial ? 'the whole way' : trial;
  if (r.fam.provider !== 'local') {
    // modèle en ligne (30/10) : le mode (choisi ou auto), ce qu'il accepte à son palier, son tarif public, les autres
    // modes (et ce qui leur manque), les champs que Mia n'envoie pas
    const accepts = [...(safe(() => modePorts(n, r.workflow)) || [])];
    info.mode = r.forced ? 'chosen (params.workflow)' : 'auto (from the wires)';
    if (r.forced && r.auto && r.auto.id !== r.workflow.id) info.autoWould = r.auto.id;
    info.accepts = accepts;
    const tier = tierOf(r.workflow, n.params || {});
    if (tier) info.tier = tier;
    const off = conn.filter((id) => id !== 'prompt' && ports[id] && !accepts.includes(id));
    if (off.length) info.ignored = [...new Set([...(info.ignored || []), ...off])];
    if (r.workflow.price) info.price = r.workflow.price;
    if (r.workflow.cite) info.cite = r.workflow.cite;
    if (r.workflow.durationFromSource) info.durationFromSource = r.workflow.durationFromSource;
    const modes = r.fam.def.workflows || [];
    if (modes.length > 1) {
      info.modes = modes.map((w) => {
        const x = safe(() => chooseWorkflow(r.fam, conn, w.id));
        return { workflow: w.id, does: tl(w.label || {}), ...(x && x.blocked ? { missing: x.missing } : {}) };
      });
    }
    if ((r.workflow.unsupported || []).length) info.unsupported = r.workflow.unsupported.map((u) => ({ field: u.field, why: tl(u.reason || {}) }));
  }
  return info;
}

function mediaOf(n) {
  const d = n.data || {};
  if (d.placeholder && !d.src) return { waiting: true, kind: d.placeholder.kind || null, label: tl(d.placeholder) };
  if (!d.src) return null;
  return { name: d.name || null, kind: d.kind || null, path: abs(d.src), meta: compactMeta(d.meta) };
}

function runInfo(run) {
  const outputs = Object.entries(run.outputs || {}).map(([port, o]) => ({
    port, path: abs(o.path), kind: o.kind || null, meta: compactMeta(o.meta), poster: abs(o.poster)
  }));
  return { runId: run.runId, mode: run.mode || null, status: run.status || null, model: run.model || null, finished: run.finished || null, outputs };
}

function safe(fn) { try { return fn(); } catch { return null; } }

// ── settings: values checked against the catalog ────────────────────────

function modelChoices(pd) {
  const inv = state.inventory;
  // bloc Modèle (SPEC §23) : une famille du PC (« fam:minimax », « minimax », « MiniMax H3 »), une variante précise
  // de l'inventaire, ou une famille en ligne (« hf:seedance-2-5 », « Seedance 2.5 »)
  if (pd.gen) {
    const list = [];
    const fams = localCatalog().families || {};
    for (const [key, def] of Object.entries(fams)) {
      if (!Array.isArray(def.workflows) || !def.workflows.length) continue;
      list.push({ value: `fam:${key}`, label: def.name, names: [`fam:${key}`, key, def.name] });
      for (const m of inv?.models || []) {
        if (m.status !== 'ready' || m.hidden || m.license === 'forbidden' || localKeyOf(m, fams) !== key) continue;
        list.push({ value: m.id, label: tl(m.label) || m.file, names: [m.id, m.file, m.label?.fr, m.label?.en].filter(Boolean) });
      }
    }
    for (const def of cloudCatalog().families || []) {
      list.push({ value: def.key, label: `${def.name} (${t('presence.online')})`, names: [def.key, def.key.slice(3), def.name] });
    }
    return { list, known: true };
  }
  const caps = pd.caps || [];
  const isLora = caps.includes('lora');
  const list = [];
  if (pd.allowNone) list.push({ value: 'none', names: ['none', 'aucun', 'aucune'] });
  if (!isLora) list.push({ value: 'auto', names: ['auto'] });
  for (const m of inv?.models || []) {
    if (m.status !== 'ready' || m.license === 'forbidden') continue;
    if (isLora) {
      if (!(m.role === 'lora' || (m.caps || []).includes('lora')) || m.hidden) continue;
    } else if (m.hidden || !(m.caps || []).some((c) => caps.includes(c))) continue;
    list.push({ value: m.id, label: tl(m.label) || m.file, names: [m.id, m.file, m.label?.fr, m.label?.en, m.trigger].filter(Boolean) });
  }
  return { list, known: !!inv?.models };
}

function coerce(pd, v, block) {
  const vars = { label: tl(pd.label), key: pd.id, value: String(v), block };
  switch (pd.kind) {
    case 'select':
    case 'seg': {
      const opts = pd.options || [];
      const hit = opts.find((o) => String(o.value) === String(v))
        || opts.find((o) => [o.label?.fr, o.label?.en].some((l) => l && norm(l) === norm(v)));
      if (!hit) fail('badOption', { ...vars, list: opts.map((o) => `${JSON.stringify(o.value)} (${tl(o.label)})`).join(', ') });
      return hit.value;
    }
    case 'slider': {
      const num = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
      if (!Number.isFinite(num)) fail('badNumber', vars);
      if ((pd.min != null && num < pd.min) || (pd.max != null && num > pd.max)) {
        fail('badRange', { ...vars, min: pd.min, max: pd.max, unit: pd.unit ? ` ${pd.unit}` : '' });
      }
      if (pd.step) {
        const base = pd.min ?? 0;
        const dec = (String(pd.step).split('.')[1] || '').length;
        return Number((Math.round((num - base) / pd.step) * pd.step + base).toFixed(dec));
      }
      return num;
    }
    case 'toggle': {
      if (typeof v === 'boolean') return v;
      const s = norm(v);
      if (['true', '1', 'oui', 'yes', 'on'].includes(s)) return true;
      if (['false', '0', 'non', 'no', 'off'].includes(s)) return false;
      return fail('badBool', vars);
    }
    case 'seed':
    case 'frame': {
      const num = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(num)) fail('badNumber', vars);
      return Math.round(num);
    }
    case 'prompt':
    case 'text':
      return v == null ? '' : String(v);
    case 'model': {
      const { list, known } = modelChoices(pd);
      const s = String(v ?? '');
      const hit = list.find((c) => c.value === s) || list.find((c) => c.names.some((x) => norm(x) === norm(s)));
      if (hit) return hit.value;
      if (!known) return s;                       // inventory not read yet: the engine will judge
      return fail('badModel', { ...vars, list: list.slice(0, 14).map((c) => (c.label ? `${c.value} (${c.label})` : c.value)).join(', ') });
    }
    default:
      return v;
  }
}

function checkParams(def, params, block, node = null, notes = null) {
  const errs = [];
  const out = {};
  let known = def.params || [];
  // bloc Modèle en ligne : ses réglages « hf.* » sont ceux du mode que choisira le bloc (fils + params.workflow), à
  // son palier ; un réglage d'un autre mode est gardé avec une note (30/10, plus de « premier gagnant »)
  let cloud = null;
  if (def.ports === 'model') {
    const value = params?.model ?? node?.params?.model ?? (def.params || []).find((p) => p.id === 'model')?.default;
    const fam = familyOf(value, localCatalog(), cloudCatalog(), state.inventory);
    if (fam && fam.provider !== 'local') {
      const extra = [];
      for (const wf of fam.def.workflows || []) for (const p of wf.params || []) if (!extra.some((q) => q.id === p.id)) extra.push(p);
      known = [...known, ...extra];
      cloud = fam;
    }
  }
  // le mode : demandé ici (id, libellé ou "auto"), sinon celui du bloc
  let choice = node?.params?.workflow || null;
  if (cloud && params && 'workflow' in params) {
    const v = params.workflow;
    const ws = cloud.def.workflows || [];
    const hit = v == null || v === '' || norm(v) === 'auto' ? { id: '' }
      : ws.find((w) => w.id === String(v)) || ws.find((w) => [w.label?.fr, w.label?.en].some((l) => l && norm(l) === norm(v)));
    if (!hit) errs.push(t('presence.err.badWorkflow', { block, value: String(v), list: ws.map((w) => `"${w.id}" (${tl(w.label || {})})`).join(', ') }));
    else { out.workflow = hit.id; choice = hit.id || null; }
  }
  const plan = cloud ? safe(() => chooseWorkflow(cloud, node ? connOf(node) : [], choice)) : null;
  const wf = plan?.workflow || null;
  const modeName = wf ? tl(wf.label || {}) : '';
  const own = (k) => (wf?.params || []).find((p) => p.id === k) || null;
  const tierDef = own('hf.tier');
  let tier = wf ? tierOf(wf, node?.params || {}) : null;
  if (tierDef && params && 'hf.tier' in params) { try { tier = String(coerce(tierDef, params['hf.tier'], block)); } catch { /* dit plus bas */ } }
  const othersOf = (k) => (cloud?.def.workflows || []).filter((w) => w !== wf && (w.params || []).some((p) => p.id === k));
  const restrict = (pd) => {
    const only = pd.tierOptions && tier != null ? pd.tierOptions[tier] : null;
    return Array.isArray(only) && pd.options ? { ...pd, options: pd.options.filter((o) => only.map(String).includes(String(o.value))) } : pd;
  };
  for (const [k, v] of Object.entries(params || {})) {
    if (cloud && k === 'workflow') continue;
    const pd = known.find((p) => p.id === k);
    if (!pd) {
      errs.push(t('presence.err.unknownParam', { block, key: k, list: known.map((p) => p.id).join(', ') || t('presence.err.none') }));
      continue;
    }
    if (!cloud || !k.startsWith('hf.') || !wf) {
      try { out[k] = coerce(pd, v, block); } catch (err) { errs.push(err.message); }
      continue;
    }
    const mine = own(k);
    const others = othersOf(k);
    const names = others.map((w) => `« ${tl(w.label || {})} »`).join(', ');
    if (!mine) {
      // réglage d'un autre mode : vérifié selon lui, gardé, et dit
      let okv;
      let lastErr = null;
      for (const w of others) {
        try { okv = coerce((w.params || []).find((p) => p.id === k), v, block); break; } catch (err) { lastErr = err; }
      }
      if (okv === undefined) { errs.push((lastErr && lastErr.message) || t('presence.err.unknownParam', { block, key: k, list: '' })); continue; }
      out[k] = okv;
      notes?.push(t('presence.note.otherMode', { key: k, mode: modeName, others: names }));
      continue;
    }
    try {
      out[k] = coerce(restrict(mine), v, block);
      if (!tierAllows(mine, tier)) notes?.push(t('presence.note.tierOnly', { key: k, tier, tiers: mine.onlyTiers.join(', ') }));
    } catch (err) {
      // permis par un autre mode (Kling Omni : 7 s en références, pas en « Animer ») : gardé, avec une note
      let okv;
      for (const w of others) {
        try { okv = coerce((w.params || []).find((p) => p.id === k), v, block); break; } catch { /* suivant */ }
      }
      if (okv === undefined) { errs.push(err.message); continue; }
      out[k] = okv;
      notes?.push(t('presence.note.outOfMode', { key: k, value: String(v), mode: modeName, others: names }));
    }
  }
  if (errs.length) { const e = new Error(errs.join('\n')); e.user = true; throw e; }
  return out;
}

/** Settings that stay hidden because of their showIf (said back to the assistant). */
function hiddenNotes(def, params) {
  const notes = [];
  for (const pd of def.params || []) {
    if (!pd.showIf || !(pd.id in params)) continue;
    const val = params[pd.showIf.param];
    const ok = pd.showIf.notIn ? !pd.showIf.notIn.includes(val ?? null) : pd.showIf.in ? pd.showIf.in.includes(val) : true;
    if (!ok) notes.push(`${pd.id}: ${t('presence.note.hidden', { param: pd.showIf.param })}`);
  }
  return notes;
}

// ── wiring: port guessed when omitted ───────────────────────────────────

function endOf(x) {
  if (!x) return { node: null, port: null };
  if (typeof x === 'string') {
    const [node, port] = x.split('.');
    return { node, port: port || null };
  }
  return { node: x.node || x.nodeId || x.id || null, port: x.port || null };
}

const kindName = (k) => (has(`graph.kind.${k}`) ? `${t(`graph.kind.${k}`)} (${k})` : k);

function portLabelList(defs) {
  return defs.length ? defs.map((d) => `${d.id} (${d.type}, « ${tl(d.label)} »)`).join(', ') : t('presence.err.none');
}

// ── the methods ─────────────────────────────────────────────────────────

const METHODS = {
  async ui_state() {
    await whenAppReady();
    const e = ed();
    const g = e?.loaded ? e.getGraph() : null;
    const folder = state.project ? await folderOfBoard(state.project.id).catch(() => null) : null;
    return {
      view: state.view || null,
      board: state.project ? { id: state.project.id, name: state.project.name, dir: state.project.dir || null } : null,
      folder,
      readOnly: !!state.readOnly,
      blocks: g ? g.nodes.length : null,
      selection: e?.loaded ? e.selection() : [],
      tabs: openTabs(),
      lang: state.prefs?.lang || 'fr'
    };
  },

  /** A new board — inside a project (folder) when one is named, the project created if needed. */
  async create_project(p, A) {
    await whenAppReady();
    const app = appApi();
    if (!app || !ed()) fail('noEditor');
    const rec = p.recipe ? findRecipe(p.recipe) : null;
    if (p.recipe && !rec) fail('noRecipe', { q: p.recipe, list: recipeList() });
    if (app.tabs?.full?.()) fail('tabsFull');
    const folderQ = folderQuery(p.folder ?? p.folderId);
    const { folder, created, notes: folderNotes } = folderQ ? await ensureFolder(folderQ, p.color) : { folder: null, created: false, notes: [] };
    const name = (p.name ? String(p.name).trim().slice(0, 120) : '') || (rec ? tl(rec.label) : '') || t('app.untitled');
    // the store makes the board (in its folder), then the app opens it like a click on its card
    let r;
    try {
      r = await window.mia.projects.create({ name, recipe: rec?.id, ...(folder ? { folderId: folder.id } : {}) });
    } catch (err) { r = { ok: false, error: err?.message }; }
    if (answerFailed(r) || !r.id) fail('createFailed', { why: why(r) });
    if (!(await app.openProject(r.id))) fail('openFailed');
    const notes = [];
    if (created) notes.push(t('presence.note.folderCreated', { folder: folder.name }), ...(folderNotes || []));
    if (folder) {
      // a Mia whose store ignores folderId leaves the board at the root: say so
      const meta = (await listBoards()).find((b) => b.id === r.id);
      if (meta && folderIdOf(meta) !== folder.id) notes.push(t('presence.note.folderIgnored', { folder: folder.name }));
    }
    const e = ed();
    let blocks = [];
    if (rec && e?.loaded) {
      await pace(A);
      const ids = e.insertRecipe(rec) || [];
      blocks = mapRecipe(rec, ids, e);
      acted(A);
      try { await app.flushSave?.(); } catch { /* the debounced save follows */ }
      requestAnimationFrame(() => { try { e.fit(); } catch { /* view stays */ } });
    }
    if (e?.loaded) {
      await sleep(120);
      await glideTo(A, viewCenter(e));
    }
    const out = {
      boardId: r.id, name: state.project?.name || r.name || name, dir: state.project?.dir || null,
      folder: folder ? { id: folder.id, name: folder.name, created } : null,
      blocks
    };
    if (notes.length) out.notes = notes;
    return out;
  },

  /** A board by id, name, « Projet / Planche », {folder, name}, or a project alone (its latest board). */
  async open_project(p, A) {
    await whenAppReady();
    const app = appApi();
    if (!app) fail('noEditor');
    if (!(p.id || p.boardId || p.projectId || p.name || p.folder || p.folderId)) fail('needProject');
    const [boards, folders] = await Promise.all([listBoards(), listFolders()]);
    const { board: hit, folder, latest } = resolveBoard(p, boards, folders);
    if (state.project?.id !== hit.id && app.tabs && typeof app.tabs.has === 'function' && !app.tabs.has(hit.id) && app.tabs.full?.()) fail('tabsFull');
    const ok = await app.openProject(hit.id);
    if (!ok) fail('openFailed');
    const g = ed()?.getGraph();
    const out = {
      boardId: hit.id, name: state.project?.name || hit.name, dir: state.project?.dir || hit.dir || null,
      folder: folder ? { id: folder.id, name: folder.name } : null,
      blocks: g ? g.nodes.length : 0
    };
    if (latest && folder) {
      out.note = t('presence.note.latestBoard', {
        folder: folder.name,
        list: boards.filter((b) => folderIdOf(b) === folder.id).map((b) => `${b.id} (${b.name})`).join(', ')
      });
    }
    return out;
  },

  /** A project (folder of boards); an existing one with that name is returned rather than doubled. */
  async create_folder(p, A) {
    await whenAppReady();
    const api = foldersApi();
    if (!api) fail('noFolders');
    const name = String(p.name ?? '').trim().slice(0, 120).trim();
    if (!name) fail('needFolderName');
    const color = cleanColor(p.color);
    return oneFolderAtATime(async () => {
      let hit = await findFolderByName(name);
      let made = null;
      if (!hit) {
        made = await makeFolder(name, color);
        if (made.existed) hit = made.folder;      // the store found it, inside its own lock
      }
      if (hit) {
        const boards = (await listBoards()).filter((b) => folderIdOf(b) === hit.id);
        return {
          folderId: hit.id, name: hit.name, color: hit.color ?? null, existed: true,
          boards: boards.map((b) => ({ id: b.id, name: b.name })),
          note: t('presence.note.folderExisted', { folder: hit.name })
        };
      }
      const { folder: f, notes } = made;
      const out = { folderId: f.id, name: f.name, color: f.color ?? null, existed: false, boards: [] };
      if (notes.length) out.note = notes.join(' ');
      return out;
    });
  },

  async get_board(p, A) {
    const e = await board(p);
    const R = await getRuns();
    const g = e.getGraph();
    return {
      board: { id: state.project.id, name: state.project.name, dir: state.project.dir || null, folder: await folderOfBoard(state.project.id).catch(() => null) },
      readOnly: !!state.readOnly,
      blocks: g.nodes.map((n) => describeNode(e, n, R)),
      wires: g.edges.map((x) => ({ id: x.id, from: { ...x.from }, to: { ...x.to } })),
      sections: (g.groups || []).map((s) => ({ id: s.id, title: s.title || null, x: s.x, y: s.y, w: s.w, h: s.h, nodeIds: safe(() => e.sectionNodes?.(s.id)) || [] })),
      // blocks that cover each other now, at their real height (a block grows when its result arrives): tidy them
      overlaps: overlapsOf(e),
      selection: e.selection(),
      camera: g.camera || null,
      // what the user has on screen right now (ids of the blocks in view) and the other boards open in tabs
      inView: inView(e),
      tabs: openTabs()
    };
  },

  async add_block(p, A) {
    const e = await board(p, { write: true });
    const def = findType(p.type);
    if (!def) fail('unknownType', { type: p.type ?? '', list: typeList() });
    const modeNotes = [];
    const params = p.params ? checkParams(def, p.params, tl(def.label), null, modeNotes) : {};
    const w = def.width || 288;
    const h = estimateH(def);
    let pos;
    if (p.at && Number.isFinite(+p.at.x) && Number.isFinite(+p.at.y)) pos = { x: Math.round(+p.at.x), y: Math.round(+p.at.y) };
    else pos = placeFor(e, A, { w, h, near: p.near });
    // the place is kept while the cursor travels: another actor placing now goes elsewhere
    const held = { x: pos.x, y: pos.y, w, h };
    pending.add(held);
    let id;
    try {
      await ensureVisible(e, { x: pos.x, y: pos.y, w, h }, A);
      await glideTo(A, { x: pos.x + 26, y: pos.y + 18 });
      await pace(A);
      press(A);
      id = e.addNode(def.id, pos, { params });
    } finally { pending.delete(held); }
    acted(A);
    if (!id) fail(state.readOnly ? 'readOnly' : 'addFailed');
    if (p.title) e.updateNode(id, { title: String(p.title).trim().slice(0, 80) }, { history: false });
    A.lastPlaced = id;
    A.mine.add(id);
    // the real height is known now: if the block grew onto a neighbour, it slides down (same undo step)
    await nextFrame();
    const n = e.getNode(id);
    if (n && !(p.at && Number.isFinite(+p.at.x))) {
      const b = boxOf(e, n);
      const spot = freeSpot(allBoxes(e), n.x, n.y, b.w, b.h, id);
      if (spot.y !== n.y) e.updateNode(id, { y: spot.y }, { history: false });
    }
    const node = e.getNode(id);
    return {
      nodeId: id, type: def.id, block: tl(def.label), x: node.x, y: node.y,
      // un bloc Modèle n'a que les entrées de son modèle (SPEC §23), rangées ou non
      inputs: nodeInputs(node, [], { all: true }).map((i) => ({ port: i.id, type: i.type, label: tl(i.label), ...(i.required ? { required: true } : {}), ...(i.multi ? { multi: true, max: i.max || null } : {}) })),
      outputs: nodeOutputs(node).map((o) => ({ port: o.id, type: e.portType(id, o.id, 'out') || o.type, label: tl(o.label) })),
      params: shownParams(node, { ...defaults(def.id), ...(node.params || {}) }),
      notes: [...hiddenNotes(def, params), ...modeNotes]
    };
  },

  async connect(p, W) {
    const e = await board(p, { write: true });
    const from = endOf(p.from), to = endOf(p.to);
    const A = nodeOf(e, from.node), B = nodeOf(e, to.node);
    if (A.id === B.id) fail('selfWire');
    // entrées et sorties telles que le bloc les montre (un bloc Modèle : celles de son modèle, SPEC §23)
    const outs = nodeOutputs(A), ins = nodeInputs(B, [], { all: true });
    const a = blockName(A), b = blockName(B);
    if (!outs.length) fail('noOutputs', { block: a });
    if (!ins.length) fail('noInputs', { block: b });
    if (from.port && !outs.some((o) => o.id === from.port)) fail('noOutPort', { block: a, port: from.port, list: portLabelList(outs) });
    if (to.port && !ins.some((i) => i.id === to.port)) fail('noInPort', { block: b, port: to.port, list: portLabelList(ins) });

    const wired = e.inputsOf(B.id) || {};
    // bloc Modèle, comme un fil lâché sur le corps : l'entrée principale de son modèle tant qu'elle a de la place
    // (MiniMax : 2e, 3e image → toujours les références), puis une entrée qui sert seule (un son dans MiniMax → « Son à
    // suivre », pas les sons de référence qui exigent des images)
    const fam = isModelBlock(B) ? safe(() => blockFamily(B)) : null;
    const main = fam ? (safe(() => mainPorts(fam)) || []) : [];
    const conn = Object.keys(wired).filter((k) => (wired[k] || []).length);
    const alone = (id) => { const r = safe(() => blockWorkflow(B, [...conn, id])); return !!r && !r.blocked && !(r.unused || []).includes(id); };
    const rank = (i) => {
      const n = (wired[i.id] || []).length;
      if (!n && i.required) return 0;
      if (main.includes(i.id) && (!n || (i.multi && (!i.max || n < i.max)))) return 0.5;
      if (!n) return fam && alone(i.id) ? 0.75 : 1;
      if (i.multi && (!i.max || n < i.max)) return 2;
      return 3;
    };
    const inOrder = to.port ? ins.filter((i) => i.id === to.port) : ins.slice().sort((x, y) => rank(x) - rank(y));
    const outCands = from.port ? outs.filter((o) => o.id === from.port) : outs;
    let pick = null;
    for (const o of outCands) {
      const ot = e.portType(A.id, o.id, 'out') || o.type;
      const i = inOrder.find((x) => compatible(ot, x.type));
      if (i) { pick = { o, i, ot }; break; }
    }
    if (!pick) {
      const o = outCands[0];
      const ot = e.portType(A.id, o.id, 'out') || o.type;
      const unknown = ot === 'media' ? t('presence.err.unknownKind', { a }) : '';
      const okIns = ins.filter((x) => compatible(ot, x.type));
      if (to.port) {
        const i = ins.find((x) => x.id === to.port);
        const err = new Error(t('presence.err.incompatible', {
          out: o.id, outType: kindName(ot), a, in: i.id, inType: kindName(i.type), b, list: portLabelList(okIns)
        }) + unknown);
        err.user = true;
        throw err;
      }
      const err = new Error(t('presence.err.noCompatible', { a, b, outType: kindName(ot), list: portLabelList(ins) }) + unknown);
      err.user = true;
      throw err;
    }
    const count = (wired[pick.i.id] || []).length;
    if (pick.i.multi && pick.i.max && count >= pick.i.max) fail('full', { in: tl(pick.i.label), b, max: pick.i.max });
    const replaced = !pick.i.multi && count > 0 ? (wired[pick.i.id] || []).map((s) => ({ ...s })) : [];
    // never replace a wire on a guessed input: only when the assistant named that input
    if (replaced.length && !to.port) fail('wouldReplace', { b, port: tl(pick.i.label), list: portLabelList(ins) });

    await ensureVisible(e, union([boxOf(e, A), boxOf(e, B)]), W);
    await glideTo(W, portPoint(e, A.id, pick.o.id, 'out'));
    await sleep(80);
    await glideTo(W, portPoint(e, B.id, pick.i.id, 'in'), GLIDE_MS + 60);
    await pace(W);
    press(W);
    const edgeId = e.connect(A.id, pick.o.id, B.id, pick.i.id);
    acted(W);
    if (!edgeId) fail('refused');
    const out = { wireId: edgeId, from: { node: A.id, port: pick.o.id }, to: { node: B.id, port: pick.i.id }, type: pick.ot, replaced };
    // bloc Modèle : le fil sert-il au mode retenu ? (sinon il est ignoré au calcul : le dire, et le mode qui s'en sert)
    if (fam) {
      const Bn = e.getNode(B.id) || B;
      const r = safe(() => blockWorkflow(Bn, connOf(Bn)));
      const accepts = r ? (fam.provider !== 'local' ? (safe(() => modePorts(Bn, r.workflow)) || new Set()) : null) : null;
      const off = r && ((r.unused || []).includes(pick.i.id) || (accepts && !accepts.has(pick.i.id)));
      // in the mode, but not at the chosen tier (Kling 3.0 Turbo: no end image): the tier is the reason, not the mode
      const portDef = r && ((r.workflow && r.workflow.ports) || {})[pick.i.id];
      const tierDef = r && ((r.workflow && r.workflow.params) || []).find((x) => x && x.id === 'hf.tier');
      const tier = r ? safe(() => tierOf(r.workflow, Bn.params || {})) : null;
      const byTier = off && fam.provider !== 'local' && portDef && tierDef && !(r.unused || []).includes(pick.i.id)
        && Array.isArray(portDef.onlyTiers) && !tierAllows(portDef, tier);
      const tierName = (v) => { const o = (tierDef?.options || []).find((x) => String(x.value) === String(v)); return o ? tl(o.label || {}) || String(v) : String(v); };
      if (byTier) {
        out.note = t('presence.note.wireTier', {
          port: tl(pick.i.label), tier: tierName(tier), tiers: portDef.onlyTiers.map(tierName).join(', '), value: portDef.onlyTiers[0],
        });
        out.ignored = true;
      } else if (off) {
        const taker = (fam.def.workflows || []).find((w) => w !== r.workflow && (w.ports || {})[pick.i.id]);
        out.note = t('presence.note.wireIgnored', {
          mode: tl(r.workflow.label || {}), port: tl(pick.i.label),
          hint: taker && fam.provider !== 'local' ? t('presence.note.wireHint', { mode: tl(taker.label || {}), id: taker.id }) : '',
        }).trim();
        out.ignored = true;
      }
    }
    return out;
  },

  async set_params(p, A) {
    const e = await board(p, { write: true });
    const n = nodeOf(e, p.nodeId);
    const def = typeOf(n.type);
    const modeNotes = [];
    const clean = checkParams(def || { params: [] }, p.params || {}, blockName(n), n, modeNotes);
    if (!Object.keys(clean).length) return { nodeId: n.id, params: shownParams(n, { ...defaults(n.type), ...(n.params || {}) }), notes: modeNotes };
    await ensureVisible(e, boxOf(e, n), A);
    const controls = safe(() => e.slotEls(n.id)?.controls) || '.nb-foot';
    await glideTo(A, elPoint(e, n, controls, 0.42, 0.3));
    await pace(A);
    e.updateNode(n.id, { params: clean });
    acted(A);
    const after = { ...defaults(n.type), ...(e.getNode(n.id)?.params || {}) };
    const shown = shownParams(e.getNode(n.id) || n, after);
    const notes = [...hiddenNotes(def || {}, after).filter((x) => Object.keys(clean).some((k) => x.startsWith(`${k}:`))), ...modeNotes];
    // un bloc Modèle : ce qu'il fait maintenant (le mode a pu changer)
    const model = isModelBlock(n) ? safe(() => modelInfo(e.getNode(n.id), connOf(n))) : null;
    return { nodeId: n.id, params: shown, notes, ...(model ? { model } : {}) };
  },

  async rename_block(p, A) {
    const e = await board(p, { write: true });
    const n = nodeOf(e, p.nodeId);
    await ensureVisible(e, boxOf(e, n), A);
    await glideTo(A, elPoint(e, n, '.n-title', 0.3, 0.6));
    await pace(A);
    e.updateNode(n.id, { title: p.title == null ? null : String(p.title).trim().slice(0, 80) || null });
    acted(A);
    return { nodeId: n.id, title: e.getNode(n.id)?.title || null, block: blockName(e.getNode(n.id)) };
  },

  async remove_blocks(p, A) {
    const e = await board(p, { write: true });
    const ids = (Array.isArray(p.nodeIds) ? p.nodeIds : p.nodeIds ? [p.nodeIds] : []).map(String);
    if (!ids.length) fail('needIds');
    const nodes = ids.map((id) => nodeOf(e, id));
    await ensureVisible(e, union(nodes.map((n) => boxOf(e, n))), A);
    await glideTo(A, elPoint(e, nodes[0], '.n-head', 0.5, 0.5));
    await pace(A);
    press(A);
    e.removeNodes(nodes.map((n) => n.id));
    acted(A);
    for (const a of actors.values()) {
      if (a.lastPlaced && !e.getNode(a.lastPlaced)) a.lastPlaced = null;
      if (a.lastMedia && !e.getNode(a.lastMedia)) a.lastMedia = null;
    }
    return { removed: nodes.map((n) => ({ id: n.id, block: blockName(n) })) };
  },

  async import_media(p, A) {
    const e = await board(p, { write: true });
    const paths = Array.isArray(p.paths) ? p.paths : [];
    let into = null;
    if (p.into) {
      into = nodeOf(e, p.into);
      if (into.type !== 'import') fail('notImport');
    }
    const def = typeOf('import');
    const w = def?.width || 336;
    let at, held = null;
    if (into) {
      await ensureVisible(e, boxOf(e, into), A);
      await glideTo(A, elPoint(e, into, null, 0.5, 0.35));
    } else {
      const pos = placeFor(e, A, { w, h: 300, near: p.near, media: !p.near });
      at = { x: pos.x + w / 2, y: pos.y + 18 };          // the editor puts the block's top-left at (x - w/2, y - 18)
      held = { x: pos.x, y: pos.y, w, h: 300 * Math.max(1, paths.length) };
      pending.add(held);                                  // kept while the files are copied (see add_block)
      await ensureVisible(e, { x: pos.x, y: pos.y, w, h: 300 }, A);
      await glideTo(A, { x: pos.x + 26, y: pos.y + 18 });
    }
    let ids;
    try {
      await pace(A);
      press(A);
      ids = (await e.importFiles(paths, at, into ? into.id : undefined)) || [];
    } finally { if (held) pending.delete(held); }
    acted(A);
    if (!ids.length) fail('importFailed');
    A.lastMedia = ids[ids.length - 1];
    for (const id of ids) A.mine.add(id);
    if (!into) A.lastPlaced = A.lastPlaced && e.getNode(A.lastPlaced) ? A.lastPlaced : null;
    const blocks = ids.map((id) => {
      const n = e.getNode(id);
      return { nodeId: id, block: blockName(n), name: n?.data?.name || null, kind: n?.data?.kind || null, path: abs(n?.data?.src), meta: compactMeta(n?.data?.meta), x: n?.x, y: n?.y };
    });
    const out = { blocks };
    if (ids.length < paths.length) out.note = t('presence.note.partial', { n: paths.length - ids.length });
    return out;
  },

  async insert_recipe(p, A) {
    const e = await board(p, { write: true });
    const rec = findRecipe(p.recipe);
    if (!rec) fail('noRecipe', { q: p.recipe ?? '', list: recipeList() });
    let at = p.at && Number.isFinite(+p.at.x) && Number.isFinite(+p.at.y) ? { x: +p.at.x, y: +p.at.y } : null;
    if (!at) {
      // beside what is already there, never on top of it
      const boxes = allBoxes(e);
      if (boxes.length) {
        const xs = rec.nodes.map((n) => n.x), ys = rec.nodes.map((n) => n.y);
        const rw = Math.max(...xs) - Math.min(...xs) + 336, rh = Math.max(...ys) - Math.min(...ys) + 420;
        const bb = union(boxes);
        at = { x: bb.x + bb.w + GAP_X * 2 + rw / 2, y: bb.y + rh / 2 };
        await ensureVisible(e, { x: at.x - rw / 2, y: at.y - rh / 2, w: rw, h: rh }, A);
      }
    }
    await glideTo(A, at || viewCenter(e));
    await pace(A);
    press(A);
    const ids = e.insertRecipe(rec, at || undefined) || [];
    acted(A);
    const blocks = mapRecipe(rec, ids, e);
    if (blocks.length) A.lastPlaced = blocks[blocks.length - 1].nodeId;
    for (const b of blocks) A.mine.add(b.nodeId);
    return { recipe: rec.id, blocks };
  },

  async arrange(p, A) {
    const e = await board(p, { write: true });
    const g = e.getGraph();
    if (!g.nodes.length) fail('noNodes');
    const layout = p.layout == null ? 'flow' : String(p.layout);
    if (layout !== 'flow' && layout !== 'grid') fail('badLayout');
    let ids = (Array.isArray(p.nodeIds) ? p.nodeIds : p.nodeIds ? [p.nodeIds] : []).map(String);
    ids = ids.map((id) => nodeOf(e, id).id);
    let section = null;
    if (p.sectionId) {
      section = String(p.sectionId);
      const members = typeof e.sectionNodes === 'function' ? e.sectionNodes(section) : null;
      if (!members) {
        const list = (g.groups || []).map((x) => (x.title ? `${x.id} (« ${x.title} »)` : x.id)).join(', ');
        fail('unknownSection', { id: section, list: list || t('presence.err.none') });
      }
      if (!ids.length) ids = members;
    }
    const part = ids.length > 0;
    const target = part ? ids : g.nodes.map((n) => n.id);
    await glideTo(A, part ? centerOf(union(target.map((id) => boxOf(e, e.getNode(id))))) : viewCenter(e));
    await pace(A);
    let moved;
    const opts = { layout, columns: Number(p.columns) || 0, section };
    // the editor's own arrange glides on animation frames: a minimised window gives none, so it never
    // holds the assistant longer than a few seconds (it finishes when the window comes back)
    if (typeof e.arrange === 'function') moved = await Promise.race([e.arrange(part ? ids : null, opts), sleep(3000)]);
    else moved = await arrangeFallback(e);
    acted(A);
    await sleep(60);
    try { e.fit(part ? ids : undefined); } catch { /* view stays */ }
    await sleep(CAMERA_MS);
    return {
      arranged: target.length, layout, moved: typeof moved === 'number' ? moved : null,
      blocks: target.map((id) => { const b = boxOf(e, e.getNode(id)); return { nodeId: id, x: b.x, y: b.y, w: b.w, h: b.h }; }),
      overlaps: overlapsOf(e)
    };
  },

  /** Move blocks (top-left corner, board coordinates), never onto another block; one undoable step. */
  async move_blocks(p, A) {
    const e = await board(p, { write: true });
    const moves = new Map();
    if (Array.isArray(p.moves) && p.moves.length) {
      for (const m of p.moves) {
        const n = nodeOf(e, m?.nodeId);
        const x = Number(m.x), y = Number(m.y);
        if (m.x == null || m.y == null || !Number.isFinite(x) || !Number.isFinite(y)) fail('badMove', { block: blockName(n) });
        moves.set(n.id, { x: snapNear(x), y: snapNear(y) });
      }
    } else if (p.nodeIds != null && (Number.isFinite(Number(p.dx)) || Number.isFinite(Number(p.dy)))) {
      const ids = (Array.isArray(p.nodeIds) ? p.nodeIds : [p.nodeIds]).map(String);
      const dx = Number(p.dx) || 0, dy = Number(p.dy) || 0;
      for (const id of ids) { const n = nodeOf(e, id); moves.set(n.id, { x: snapNear(n.x + dx), y: snapNear(n.y + dy) }); }
    } else fail('needMoves');
    if (!moves.size) fail('needMoves');
    // where every block would be: none may cover another (moved or not), at their real height
    const after = e.getGraph().nodes.map((n) => ({ id: n.id, ...boxOf(e, n), ...(moves.get(n.id) || {}) }));
    for (const [id] of moves) {
      const b = after.find((x) => x.id === id);
      const hit = after.find((o) => o.id !== id && b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
      if (hit) fail('moveOverlap', { a: blockName(e.getNode(id)), b: blockName(e.getNode(hit.id)) });
    }
    const first = e.getNode([...moves.keys()][0]);
    await ensureVisible(e, boxOf(e, first), A);
    await glideTo(A, elPoint(e, first, '.n-title', 0.5, 0.9));
    await pace(A);
    press(A);
    if (typeof e.moveNodes === 'function') await Promise.race([e.moveNodes(moves), sleep(3000)]);
    else for (const [id, m] of moves) e.updateNode(id, m);
    acted(A);
    const end = moves.get([...moves.keys()].pop());
    await glideTo(A, { x: end.x + 26, y: end.y + 18 });
    return {
      moved: [...moves.keys()].map((id) => { const b = boxOf(e, e.getNode(id)); return { nodeId: id, x: b.x, y: b.y, w: b.w, h: b.h }; }),
      overlaps: overlapsOf(e)
    };
  },

  async run(p, A) {
    const e = await board(p);
    const n = nodeOf(e, p.nodeId);
    const def = typeOf(n.type);
    // une Consigne dont « Réécrire en anglais » est cochée se lance pour sa réécriture seule (« Réécrire maintenant »)
    const rewriting = n.type === 'text' && n.params?.rewrite === true;
    if (!def?.engine && !rewriting) fail('notRunnable', { block: blockName(n) });
    const variants = p.variants == null ? 0 : Math.max(2, Math.min(8, Math.round(Number(p.variants)) || 4));
    if (variants && !variantsOk(e, n)) fail('noVariants', { block: blockName(n) });
    let mode = p.mode ? String(p.mode) : null;
    // un seul « Générer », comme à l'écran : les réglages du bloc tels quels (le mode final) ; l'aperçu (petite
    // définition, plus court) reste possible quand l'assistant le demande
    if (Array.isArray(def.modes) && def.modes.length) {
      // « Rendu : Esquisse » sur le bloc : sans mode demandé, l'assistant lance ce que le bouton lancerait
      const Rd = mode ? null : await getRuns();
      if (!mode && def.modes.includes('preview') && safe(() => Rd.wantsDraft?.(n.id))) mode = 'preview';
      if (!mode) mode = def.modes.includes('final') ? 'final' : def.modes[0];
      else if (!def.modes.includes(mode)) fail('badMode', { mode, list: def.modes.join(', ') });
    } else mode = null;
    const R = await getRuns();
    const st = safe(() => R.state?.(n.id));
    // boardId, and projectId: its old name (deprecated, kept for assistants written before SPEC §18)
    const where = { boardId: state.project.id, projectId: state.project.id };
    if (st && ACTIVE.has(st.kind) && st.jobId) return { jobId: st.jobId, nodeId: n.id, ...where, mode, already: true };

    // feu vert (SPEC §13.7) : un calcul lourd ou payant demandé par un assistant n'est pas lancé, il est proposé
    // dans « À générer » ; un calcul léger du PC (extraire une image, couper…) part tout de suite
    const online = n.type === 'gen' && String(n.params?.model || '').startsWith('hf:');
    if (GL.enabled() && !rewriting && (online || def.engine?.gpu !== 'none')) {
      await ensureVisible(e, boxOf(e, n), A);
      await glideTo(A, elPoint(e, n, '.nb-foot button.shiny, .nb-foot .btn-primary', 0.5, 0.5));
      acted(A);
      const item = GL.addRun({ nodeId: n.id, boardId: state.project.id, mode, variants, by: A.label, online });
      return { awaitingUser: true, pendingId: item.id, nodeId: n.id, ...where, block: blockName(n), mode, note: t('presence.note.toGenerate') };
    }
    await ensureVisible(e, boxOf(e, n), A);
    const btnSel = rewriting ? '.nb-rw .btn' : variants ? '.nb-foot .nb-actions button:not(.shiny)'
      : '.nb-foot button.shiny, .nb-foot .btn-primary';
    await glideTo(A, elPoint(e, n, btnSel, 0.5, 0.5));
    await pace(A);
    press(A);
    const out = await launchRun(e, n, mode, variants, where, A);
    // « Auto »: the line this block had in « À générer » (proposed before the switch) is now launched
    GL.launched({ nodeId: n.id, boardId: where.boardId, jobId: out.jobId || null, jobIds: out.jobIds || null });
    return out;
  },

  async get_output(p, A) {
    const e = await board(p);
    const n = nodeOf(e, p.nodeId);
    const name = blockName(n);
    if (n.type === 'import') {
      const m = mediaOf(n);
      if (!m || m.waiting) fail('noMedia', { block: name });
      return { nodeId: n.id, block: name, outputs: [{ port: 'out', path: m.path, kind: m.kind, meta: m.meta }] };
    }
    if (n.type === 'text') {
      const o = { port: 'text', text: n.params?.text ?? '', negative: n.params?.negative ?? '' };
      if (n.params?.rewrite === true) {
        // « Réécrire en anglais » : la réécriture de CE texte (ce que reçoit l'aval), null tant qu'elle n'est pas faite
        const R = await getRuns();
        const done = safe(() => R.list?.(n.id).find((r) => r.params?.text === o.text && r.outputs?.text));
        o.rewritten = done?.outputs?.text?.meta?.text ?? null;
      }
      return { nodeId: n.id, block: name, outputs: [o] };
    }
    const R = await getRuns();
    const run = safe(() => R.current?.(n.id));
    if (!run) fail('noResult', { block: name });
    const info = runInfo(run);
    if (p.port) {
      const o = info.outputs.find((x) => x.port === p.port);
      if (!o) fail('noOutPortResult', { block: name, port: p.port, list: info.outputs.map((x) => x.port).join(', ') || t('presence.err.none') });
      info.outputs = [o];
    }
    const st = safe(() => R.state?.(n.id));
    return { nodeId: n.id, block: name, stale: !!safe(() => R.isStale?.(n.id)), busy: !!(st && ACTIVE.has(st.kind)), ...info };
  },

  async focus(p, A) {
    const e = await board(p);
    const ids = (Array.isArray(p.nodeIds) ? p.nodeIds : p.nodeIds ? [p.nodeIds] : p.nodeId ? [p.nodeId] : []).map(String);
    if (!ids.length) fail('needIds');
    const nodes = ids.map((id) => nodeOf(e, id));
    if (nodes.length === 1) e.focusNode(nodes[0].id);
    else { e.select(nodes.map((n) => n.id)); e.fit(nodes.map((n) => n.id)); }
    await sleep(CAMERA_MS + 40);
    await glideTo(A, elPoint(e, nodes[0], '.n-title', 0.5, 0.9));
    acted(A);
    return { focused: nodes.map((n) => n.id) };
  },

  async add_section(p, A) {
    const e = await board(p, { write: true });
    const ids = (Array.isArray(p.nodeIds) ? p.nodeIds : p.nodeIds ? [p.nodeIds] : []).map(String);
    if (!ids.length) fail('needIds');
    const nodes = ids.map((id) => nodeOf(e, id));
    const tones = ['grey', 'teal', 'green', 'yellow', 'orange', 'red'];
    const title = String(p.title ?? '').trim().slice(0, 80) || null;
    const gid = e.addSection({ around: nodes.map((n) => n.id) }, { title, tone: tones.includes(p.tone) ? p.tone : null, edit: false, select: false });
    if (!gid) fail('needIds');
    const g = (e.getGraph()?.groups || []).find((x) => x.id === gid);
    if (g) await glideTo(A, { x: g.x + 24, y: g.y - 10 });
    acted(A);
    return { sectionId: gid, title: g ? g.title : title, around: nodes.map((n) => n.id) };
  },

  async say(p, A) {
    await whenAppReady();
    const text = String(p.text ?? '').trim().slice(0, 400);
    if (!text) fail('emptyText');
    if (!dom) return { shown: false };
    const e = ed();
    if (boardShown() && e) {
      if (!A.world) await glideTo(A, viewCenter(e));
      say(A, text);
      return { shown: true };
    }
    return { shown: false, view: state.view };
  },

  /** The assistant says what it is about to do and waits for the user's green light (SPEC §13.7). */
  async request(p, A) {
    await whenAppReady();
    if (!GL.enabled()) return { state: 'accepted', mode: 'auto', note: t('presence.note.goOff') };
    // training:true — a LoRA training is being prepared: the card says so, and that a second click will follow
    const r = GL.request({ client: A.name, id: p.requestId ? String(p.requestId) : null, title: p.title, summary: p.summary, steps: p.steps, runs: p.runs, training: p.training === true });
    const st = await Promise.race([r.answered, sleep(PAUSE_WAIT_MS).then(() => 'pending')]);
    // the card waits, and the user switches to « Auto » meanwhile: accepted, and it says so
    const out = { requestId: r.id, state: st, mode: GL.mode() };
    if (st === 'pending') out.note = t('presence.note.goPending');
    else if (st === 'accepted') out.note = !GL.enabled() ? t('presence.note.goOff') : t(p.training === true ? 'presence.note.goTraining' : 'presence.note.goAccepted');
    else out.note = t('presence.err.declined');
    return out;
  },

  /** The request, the green light, the pause, and what became of each computation proposed (« À générer »). */
  async pending() {
    await whenAppReady();
    const e = ed();
    const snap = GL.snapshot();
    const out = {
      ...snap, paused,
      toGenerate: snap.toGenerate.map((x) => ({ ...x, block: x.boardId === state.project?.id && e?.loaded && e.getNode(x.nodeId) ? blockName(e.getNode(x.nodeId)) : null }))
    };
    // « Auto »: what it means, and what became of the lines proposed before the switch
    if (snap.mode === 'auto') out.note = t(snap.toGenerate.some((x) => x.state === 'waiting') ? 'presence.note.autoBefore' : 'presence.note.goOff');
    return out;
  },

  // ── training a LoRA (SPEC « Entraîner un LoRA ») ──────────────────────
  // The training lives in the main process (window.mia.train.*): what an assistant prepares is the very draft the
  // « Entraînements » screen shows, signed with its name. The cursor stays hidden outside a board: here the
  // presence is that screen filling up, the card of the suggestion, and the signed lines of ÉVÈNEMENTS.

  /** A draft made or completed: name, model, trigger word, images (linked, never changed), captions, length. */
  async train_prepare(p, A) {
    await whenAppReady();
    const api = trainApi();
    const by = signer(A);
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    if (p.kind != null && !TRAIN_KINDS.includes(p.kind)) fail('trainBadKind', { kind: p.kind });
    if (p.length != null && !TRAIN_LENGTHS.includes(p.length)) fail('trainBadLength', { length: p.length });
    let id = str(p.trainingId);
    const patch = {};
    if (!id) {
      if (!str(p.name) || !str(p.base) || !str(p.trigger)) fail('trainNeed');
      const opts = await api.options();
      const bases = Array.isArray(opts?.bases) ? opts.bases : [];
      const base = bases.find((b) => b.id === p.base);
      if (!base) fail('trainNoBase', { base: p.base, list: bases.map((b) => b.id).join(', ') || t('presence.err.none') });
      if (!base.ready) fail('trainBaseNotReady', { base: tl(base.label) || base.id, why: tl(base.why) || '?' });
      const made = trainOk(await api.create({ name: str(p.name), base: base.id, kind: p.kind || 'character', trigger: str(p.trigger), by }));
      id = made.id || made.trainingId;
    } else {
      // completing a draft: only what is given changes
      if (str(p.base)) patch.base = str(p.base);
      if (str(p.name)) patch.name = str(p.name);
      if (p.kind) patch.kind = p.kind;
      if (str(p.trigger)) patch.trigger = str(p.trigger);
    }
    showTraining(id, by);                    // the user watches the draft fill up
    if (p.length) patch.length = p.length;
    if (p.steps != null) patch.steps = p.steps;
    const adv = p.advanced && typeof p.advanced === 'object' ? p.advanced : {};
    const settings = {};
    for (const k of ['rank', 'lr', 'saveEvery', 'sampleEvery', 'resolutions']) if (adv[k] != null) settings[k] = adv[k];
    if (Array.isArray(p.samplePrompts)) settings.samplePrompts = p.samplePrompts.slice(0, 4);
    if (Object.keys(settings).length) patch.settings = settings;
    if (Object.keys(patch).length) trainOk(await api.update(id, patch));

    const paths = [...(Array.isArray(p.images) ? p.images : []), ...(str(p.folder) ? [str(p.folder)] : [])];
    let importing = false;
    if (paths.length) {
      trainOk(await api.addImages(id, paths));
      // the import goes on in the main process: its end is read there, never guessed
      const until = performance.now() + TRAIN_IMPORT_WAIT_MS;
      for (;;) {
        await sleep(250);
        const s = await api.get(id);
        if (!s || s.ok === false || !s.importing) break;
        if (performance.now() > until) { importing = true; break; }
      }
    }
    const notes = [];
    const caps = Array.isArray(p.captions) ? p.captions.filter((c) => c && typeof c === 'object' && str(c.file)) : [];
    if (importing) notes.push(t('presence.note.trainImporting'));
    else if (caps.length) {
      const lost = [];
      for (const c of caps) {
        const file = str(c.file).split(/[\\/]/).pop();       // a full path is fine: the set knows the original name
        const r = await api.setCaption(id, file, String(c.text ?? ''), by);
        if (!r || r.ok === false) lost.push(file);
      }
      if (lost.length) notes.push(t('presence.note.trainCaptions', { list: lost.slice(0, 20).join(', ') + (lost.length > 20 ? '…' : '') }));
    }
    const s = trainOk(await api.get(id, { dataset: true }));
    const images = Array.isArray(s.images) ? s.images : [];
    const ready = !importing && s.ready === true;
    if (!importing) notes.push(ready ? t(GL.enabled() ? 'presence.note.trainReady' : 'presence.note.trainReadyAuto') : t('presence.note.trainNotReady', { why: s.why || '?' }));
    return {
      trainingId: id, state: s.state, importing,
      dataset: {
        count: s.dataset?.count ?? images.length,
        captioned: s.dataset?.captions ?? images.filter((e) => e.captionBy).length,
        missing: images.filter((e) => !e.captionBy).map((e) => e.original),        // original names: no caption yet
        small: images.filter((e) => e.small).map((e) => e.original),
        skipped: (s.dataset?.skipped || []).map((x) => ({ file: x.original, why: x.why }))
      },
      estimate: s.estimate ? { seconds: s.estimate.seconds ?? null, endAt: s.estimate.endAt ?? null, diskGB: s.estimate.diskGB ?? null, vramGB: s.estimate.vramGB ?? null } : null,
      steps: s.steps, samplePrompts: s.settings?.samplePrompts || [],
      ready, why: ready ? null : (s.why || null),
      dir: s.dir || null,
      notes
    };
  },

  /**
   * The start (or the resume) of a training. Nothing is done here: this only says that this assistant may act
   * (green light, pause — checked before any method of NEEDS_GO) and whether the user's click is asked. The main
   * process then writes the suggestion in train.json, from which the card is drawn (greenlight.js).
   */
  async train_start(p, A) {
    await whenAppReady();
    trainApi();
    if (!p.trainingId) fail('trainNeedId');
    return { ask: GL.enabled(), by: signer(A) };
  },

  /** Pause, or file a checkpoint in « Mes LoRA ». Never a resume, a stop or a deletion. */
  async train_control(p, A) {
    await whenAppReady();
    const api = trainApi();
    const id = p.trainingId ? String(p.trainingId) : '';
    if (!id) fail('trainNeedId');
    const by = signer(A);
    const action = String(p.action ?? '');
    if (action === 'pause') {
      const r = trainOk(await api.control(id, 'pause', { by }));
      return { trainingId: id, action, pending: r.pending || null, state: r.state || null, note: t('presence.note.trainPause') };
    }
    if (action === 'add_to_loras') {
      const step = p.step == null ? null : Number(p.step);
      const r = trainOk(await api.addToLoras(id, step, { by }));
      return { trainingId: id, action, file: r.file, comfyName: r.comfyName, ...(r.already ? { already: true } : {}) };
    }
    fail('trainBadAction', { action });
  },

  /** A signed line in the ÉVÈNEMENTS of a training (the main process keeps the pace: one a minute, 40 in all). */
  async train_note(p, A) {
    await whenAppReady();
    const api = trainApi();
    const text = String(p.text ?? '').trim();
    if (!text) fail('emptyText');
    const r = trainOk(await api.note(p.trainingId ? String(p.trainingId) : null, { text, by: signer(A) }));
    return { noted: true, trainingId: r.trainingId, step: r.step };
  },

  async snapshot_prepare(p, A) {
    await whenAppReady();
    let rect = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    const e = ed();
    const n = p.nodeId && e?.loaded ? nodeOf(e, p.nodeId) : null;
    if (n) {
      e.focusNode(n.id);
      await sleep(CAMERA_MS + 80);
    }
    // the settled view: a camera glide still running (or starved of frames in a hidden window) ends now
    if (e?.loaded && typeof e.setCamera === 'function') { try { e.setCamera(e.camera(), { animate: false }); } catch { /* view stays */ } }
    if (n) {
      // from the camera, not from the DOM: the page may not have drawn the new view yet
      const b = boxOf(e, n);
      const z = e.camera()?.z || 1;
      const s0 = e.worldToScreen({ x: b.x, y: b.y });
      const pad = 18;
      const x0 = Math.max(0, s0.x - pad), y0 = Math.max(0, s0.y - pad);
      const x1 = Math.min(window.innerWidth, s0.x + b.w * z + pad), y1 = Math.min(window.innerHeight, s0.y + b.h * z + pad);
      if (x1 - x0 > 8 && y1 - y0 > 8) rect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }
    await sleep(260);                                // the bubble and the blocks finish fading in
    // the cursor and the bubble stay until the capture is taken (a hidden window can take seconds)
    holdUntil = performance.now() + 20000;
    for (const a of actors.values()) if (a.visible) wake(a);
    return {
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      view: state.view || null,
      board: state.project ? { id: state.project.id, name: state.project.name } : null
    };
  }
};

// ── training a LoRA: helpers ────────────────────────────────────────────
function trainApi() {
  const api = window.mia?.train;
  if (!api || typeof api.get !== 'function') fail('noTrain');
  return api;
}

/** An answer of window.mia.train.*, or its own sentence as the error. */
function trainOk(r) {
  if (r && r.ok !== false) return r;
  const e = new Error((r && r.error) || t('presence.err.noTrain'));
  e.user = true;
  throw e;
}

/** Who signs a draft, a caption, a note: the assistant's name — never « user », which is the user’s own mark. */
function signer(A) {
  const name = String(A?.name || '').trim().slice(0, 40);
  return !name || name.toLowerCase() === 'user' ? 'Assistant' : name;
}

/** Shows the « Entraînements » screen on this training: the screen listens to « train:open » {id, by}. */
function showTraining(id, by) {
  try { emit('train:open', { id, by }); } catch (err) { console.error('[presence] train:open', err); }
}

/** The boards open in tabs, left to right; active = the one on screen (none on the home page). */
function openTabs() {
  const tabs = appApi()?.tabs;
  if (!tabs || typeof tabs.ids !== 'function') return [];
  return safe(() => tabs.ids().map((id) => {
    const fid = safe(() => tabs.folderOf?.(id)) || null;
    const f = fid ? safe(() => tabs.folder?.(fid)) : null;
    return { id, name: safe(() => tabs.name?.(id)) || null, folder: f?.name || null, active: state.view === 'board' && state.project?.id === id };
  })) || [];
}

/** Ids of the blocks the user can see now (the board's useful area, under the title bar, over the docks). */
function inView(e) {
  if (!boardShown()) return [];
  const r = stageRect();
  const a = e.screenToWorld({ x: r.left, y: r.top }), b = e.screenToWorld({ x: r.left + r.width, y: r.top + r.height });
  return (e.getGraph()?.nodes || []).filter((n) => {
    const box = boxOf(e, n);
    return box.x < b.x && box.x + box.w > a.x && box.y < b.y && box.y + box.h > a.y;
  }).map((n) => n.id);
}

/** Starts a block's computation (the engine's queue, like « Générer »): for an assistant, or from « À générer ». */
async function launchRun(e, n, mode, variants, where, A) {
  const R = await getRuns();
  if (variants) {
    const r = await R.runVariants(n.id, { count: variants, mode });
    acted(A);
    if (!r?.ok) {
      const err = new Error(t('presence.err.runFailed', { why: r?.error || '?' }));
      err.user = true;
      throw err;
    }
    // mia_wait sur le dernier job : il finit après les autres (la file passe les calculs lourds un par un)
    const out = { jobId: r.jobIds[r.jobIds.length - 1], jobIds: r.jobIds, seeds: r.seeds, nodeId: n.id, ...where, block: blockName(n), mode };
    if (r.error) out.note = r.error;
    return out;
  }
  let res;
  try {
    res = await window.mia.engine.run({ projectId: state.project.id, nodeId: n.id, graph: e.getGraph(), mode });
  } catch (err) {
    res = { ok: false, error: err?.message || String(err) };
  }
  acted(A);
  if (!res || res.ok === false) {
    const missing = Array.isArray(res?.missing) && res.missing.length
      ? t('presence.err.missing', { list: res.missing.map((m) => (typeof m === 'string' ? m : m?.message || m?.label || JSON.stringify(m))).join(' ; ') })
      : '';
    const err = new Error(t('presence.err.runFailed', { why: res?.error || '?' }) + missing);
    err.user = true;
    throw err;
  }
  const out = { jobId: res.jobId || null, nodeId: n.id, ...where, block: blockName(n), mode };
  if (mode === 'preview') out.note = t('presence.note.preview');
  return out;
}

/** « Générer la sélection »: one line of the user's list, on the open board. */
async function launchPending(item) {
  const e = ed();
  if (!e?.loaded || state.project?.id !== item.boardId) return { ok: false, error: t('presence.err.noProject') };
  const n = e.getNode(item.nodeId);
  if (!n) return { ok: false, error: t('presence.err.noNode', { id: item.nodeId, list: '' }) };
  try {
    const out = await launchRun(e, n, item.mode || null, item.variants || 0, { boardId: item.boardId, projectId: item.boardId }, null);
    return { ok: true, jobId: out.jobId || null, jobIds: out.jobIds || null };
  } catch (err) { return { ok: false, error: err?.message || String(err) }; }
}

function mapRecipe(rec, ids, e) {
  const keys = (rec.nodes || []).filter((n) => typeOf(n.type)).map((n) => n);
  return ids.map((id, i) => {
    const k = keys[i];
    const n = e.getNode(id);
    const o = { key: k?.key || null, nodeId: id, type: n?.type || k?.type || null, block: n ? blockName(n) : null };
    if (k?.placeholder) o.waitsFor = { kind: k.placeholder.kind, label: tl(k.placeholder) };
    return o;
  });
}

/**
 * Left → right along the wires (used when the editor has no arrange() of its own): columns by depth,
 * each block near the height of what feeds it, one single undo step, a short glide of the blocks.
 */
async function arrangeFallback(e) {
  const g = e.getGraph();
  const nodes = g.nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const preds = new Map(nodes.map((n) => [n.id, []]));
  for (const x of g.edges) if (byId.has(x.from.node) && byId.has(x.to.node)) preds.get(x.to.node).push(x.from.node);
  const layer = new Map();
  const depth = (id, guard = 0) => {
    if (layer.has(id)) return layer.get(id);
    if (guard > 200) return 0;
    const ps = preds.get(id) || [];
    const l = ps.length ? Math.max(...ps.map((p) => depth(p, guard + 1) + 1)) : 0;
    layer.set(id, l);
    return l;
  };
  for (const n of nodes) depth(n.id);
  const cols = [];
  for (const n of nodes) (cols[layer.get(n.id)] ||= []).push(n.id);
  const box = new Map(nodes.map((n) => [n.id, boxOf(e, n)]));
  const x0 = snapNear(Math.min(...nodes.map((n) => n.x)));
  const y0 = snapNear(Math.min(...nodes.map((n) => n.y)));
  const target = new Map();
  let x = x0;
  cols.forEach((col, ci) => {
    if (!col || !col.length) return;
    const want = (id) => {
      if (ci === 0) return box.get(id).y;
      const ps = (preds.get(id) || []).filter((p) => target.has(p));
      if (!ps.length) return box.get(id).y;
      return ps.reduce((s, p) => s + target.get(p).y + box.get(p).h / 2, 0) / ps.length - box.get(id).h / 2;
    };
    const wanted = new Map(col.map((id) => [id, want(id)]));
    col.sort((a, b) => wanted.get(a) - wanted.get(b));
    let bottom = null;
    for (const id of col) {
      let y;
      if (ci === 0) y = bottom === null ? y0 : bottom + GAP_Y;                 // sources: stacked in their order
      else y = bottom === null ? wanted.get(id) : Math.max(wanted.get(id), bottom + GAP_Y);
      y = snapNear(y);
      target.set(id, { x, y });
      bottom = y + box.get(id).h;
    }
    x += Math.max(...col.map((id) => box.get(id).w)) + GAP_X;
  });
  return tweenTo(e, target);
}

/** Glide blocks to their new places; the first step records the whole board, so one Ctrl+Z undoes it all. */
async function tweenTo(e, target) {
  const moving = [...target].filter(([id, p]) => {
    const n = e.getNode(id);
    return n && (n.x !== p.x || n.y !== p.y);
  });
  if (!moving.length) return 0;
  const start = new Map(moving.map(([id]) => { const n = e.getNode(id); return [id, { x: n.x, y: n.y }]; }));
  const [fid, ft] = moving[0];
  const fs = start.get(fid);
  e.updateNode(fid, { x: fs.x + (Math.sign(ft.x - fs.x) || 1), y: fs.y }, { history: true });
  const ms = 480;
  const t0 = performance.now();
  await new Promise((resolve) => {
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const q = EASE_OUT(k);
      for (const [id, to] of moving) {
        const s = start.get(id);
        e.updateNode(id, { x: Math.round(s.x + (to.x - s.x) * q), y: Math.round(s.y + (to.y - s.y) * q) }, { history: false });
      }
      if (k < 1) nextFrame().then(() => step(performance.now()));
      else resolve();
    };
    nextFrame().then(() => step(performance.now()));
  });
  return moving.length;
}

// ── cubic-bezier easing (same curve as the CSS token) ───────────────────

function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (s) => ((ax * s + bx) * s + cx) * s;
  const sy = (s) => ((ay * s + by) * s + cy) * s;
  const dx = (s) => (3 * ax * s + 2 * bx) * s + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let s = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(s) - x;
      const d = dx(s);
      if (Math.abs(err) < 1e-5 || Math.abs(d) < 1e-6) break;
      s -= err / d;
    }
    s = Math.min(1, Math.max(0, s));
    return sy(s);
  };
}
