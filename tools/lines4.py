# Engine 2.6 lines. One table, two outputs: app/lines4.js (English + who says it) and app/lang/fr-5.txt (French twin)
import json, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
B = {}
def cat(name, role, mood, pairs): B[name] = (role, mood, pairs)

# ---------------------------------------------------------------- after a goal: whose goal was it?
cat('x_goal_credit', 'pbp', 'lively', [
 ("You just have to tip your cap to that finish.", "Il faut simplement saluer cette finition."),
 ("Honestly, nobody's saving that one.", "Honnêtement, personne n'arrête celui-là."),
 ("That's just a great goal. Nothing more to it.", "C'est juste un très beau but. Rien de plus à dire."),
 ("Perfect placement. The keeper had no chance.", "Placement parfait. Le gardien n'avait aucune chance."),
 ("That's top-class finishing, plain and simple.", "C'est de la finition de très haut niveau, tout simplement."),
 ("You can't defend that. It's too good.", "On ne peut pas défendre ça. C'est trop fort."),
 ("Sometimes you just have to say well played.", "Parfois, il faut juste dire bien joué."),
 ("That's a goal they'll be showing on the highlights.", "Ce but-là, on va le revoir dans les meilleurs moments."),
])
cat('x_goal_credit_yes', 'color', 'lively', [
 ("Totally. That's a world-class finish.", "Totalement. C'est une finition de classe mondiale."),
 ("Couldn't agree more. Perfect execution.", "Je suis entièrement d'accord. Exécution parfaite."),
 ("Exactly. Some goals you just applaud.", "Exactement. Certains buts, on les applaudit."),
 ("No arguments here. That was clinical.", "Rien à redire. C'était chirurgical."),
 ("Right. Everything about that was perfect.", "C'est vrai. Tout était parfait sur cette action."),
 ("Yeah. The defense did nothing wrong there.", "Oui. La défense n'a rien fait de mal là-dessus."),
])
cat('x_goal_credit_no', 'color', 'lively', [
 ("Hold on, I'd put some of that on the defense.", "Attends, j'en mettrais une partie sur la défense."),
 ("I don't know. The keeper was way out of position.", "Je ne sais pas. Le gardien était complètement mal placé."),
 ("Great finish, sure, but look how much space there was.", "Belle finition, oui, mais regarde tout l'espace qu'il y avait."),
 ("Come on, the rotation left the net wide open.", "Allez, la rotation a laissé le but grand ouvert."),
 ("I'm not so sure. That's a save I'd want made.", "Je n'en suis pas si sûr. C'est un arrêt que j'aimerais voir."),
 ("I'd look at the defense first. Nobody challenged.", "Je regarderais d'abord la défense. Personne n'est allé au duel."),
])
cat('x_goal_blame', 'pbp', 'lively', [
 ("The defense will not enjoy watching that back.", "La défense ne va pas aimer revoir ça."),
 ("Where was the rotation there?", "Où était la rotation sur cette action ?"),
 ("That's a defensive breakdown, plain and simple.", "C'est une erreur défensive, tout simplement."),
 ("Somebody has to challenge that. Nobody did.", "Quelqu'un devait aller au duel. Personne n'y est allé."),
 ("Way too much space. You can't give that up.", "Beaucoup trop d'espace. On ne peut pas laisser ça."),
 ("Two players went for the same ball, and that's the result.", "Deux joueurs sur le même ballon, et voilà le résultat."),
 ("That's a goal you just can't concede.", "C'est un but qu'on ne peut tout simplement pas encaisser."),
 ("Nobody was home at the back there.", "Il n'y avait personne derrière sur cette action."),
])
cat('x_goal_blame_yes', 'color', 'lively', [
 ("Agreed. Nobody was home at the back.", "D'accord. Il n'y avait personne derrière."),
 ("Exactly. The rotation fell apart.", "Exactement. La rotation s'est effondrée."),
 ("Yeah, that one's on the defense.", "Oui, celui-là, c'est pour la défense."),
 ("Right. Way too easy.", "C'est vrai. Beaucoup trop facile."),
 ("They'll be fixing that in the review, for sure.", "Ils vont corriger ça à la vidéo, c'est sûr."),
 ("Totally. You can't leave the net like that.", "Totalement. On ne peut pas laisser le but comme ça."),
])
cat('x_goal_blame_no', 'color', 'lively', [
 ("Give the attacker some credit. That was a great finish.", "Il faut rendre hommage à l'attaquant. C'était une très belle finition."),
 ("I don't know, I think that was just a really good goal.", "Je ne sais pas, je pense que c'était juste un très beau but."),
 ("Come on, that's a perfect shot. What can you do?", "Allez, c'est un tir parfait. Qu'est-ce qu'on peut faire ?"),
 ("I'm going to disagree. That was too good to stop.", "Je ne suis pas d'accord. C'était trop beau pour être arrêté."),
 ("Harsh. Sometimes the attack just wins.", "Sévère. Parfois, c'est juste l'attaque qui gagne."),
 ("I'd give the credit to the finish, not blame the defense.", "Je donnerais le mérite à la finition plutôt que d'accabler la défense."),
])
# ---------------------------------------------------------------- after a big save
cat('x_save_credit', 'pbp', 'lively', [
 ("That save might have just changed this game.", "Cet arrêt vient peut-être de changer le match."),
 ("Saves like that win matches.", "Ce sont des arrêts comme ça qui font gagner des matchs."),
 ("That's a game-saving stop right there.", "Voilà un arrêt qui peut sauver le match."),
 ("What a stop. That could be the moment of the match.", "Quel arrêt. C'est peut-être le moment du match."),
 ("That's why you keep someone back in net.", "Voilà pourquoi on garde toujours quelqu'un au but."),
])
cat('x_save_credit_yes', 'color', 'lively', [
 ("Absolutely. That's a momentum save.", "Absolument. C'est un arrêt qui change la dynamique."),
 ("Agreed. That's worth as much as a goal.", "D'accord. Ça vaut autant qu'un but."),
 ("Big time. That changes the whole mood.", "Clairement. Ça change toute l'ambiance."),
 ("No question. That's elite goalkeeping.", "Aucun doute. C'est du gardiennage d'élite."),
 ("Yep. Everyone will remember that one.", "Oui. Tout le monde va se souvenir de celui-là."),
])
cat('x_save_credit_no', 'color', 'lively', [
 ("Good save, but it looked harder than it was.", "Bel arrêt, mais il avait l'air plus difficile qu'il ne l'était."),
 ("I'd say the shot was right at the keeper, honestly.", "Honnêtement, je dirais que le tir était sur le gardien."),
 ("Nice save, sure. Game-changing? Let's not get carried away.", "Bel arrêt, oui. Décisif ? Ne nous emballons pas."),
 ("I don't know. Better placement and that's in.", "Je ne sais pas. Mieux placé, ça rentre."),
 ("Solid save, but it was a pretty tame shot.", "Arrêt solide, mais le tir était assez timide."),
])
cat('x_save_shot', 'pbp', 'lively', [
 ("That shot has to be better than that.", "Ce tir doit être meilleur que ça."),
 ("That's a chance you have to bury.", "C'est une occasion qu'il faut mettre au fond."),
 ("Better placement and that's a goal.", "Mieux placé, c'est un but."),
 ("A big chance goes begging there.", "Une grosse occasion gâchée là."),
])
cat('x_save_shot_yes', 'color', 'lively', [
 ("Yeah, that's a big miss in a big moment.", "Oui, c'est un gros raté dans un gros moment."),
 ("Agreed. You don't get many looks like that.", "D'accord. On n'a pas beaucoup d'occasions comme ça."),
 ("Right. They'll want that one back.", "C'est vrai. Ils vont regretter celle-là."),
 ("Exactly. Corner of the net and it's in.", "Exactement. Dans le coin, et ça rentre."),
])
cat('x_save_shot_no', 'color', 'lively', [
 ("Hey, give the keeper some credit there.", "Hé, il faut rendre hommage au gardien là."),
 ("I don't think so. That was a great save, full stop.", "Je ne crois pas. C'était un très bel arrêt, point."),
 ("Harsh. The keeper read it perfectly.", "Sévère. Le gardien l'a parfaitement lu."),
 ("Come on, that was a quality stop.", "Allez, c'était un arrêt de grande qualité."),
])
# ---------------------------------------------------------------- in a close game
cat('x_next', 'pbp', 'lively', [
 ("Next goal feels massive here.", "Le prochain but semble énorme."),
 ("Whoever scores next takes control of this one.", "Celui qui marque le prochain but prend le contrôle du match."),
 ("This feels like a one-goal game to me.", "Pour moi, ce match va se jouer à un but."),
 ("One mistake decides this, I think.", "Une seule erreur va décider de ce match, je pense."),
])
cat('x_next_yes', 'color', 'calm', [
 ("Completely. Nobody wants to blink.", "Complètement. Personne ne veut craquer."),
 ("Agreed. It's that tight.", "D'accord. C'est vraiment serré."),
 ("Yeah, the margins are tiny right now.", "Oui, les marges sont minuscules en ce moment."),
 ("For sure. Every touch matters.", "C'est sûr. Chaque touche compte."),
])
cat('x_next_no', 'color', 'calm', [
 ("I'm not so sure. There's plenty of time left.", "Je n'en suis pas si sûr. Il reste beaucoup de temps."),
 ("I think there are a few more goals in this yet.", "Je pense qu'il y a encore quelques buts dans ce match."),
 ("These teams can both score in bunches.", "Ces deux équipes peuvent marquer en rafale."),
 ("I don't buy it. This could open right up.", "Je n'y crois pas. Ce match peut s'ouvrir d'un coup."),
])
# ---------------------------------------------------------------- one team behind
cat('x_behind', 'pbp', 'lively', [
 ("The team behind needs to start taking some risks.", "L'équipe menée doit commencer à prendre des risques."),
 ("Time to push more players forward, I think.", "Il est temps de pousser plus de joueurs vers l'avant, je pense."),
 ("They can't wait for a chance. They have to make one.", "Ils ne peuvent pas attendre une occasion. Ils doivent la créer."),
])
cat('x_behind_yes', 'color', 'calm', [
 ("Agreed. Playing it safe won't get it back.", "D'accord. Jouer la sécurité ne suffira pas pour revenir."),
 ("Yep. Fortune favors the brave.", "Oui. La chance sourit aux audacieux."),
 ("Right. Sitting back isn't working.", "C'est vrai. Attendre derrière ne marche pas."),
])
cat('x_behind_no', 'color', 'calm', [
 ("No, stay patient. There's still time.", "Non, il faut rester patient. Il reste du temps."),
 ("I disagree. One goal and they're right back in it.", "Je ne suis pas d'accord. Un but et ils sont de retour."),
 ("Not yet. Push too hard and it's over.", "Pas encore. S'ils poussent trop, c'est fini."),
])
# ---------------------------------------------------------------- after the match
cat('x_wrap_deserved', 'pbp', 'calm', [
 ("The better team won today. No doubt.", "La meilleure équipe a gagné aujourd'hui. Aucun doute."),
 ("That was a deserved win.", "C'était une victoire méritée."),
 ("They earned every bit of that one.", "Ils ont mérité chaque bout de cette victoire."),
])
cat('x_wrap_deserved_yes', 'color', 'calm', [
 ("Agreed. They found another gear when it mattered.", "D'accord. Ils ont passé la vitesse supérieure quand il le fallait."),
 ("No arguments. They earned it.", "Rien à redire. Ils l'ont mérité."),
 ("Yep. That's a statement result.", "Oui. C'est un résultat qui marque les esprits."),
])
cat('x_wrap_deserved_no', 'color', 'calm', [
 ("I'm not so sure. There were stretches that could've gone either way.", "Je n'en suis pas si sûr. Il y a eu des moments très indécis."),
 ("Deserved? I'd say they were a bit lucky.", "Mérité ? Je dirais qu'ils ont eu un peu de chance."),
 ("The scoreline flatters them a little.", "Le score les flatte un peu."),
])
cat('x_wrap_close', 'pbp', 'calm', [
 ("That could have gone either way.", "Ce match aurait pu basculer d'un côté comme de l'autre."),
 ("Honestly, there was nothing between these two.", "Honnêtement, il n'y avait rien entre ces deux équipes."),
 ("What a tight one. A coin flip of a game.", "Quel match serré. Un vrai pile ou face."),
])
cat('x_wrap_close_yes', 'color', 'calm', [
 ("Completely. Tiny margins.", "Complètement. Des marges minuscules."),
 ("Agreed. Either team could have won that.", "D'accord. Les deux équipes auraient pu gagner."),
 ("Right. One bounce decided it.", "C'est vrai. Un rebond a fait la différence."),
])
cat('x_wrap_close_no', 'color', 'calm', [
 ("I don't know. I think the winners did just enough.", "Je ne sais pas. Je pense que les vainqueurs en ont fait juste assez."),
 ("Either way? The better team found a way.", "Pile ou face ? La meilleure équipe a trouvé la solution."),
 ("I disagree. The winners were in control at the end.", "Je ne suis pas d'accord. Les vainqueurs contrôlaient la fin du match."),
])
# ---------------------------------------------------------------- the come-back to a disagreement
cat('x_back_give', 'pbp', 'calm', [
 ("Fair enough. You might be right.", "C'est juste. Tu as peut-être raison."),
 ("Okay, I'll give you that.", "D'accord, je te l'accorde."),
 ("That's a fair point.", "C'est un point valable."),
 ("Alright, alright. I'll take that.", "Bon, d'accord. Je prends."),
])
cat('x_back_hold', 'pbp', 'calm', [
 ("We'll have to agree to disagree.", "On va devoir rester chacun sur notre position."),
 ("I'm sticking with my take.", "Je reste sur mon avis."),
 ("You won't change my mind on that one.", "Tu ne me feras pas changer d'avis là-dessus."),
 ("Hmm. I'm still not convinced.", "Hmm. Je ne suis toujours pas convaincu."),
 ("Let's just say we see it differently.", "Disons qu'on ne voit pas les choses pareil."),
])
# ---------------------------------------------------------------- the story of the match (the wrap)
cat('wrap_comeback', 'color', 'calm', [
 ("What a comeback. They were behind and never stopped believing.", "Quel retour. Ils étaient menés et n'ont jamais cessé d'y croire."),
 ("They had to come from behind, and they did it.", "Ils ont dû revenir au score, et ils l'ont fait."),
 ("Down in this one, and they turned it all around.", "Menés dans ce match, et ils ont tout renversé."),
])
cat('wrap_wire', 'color', 'calm', [
 ("They led from start to finish.", "Ils ont mené du début à la fin."),
 ("Once they got in front, they never looked back.", "Une fois devant, ils n'ont jamais regardé derrière."),
 ("In front for the whole match, and they never let go.", "Devant pendant tout le match, et ils n'ont jamais lâché."),
])
cat('wrap_late', 'color', 'calm', [
 ("Decided right at the death.", "Décidé dans les toutes dernières secondes."),
 ("It came down to the final seconds.", "Tout s'est joué dans les dernières secondes."),
 ("A late goal settled it. What a way to win.", "Un but tardif a fait la différence. Quelle façon de gagner."),
])
cat('wrap_ot', 'color', 'calm', [
 ("It took overtime to separate them.", "Il a fallu la prolongation pour les départager."),
 ("Regulation couldn't decide it. Overtime did.", "Le temps réglementaire n'a pas suffi. La prolongation a tranché."),
])
cat('wrap_shutout', 'color', 'calm', [
 ("And not a single goal conceded. The defense was perfect.", "Et pas un seul but encaissé. La défense a été parfaite."),
 ("A clean sheet, too. That's a complete performance.", "Une cage inviolée en plus. C'est une performance complète."),
])
cat('wrap_seesaw', 'color', 'calm', [
 ("The lead changed hands again and again.", "L'avantage a changé de camp encore et encore."),
 ("Back and forth all match. What a game to watch.", "Un va-et-vient tout le match. Quel match à regarder."),
])
cat('wrap_rout', 'color', 'calm', [
 ("This one was over early, and they never let up.", "Ce match était plié tôt, et ils n'ont jamais relâché."),
 ("A dominant performance from start to finish.", "Une performance dominante du début à la fin."),
])

