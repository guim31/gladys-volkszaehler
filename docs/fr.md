# Volkszähler

[Volkszähler](https://volkszaehler.org/) est le projet libre de relevé de
compteurs très utilisé en Allemagne : [vzlogger](https://github.com/volkszaehler/vzlogger)
lit les compteurs (tête optique sur un compteur communicant SML, impulsions S0,
compteur de gaz, sondes de température…) et le middleware enregistre les
valeurs en base. Cette intégration lit l'API JSON du middleware et amène chaque
canal dans Gladys : un appareil par canal, avec sa valeur actuelle (puissance,
débit, température…) et, pour les compteurs d'électricité, de chaleur, de gaz et
d'eau, l'index du compteur. Les index électriques sont utilisables par l'onglet
énergie de Gladys. Une scène peut réagir quand un canal ne se met plus à jour,
lire la consommation d'un jour ou d'un mois, et ajouter des valeurs de Gladys
dans Volkszähler ; un widget de tableau de bord montre les compteurs d'un coup
d'œil.

Testée contre l'image Docker officielle volkszaehler/volkszaehler (avec
MariaDB), avec des canaux de chaque sorte créés et des valeurs ajoutées par son
API. Développée sans le matériel : vos retours sont les bienvenus dans
[les issues](https://github.com/guim31/gladys-volkszaehler/issues).

## Ce qu'il faut

- Gladys Assistant 5.2.0 ou plus récent.
- Un middleware Volkszähler joignable depuis la machine de Gladys : un
  Raspberry Pi avec l'image Volkszähler, une installation classique, ou l'image
  Docker.
- Ses canaux **publics**, ou leurs UUID (pas d'identifiant : le middleware n'a
  pas d'authentification).

L'intégration ne fait que lire, sauf si vous utilisez l'action de scène
« Ajouter une valeur à Volkszähler » : elle n'ajoute alors des valeurs qu'au
canal que vous indiquez.

## Pour commencer

### 1. Trouver l'adresse et les canaux

Ouvrez Volkszähler dans un navigateur et notez l'adresse :
`http://192.168.1.20` pour un Raspberry Pi, `http://192.168.1.20:8080` pour
l'image Docker. Vous pouvez coller l'adresse de l'interface ou du middleware
(`…/middleware.php`) : l'intégration trouve le middleware. L'UUID d'un canal se
trouve dans ses détails (bouton « i » de la liste des canaux).

### 2. Configurer l'intégration

Dans Gladys, ouvrez la page de configuration de l'intégration :

- **Adresse de Volkszähler** : l'adresse notée plus haut.
- **Canaux à suivre** : UUID de canaux ou de groupes, séparés par des virgules.
  Un groupe amène tous ses canaux, privés compris. Vide : tous les canaux
  publics.
- **Canaux de production** : UUID des canaux qui mesurent une production
  (panneaux solaires, registre d'injection 2.8.0 d'un compteur communicant).
  Gladys les compte en production, pas en consommation.
- **Intervalle de rafraîchissement** : de 10 secondes à 5 minutes, 30 secondes
  par défaut. Chaque rafraîchissement est une seule requête pour tous les
  canaux.
- **Canal arrêté après** : un canal sans nouvelle valeur depuis ce délai est
  considéré comme arrêté (15 minutes par défaut, « Jamais » pour désactiver la
  vérification).
- **Langue des noms et messages** : langue des noms de fonctionnalités, des
  variables de scène et des erreurs.

Cliquez ensuite sur **Tester la connexion** : elle lit le middleware et donne
le nombre de canaux, d'index de compteur, de canaux arrêtés et d'UUID
introuvables.

### 3. Ajouter les appareils

Ouvrez l'onglet **Découverte** de l'intégration : il y a un appareil par canal,
au nom de son titre. Ajoutez ceux voulus. Un canal qui reçoit plus tard une
consommation initiale fait apparaître l'appareil comme modifié : cliquez sur
**Mettre à jour** pour ajouter son index. Un canal renommé garde son premier
nom dans Gladys.

## Les appareils

Chaque canal a une fonctionnalité **valeur actuelle**, typée selon le type du
canal :

| Type de canal Volkszähler                          | Dans Gladys                             |
| -------------------------------------------------- | --------------------------------------- |
| Énergie él. (impulsions S0, puissance), compteur   | Puissance en W (signée)                 |
| Tension, courant                                   | Tension, courant                        |
| Gaz (impulsions, capteur, compteur)                | Débit de gaz en m³/h                    |
| Eau (impulsions, compteur), débit                  | Débit d'eau en m³/h                     |
| Chaleur (impulsions, capteur, compteur)            | Puissance thermique en W                |
| Température, humidité, pression                    | Température, humidité, pression         |
| Vitesse du vent, éclairement, concentration CO2    | Vitesse, luminosité, CO2                |
| Niveau de remplissage                              | Volume en litres                        |
| Capteur, compteur (unité de votre choix)           | Selon son unité, générique sinon        |
| Fréquence, heures de fonctionnement, autres unités | Capteur générique, l'unité dans son nom |

Les canaux d'électricité, de chaleur, de gaz et d'eau ont aussi un **index du
compteur** :

- pour un compteur qui enregistre son registre (compteur communicant SML lu par
  vzlogger, type « electric meter », « gas meter »…), la dernière lecture
  elle-même, à chaque rafraîchissement ;
- pour un canal à impulsions ou de puissance, seulement si le canal a une
  **consommation initiale** (à régler dans les propriétés du canal, 0 si
  inconnue) : la consommation initiale plus tout ce qui a été compté depuis la
  première valeur, toutes les 5 minutes, comme la colonne « total » de
  l'interface. Groupé par jour comme dans l'interface, le premier jour du canal
  n'est pas compté : un décalage constant, sans effet sur la consommation
  calculée par Gladys.

Un index électrique est un index d'énergie en kWh, que l'onglet énergie de
Gladys transforme en consommation et en coût ; avec le canal dans **Canaux de
production**, il compte en production. Les index de gaz et d'eau sont en m³,
la chaleur en kWh (hors de l'onglet énergie, qui la facturerait comme de
l'électricité).

Un compteur à impulsions n'écrit rien tant que rien ne passe : sa puissance
baisse avec le temps sans impulsion (une impulsion sur le temps écoulé depuis
la dernière, au plus), comme le compteur l'afficherait, et il n'est jamais
considéré comme arrêté. La dernière valeur d'un autre canal **arrêté** n'est
pas renvoyée comme si elle était fraîche. Le badge de l'appareil indique
« local », et « injoignable » tant que le middleware ne répond pas.

## Tableau de bord

Le widget **Volkszähler** a deux réglages :

- **Appareil (vide : vue d'ensemble)** : vide, il montre le nombre de canaux à
  jour et arrêtés, puis une ligne par canal avec sa valeur, les arrêtés en
  premier ; avec un appareil, sa valeur actuelle et son index en tuiles en
  direct, la consommation du jour et l'heure de la dernière mise à jour ;
- **Blocs d'un appareil** : masquer la consommation du jour ou la dernière mise
  à jour.

## Scènes

### Déclencheurs

**Canal Volkszähler arrêté ou revenu** : un canal n'a pas reçu de nouvelle
valeur pendant le délai réglé dans **Canal arrêté après** (vzlogger arrêté, tête
de lecture tombée du compteur), ou se remet à jour. Filtres : l'appareil, et le
changement (Arrêté, De nouveau à jour). Variables : le canal, son UUID, l'état,
les minutes depuis la dernière valeur et la dernière valeur. Rien ne se
déclenche au démarrage de l'intégration, seulement sur un changement vu pendant
qu'elle tourne.

### Actions

**Lire une consommation Volkszähler** : la consommation d'un compteur sur une
période (aujourd'hui, hier, ce mois-ci, le mois dernier, cette année), en kWh
pour l'électricité et la chaleur, en m³ pour le gaz, en litres pour l'eau,
telle que calculée par le middleware. Sorties : **Consommation** et **Unité**,
pour les actions suivantes de la scène.

**Ajouter une valeur à Volkszähler** : ajoute un nombre à un canal, maintenant.
Champs : **UUID du canal** et **Valeur** (une variable de scène, par exemple une
valeur lue juste avant par « Obtenir la valeur d'un appareil »). Sortie :
**Ajoutée**. Créez d'abord le canal dans Volkszähler (un « Sensor » avec votre
unité, par exemple).

### Idées de scènes

- **Bilan quotidien** : chaque matin, « Lire une consommation Volkszähler »
  (hier) sur le compteur, puis un message « Hier : {{consumption}} {{unit}} ».
- **Tête de lecture tombée** : déclencheur « Canal Volkszähler arrêté ou
  revenu », changement « Arrêté » → message « {{channel_name}} arrêté depuis
  {{minutes}} min ».
- **Un capteur Zigbee dans Volkszähler** : déclencheur sur la température d'un
  capteur de Gladys, « Obtenir la valeur d'un appareil », puis « Ajouter une
  valeur à Volkszähler » sur un canal capteur.

## Dépannage

- **« Volkszähler ne répond pas »** : vérifiez l'adresse dans un navigateur
  depuis une machine du même réseau que Gladys. Le conteneur de l'intégration
  ne résout pas les noms en `.local` : préférez l'adresse IP.
- **« Pas de middleware Volkszähler à cette adresse »** : l'adresse ouvre une
  autre page web. Essayez `http://adresse/middleware.php/channel.json` dans un
  navigateur : il doit répondre une liste JSON.
- **Aucun canal trouvé** : rendez les canaux publics dans l'interface, ou
  saisissez leurs UUID (ou celui d'un groupe) dans **Canaux à suivre**.
- **Pas d'index sur un canal à impulsions** : réglez sa consommation initiale,
  puis **Mettez à jour** l'appareil dans l'onglet Découverte.
- **Un canal apparaît arrêté alors qu'il se met à jour** : les horloges de
  Gladys et du serveur Volkszähler diffèrent, ou le canal est écrit moins
  souvent que le délai. Augmentez **Canal arrêté après**.

## Limites

- Un seul middleware par installation de l'intégration.
- L'historique déjà présent dans Volkszähler n'est pas importé dans Gladys.
- Les canaux virtuels et ceux à unité libre deviennent un capteur générique
  quand Gladys ne connaît pas leur unité, sans index.
- Le middleware n'a pas d'authentification : n'importe qui sur le réseau peut
  le lire et y ajouter des valeurs. Gardez-le sur votre réseau local.
- L'index d'un canal à impulsions se calcule sur tout l'historique, groupé par
  jour : sur une grosse base, c'est la requête la plus lourde, d'où un calcul
  toutes les 5 minutes et pour les appareils ajoutés seulement.
