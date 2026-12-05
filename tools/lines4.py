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


# ---------------------------------------------------------------- 2.6.2: the two casters, talking like people
# The 2.6 back-and-forth lines above read like they were written, not said. They stay in the
# bank as *_old (a pack that recorded them still has its banter), and the director only reaches
# for them when a pack doesn't have the new ones below. The new ones are short, the way two
# casters actually talk over a game: fragments, half-sentences, ribbing each other.
for k in [k for k in list(B) if k.startswith('x_')]:
    B[k + '_old'] = B.pop(k)

# ---- after a goal: was it the finish, or the defense?
# (2.6.2: written from a real two-person cast: reactions said twice, "fair play", "to be fair",
# "out the game", "not good enough", owning a bad call ("I'll take that back"))
cat('x_goal_credit', 'pbp', 'lively', [
 ("What a goal. What a goal.", "Quel but. Quel but."),
 ("No chance. Nobody's saving that.", "Aucune chance. Personne n'arrête ça."),
 ("That's just cinema, that.", "C'est du cinéma, ça."),
 ("Oh my days. Where do you even start?", "Oh là là. Par où tu commences ?"),
 ("Fair play. That's just too good.", "Chapeau. C'est juste trop fort."),
])
cat('x_goal_credit_yes', 'color', 'lively', [
 ("Nah, nothing you can do there.", "Non, rien à faire là-dessus."),
 ("Unsaveable. Completely.", "Imparable. Complètement."),
 ("Yep. Sometimes you just tip your hat.", "Ouais. Des fois, tu tires ton chapeau."),
 ("That's going in against anyone.", "Ça rentre contre n'importe qui."),
])
cat('x_goal_credit_no', 'color', 'lively', [
 ("I'll be honest, I think that's savable.", "Je vais être honnête, je pense que c'est arrêtable."),
 ("Ehh, the defender was in two minds there, though.", "Bof, le défenseur a hésité, là, quand même."),
 ("Great finish, but they had way too much time.", "Belle finition, mais ils avaient beaucoup trop de temps."),
 ("I'll be the bad guy. That should be a save.", "Je vais faire le méchant. Ça doit être arrêté."),
])
cat('x_goal_blame', 'pbp', 'lively', [
 ("Oh, they're gonna hate that replay.", "Oh, ils vont détester ce ralenti."),
 ("Where's the defense? Seriously, where is it?", "Elle est où, la défense ? Sérieusement, elle est où ?"),
 ("That's way too easy. Way too easy.", "C'est beaucoup trop facile. Beaucoup trop facile."),
 ("Somebody got caught out the game there.", "Il y en a un qui s'est fait sortir du jeu, là."),
])
cat('x_goal_blame_yes', 'color', 'lively', [
 ("Yeah, nobody even challenged. Nobody.", "Ouais, personne n'est allé au duel. Personne."),
 ("Completely out the game. Not good enough.", "Complètement hors du jeu. Pas assez bien."),
 ("Oh, that's a voice chat argument waiting to happen.", "Oh, ça, c'est une dispute en vocal qui se prépare."),
 ("Yep. That one's on the defense.", "Ouais. Celui-là, c'est pour la défense."),
])
cat('x_goal_blame_no', 'color', 'lively', [
 ("I don't know. You've gotta credit the attack there.", "Je sais pas. Il faut saluer l'attaque, là."),
 ("Nah, what were they meant to do? Honestly?", "Non, ils étaient censés faire quoi ? Franchement ?"),
 ("Eh, that's harsh. That was a great goal.", "Bof, c'est dur. C'était un super but."),
 ("I'll defend the defense here. That's just good play.", "Je vais défendre la défense, là. C'est juste du beau jeu."),
])
# ---- after a big save
cat('x_save_credit', 'pbp', 'lively', [
 ("What a save. What a save.", "Quel arrêt. Quel arrêt."),
 ("That could be a match-winning save, that.", "Ça peut être l'arrêt qui fait gagner le match, ça."),
 ("How is that saved? How?", "Comment c'est arrêté, ça ? Comment ?"),
])
cat('x_save_credit_yes', 'color', 'lively', [
 ("That's worth a goal. Easily.", "Ça vaut un but. Facilement."),
 ("Unbelievable. Just unbelievable.", "Incroyable. Juste incroyable."),
 ("Yeah, that changes the whole game.", "Ouais, ça change tout le match."),
])
cat('x_save_credit_no', 'color', 'lively', [
 ("Good save, but it was kinda right at them.", "Bel arrêt, mais c'était un peu sur eux."),
 ("Eh, at this level, that's a save you make.", "Bof, à ce niveau, c'est un arrêt qu'on fait."),
 ("It's good. Let's not lose our minds.", "C'est bien. On va pas devenir fous."),
])
cat('x_save_shot', 'pbp', 'lively', [
 ("Ooh. That's gotta be a goal.", "Ouh. Ça doit être but."),
 ("That's a big chance gone. Big chance.", "C'est une grosse occasion qui s'envole. Grosse occasion."),
 ("They'll want that one back.", "Ils vont vouloir la rejouer, celle-là."),
])
cat('x_save_shot_yes', 'color', 'lively', [
 ("Yeah, that has to be placed better.", "Ouais, il faut la placer mieux que ça."),
 ("Right at the keeper. Not good enough.", "Sur le gardien. Pas assez bien."),
 ("Should be in. Should be in.", "Ça doit rentrer. Ça doit rentrer."),
])
cat('x_save_shot_no', 'color', 'lively', [
 ("Nah, credit the save. Great read.", "Non, il faut saluer l'arrêt. Belle lecture."),
 ("Harsh. That was a great stop.", "Dur. C'était un superbe arrêt."),
 ("That's on the keeper. In a good way.", "Ça, c'est le gardien. Dans le bon sens."),
])
# ---- a calm spell in a close one
cat('x_next', 'pbp', 'lively', [
 ("Next goal's massive here. Massive.", "Le prochain but est énorme, là. Énorme."),
 ("I think whoever scores next takes this.", "Je pense que celui qui marque le prochain l'emporte."),
 ("This feels like a one-goal game to me.", "Ça sent le match à un but, pour moi."),
 ("One mistake. That's all it's gonna take.", "Une erreur. C'est tout ce qu'il faudra."),
])
cat('x_next_yes', 'color', 'calm', [
 ("Hundred percent. Nobody wants to blink.", "À cent pour cent. Personne ne veut craquer."),
 ("Yep. It's that tight.", "Ouais. C'est aussi serré que ça."),
 ("Yeah, it's all nerves now.", "Ouais, c'est que des nerfs maintenant."),
])
cat('x_next_no', 'color', 'calm', [
 ("Nah, there's more goals in this. Trust me.", "Non, il y a encore des buts dans ce match. Crois-moi."),
 ("I don't buy it. This opens up any second.", "J'y crois pas. Ça va s'ouvrir d'une seconde à l'autre."),
 ("Bit early for that, I think.", "Un peu tôt pour dire ça, je pense."),
])
cat('x_behind', 'pbp', 'lively', [
 ("They've gotta start going all in at some point.", "À un moment, il faut qu'ils commencent à tout donner."),
 ("You can't just wait around for a mistake. You've gotta go get it.", "Tu peux pas juste attendre une erreur. Il faut aller la chercher."),
 ("Time to take some risks. Has to be.", "C'est le moment de prendre des risques. Il le faut."),
])
cat('x_behind_yes', 'color', 'calm', [
 ("Yeah, sitting back isn't working.", "Ouais, rester derrière, ça marche pas."),
 ("Exactly. Nothing's coming for free.", "Exactement. Rien ne va tomber tout seul."),
 ("Has to be. Go all in.", "Il le faut. Tout donner."),
])
cat('x_behind_no', 'color', 'calm', [
 ("Nah, stay patient. One goal and they're right there.", "Non, patience. Un but et ils sont relancés."),
 ("Go all in and they'll get punished, though.", "S'ils donnent tout, ils vont se faire punir, par contre."),
 ("There's still time. No need to panic yet.", "Il reste du temps. Pas besoin de paniquer encore."),
])
cat('x_quiet', 'pbp', 'calm', [
 ("Bit of a chess match right now.", "Un peu une partie d'échecs en ce moment."),
 ("It's gone a bit quiet, hasn't it?", "C'est devenu un peu calme, non ?"),
 ("Both just waiting for the other to blink.", "Les deux attendent que l'autre craque."),
])
cat('x_quiet_yes', 'color', 'calm', [
 ("Yeah, nobody wants to make the first mistake.", "Ouais, personne ne veut faire la première erreur."),
 ("Very cagey. Very cagey.", "Très fermé. Très fermé."),
 ("Yeah, all mind games at the moment.", "Ouais, c'est que du jeu mental en ce moment."),
])
cat('x_quiet_no', 'color', 'calm', [
 ("Nah, there's loads going on. Watch the positioning.", "Non, il se passe plein de choses. Regarde le placement."),
 ("Calm before the storm, I reckon.", "Le calme avant la tempête, à mon avis."),
])
cat('x_end2end', 'pbp', 'lively', [
 ("This is end to end now.", "Ça va d'un but à l'autre, maintenant."),
 ("Oh, it's opened right up.", "Oh, ça s'est complètement ouvert."),
 ("Back and forth. Back and forth.", "Aller, retour. Aller, retour."),
])
cat('x_end2end_yes', 'color', 'lively', [
 ("Absolute cinema.", "Du pur cinéma."),
 ("Love it. Love this.", "J'adore. J'adore ça."),
 ("I can barely keep up, honestly.", "J'arrive à peine à suivre, honnêtement."),
])
cat('x_end2end_no', 'color', 'lively', [
 ("Bit scrappy, though, isn't it?", "Un peu brouillon, quand même, non ?"),
 ("Eh, the defenses are still holding up.", "Bof, les défenses tiennent encore."),
])
# ---- right after something worth a word
cat('x_skill', 'pbp', 'lively', [
 ("Did you see that touch?", "T'as vu cette touche ?"),
 ("Okay, that was nasty.", "Bon, ça, c'était sale."),
 ("Hold on, can we talk about that touch?", "Attends, on peut parler de cette touche ?"),
])
cat('x_skill_yes', 'color', 'lively', [
 ("Disgusting. Love it.", "Dégoûtant. J'adore."),
 ("That's hours in free play, that.", "Ça, c'est des heures d'entraînement."),
 ("Just showing off now.", "Il frime, maintenant."),
])
cat('x_skill_no', 'color', 'lively', [
 ("Looked great. Went nowhere, though.", "C'était beau. Ça n'a mené nulle part, par contre."),
 ("Bit much. Just hit it.", "Un peu trop. Frappe, c'est tout."),
 ("Pretty. Now finish the play.", "Joli. Maintenant, finis l'action."),
])
cat('x_demo', 'pbp', 'lively', [
 ("That demo was not an accident.", "Cette démolition n'était pas un accident."),
 ("Oh, they were hunting for that one.", "Oh, ils la cherchaient, celle-là."),
 ("Huge demo. Right in the middle of the play.", "Énorme démolition. En plein milieu de l'action."),
])
cat('x_demo_yes', 'color', 'lively', [
 ("Completely on purpose.", "Complètement volontaire."),
 ("Smart. Really smart.", "Malin. Vraiment malin."),
 ("Love that. Dirty, but I love it.", "J'adore. C'est vicieux, mais j'adore."),
])
cat('x_demo_no', 'color', 'lively', [
 ("I think that was a bit lucky, to be honest.", "Je pense que c'était un peu de la chance, pour être honnête."),
 ("Accidental? Maybe a little bit.", "Accidentel ? Peut-être un petit peu."),
 ("Lucky. I'll take it, though.", "De la chance. Je prends quand même."),
])
cat('x_miss', 'pbp', 'lively', [
 ("How is that not in?", "Comment c'est pas rentré ?"),
 ("I thought that was in!", "Je croyais que c'était dedans !"),
 ("So close. So close.", "Si près. Si près."),
])
cat('x_miss_yes', 'color', 'lively', [
 ("Inches. Literally inches.", "Quelques centimètres. Littéralement."),
 ("I was out of my seat.", "J'étais debout."),
 ("Brutal. Just brutal.", "Cruel. Juste cruel."),
])
cat('x_miss_no', 'color', 'lively', [
 ("It was always drifting, I think.", "Ça dérivait depuis le début, je pense."),
 ("Tough angle, to be fair.", "Angle difficile, pour être honnête."),
 ("Never quite in. Close, though.", "Jamais vraiment dedans. Proche, quand même."),
])
cat('x_rout', 'pbp', 'calm', [
 ("I think we can call this one.", "Je pense qu'on peut dire que c'est plié."),
 ("Surely this is done now. Surely.", "C'est forcément fini, là. Forcément."),
 ("Not a lot of way back from this.", "Pas beaucoup de retour possible à partir de là."),
])
cat('x_rout_yes', 'color', 'calm', [
 ("Yeah, that's done.", "Ouais, c'est plié."),
 ("It'd take a miracle.", "Il faudrait un miracle."),
 ("Pretty much, yeah.", "À peu près, ouais."),
])
cat('x_rout_no', 'color', 'calm', [
 ("Don't jinx it.", "Porte pas la poisse."),
 ("Couple of quick goals and who knows.", "Deux buts rapides et qui sait."),
 ("I've seen weirder comebacks.", "J'ai vu des remontées plus bizarres."),
])
cat('x_ot', 'pbp', 'lively', [
 ("I'm nervous and I'm not even playing.", "Je suis stressé et je joue même pas."),
 ("My heart can't take this.", "Mon cœur ne va pas tenir."),
 ("Every touch, I'm holding my breath.", "À chaque touche, je retiens mon souffle."),
])
cat('x_ot_yes', 'color', 'lively', [
 ("Same. Sweaty palms.", "Pareil. Les mains moites."),
 ("I can't sit still.", "J'arrive pas à rester assis."),
 ("One touch and it's over. Brutal.", "Une touche et c'est fini. Brutal."),
])
cat('x_ot_no', 'color', 'lively', [
 ("Really? I'm loving every second.", "Ah bon ? Moi j'adore chaque seconde."),
 ("I'm calm. Totally calm.", "Je suis calme. Totalement calme."),
 ("Are you kidding? This is the best bit.", "Tu rigoles ? C'est le meilleur moment."),
])
# ---- after the match
cat('x_wrap_deserved', 'pbp', 'calm', [
 ("Yeah, the better team won that one.", "Ouais, la meilleure équipe a gagné."),
 ("Deserved. Fully deserved.", "Mérité. Amplement mérité."),
 ("They were just better today. Simple as that.", "Ils étaient juste meilleurs aujourd'hui. C'est tout."),
])
cat('x_wrap_deserved_yes', 'color', 'calm', [
 ("No arguments.", "Rien à redire."),
 ("They were sharper all game.", "Ils étaient plus tranchants tout le match."),
 ("Not even close, really.", "Même pas serré, en vrai."),
])
cat('x_wrap_deserved_no', 'color', 'calm', [
 ("Eh, they got a couple of bounces.", "Bof, ils ont eu quelques rebonds."),
 ("Deserved? I don't know about that.", "Mérité ? Je sais pas trop."),
])
cat('x_wrap_close', 'pbp', 'calm', [
 ("Man, that could've gone either way.", "Franchement, ça aurait pu tourner dans les deux sens."),
 ("There was nothing in that. Nothing.", "Il n'y avait rien entre eux. Rien."),
])
cat('x_wrap_close_yes', 'color', 'calm', [
 ("Coin flip. Total coin flip.", "Pile ou face. Complètement pile ou face."),
 ("One bounce, honestly.", "Un rebond, honnêtement."),
])
cat('x_wrap_close_no', 'color', 'calm', [
 ("Eh, I think the winners had a bit more.", "Bof, je pense que les vainqueurs avaient un petit truc en plus."),
 ("They looked in control at the end, to be fair.", "Ils avaient l'air de maîtriser à la fin, pour être honnête."),
])
# ---- closing a back and forth
cat('x_back_give', 'pbp', 'calm', [
 ("Okay. Fair.", "D'accord. C'est juste."),
 ("Yeah, alright. Fair enough.", "Ouais, bon. Ça se tient."),
 ("Mm. You might have a point.", "Mm. T'as peut-être raison."),
 ("Okay, I'll take that back.", "Bon, je retire ce que j'ai dit."),
])
cat('x_back_hold', 'pbp', 'calm', [
 ("Nah. Still think I'm right.", "Non. Je pense toujours que j'ai raison."),
 ("Agree to disagree.", "On n'est pas d'accord, et c'est pas grave."),
 ("We'll see.", "On verra."),
 ("I know what I saw.", "Je sais ce que j'ai vu."),
])
cat('x_back_agree', 'pbp', 'calm', [
 ("Right?", "Hein ?"),
 ("See?", "Tu vois ?"),
 ("Yeah.", "Ouais."),
])
cat('x_ack', 'color', 'calm', [
 ("Mm-hmm.", "Mm-hmm."),
 ("Yep.", "Ouais."),
 ("For sure.", "Clairement."),
 ("Hundred percent.", "À cent pour cent."),
])
# ---- something they said, and then the game answered (a callback)
cat('x_called', 'pbp', 'lively', [
 ("And there it is. Next goal, like we said.", "Et voilà. Le prochain but, comme on disait."),
 ("What did we say? Next goal.", "Qu'est-ce qu'on disait ? Le prochain but."),
])
cat('x_called_yes', 'color', 'lively', [
 ("We called it.", "On l'avait dit."),
 ("Every time.", "À chaque fois."),
])
cat('x_jinx', 'pbp', 'lively', [
 ("Of course. Soon as we say it's quiet.", "Évidemment. Dès qu'on dit que c'est calme."),
 ("That's what we get for saying it's quiet.", "Voilà ce qu'on gagne à dire que c'est calme."),
])
cat('x_jinx_yes', 'color', 'lively', [
 ("Every single time.", "À chaque fois, sans exception."),
 ("That's on us. That's on us.", "C'est notre faute. C'est notre faute."),
])
cat('x_jinx_rout', 'pbp', 'lively', [
 ("Well. So much for calling it.", "Bon. Tant pis pour le « c'est plié »."),
 ("Okay, maybe don't call it just yet.", "Bon, on va peut-être pas dire que c'est plié tout de suite."),
])
cat('x_jinx_rout_yes', 'color', 'lively', [
 ("We jinxed it.", "On leur a porté la poisse."),
 ("Told you not to say it.", "Je t'avais dit de pas le dire."),
])
# ---- just the two of them, in a calm spell (rare)
cat('x_chat_me', 'pbp', 'calm', [
 ("If I tried half of this, I'd score on myself.", "Si j'essayais la moitié de ça, je marquerais contre mon camp."),
 ("I tried an air dribble once. We don't talk about that.", "J'ai essayé un air dribble une fois. On n'en parle pas."),
 ("Every time I watch this, I think I could do it. I can't.", "À chaque fois que je regarde ça, je me dis que je pourrais le faire. Non."),
])
cat('x_chat_me_yes', 'color', 'calm', [
 ("I've seen your games. Yeah.", "J'ai vu tes matchs. Ouais."),
 ("The whole lobby remembers.", "Tout le salon s'en souvient."),
 ("Can confirm.", "Je confirme."),
])
cat('x_chat_me_no', 'color', 'calm', [
 ("You're not that bad.", "T'es pas si nul."),
 ("You'd be fine. Probably.", "Ça irait. Sûrement."),
 ("Hey, we all start somewhere.", "Hé, tout le monde commence quelque part."),
])
cat('x_chat_watch', 'pbp', 'calm', [
 ("I could watch this all day.", "Je pourrais regarder ça toute la journée."),
 ("Best seat in the house, this.", "Meilleure place de la salle, ici."),
 ("I'm having so much fun with this one.", "Je m'amuse tellement sur celui-là."),
])
cat('x_chat_watch_yes', 'color', 'calm', [
 ("Best job in the world.", "Le meilleur boulot du monde."),
 ("No complaints here.", "Aucune plainte de mon côté."),
 ("Same, honestly.", "Pareil, honnêtement."),
])
cat('x_chat_watch_no', 'color', 'calm', [
 ("All day? I've got plans.", "Toute la journée ? J'ai des trucs de prévus."),
 ("Speak for yourself. My chair's awful.", "Parle pour toi. Ma chaise est horrible."),
])
cat('x_chat_snack', 'pbp', 'calm', [
 ("Quick question. What are we eating after this?", "Petite question. On mange quoi après ?"),
 ("Did somebody promise snacks, or did I make that up?", "Quelqu'un a promis des snacks, ou je l'ai inventé ?"),
])
cat('x_chat_snack_yes', 'color', 'calm', [
 ("I've been thinking about it all game.", "J'y pense depuis le début du match."),
 ("Was literally gonna ask.", "J'allais littéralement demander."),
])
cat('x_chat_snack_no', 'color', 'calm', [
 ("Focus. We're working.", "Concentre-toi. On travaille."),
 ("Eyes on the game.", "Les yeux sur le match."),
])
cat('x_chat_back', 'pbp', 'calm', [
 ("Thanks. I think.", "Merci. Je crois."),
 ("Wow. Okay.", "Waouh. D'accord."),
 ("Rude.", "Méchant."),
])
cat('x_chat_return', 'pbp', 'calm', [
 ("Anyway.", "Bref."),
 ("Okay, back to it.", "Bon, on y retourne."),
])