# ---------------------------------------------------------------- spectating: boost and where the cars are
cat('spec_empty_back', 'pbp', 'lively', [
 ("No boost at the back!", "Plus de boost derrière !"),
 ("The last man back is out of boost!", "Le dernier défenseur n'a plus de boost !"),
 ("Running on empty in defense!", "À sec en défense !"),
 ("Nothing in the tank at the back. This is dangerous!", "Plus rien dans le réservoir derrière. C'est dangereux !"),
])
cat('spec_nobody_back', 'pbp', 'lively', [
 ("Nobody back for {team}!", "Personne derrière pour {team} !"),
 ("{team} are all up the field!", "{team} sont tous montés !"),
 ("{team} have left the net wide open!", "{team} ont laissé le but grand ouvert !"),
])
cat('spec_nobody_back_g', 'pbp', 'lively', [
 ("Nobody back!", "Personne derrière !"),
 ("The net is wide open!", "Le but est grand ouvert !"),
 ("Everyone is up the field!", "Tout le monde est monté !"),
])
cat('spec_low_team', 'color', 'calm', [
 ("Look at the boost meters: {team} are running on fumes.", "Regardez les jauges : {team} sont à court de boost."),
 ("{team} need to grab some boost before the next attack.", "{team} doivent récupérer du boost avant la prochaine attaque."),
 ("{team} are low on boost right now, and the other side know it.", "{team} sont à court de boost en ce moment, et l'adversaire le sait."),
])
cat('spec_boost_control', 'color', 'calm', [
 ("That's smart boost control. They're starving the other side.", "C'est une gestion du boost intelligente. Ils affament l'adversaire."),
 ("Every big boost on that side has gone. That's no accident.", "Tous les gros boosts de ce côté ont disparu. Ce n'est pas un hasard."),
 ("Win the boost battle and you win the game. They're doing it.", "Gagner la bataille du boost, c'est gagner le match. Ils le font."),
])

