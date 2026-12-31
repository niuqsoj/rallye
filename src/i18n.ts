// English / French localisation. All user-facing strings live here.

export type Lang = 'en' | 'fr';

export type TranslationEntry = { en: string; fr: string };

const D: Record<string, TranslationEntry> = {
  'meta.title': { en: 'RALLYE — Tarmac & Dirt', fr: 'RALLYE — Bitume & Terre' },
  'meta.desc': { en: 'A 3D rally game built directly on WebGPU: three stages, three cars, serious physics.', fr: 'Un jeu de rallye 3D construit directement sur WebGPU : trois spéciales, trois voitures, une physique exigeante.' },
  'banner.start': { en: 'START', fr: 'DÉPART' },
  'banner.finish': { en: 'FINISH', fr: 'ARRIVÉE' },
  'title.statStages': { en: 'Stages', fr: 'Spéciales' },
  'title.statCars': { en: 'Cars', fr: 'Voitures' },
  'title.statEngine': { en: 'Renderer', fr: 'Moteur' },
  'a11y.canvas': { en: 'RALLYE 3D driving view. Use W A S D or arrow keys to drive, P or Escape to pause.', fr: 'Vue 3D de conduite RALLYE. Utilisez Z Q S D ou les flèches pour conduire, P ou Échap pour mettre en pause.' },
  'a11y.backMenu': { en: 'Back to main menu', fr: 'Retour au menu principal' },
  'a11y.photoRegion': { en: 'Photo mode controls', fr: 'Commandes du mode photo' },
  'common.mute': { en: 'Mute', fr: 'Couper le son' },
  'common.unmute': { en: 'Unmute', fr: 'Rétablir le son' },
  'note.flatout': { en: 'Flat out', fr: 'À fond' },
  'hud.timeAttack': { en: 'Time attack', fr: 'Contre-la-montre' },
  'brand.tagline': { en: 'Tarmac & Dirt', fr: 'Bitume & Terre' },
  'brand.season': { en: 'Season 26', fr: 'Saison 26' },

  'common.on': { en: 'On', fr: 'Activé' },
  'common.off': { en: 'Off', fr: 'Désactivé' },
  'common.back': { en: 'Back', fr: 'Retour' },
  'common.close': { en: 'Close', fr: 'Fermer' },
  'common.resume': { en: 'Resume', fr: 'Reprendre' },
  'common.quit': { en: 'Main menu', fr: 'Menu principal' },
  'common.retry': { en: 'Retry', fr: 'Réessayer' },
  'common.kmh': { en: 'km/h', fr: 'km/h' },
  'common.m': { en: 'm', fr: 'm' },
  'common.best': { en: 'Best', fr: 'Record' },

  // ---- Title ----
  'title.kicker': { en: 'Point-to-point rally · WebGPU', fr: 'Rallye chronométré · WebGPU' },
  'title.headline1': { en: 'THREE STAGES.', fr: 'TROIS SPÉCIALES.' },
  'title.headline2': { en: 'ONE RED LINE.', fr: 'UNE SEULE TRACE.' },
  'title.sub': { en: 'Tarmac at golden hour. Gravel in the mist. Packed snow under a violet sky. Pick a car, read the road, chase the clock.', fr: 'L\'asphalte à l\'heure dorée. Le gravier dans la brume. La neige tassée sous un ciel violet. Choisissez une voiture, lisez la route, chassez le chrono.' },
  'title.championship': { en: 'Championship', fr: 'Championnat' },
  'title.championshipDesc': { en: 'Three stages · cumulative time · rival benchmarks', fr: 'Trois spéciales · temps cumulé · temps de référence' },
  'title.championshipResume': { en: 'Resume championship', fr: 'Reprendre le championnat' },
  'title.championshipResumeDesc': { en: 'Round {n} of 3 · {stage}', fr: 'Manche {n} sur 3 · {stage}' },
  'title.timeattack': { en: 'Time Attack', fr: 'Contre-la-montre' },
  'title.timeattackDesc': { en: 'Single stage · medals · best-run ghost', fr: 'Spéciale libre · médailles · fantôme du record' },
  'title.settings': { en: 'Settings', fr: 'Réglages' },
  'title.footer': { en: 'Keyboard & gamepad · English / Français · Fullscreen', fr: 'Clavier & manette · English / Français · Plein écran' },
  'title.bestTotal': { en: 'Championship best', fr: 'Meilleur championnat' },
  'title.stageRecords': { en: 'Stage records', fr: 'Records des spéciales' },
  'title.noRecord': { en: 'No time yet', fr: 'Pas encore de temps' },

  // ---- Garage ----
  'garage.entry.championship': { en: 'Championship entry', fr: 'Engagement championnat' },
  'garage.entry.timeattack': { en: 'Time attack entry', fr: 'Engagement contre-la-montre' },
  'garage.car': { en: '01 · The car', fr: '01 · La voiture' },
  'garage.livery': { en: 'Livery', fr: 'Livrée' },
  'garage.stage': { en: '02 · The stage', fr: '02 · La spéciale' },
  'garage.championshipStages': { en: 'Championship route', fr: 'Parcours du championnat' },
  'garage.championshipNote': { en: 'All three stages, back to back. Times add up; the total decides your medal.', fr: 'Les trois spéciales, les unes après les autres. Les temps s\'additionnent ; le total décide de votre médaille.' },
  'garage.difficulty': { en: 'Rival level', fr: 'Niveau des rivaux' },
  'garage.difficultyNote': { en: 'Club: finish under {club} · National: under {national} · Elite: under {elite}', fr: 'Club : sous {club} · National : sous {national} · Élite : sous {elite}' },
  'garage.ghost': { en: 'Best-run ghost', fr: 'Fantôme du record' },
  'garage.ghostNote': { en: 'Saved locally for this stage and car', fr: 'Enregistré localement pour cette spéciale et cette voiture' },
  'garage.timeOfDay': { en: 'Time of day', fr: 'Moment de la journée' },
  'garage.todNote': { en: 'Set day or night for each circuit.', fr: 'Choisissez jour ou nuit pour chaque spéciale.' },
  'garage.todSwitch': { en: '{stage} — time of day: {time}', fr: '{stage} — moment de la journée : {time}' },
  'time.day': { en: 'Day', fr: 'Jour' },
  'weather.rain': { en: 'Light rain', fr: 'Pluie légère' },
  'time.night': { en: 'Night', fr: 'Nuit' },
  'garage.stageBest': { en: 'Best with this car', fr: 'Record avec cette voiture' },
  'garage.go.timeattack': { en: 'Start time attack', fr: 'Lancer le chrono' },
  'garage.go.championship': { en: 'Start championship', fr: 'Lancer le championnat' },
  'garage.back': { en: 'Back to title', fr: 'Retour à l\'accueil' },
  'garage.round': { en: 'Round {n}', fr: 'Manche {n}' },
  'garage.surface': { en: 'Surface', fr: 'Revêtement' },
  'garage.length': { en: 'Length', fr: 'Longueur' },
  'garage.gold': { en: 'Gold', fr: 'Or' },
  'garage.silver': { en: 'Silver', fr: 'Argent' },
  'garage.bronze': { en: 'Bronze', fr: 'Bronze' },
  'garage.stat.power': { en: 'Power', fr: 'Puissance' },
  'garage.stat.weight': { en: 'Weight', fr: 'Poids' },
  'garage.stat.speed': { en: 'Top speed', fr: 'Vitesse max' },
  'garage.stat.accel': { en: 'Acceleration', fr: 'Accélération' },
  'garage.stat.grip': { en: 'Grip', fr: 'Adhérence' },
  'garage.stat.drift': { en: 'Drift', fr: 'Glisse' },
  'garage.drive.awd': { en: 'AWD', fr: 'Intégrale' },
  'garage.drive.rwd': { en: 'RWD', fr: 'Propulsion' },
  'garage.drive.fwd': { en: 'FWD', fr: 'Traction' },
  'garage.unit.hp': { en: 'hp', fr: 'ch' },
  'garage.unit.kg': { en: 'kg', fr: 'kg' },
  'garage.tip': { en: 'Press C on stage to cycle chase, bonnet and cockpit views.', fr: 'En piste, appuyez sur C pour passer de la poursuite au capot puis au cockpit.' },

  // ---- Difficulty / livery / stage / car ----
  'diff.club': { en: 'Club', fr: 'Club' },
  'diff.national': { en: 'National', fr: 'National' },
  'diff.elite': { en: 'Elite', fr: 'Élite' },
  'livery.bleu': { en: 'Rally blue', fr: 'Bleu rallye' },
  'livery.rouge': { en: 'Signal red', fr: 'Rouge signal' },
  'livery.ivoire': { en: 'Ivory', fr: 'Ivoire' },
  'livery.noir': { en: 'Graphite', fr: 'Graphite' },
  'livery.vert': { en: 'Racing green', fr: 'Vert course' },
  'livery.jaune': { en: 'Sunburst', fr: 'Jaune soleil' },
  'livery.blanc': { en: 'Glacier white', fr: 'Blanc glacier' },

  'car.aigle.class': { en: 'R4 · AWD turbo', fr: 'R4 · Turbo intégrale' },
  'car.aigle.name': { en: 'Aigle R4', fr: 'Aigle R4' },
  'car.aigle.desc': { en: 'Wide-body turbo hatch. All-wheel drive, planted on gravel, forgiving on ice.', fr: 'Berline turbo à voie large. Intégrale, soudée au gravier, tolérante sur la glace.' },
  'car.nord.class': { en: 'Classic · RWD', fr: 'Classique · Propulsion' },
  'car.nord.name': { en: 'Nord 73', fr: 'Nord 73' },
  'car.nord.desc': { en: 'Boxy seventies coupé with a free-revving engine and a taste for oversteer.', fr: 'Coupé cubique des années 70, moteur vif et penchant pour le survirage.' },
  'car.vif.class': { en: 'S2 · FWD', fr: 'S2 · Traction' },
  'car.vif.name': { en: 'Vif S2', fr: 'Vif S2' },
  'car.vif.desc': { en: 'Light, eager front-drive hot hatch. Lift off, tuck in and let the handbrake work.', fr: 'Compacte traction vive et légère. Lever le pied, braquer, et laisser travailler le frein à main.' },

  'stage.alpine.name': { en: 'Col de l\'Aigle', fr: 'Col de l\'Aigle' },
  'stage.alpine.short': { en: 'Alpine tarmac', fr: 'Asphalte alpin' },
  'stage.alpine.desc': { en: 'Golden-hour switchbacks above the valley. Dry lines, damp patches and stone walls.', fr: 'Lacets dorés au-dessus de la vallée. Trajectoires sèches, plaques humides et murets de pierre.' },
  'stage.forest.name': { en: 'Mistwood Forest', fr: 'Forêt des Brumes' },
  'stage.forest.short': { en: 'Nordic gravel', fr: 'Gravier nordique' },
  'stage.forest.desc': { en: 'Damp gravel through tall pines. Crests, blind bends and long rooster tails.', fr: 'Gravier humide sous les grands sapins. Crêtes, virages aveugles et longues gerbes de cailloux.' },
  'stage.snow.name': { en: 'Frostfall Pass', fr: 'Nuit de Givre' },
  'stage.snow.short': { en: 'Blue-hour snow', fr: 'Neige crépusculaire' },
  'stage.snow.desc': { en: 'Packed snow and black ice under a violet sky. Headlights on — trust the studs.', fr: 'Neige tassée et verglas sous un ciel violet. Phares allumés — faites confiance aux clous.' },
  'surface.tarmac': { en: 'Tarmac', fr: 'Asphalte' },
  'surface.gravel': { en: 'Gravel', fr: 'Gravier' },
  'surface.snow': { en: 'Snow & ice', fr: 'Neige & glace' },

  // ---- Loading ----
  'loading.title': { en: 'Preparing the stage', fr: 'Préparation de la spéciale' },
  'loading.tip1': { en: 'Brake before the corner, power through the exit.', fr: 'Freinez avant le virage, réaccélérez à la sortie.' },
  'loading.tip2': { en: 'The handbrake locks the rear wheels — use it to rotate the car.', fr: 'Le frein à main bloque les roues arrière : utilisez-le pour faire pivoter la voiture.' },
  'loading.tip3': { en: 'Off the road you lose grip and time. Smooth is fast.', fr: 'Hors de la route, vous perdez adhérence et temps. La fluidité paie.' },
  'loading.tip4': { en: 'On snow, brake earlier and steer with the throttle.', fr: 'Sur la neige, freinez plus tôt et guidez au volant.' },
  'loading.controls': { en: 'Controls', fr: 'Commandes' },
  'loading.ctrl.throttle': { en: 'Accelerate', fr: 'Accélérer' },
  'loading.ctrl.brake': { en: 'Brake / reverse', fr: 'Frein / marche arrière' },
  'loading.ctrl.steer': { en: 'Steer', fr: 'Diriger' },
  'loading.ctrl.handbrake': { en: 'Handbrake', fr: 'Frein à main' },
  'loading.ctrl.shift': { en: 'Shift down / up (manual)', fr: 'Rétrograder / monter (manuelle)' },
  'loading.ctrl.reset': { en: 'Reset to road', fr: 'Recaler sur la route' },
  'loading.ctrl.camera': { en: 'Camera view', fr: 'Caméra' },
  'loading.ctrl.pause': { en: 'Pause', fr: 'Pause' },
  'loading.gamepad': { en: 'Gamepad: RT throttle · LT brake · A handbrake · LB/RB shift · Y camera · Start pause', fr: 'Manette : RT accélérer · LT freiner · A frein à main · LB/RB rapports · Y caméra · Start pause' },

  // ---- HUD ----
  'hud.stage': { en: 'Stage', fr: 'Spéciale' },
  'hud.gear': { en: 'Gear', fr: 'Rapport' },
  'hud.split': { en: 'Split', fr: 'Inter' },
  'hud.ready': { en: 'Ready', fr: 'Prêt' },
  'hud.go': { en: 'GO', fr: 'GO' },
  'hud.finish': { en: 'Finish', fr: 'Arrivée' },
  'hud.resetHint': { en: 'R · reset to road', fr: 'R · recaler sur la route' },
  'hud.cameraPause': { en: 'C · camera · P · pause', fr: 'C · caméra · P · pause' },
  'hud.gamepadHint': { en: 'Y · camera · Start · pause', fr: 'Y · caméra · Start · pause' },
  'hud.coDriver': { en: 'CO-DRIVER', fr: 'CO-PILOTE' },
  'hud.auto': { en: 'AUTO', fr: 'AUTO' },
  'hud.manual': { en: 'MANUAL', fr: 'MANUELLE' },
  'hud.lights': { en: 'Lights', fr: 'Phares' },
  'hud.map': { en: 'Road ahead', fr: 'Route à venir' },
  'hud.mapAria': { en: 'Zoomed map of the road ahead with the next corner highlighted and the car near the bottom', fr: 'Carte zoomée de la route à venir, avec le prochain virage en surbrillance et la voiture près du bas' },
  'hud.phase1': { en: 'Launch', fr: 'Élan' },
  'hud.phase2': { en: 'Climb', fr: 'Ascension' },
  'hud.phase3': { en: 'Descent', fr: 'Descente' },
  'note.left': { en: 'left', fr: 'gauche' },
  'note.right': { en: 'right', fr: 'droite' },
  'note.tightens': { en: 'tightens', fr: 'se resserre' },
  'note.opens': { en: 'opens', fr: 's\'ouvre' },
  'note.long': { en: 'long', fr: 'long' },
  'note.crest': { en: 'Crest', fr: 'Crête' },
  'note.now': { en: 'now', fr: 'maintenant' },

  // ---- Pause ----
  'pause.title': { en: 'Paused', fr: 'En pause' },
  'pause.resume': { en: 'Resume', fr: 'Reprendre' },
  'pause.restart': { en: 'Restart stage', fr: 'Recommencer la spéciale' },
  'pause.photo': { en: 'Photo mode', fr: 'Mode photo' },
  'pause.settings': { en: 'Settings', fr: 'Réglages' },
  'pause.fullscreen': { en: 'Fullscreen', fr: 'Plein écran' },
  'pause.quit': { en: 'Quit to menu', fr: 'Retour au menu' },
  'pause.keyHint': { en: 'P · resume — Esc · main menu', fr: 'P · reprendre — Échap · menu principal' },
  'pause.controls': { en: 'W/S throttle & brake · A/D steer · Space handbrake · C camera · R reset', fr: 'Z/S accélérer & freiner · Q/D diriger · Espace frein à main · C caméra · R recaler' },

  // ---- Photo ----
  'photo.title': { en: 'Photo mode', fr: 'Mode photo' },
  'photo.fov': { en: 'Focal length', fr: 'Focale' },
  'photo.capture': { en: 'Save PNG', fr: 'Enregistrer en PNG' },
  'photo.saved': { en: 'Photo saved', fr: 'Photo enregistrée' },
  'photo.back': { en: 'Back to pause', fr: 'Retour à la pause' },
  'photo.hint1': { en: 'WASD fly · Q/E down/up · Shift fast', fr: 'ZQSD voler · Q/E descendre/monter · Maj rapide' },
  'photo.hint2': { en: 'Drag mouse to look · Wheel: zoom · H: hide interface', fr: 'Glisser la souris pour viser · Molette : zoom · H : masquer l\'interface' },
  'photo.hint3': { en: 'Enter: save PNG · Esc: back to pause', fr: 'Entrée : enregistrer en PNG · Échap : retour à la pause' },

  // ---- Results ----
  'results.stageTitle': { en: 'Stage complete', fr: 'Spéciale terminée' },
  'results.champTitle': { en: 'Championship complete', fr: 'Championnat terminé' },
  'results.stageTime': { en: 'Stage time', fr: 'Temps de la spéciale' },
  'results.total': { en: 'Championship total', fr: 'Total du championnat' },
  'results.newRecord': { en: 'New record', fr: 'Nouveau record' },
  'results.previousBest': { en: 'Previous best', fr: 'Ancien record' },
  'results.medal.gold': { en: 'Gold medal', fr: 'Médaille d\'or' },
  'results.medal.silver': { en: 'Silver medal', fr: 'Médaille d\'argent' },
  'results.medal.bronze': { en: 'Bronze medal', fr: 'Médaille de bronze' },
  'results.medal.none': { en: 'Stage completed', fr: 'Spéciale terminée' },
  'results.goldTarget': { en: 'Gold time', fr: 'Temps or' },
  'results.silverTarget': { en: 'Silver time', fr: 'Temps argent' },
  'results.bronzeTarget': { en: 'Bronze time', fr: 'Temps bronze' },
  'results.gapGold': { en: 'Gap to gold', fr: 'Écart avec l\'or' },
  'results.ghostSaved': { en: 'Best-run ghost updated', fr: 'Fantôme du record mis à jour' },
  'results.splits': { en: 'Sector splits', fr: 'Temps intermédiaires' },
  'results.sector': { en: 'Sector {n}', fr: 'Secteur {n}' },
  'results.rivalTarget': { en: 'Rival benchmark ({level})', fr: 'Temps de référence ({level})' },
  'results.rivalBeat': { en: 'Benchmark beaten', fr: 'Référence battue' },
  'results.rivalLost': { en: 'Behind benchmark', fr: 'Derrière la référence' },
  'results.champBest': { en: 'Championship record ({level})', fr: 'Record du championnat ({level})' },
  'results.newChampRecord': { en: 'New championship record', fr: 'Nouveau record de championnat' },
  'results.rounds': { en: 'Rounds', fr: 'Manches' },
  'results.retry': { en: 'Retry stage', fr: 'Réessayer' },
  'results.next': { en: 'Next stage', fr: 'Spéciale suivante' },
  'results.toResults': { en: 'Final standings', fr: 'Classement final' },
  'results.toGarage': { en: 'Back to garage', fr: 'Retour au garage' },
  'results.toMenu': { en: 'Main menu', fr: 'Menu principal' },

  // ---- Settings ----
  'settings.title': { en: 'Settings', fr: 'Réglages' },
  'settings.display': { en: 'Display', fr: 'Affichage' },
  'settings.language': { en: 'Language', fr: 'Langue' },
  'settings.langAuto': { en: 'Browser language', fr: 'Langue du navigateur' },
  'settings.fullscreen': { en: 'Fullscreen', fr: 'Plein écran' },
  'settings.fullscreen.enter': { en: 'Enter fullscreen', fr: 'Passer en plein écran' },
  'settings.fullscreen.exit': { en: 'Exit fullscreen', fr: 'Quitter le plein écran' },
  'settings.fullscreen.denied': { en: 'The browser blocked the fullscreen request.', fr: 'Le navigateur a refusé le plein écran.' },
  'settings.fullscreen.unsupported': { en: 'Fullscreen is not supported in this browser.', fr: 'Le plein écran n\'est pas disponible dans ce navigateur.' },
  'settings.quality': { en: 'Graphics quality', fr: 'Qualité graphique' },
  'settings.quality.low': { en: 'Low', fr: 'Basse' },
  'settings.quality.balanced': { en: 'Balanced', fr: 'Équilibrée' },
  'settings.quality.high': { en: 'High', fr: 'Élevée' },
  'settings.quality.ultra': { en: 'Ultra', fr: 'Ultra' },
  'settings.qualityNote': { en: 'Shadows, reflections, bloom, particles and vegetation density. Changing quality can briefly reload render targets.', fr: 'Ombres, reflets, bloom, particules et densité de végétation. Changer de qualité recharge brièvement les cibles de rendu.' },
  'settings.dynamicRes': { en: 'Dynamic resolution', fr: 'Résolution dynamique' },
  'settings.dynamicResNote': { en: 'Adjusts internal rendering resolution to hold the frame rate.', fr: 'Ajuste la résolution interne de rendu pour tenir la cadence.' },
  'settings.gameplay': { en: 'Driving', fr: 'Conduite' },
  'settings.fov': { en: 'Field of view', fr: 'Champ de vision' },
  'settings.shake': { en: 'Camera shake', fr: 'Secousses caméra' },
  'settings.transmission': { en: 'Gearbox', fr: 'Boîte de vitesses' },
  'settings.trans.auto': { en: 'Automatic', fr: 'Automatique' },
  'settings.trans.manual': { en: 'Manual (sequential)', fr: 'Manuelle (séquentielle)' },
  'settings.camera': { en: 'Default camera', fr: 'Caméra par défaut' },
  'settings.cam.chase': { en: 'Chase', fr: 'Poursuite' },
  'settings.cam.hood': { en: 'Bonnet', fr: 'Capot' },
  'settings.cam.cockpit': { en: 'Cockpit', fr: 'Cockpit' },
  'settings.windshieldFx': { en: 'Windscreen dirt & cracks', fr: 'Pare-brise : poussière et fissures' },
  'settings.windshieldFxNote': { en: 'Cockpit view only: dust and spray build up on the glass, and hard impacts leave short cracks away from your sightline.', fr: 'Vue cockpit uniquement : poussière et projections s’accumulent sur le pare-brise, et les chocs violents y laissent de courtes fissures hors de votre ligne de visée.' },
  'settings.gamepadRumble': { en: 'Gamepad vibration', fr: 'Vibrations de la manette' },
  'settings.gamepadRumbleNote': { en: 'Vibrates only off-road, with a single pulse when hitting a tree or barrier.', fr: 'Ne vibre qu’en dehors de la route, avec une seule impulsion en cas de choc contre un arbre ou une barrière.' },
  'settings.assists': { en: 'ABS & traction control are always on for clean, forgiving launches.', fr: 'ABS et antipatinage sont toujours actifs pour des départs propres et tolérants.' },
  'settings.audio': { en: 'Audio', fr: 'Audio' },
  'settings.volume.master': { en: 'Master volume', fr: 'Volume général' },
  'settings.volume.sfx': { en: 'Engine & effects', fr: 'Moteur & effets' },
  'settings.volume.music': { en: 'Music', fr: 'Musique' },
  'settings.credits': { en: 'RALLYE — built as an original WebGPU game. Cars, stages, liveries, sound and code are original; no real brands are represented.', fr: 'RALLYE — jeu WebGPU original. Voitures, spéciales, livrées, sons et code sont originaux ; aucune marque réelle n\'est représentée.' },

  // ---- Errors ----
  'error.webgpuTitle': { en: 'WebGPU is required', fr: 'WebGPU est requis' },
  'error.webgpuBody': { en: 'This game runs directly on WebGPU with no WebGL fallback. Open it in a recent desktop Chrome or Edge with hardware acceleration enabled.', fr: 'Ce jeu fonctionne directement sur WebGPU, sans repli WebGL. Ouvrez-le dans un Chrome ou Edge récent sur ordinateur, avec l\'accélération matérielle activée.' },
  'error.deviceLost': { en: 'The GPU device was lost. Reload the page to start again.', fr: 'Le périphérique GPU a été perdu. Rechargez la page pour recommencer.' },
  'error.load': { en: 'Failed to start the game.', fr: 'Impossible de démarrer le jeu.' },
};

let current: Lang = 'en';

export function detectBrowserLang(): Lang {
  const l = (navigator.language || navigator.languages?.[0] || 'en').toLowerCase();
  return l.startsWith('fr') ? 'fr' : 'en';
}

export function setLang(l: Lang) {
  current = l;
  document.documentElement.lang = l;
  document.title = t('meta.title');
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t('meta.desc'));
  const canvas = document.getElementById('gpu');
  if (canvas) canvas.setAttribute('aria-label', t('a11y.canvas'));
}

export function getLang(): Lang { return current; }

/** Read-only view of all localised entries (used by tests and tooling). */
export function getTranslations(): Readonly<Record<string, TranslationEntry>> { return D; }

export function t(key: string, vars?: Record<string, string | number>): string {
  const e = D[key];
  let s = e ? e[current] : key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