# ---------------------------------------------------------------- 2.6.2: the calls, in a real caster's voice
# Reactions the way a caster actually says them live (from a real cast): short, said twice when
# it's big, "oh my days", "no way", "get in", "not good enough", "out the game". No names in them
# (cheap to record), so they sit beside the named calls, not instead of them.
cat('r_save_big', 'pbp', 'hype', [
 ("What a save. What a save!", "Quel arrêt. Quel arrêt !"),
 ("How is that saved?", "Comment c'est arrêté, ça ?"),
 ("Oh my goodness, what a save!", "Oh mon dieu, quel arrêt !"),
 ("No way. No way that's saved!", "Pas possible. Pas possible que ce soit arrêté !"),
 ("Stopped! Unbelievable!", "Arrêté ! Incroyable !"),
 ("Gets a piece of it! Huge!", "Il la touche ! Énorme !"),
 ("Oh my days. Saved!", "Oh là là. Arrêté !"),
 ("Big save. Big, big save!", "Gros arrêt. Très gros arrêt !"),
])
cat('r_save', 'pbp', 'lively', [
 ("Good save.", "Bel arrêt."),
 ("Saved. Comfortable.", "Arrêté. Tranquille."),
 ("Dealt with.", "C'est réglé."),
 ("Nice save, that.", "Joli arrêt, ça."),
 ("Saved, and that's fine.", "Arrêté, et c'est bon."),
])
cat('r_save_line', 'pbp', 'hype', [
 ("Off the line! Off the line!", "Sur la ligne ! Sur la ligne !"),
 ("Stopped on the goal line!", "Arrêté sur la ligne !"),
 ("Cleared off the line! How?", "Sauvé sur la ligne ! Comment ?"),
])
cat('r_save_again', 'pbp', 'hype', [
 ("Another save! Another one!", "Encore un arrêt ! Encore un !"),
 ("Save after save after save.", "Arrêt sur arrêt sur arrêt."),
 ("They keep coming. They keep saving.", "Ils reviennent sans cesse. Et ça arrête sans cesse."),
 ("Again! Saved again!", "Encore ! Encore arrêté !"),
])
cat('r_goal', 'pbp', 'hype', [
 ("Oh my days! What a goal!", "Oh là là ! Quel but !"),
 ("Bang! That's in!", "Bam ! C'est dedans !"),
 ("Oh, that's filthy! That's in!", "Oh, c'est sale ! C'est dedans !"),
 ("There it is!", "Et voilà !"),
 ("Get in! What a finish!", "Allez ! Quelle finition !"),
 ("Oh my goodness, what a goal!", "Oh mon dieu, quel but !"),
 ("That's in! No chance for the keeper!", "C'est dedans ! Aucune chance pour le gardien !"),
 ("Oh, they've done it!", "Oh, ils l'ont fait !"),
])
cat('r_goal_calm', 'pbp', 'lively', [
 ("And that's in.", "Et c'est dedans."),
 ("Side-footed in. No nonsense.", "Plat du pied. Sans fioritures."),
 ("Walks it in.", "Il rentre avec le ballon."),
 ("Easy finish, that.", "Finition facile, ça."),
 ("Slotted away.", "Placé au fond."),
])
cat('r_shot', 'pbp', 'lively', [
 ("Big shot!", "Grosse frappe !"),
 ("Is it in? Is it in?", "C'est dedans ? C'est dedans ?"),
 ("Fires it! On target!", "Il frappe ! Cadrée !"),
 ("Oh, shot!", "Oh, frappe !"),
])
cat('r_bar', 'pbp', 'hype', [
 ("Off the bar! Oh my goodness!", "Sur la barre ! Oh mon dieu !"),
 ("The crossbar saves them!", "La barre les sauve !"),
 ("Clang! Off the bar!", "Bong ! Sur la barre !"),
])
cat('r_close', 'pbp', 'hype', [
 ("How has that not gone in?", "Comment ça n'est pas rentré ?"),
 ("Off the frame! Inches!", "Sur le cadre ! À quelques centimètres !"),
 ("Oh, that's close! That's so close!", "Oh, c'est près ! C'est tellement près !"),
 ("No way! That should be in!", "Pas possible ! Ça doit être dedans !"),
])
cat('r_demo', 'pbp', 'lively', [
 ("Demo! See you later!", "Démo ! À plus tard !"),
 ("Demo! Out the game!", "Démo ! Hors du jeu !"),
 ("Clean demo.", "Démo propre."),
 ("Deleted. Gone.", "Supprimé. Disparu."),
 ("Oh, the demo's on! Got it!", "Oh, la démo est là ! Réussie !"),
])
cat('r_clear', 'pbp', 'lively', [
 ("Just sends it.", "Il l'envoie, c'est tout."),
 ("Cleared. No nonsense.", "Dégagé. Sans fioritures."),
 ("Booted away.", "Dégagé au loin."),
 ("Big clear. Gets them out of trouble.", "Gros dégagement. Ça les sort du pétrin."),
 ("Away it goes. Relief.", "Et c'est parti. Soulagement."),
])
cat('r_fifty', 'pbp', 'lively', [
 ("Big fifty!", "Gros duel !"),
 ("Oh, what a fifty!", "Oh, quel duel !"),
 ("Fifty. Nobody wins it.", "Duel. Personne ne le gagne."),
 ("They meet. Big hit.", "Ils se rencontrent. Gros choc."),
])
cat('r_pressure', 'pbp', 'lively', [
 ("They're all over them.", "Ils sont partout sur eux."),
 ("Can't get out. Can't get out.", "Impossible de sortir. Impossible de sortir."),
 ("Locked in their own half.", "Enfermés dans leur moitié."),
 ("No way out for the defense right now.", "Aucune sortie pour la défense en ce moment."),
])
cat('r_counter', 'pbp', 'lively', [
 ("Here they come.", "Les voilà qui arrivent."),
 ("Oh, the counter's on!", "Oh, la contre-attaque est lancée !"),
 ("Caught out the game! Here they go!", "Pris hors du jeu ! C'est parti !"),
])
cat('r_turnover', 'pbp', 'lively', [
 ("Oh, lost it.", "Oh, perdu."),
 ("Not good enough. Gives it straight back.", "Pas assez bien. Il le rend direct."),
 ("Picked off! Read it all the way!", "Intercepté ! Lu de bout en bout !"),
])
cat('r_skill', 'pbp', 'lively', [
 ("Oh, look at this.", "Oh, regarde ça."),
 ("Ooh, nasty!", "Ouh, vicieux !"),
 ("Oh, that's filthy.", "Oh, c'est dégoûtant."),
 ("Look out. Look out.", "Attention. Attention."),
])
cat('r_color', 'color', 'calm', [
 ("This is a great match, this.", "C'est un super match, ça."),
 ("I'm loving this one.", "J'adore celui-là."),
 ("Proper match, this.", "Un vrai match, ça."),
 ("The level right now is crazy.", "Le niveau en ce moment est dingue."),
 ("Both teams just trading punches.", "Les deux équipes se rendent coup pour coup."),
 ("Can't take your eyes off it.", "Impossible de détourner les yeux."),
 ("Everyone's so locked in right now.", "Tout le monde est tellement concentré en ce moment."),
 ("Fair play to both teams. Great stuff.", "Chapeau aux deux équipes. Du super boulot."),
])