# ---------------------------------------------------------------- breaking down the replay: the story of the move
cat('bd_kickoff', 'color', 'lively', [
 ("It all comes straight from the kickoff.", "Tout vient directement de l'engagement."),
 ("Kickoff, a few touches, and it's in.", "L'engagement, quelques touches, et c'est au fond."),
 ("Barely any time off the kickoff.", "À peine quelques secondes après l'engagement."),
])
cat('bd_def', 'color', 'lively', [
 ("Look where this starts: {name}, deep in their own end.", "Regardez où ça commence : {name}, tout au fond de son camp."),
 ("It starts all the way back in defense, with {name}.", "Tout part de la défense, avec {name}."),
 ("{name} wins it back in their own end to start it.", "{name} récupère le ballon dans son camp pour lancer l'action."),
])
cat('bd_save', 'color', 'lively', [
 ("And it all starts with a save from {name}.", "Et tout part d'un arrêt de {name}."),
 ("From a {name} save at one end to a goal at the other.", "D'un arrêt de {name} d'un côté à un but de l'autre."),
])
cat('bd_mid', 'color', 'lively', [
 ("It starts with a turnover in midfield.", "Tout part d'une récupération au milieu."),
 ("They pick it off in the middle and go.", "Ils l'interceptent au milieu et ils foncent."),
])
cat('bd_press', 'color', 'lively', [
 ("They win it back high up the field, and they don't waste it.", "Ils le récupèrent haut sur le terrain, et ils ne le gâchent pas."),
 ("The pressure wins it right in the danger zone.", "Le pressing le récupère en pleine zone de danger."),
])
cat('bd_passes', 'color', 'lively', [
 ("That's {a} passes in the move.", "Ça fait {a} passes dans l'action."),
 ("{a} passes, and every one of them on the money.", "{a} passes, et toutes parfaites."),
])
cat('bd_one_pass', 'color', 'lively', [
 ("One pass, and it's in.", "Une passe, et c'est au fond."),
 ("A single pass opens it all up.", "Une seule passe ouvre tout."),
])
cat('bd_quick', 'color', 'lively', [
 ("End to end in a few seconds.", "D'un bout à l'autre en quelques secondes."),
 ("That's how fast it can happen.", "Voilà à quelle vitesse ça peut aller."),
])
cat('bd_patient', 'color', 'calm', [
 ("Patient build-up. They waited for the gap.", "Une construction patiente. Ils ont attendu l'ouverture."),
 ("They worked it around until the chance came.", "Ils l'ont fait tourner jusqu'à ce que l'occasion arrive."),
])
cat('bd_solo', 'color', 'lively', [
 ("That's all {name}, start to finish.", "C'est tout {name}, du début à la fin."),
 ("{name} does it all alone.", "{name} fait tout tout seul."),
])
cat('bd_demo', 'color', 'lively', [
 ("And the demo just before it leaves them a player short.", "Et la démolition juste avant les laisse à un de moins."),
 ("The demo is the key. They're a man down when it goes in.", "La démolition est la clé. Ils sont à un de moins quand ça rentre."),
])
cat('bd_nobody', 'color', 'lively', [
 ("And look at the defense: nobody was back.", "Et regardez la défense : personne n'était derrière."),
 ("Nobody back to stop it.", "Personne derrière pour l'arrêter."),
])
cat('bd_empty', 'color', 'lively', [
 ("And the last man back had no boost to get there.", "Et le dernier défenseur n'avait plus de boost pour y arriver."),
 ("No boost at the back, and that's the difference.", "Plus de boost derrière, et ça fait la différence."),
])

js = ["'use strict';",
"// Engine 2.6's lines: the two casters going back and forth (x_: a take, then the other caster",
"// agreeing or disagreeing with it, and sometimes a come-back), and the story of the match for",
"// the wrap-up after it (wrap_). Made by tools/lines4.py (one table for these and app/lang/fr-5.txt).",
"",
"const LINES = {"]
for k, (r, m, p) in B.items():
    js.append(f"  {k}: [")
    for en, fr in p: js.append(f"    {json.dumps(en)},")
    js.append("  ],")
js.append("};")
js.append("")
js.append("const META = {")
for k, (r, m, p) in B.items(): js.append(f"  {k}: {{ role: '{r}', mood: '{m}' }},")
js.append("};")
js.append("")
js.append("module.exports = { LINES, META };")
open(os.path.join(ROOT, 'app', 'lines4.js'), 'w').write("\n".join(js) + "\n")
fr = []
for k, (r, m, p) in B.items():
    fr.append(f"## {k}")
    for i, (en, f) in enumerate(p): fr.append(f"{i}\t{f}")
open(os.path.join(ROOT, 'app', 'lang', 'fr-5.txt'), 'w').write("\n".join(fr) + "\n")
print(len(B), sum(len(p) for _, _, p in B.values()))
