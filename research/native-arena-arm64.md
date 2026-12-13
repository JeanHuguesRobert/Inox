# Inox C++ — arène native stable (expérience ARM64)

2026-12-12 — GPT-6.2 sous direction JHR, Inox #5/#33.

## Contrat et constat

La Cell de 8 octets (deux mots de 32 bits) et les indices logiques 32 bits
restent inchangés. Le code historique C++ supposait des pointeurs physiques
32 bits et des allocations calloc d'adresses croissantes. Ces hypothèses
ne sont pas portables sur ARM64. Le mode INOX_USE_MALLOC actuellement
activé est explicitement documenté comme mode de diagnostic ; il contourne
l'allocateur commun des areas.

LeanString conserve un char* emprunté à une area Inox et le reconvertit
en indice pour la gestion de références. Une croissance par realloc ou
copie du heap ne préserve donc pas les emprunts natifs existants.
Il faut également corriger les accès directs par décalage << 3 dans
set_float, cell_float et le chemin rapide de run(), pas seulement to_ptr.

## Expérience reproductible

    g++ -std=c++17 -Wall -Wextra -Werror -O2 experiments/native-arena-probe.cpp -o /tmp/inox-arena-probe
    /usr/bin/time -f 'max RSS: %M KiB; elapsed: %e s' /tmp/inox-arena-probe

Sur Fracta2 Linux aarch64, GCC 13.3, pages 4096 octets :
- réserve mmap PROT_NONE de 2147479552 octets (2 Gio moins une page),
  sous la limite positive de Size/i32 ; ouverture par mprotect de 64 Kio
  puis 1 Mio, sans déplacement de la base ;
- aller-retour indice/adresse, pointeur de chaîne stable, conservation
  des deux mots de la Cell et zéro des pages nouvellement accessibles ;
- copie d'un exemple de données vers une seconde base virtuelle :
  références relatives conservées ; ce n'est pas une image VM complète ;
- rejet des indices hors limites, pointeurs étrangers/non alignés et
  croissance au-delà de la réserve ;
- RSS maximale mesurée du processus complet 3484 Kio, incluant la lecture
  des nouvelles pages ; pas de preuve de capacité physique garantie ;
- test UBSan (-fsanitize=undefined -fno-sanitize-recover=all) réussi.

Le probe est autonome, pas lié au runtime ; aucune ABI ni implémentation
de production modifiée. Le plafond de réserve choisi pour cette
expérience n'est pas une décision sur toutes les incarnations d'Inox.

## Incréments d'intégration proposés

1. Distinguer conversion taille en nombre de Cells (division par 8)
   et conversion pointeur physique en indice relatif. Ne pas tronquer
   les pointeurs natifs. Réserver l'indice zéro comme dans TS.
2. Ajouter un backend Linux de réserve stable, avec borne explicite
   et croissance par pages ; conserver l'allocateur commun d'areas,
   désactiver son contournement malloc pour ce backend. La croissance
   ne doit pas consommer les Cells avant succès. Auditer init précoce,
   nullité, allocation épuisée, assertions, fin de vie des LeanStrings.
3. Remplacer les accès directs au heap (flottants, run rapide, etc.)
   par la base relative. Vérifier la stricte aliasing des accès,
   préférer memcpy pour les représentations flottantes si nécessaire.
4. Distinguer proxies d'objets externes et addresses de données Inox :
   les premiers nécessitent une table hôte ou un contrat explicite,
   pas une conversion arbitraire d'adresse extérieure à l'arène.
   Les primitives ont déjà all_primitives, une table de pointeurs natifs.
   F/P ne doivent pas tronquer les adresses de diagnostic.
5. Compiler strictement, traiter les liens, bootstrap et conformance
   différentielle ; éprouver la croissance avec les vraies LeanStrings,
   les areas, piles et références ; mesurer seulement ensuite.

La cible Micro/ESP32 reste distincte : mmap n'est pas son contrat.
Un backend de mémoire bornée peut partager les mêmes indices logiques.
Aucun format d'image complet ni ABI de sérialisation n'est décidé ici.

## Premier incrément d'intégration — 2026-12-12