# ---------------------------------------------------------------- 2.6.2: interruption lines
# A big moment while a caster is mid-line: the line stops at the end of a word and one of these
# takes over. They're written to start the way people break off ("Oh, hold on, they've
# scored!"), so the cut sounds like a caster reacting, not a skipped track. i_: an interruption
# that works after any line. ...: a line that carries on from a shot call that was cut ("Shot
# from Zen... but it's saved."). shotsave: the shot and the save in one breath, for when the
# game reports both together (it usually does).
INTERRUPT = set()
def icat(name, role, mood, pairs):
    cat(name, role, mood, pairs)
    INTERRUPT.add(name)

icat('i_goal', 'pbp', 'hype', [
 ("Oh my goodness, out of nowhere, they score!", "Oh mon dieu, sorti de nulle part, ils marquent !"),
 ("Wait, wait, wait, it's in! It's in!", "Attends, attends, attends, c'est dedans ! C'est dedans !"),
 ("Oh, hold on, they've scored!", "Oh, minute, ils ont marqué !"),
 ("Oh, never mind, it's in!", "Oh, laisse tomber, c'est dedans !"),
 ("Whoa, whoa, that's in!", "Wouah, wouah, c'est dedans !"),
 ("Hang on, it's in! How's that in?", "Attends, c'est dedans ! Comment c'est rentré, ça ?"),
 ("And, oh, they score! Just like that!", "Et, oh, ils marquent ! Comme ça !"),
 ("Oh, forget that, it's a goal! It's a goal!", "Oh, oublie ça, c'est un but ! C'est un but !"),
 ("Oh, sorry, it's in! It's in!", "Oh, pardon, c'est dedans ! C'est dedans !"),
 ("Hold on, hold on, goal!", "Minute, minute, but !"),
 ("Oh, wow, okay, that's in!", "Oh, waouh, d'accord, c'est dedans !"),
 ("Oh, out of nowhere! It's in!", "Oh, sorti de nulle part ! C'est dedans !"),
])
icat('i_save_big', 'pbp', 'hype', [
 ("Oh, and what a save!", "Oh, et quel arrêt !"),
 ("Wait, saved! How is that saved?", "Attends, arrêté ! Comment c'est arrêté, ça ?"),
 ("Oh, hold on, saved! Huge!", "Oh, minute, arrêté ! Énorme !"),
 ("Whoa, what a stop!", "Wouah, quel arrêt !"),
 ("Hang on, they've saved that! How?", "Attends, ils ont arrêté ça ! Comment ?"),
 ("Oh, wait, how did they save that?", "Oh, attends, comment ils ont arrêté ça ?"),
 ("Sorry, what a save that is!", "Pardon, quel arrêt, celui-là !"),
 ("Oh my, oh, what a stop!", "Oh là, oh, quel arrêt !"),
])
icat('i_save', 'pbp', 'lively', [
 ("Oh, and that's saved.", "Oh, et c'est arrêté."),
 ("And, yeah, saved.", "Et, ouais, arrêté."),
 ("Oh, saved, though.", "Oh, arrêté, quand même."),
 ("Well, that's saved.", "Bon, c'est arrêté."),
 ("Oh, kept out, there.", "Oh, repoussé, là."),
 ("Sorry, saved there.", "Pardon, arrêté, là."),
 ("Oh, that's stopped.", "Oh, c'est stoppé."),
 ("And they keep that one out.", "Et ils repoussent celle-là."),
 ("Hold on, saved.", "Attends, arrêté."),
 ("Oh, and a stop, there.", "Oh, et un arrêt, là."),
 ("Oh, nope, saved.", "Oh, non, arrêté."),
])
icat('i_bar', 'pbp', 'hype', [
 ("Oh, off the woodwork!", "Oh, sur les montants !"),
 ("Wait, off the frame! So close!", "Attends, sur le cadre ! Si près !"),
 ("Oh, hold on, that's hit the frame!", "Oh, minute, ça a touché le cadre !"),
 ("Ooh, and that's off the woodwork!", "Ouh, et c'est sur les montants !"),
])
icat('t_save', 'pbp', 'lively', [
 ("...but it's saved.", "...mais c'est arrêté."),
 ("...but it doesn't make its way in.", "...mais ça ne rentre pas."),
 ("...and it's kept out.", "...et c'est repoussé."),
 ("...but they get a body on it.", "...mais ils se mettent devant."),
 ("...and that's dealt with.", "...et c'est réglé."),
 ("...but it's straight at them.", "...mais c'est droit sur eux."),
 ("...and it's turned away.", "...et c'est détourné."),
 ("...but it's not getting past them.", "...mais ça ne passe pas."),
])
icat('t_save_big', 'pbp', 'hype', [
 ("...but what a save!", "...mais quel arrêt !"),
 ("...and it's saved! Unbelievable!", "...et c'est arrêté ! Incroyable !"),
 ("...but they get there! Huge save!", "...mais ils y arrivent ! Énorme arrêt !"),
])
icat('t_goal', 'pbp', 'hype', [
 ("...and it's in!", "...et c'est dedans !"),
 ("...and that's a goal!", "...et c'est un but !"),
 ("...and it finds the net!", "...et ça trouve le filet !"),
 ("...and they've buried it!", "...et ils l'ont mise au fond !"),
 ("...and it's in the back of the net!", "...et c'est au fond des filets !"),
 ("...and it goes in!", "...et ça rentre !"),
])
icat('t_bar', 'pbp', 'hype', [
 ("...and it's off the frame!", "...et c'est sur le cadre !"),
 ("...but it rattles the woodwork!", "...mais ça fait trembler les montants !"),
 ("...and it's off the woodwork!", "...et c'est sur les montants !"),
])
icat('shotsave', 'pbp', 'lively', [
 ("Shot on target, but it's saved.", "Frappe cadrée, mais c'est arrêté."),
 ("Gets a shot away, but it doesn't make its way in.", "Il arrive à frapper, mais ça ne rentre pas."),
 ("Lets one go, and it's kept out.", "Il en lâche une, et c'est repoussé."),
 ("On target, but saved.", "Cadré, mais arrêté."),
])
icat('shotsave_name', 'pbp', 'lively', [
 ("Shot on target from {name}, but it's saved.", "Frappe cadrée de {name}, mais c'est arrêté."),
 ("{name} lets one go, but it doesn't make its way in.", "{name} en lâche une, mais ça ne rentre pas."),
 ("{name} with the shot, and it's kept out.", "{name} avec la frappe, et c'est repoussé."),
])
icat('shotsave_team', 'pbp', 'lively', [
 ("Shot from {team}, but it doesn't make its way in.", "Frappe de {team}, mais ça ne rentre pas."),
 ("{team} get a shot away, but it's saved.", "{team} arrivent à frapper, mais c'est arrêté."),
])
icat('shotsave_big', 'pbp', 'hype', [
 ("Shot on target, but what a save!", "Frappe cadrée, mais quel arrêt !"),
 ("Big shot, and an even bigger save!", "Grosse frappe, et un arrêt encore plus gros !"),
 ("That's going in, no, saved! How?", "Ça va rentrer, non, arrêté ! Comment ?"),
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
js.append("// interruption lines: said when a big moment cuts into a line (the line stops at the end of a word)")
js.append("const INTERRUPT = new Set([" + ", ".join(f"'{k}'" for k in B if k in INTERRUPT) + "]);")
js.append("")
js.append("module.exports = { LINES, META, INTERRUPT };")
open(os.path.join(ROOT, 'app', 'lines4.js'), 'w').write("\n".join(js) + "\n")
fr = []
for k, (r, m, p) in B.items():
    fr.append(f"## {k}")
    for i, (en, f) in enumerate(p): fr.append(f"{i}\t{f}")
open(os.path.join(ROOT, 'app', 'lang', 'fr-5.txt'), 'w').write("\n".join(fr) + "\n")
print(len(B), sum(len(p) for _, _, p in B.values()))