Le backend Linux est désormais sélectionné dans le C++ généré :
réserve stable par mmap/mprotect, indices relatifs, conversion explicite
ptr_to_cell distincte des tailles, allocateur d'areas commun, réserve des
huit premières Cells, accès flottants par memcpy et adressage relatif
dans le chemin rapide. Les anciens chemins non Linux sont conservés,
non validés. L'épuisement du backend est fatal au processus (abort sans
allocation Inox) plutôt qu'une continuation sur une mémoire indisponible.
La réserve reste celle de l'expérience, pas une décision ABI universelle.

GCC 13.3 ARM64 : compilation syntaxique C++17 sans -fpermissive réussie,
puis édition de liens réussie après correction de deux noms obsolètes
(lean_str_from_strcat et mand_named). L'exécutable ELF ARM64 est produit
dans le répertoire de diagnostic, mais son premier démarrage échoue
(exit 139, répétition de « Bad value from next_token() »).
Ne pas déployer. Le bootstrap n'est donc pas restauré. Les trois
conversions historiques d'entier vers pointeur dans les proxies
produisent encore des avertissements ; leur contrat doit être réparé
avant utilisation. Cinq avertissements de chaînes const subsistent.
Les limites d'allocations d'areas, la durée de vie des LeanStrings
réelles et la boucle rapide doivent encore être éprouvées en exécution.
Build TS, génération, CLI 30/30, piles 8/8, L9 22/22, floats 8/8 PASS.

Suite FBF : obtenir une trace du premier défaut natif (initialisation
statique, tokenizer, LeanString), avant toute optimisation ou
affirmation de conformance. Vérifier également l'absence de débordement
dans les calculs de taille d'area. Aucun format d'image décidé.

## Second incrément d'intégration — 2026-12-13

Le premier défaut a été isolé en instrumentant une copie temporaire du
C++ généré : le tokenizer renvoyait un antislash au lieu de "he".
Dans tat(), le char natif retourné sélectionnait le constructeur
LeanString(Area), donc traitait le code du caractère comme un indice
mémoire. Retourner une chaîne C terminée par zéro corrige ce défaut.
Le test tokenizer natif échoue désormais immédiatement avec les deux
valeurs au lieu de récursion jusqu'à épuisement de la pile.

Le bootstrap Linux minimal charge maintenant bootstrap.nox, forth.nox
et cli-stdlib.nox, comme le chemin minimal TS. Le chemin complet reste
accessible par INOX_WITH_L9=1 (également INOX_FULL/INOX_L9), charge l9.nox
avant stdlib.nox, et smoke.nox devient opt-in par INOX_SMOKE=1 en mode
complet. Une tentative de déclaration const dans un bloc C++ a révélé
une réécriture incorrecte par le générateur ; résolue avec les marqueurs
//c/ sans refondre le générateur.

Une seconde faute de segmentation au premier prompt était due à trace()
qui remplaçait le zéro terminal de la chaîne par un saut de ligne,
y compris pour un littéral en mémoire non modifiable. trace() prend
désormais un pointeur const et écrit le saut de ligne séparément.

Test natif reproductible (après npm run build) :
    node scripts/test-native-bootstrap.js
Génération fraîche, compilation et lien stricts, quatre processus natifs
avec assertions sur sortie/exit : EOF, arithmétique compilée, texte,
définition persistante entre deux entrées REPL. 4/4 réussis.
TS CLI 30/30, piles 8/8, L9 22/22, floats 8/8 : 68/68.

Le bootstrap complet atteint le prompt et sort 0 à EOF mais signale
array.set non défini (stdlib.nox:324:15). Non validé. L'expression REPL
brute 1 2 + out échoue encore (premature EOF/assertion). Un verbe
compilé to p 1 2 + out. p produit 3, ce qui distingue ce défaut du
bootstrap. Trois avertissements historiques des proxies subsistent.
Pas encore de CLI natif -e ni de conformance complète. Suite FBF :
évaluation de premier niveau, CLI synchrone et contrat des erreurs,
puis bibliothèque L9 et mémoire en charge. Aucun déploiement.
