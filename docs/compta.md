# Comptabilité intégrée — conception

Passport remplace Dolibarr. Ce document fixe le modèle et les décisions prises avec le CA le
27 septembre 2026 ; c'est la référence quand une question de périmètre se pose. Il décrit la cible
complète — les phases ci-dessous disent ce qui est livré et ce qui ne l'est pas encore.

## Périmètre

- Tiers (clients, fournisseurs, sponsors, adhérents, membres) et leurs liens.
- Cotisations et sponsorings, avec le droit de membre qui en découle.
- Factures émises (lignes, numérotation, PDF, UBL téléchargeable) et reçues.
- Banque et caisse : comptes, mouvements, import CSV Belfius, virements internes, lettrage.
- Notes de frais soumises par les membres, validées par la trésorerie.
- Livre journal simplifié et pièces pour la publication des comptes annuels (petite ASBL).

Hors périmètre : TVA (l'ASBL est en franchise, voir plus bas), devises autres que l'euro,
envoi Peppol automatisé (le dépôt se fait à la main sur Doccle).

## Rôles Passport

| Groupe Authentik | Voit |
| --- | --- |
| membre (tout compte) | sa propre situation : cotisation, factures de sa société s'il en est administrateur, ses notes de frais |
| `Passport Admin` | l'administration des comptes (existant) — **pas** le détail comptable |
| trésorerie (`PUBLIC_AUTHENTIK_TRESORIER_GROUP`) | tout le module `/compta` |

Le contrôle est indépendant de celui des admins, mais le CA a choisi (28/09/2026) de pointer la
variable sur le groupe `Passport Admin` : les admins sont les trésoriers. Créer un groupe
`Trésorier` distinct ne demande que de changer la variable.

## Tiers

Une seule table `tiers`. Un tiers a une **nature** (`personne_physique` ou `personne_morale`) ;
ses **rôles** ne sont pas une énumération mais des faits cumulables — une société peut être
sponsor et cliente, une personne adhérente et fournisseur :

- `est_client`, `est_fournisseur` : drapeaux, posés à la main ou à la première facture.
- adhérent : a des cotisations.
- sponsor : a des cotisations de type `sponsoring`.
- **membre : jamais stocké**, toujours calculé (voir plus bas).

Une personne physique qui a un compte Passport porte `authentik_pk`, le même entier que le `sub`
du jeton OIDC (voir `authentikPk()` dans `src/lib/types.ts`) — c'est la clef entre les deux
mondes, plus fiable que l'email que Dolibarr imposait.

### Création à la connexion

Chaque compte Passport a son tiers : la première connexion le crée (`tiersCompte.ts`, appelé par
`/login/callback`), déjà lié par `authentik_pk`, rempli depuis le profil Authentik — nom (premier
mot = prénom, le reste = nom de famille), email, téléphone, adresse, pays. Ensuite le tiers est à
la trésorerie : un changement de profil n'y est plus recopié. Si une personne a déjà un tiers
(retrouvé par `authentik_pk` ou par email), rien n'est créé. Un tiers neuf n'a pas de cotisation :
il est `en_attente`, jamais `expiree`, donc la désactivation automatique ne le touche pas. Ni les
comptes de secours (`akadmin`, `lghsadm`) ni une panne de la base n'empêchent la connexion.

Pour ne pas attendre la prochaine connexion de chacun, une **première synchronisation** crée d'un
coup le tiers de chaque compte Authentik actif, avec les mêmes règles (rejouable : elle ne crée
que ce qui manque) — `docker compose exec passport3 node build/synchro-comptes.js`. Ensuite, la
connexion prend le relais pour les nouveaux comptes.

L'import Dolibarr reprend ces tiers au lieu d'en créer un second : une personne sans identifiant
Dolibarr et avec le même email est celle de l'adhérent, et son historique arrive sur le tiers lié
au compte.

`exempte_cotisation` remplace le type d'adhérent « membre d'honneur » de Dolibarr (type sans
cotisation requise) : la personne est membre sans payer.

### Liens personne ↔ société

`tiers_liens` relie une personne physique à une personne morale. Une ligne porte des rôles
cumulables — `est_employe`, `est_administrateur` (preneur de décision : voit les factures de la
société dans Passport), `est_contact` (personne de contact, une ou plusieurs), et
`destinataire_factures` (reçoit les factures par email) — plus `herite_adhesion` : cette
personne consomme-t-elle un siège de la cotisation de la société ? Un lien a une période
(`depuis`, `jusqua` nullable) ; il n'est pas supprimé quand la personne part, il est clos.

Le nombre de liens `herite_adhesion` en cours d'une société ne peut pas dépasser les `sieges`
de sa cotisation courante. C'est vérifié à l'écriture du lien.

## Cotisations

Une table `cotisations`, trois types :

| `type` | qui | montant | `sieges` | création |
| --- | --- | --- | --- | --- |
| `libre` | personne physique | quel qu'il soit | 1 | par la trésorerie au lettrage d'un paiement, durée fixée d'après la communication, le montant ou ce que le membre a dit — Passport la propose (voir plus bas) |
| `facturee` | société adhérente | prix de l'abonnement | ceux de l'abonnement (défini au contrat) | générée avec la facture, au début de chaque période |
| `sponsoring` | société sponsor | libre, ou prix de l'abonnement | fixés sur la facture | à la main, période choisie sur la facture ; ou générée par un abonnement de sponsoring |

Une cotisation couvre `[debut, fin)` : **`fin` est exclusive**, c'est le premier jour non
couvert. Deux cotisations qui se suivent ont donc `fin` de l'une = `debut` de la suivante,
sans tolérance ni artefact de bornes (Dolibarr stockait une fin inclusive à 23 h, d'où la
tolérance de 24 h de l'ancien code). Les dates sont des `DATE` calendaires, lues en UTC comme
les mois de trous le sont déjà.

`statut` : `attendue` (facture émise, pas encore payée) → `active` (payée, ou `libre` créée
directement active) ; `annulee` sinon. **Une cotisation facturée ne donne le droit qu'une fois
payée** ; entre-temps le délai de grâce ci-dessous fait le pont.

Une société adhérente a un `abonnement` : `type`, `prix`, `periodicite` (`mois` | `annee`),
`sieges`, `prochaine_echeance`. Un planificateur (même mécanisme que `birthdayScheduler`) émet la
facture et la cotisation `attendue` à chaque échéance, puis avance l'échéance. Le `type` dit ce que
portent ses factures : `facturee` (adhésion, des sièges pour ses membres) ou `sponsoring` — un
sponsor récurrent, dont les factures vont en « autres recettes » aux comptes annuels et qui figure
comme sponsor au tableau de bord.

**Proposition sur un virement.** Quand un virement entrant vient d'une personne reconnue à son
IBAN, la page du mouvement propose sa prochaine cotisation libre, à confirmer : même durée que sa
dernière cotisation (sauf si le montant dit autre chose — un douzième d'une cotisation annuelle
est un mois, six mois d'une mensuelle sont un an), à partir du jour où la précédente a pris fin ;
ou du premier du mois du paiement si elle a pris fin au-delà du délai de grâce
(`proposerCotisationLibre`).

**Grille des mois** (`/compta/cotisations`, `grilleCotisations.ts`). Pour chaque personne (toutes
les personnes actives, même pas encore membres ; une inactive seulement si elle devait quelque chose
sur la période), douze mois à la fois, filtrables (avec des données, avec des mois non payés),
déplaçables d'un mois ou d'une année : payé, facturé en attente, non payé, à venir,
absent, exempté, pas encore membre. Un mois est payé si une cotisation active (la sienne ou celle
d'une société via un lien) en couvre le 15, la règle de `missingMonthsInGap`. Rien n'est dû avant
« Membre depuis » (sans date, la première cotisation en tient lieu), ni pendant une **absence**.
Les deux se règlent par un **admin** (pas la trésorerie), section « Cotisation » de la fiche du
membre dans Administration. « Membre depuis » appartient au membre : c'est l'attribut Authentik
`memberSince` (pas une colonne du tiers, retirée par la migration 37). Authentik injoignable, la
grille le dit et part de la première cotisation. Les absences sont des mois entiers
(`cotisation_absences`, migration 36). Le membre voit la même chose pour lui sur `/cotisation`
(« Mois par mois », `moisParAnnee`) : une année à la fois, les douze mois l'un sous l'autre. Une absence retire
aussi ces mois des « non perçus » de la situation (`computeSituation`). L'audit garde les mois,
jamais le motif. Le statut (`a_jour`, `expiree`…) et la désactivation automatique ne tiennent pas
compte des absences.

## Droit de membre (calculé)

Pour une personne physique P à l'instant t :

```
couvert(P, t) ⇔ P.exempte_cotisation
              ∨ ∃ cotisation active de P avec debut ≤ t < fin
              ∨ ∃ lien(P → S) en cours avec herite_adhesion
                  ∧ ∃ cotisation active de S avec debut ≤ t < fin
```

Le statut affiché en découle, avec le **délai de grâce** `compta_settings.delai_grace_jours`
(réglé par la trésorerie, 90 jours par défaut) :

| statut | condition |
| --- | --- |
| `non_applicable` | exempté (membre d'honneur) |
| `a_jour` | couvert à t |
| `en_grace` | plus couvert, mais dernière fin de couverture + délai de grâce > t |
| `expiree` | plus couvert depuis plus longtemps que le délai de grâce |
| `en_attente` | jamais eu de couverture |

Le statut se calcule aussi bien pour la personne que pour la société (sans la partie « lien »),
et la raison est conservée pour l'affichage (« via votre cotisation » / « via Société X »). Une
personne liée à une société **et** qui paie aussi sa propre cotisation cumule les deux : la
couverture est l'union des périodes, l'historique montre les deux origines, et `/cotisation` dit
explicitement « couvert·e à la fois par votre cotisation personnelle et par Société X ».

**Membre ⇔ compte Authentik.** Quand `compta_settings.desactivation_auto` est activé (réglage
trésorerie, désactivé par défaut), `adhesionSync.ts` désactive toutes les six heures le compte
Authentik des personnes en `expiree`, et réactive celles qu'il avait lui-même désactivées
(`tiers.desactive_le`) dès qu'elles sont à nouveau couvertes. Admins et trésoriers ne sont jamais
désactivés ; chaque action va dans l'audit. L'invitation automatique d'une personne sans compte
reste manuelle (`/admin/invite`). La détection des trous de cotisation (mois non perçus) est
reprise telle quelle de l'ancien `dolibarr.ts`, adaptée aux fins exclusives.

## Factures

`factures` (`sens` : `emise` | `recue`) et `facture_lignes`. Une facture émise est en
`brouillon` tant qu'elle se modifie ; à la **validation** elle reçoit son numéro, son PDF est
généré et stocké dans Postgres (colonne `bytea`, une seule chose à sauvegarder), et elle devient immuable — une correction passe par une note de
crédit (`type = 'note_de_credit'`, `facture_origine_id`). Statuts : `brouillon` → `validee` →
`payee`, ou `annulee` (brouillon seulement).

**Note de crédit.** Toujours liée à une facture émise (validée ou payée), qu'elle nomme sur son PDF
(« Relative à la facture … »), et **numérotée à part** : `NC-AAAA-NNNN`, sa propre série par
année, sans communication structurée (elle ne sert qu'à rattacher un paiement entrant). Elle se
fait depuis la facture, **ligne par ligne** : le trésorier coche les lignes à créditer et ajuste
le montant de chacune pour un crédit partiel (prérempli avec tout ce que la ligne peut encore
recevoir), ajoute un motif imprimé sur la note, et la note est créée et validée d'un coup
(`emettreNoteDeCredit`) — pas de brouillon. Chacune de ses lignes nomme la ligne qu'elle crédite
(`ligne_origine_id`) : une ligne n'est jamais créditée de plus que sa valeur, quel que soit le
nombre de notes (`lignesACrediter`). À la validation (`verifierCredit` puis `appliquerCredit`) :

- son montant est d'abord **imputé** sur ce que la facture doit encore (`credit_impute`, sans
  mouvement d'argent) ; ce qui dépasse (la facture était déjà payée) est **à rembourser**, et la
  note reste « à rembourser » jusqu'au lettrage du virement sortant ; entièrement imputée, elle
  est « soldée » ;
- créditer **tout** ce que la facture vaut encore l'**annule**, avec la cotisation qu'elle
  annonçait ; un crédit **partiel** la laisse due pour le reste (`resteDu` : total − lettré −
  crédité), et la solde si le reste était déjà payé.

Le reste dû tient compte des crédits partout : lettrage manuel et automatique, rappels,
historique des paiements du membre, créances des comptes annuels.

- **Émission** (`verifierEmission`) : le total d'une facture est toujours positif (rendre de
  l'argent passe par une note de crédit ; une ligne de remise reste possible), et le client comme
  le hackerspace ont une adresse complète (rue, code postal, ville). Vérifié avant que le numéro
  soit tiré ; le planificateur d'abonnements ne crée même pas le brouillon sinon.
- **PDF** (`facturePdf.ts`) : la mise en page des factures de Dolibarr, que membres et sociétés
  connaissent. Logo et titre avec les dates ; « Émetteur » sur fond gris (nom, adresse,
  téléphone, email, site) et « Adressé à » encadré (client, adresse, numéro de TVA) ; le **QR code
  EPC** (virement SEPA, EPC069-12 v002, `epcQr.ts` : bénéficiaire, IBAN, montant et communication
  structurée, préremplis par l'application bancaire qui le scanne, absent sans IBAN) ; le tableau
  des lignes jusqu'au total ; les coordonnées du virement (banque, titulaire, IBAN, BIC,
  communication) ; la mention TVA, le rappel aux payeurs et le pied de page. Téléphone, site,
  banque et BIC se règlent dans Paramètres. Le PDF est figé à la validation : un changement de
  modèle ne s'applique qu'aux factures validées ensuite.
- **Numérotation** : séquentielle sans trou, par série et par année — factures `AAAA-NNNN`, notes
  de crédit `NC-AAAA-NNNN` (`facture_sequences`) —, attribuée sous `pg_advisory_xact_lock` comme
  les migrations.
- **Communication structurée** belge `+++NNN/NNNN/NNNNN+++` (mod 97) dérivée du numéro, imprimée
  sur la facture pour le lettrage automatique.
- **TVA** : l'ASBL est en franchise (art. 56bis CTVA). Chaque facture porte la mention
  « Régime particulier de franchise des petites entreprises — TVA non applicable », un taux de
  0 % et aucun numéro de TVA. Il n'y a ni taux ni base par ligne à gérer.
- **PDF** généré côté serveur sans navigateur (`pdfkit`) — le conteneur tourne en lecture seule
  sans capacités, Chromium n'y a pas sa place.
- **UBL** : XML Peppol BIS Billing 3.0 (`Invoice` ou `CreditNote`) généré à la validation avec
  le PDF, stocké en base, téléchargeable pour dépôt à la main sur Doccle, et joint à l'email.
  Adresses électroniques en schéma `0208` (n° BCE) ou `EM` (email) faute de BCE. Exonération en
  catégorie de taxe `E` avec la raison textuelle, **sans code `VATEX`** : la FAQ officielle
  (efacture.belgium.be, « questions spécifiques ») indique que la reprise des exonérations propres
  à la Belgique dans la liste VATEX est encore en négociation au niveau européen, et ne donne pas de
  code pour la franchise. La raison textuelle suffit au schéma ; à revoir si un code belge est
  publié.
- Factures **reçues** : saisie (numéro du fournisseur, lignes, PDF déposé) ou **import d'un UBL**
  fournisseur — tiers retrouvé par n° BCE/TVA ou nom, sinon créé ; lignes ramenées au TTC payé ;
  PDF embarqué conservé. Le document déposé peut être un PDF, un JPEG ou un PNG : une photo est
  enregistrée en PDF d'une page A4 (`documentEnPdf.ts`), pour que la facture garde toujours un PDF.
- Le client ou le fournisseur se cherche par nom ou par n° BCE (`TiersPicker`). La liste ne
  propose que les tiers cochés « Client » pour une facture émise, « Fournisseur » pour une reçue
  (le tiers déjà choisi reste proposé). Valider une facture coche « Client », enregistrer une
  facture reçue coche « Fournisseur ».

Un membre voit ses factures sur `/cotisation` et, s'il est `est_administrateur` d'une société,
celles de la société sur la page de celle-ci, `/societes/[id]` — qui porte aussi la cotisation de
la société, ses sièges, ses personnes liées et **son IBAN** (l'IBAN d'une société n'est jamais sur
la fiche d'une personne ; la trésorerie le modifie aussi depuis la fiche tiers). La route
`/cotisation/invoice/[id]` garde son contrôle « c'est bien la mienne ou celle d'une société que
j'administre ».

## Banque et caisse

- `comptes` : `type` (`banque` | `caisse` | `placement`), nom, IBAN, solde d'ouverture.
- `mouvements` : compte, date de valeur, montant signé, libellé, contrepartie (nom, IBAN),
  communication, `import_id`, `external_id` pour dédoublonner les ré-imports.
- Virement interne : deux mouvements opposés créés atomiquement, liés par `transfert_id`.
- `lettrages` : un mouvement ↔ une cible (`facture`, `cotisation`, `note_de_frais`, `garantie`,
  `autre`) pour un montant. Une ligne par affectation : un paiement couvre plusieurs factures, un paiement
  partiel est possible. Une facture passe à `payee` quand la somme lettrée atteint son total ;
  une cotisation `attendue` passe à `active`.
- Import : **CSV Belfius** d'abord (export « CSV » de Belfius Direct Net : `Compte;Date de
  comptabilisation;N° d'extrait;N° de transaction;Compte contrepartie;Nom contrepartie…;Transaction;
  Date valeur;Montant;Devise;…;Communications`, point-virgule, montants `1.234,56`, dates
  `jj/mm/aaaa` ; le lecteur repère l'en-tête par ses intitulés et tolère un préambule). Pas d'import
  CODA : décision du CA, le CSV suffit.
- Auto-lettrage à l'import sur la communication structurée ; le reste est proposé à la
  trésorerie, qui tranche (c'est là qu'une cotisation `libre` naît, pour un nombre de mois,
  trimestres, semestres ou années choisi, cinq ans au plus).
- **À lettrer** (`/compta/banque/a-lettrer`) : tous les mouvements pas encore entièrement lettrés,
  tous comptes confondus, dans un tableau à cases. Chacun a une proposition
  (`lettrageMasse.ts`) : la facture dont il porte la communication structurée, la facture ou la
  note de frais du même montant (celle du tiers reconnu par l'IBAN, ou la seule de ce montant), ou
  la prochaine cotisation libre de la personne. Un document n'est proposé qu'une fois. Chaque
  ligne a son choix et son bouton « Lettrer » : la proposition, une facture ou une note de frais
  en attente, une cotisation libre (la personne, la durée, le début si besoin), ou « Autre » avec
  sa rubrique. À partir de deux mouvements cochés, on peut aussi accepter leurs propositions ou
  les ranger ensemble en « Autre » avec un même libellé et, au choix, une rubrique. Les propositions sont recalculées côté serveur à l'envoi ;
  le message dit combien ont été lettrés et, mouvement par mouvement, ce qui a été refusé.
- Suivi dans les deux sens, à partir des mêmes `lettrages` :
  - la page d'un mouvement liste ce qu'il a payé, et la liste d'un compte nomme ces cibles dans
    sa colonne « Lettrage » ;
  - une facture liste, par date, les mouvements qui l'ont payée ou remboursée et ses notes de
    crédit (ou dit qu'elle a été marquée payée à la main) ; une cotisation, sur la fiche du
    tiers, et une note de frais, dans sa liste, montrent les mouvements qui les ont réglées ;
  - la fiche d'un tiers liste ses factures, notes de crédit et notes de frais.
  Un document ne montre du mouvement que sa date, son compte et le montant affecté.

## Notes de frais

Tout membre soumet une note depuis `/notes-de-frais` (date, libellé, montant, justificatif
conservé en base). La trésorerie accepte ou refuse (avec motif) depuis `/compta/notes-de-frais` ;
une note acceptée devient une cible de lettrage : le virement de remboursement (sortie d'argent)
lui est affecté et elle passe « remboursée ». Statuts : `soumise` → `acceptee` | `refusee` ;
`acceptee` → `remboursee`. Une décision s'annule (retour à `soumise`) tant que rien n'est
remboursé, et la trésorerie peut corriger date, libellé et montant.

## Réception des factures fournisseurs (Doccle)

Doccle envoie chaque facture par email, PDF et UBL joints, à la boîte de la trésorerie. Passport
relève cette boîte (`reception.ts`, à la demande ou toutes les heures) **en lecture seule** : il
ne marque, ne déplace ni ne supprime aucun mail, et retient de son côté ce qu'il a déjà relevé
(`messages_releves`).

1. **Sélection** : les mails avec pièce jointe dont l'expéditeur est d'un domaine accepté
   (`compta_settings.reception_domaines`, `doccle.be` par défaut).
2. **Contrôle d'origine** (`receptionVerification.ts`) : l'en-tête `From` ne prouve rien, c'est
   l'expéditeur qui l'écrit. Ce qui prouve, c'est le verdict que Gmail a enregistré à la
   réception (`Authentication-Results` de `mx.google.com`, le premier de ce nom). Un mail est
   « d'origine prouvée » si son domaine `From` est accepté **et** que DMARC a réussi pour ce
   domaine ; à défaut de tout verdict DMARC, une signature DKIM valide du même domaine suffit. SPF
   seul ne suffit pas (il porte sur l'enveloppe), un DMARC en échec n'est jamais rattrapé, et un
   mail à plusieurs `From` est refusé. Le détail (adresse réelle, DMARC, DKIM, SPF, raisons) est
   conservé et affiché.
3. **Pièces** : chaque XML lisible comme facture UBL est un document ; son PDF est la pièce de
   même nom, ou l'unique PDF du mail s'il n'y a qu'une facture. Un PDF sans UBL est un document
   à encoder à la main. Le reste est écarté, et dit.
4. **Validation** (`/compta/reception`) : le trésorier voit l'origine, la facture lue, le
   fournisseur reconnu (numéro d'entreprise, puis nom) ou à créer, et un éventuel doublon. Il
   importe — la facture reçue est créée avec ses lignes, son PDF et son UBL — ou écarte. Un mail
   d'origine non prouvée ne s'importe que s'il coche avoir vérifié lui-même, ce que l'audit note.

Rien n'entre dans les livres sans cette validation.

## Historique des paiements

`/paiements` (menu « Mon compte ») montre à un membre l'argent qui a réellement circulé entre lui
— ou une société qu'il administre — et l'ASBL, année par année, et ce qu'il reste à payer avec la
communication structurée de chaque facture. Tout vient des livres :

- un **lettrage** d'un mouvement bancaire ou de caisse sur une de ses factures, cotisations ou
  notes de frais : daté du mouvement, positif s'il a versé, négatif si l'ASBL l'a remboursé ;
- une facture ou une cotisation **marquée payée à la main**, sans mouvement derrière ;
- ce qui vient de **Dolibarr**, sans mouvement non plus : daté de la facture ou du début de la
  cotisation, Dolibarr ne gardant pas le jour du virement. Les souscriptions d'une société n'y
  figurent pas : Dolibarr les facturait, et ce sont ces factures qui sont listées.

Le membre ne voit que la date, le montant, ce qui a été payé et le moyen (virement, caisse,
trésorerie, historique) — jamais le libellé ni la contrepartie du mouvement bancaire.

## Journal d'une facture

Chaque facture a son journal (`facture_journal`, `factureJournal.ts`), affiché en bas de sa page :
qui l'a créée (saisie, import d'UBL, Doccle, abonnement, note de crédit, reprise Dolibarr),
modifiée, corrigée, validée, envoyée, relancée, qui a rattaché ou détaché un paiement (et si
celui-ci l'a soldée), marquée payée, annulée, qui a changé sa rubrique, joint son PDF, et **chaque
téléchargement** du PDF ou de l'UBL — par la trésorerie ou par le membre depuis `/cotisation`.
Les actions des planificateurs et du lettrage automatique y figurent sous leur nom. Le journal
d'audit global garde, lui, les actions de la trésorerie comme avant ; les téléchargements n'y
vont pas.

On y écrit aussi des **notes internes** : visibles par la trésorerie seulement, jamais imprimées
ni envoyées (à la différence du champ « note » de la facture, imprimé sur le PDF), conservées
telles qu'écrites, ni modifiables ni supprimables.

## Rappels de paiement

`/compta/rappels` liste les factures émises échues et non soldées (le reste dû tient compte des
paiements partiels lettrés). Une facture est **proposée** au rappel `rappel_delai_jours` (14 par
défaut) après son échéance, puis à nouveau après chaque rappel. Le trésorier coche, relit le
texte exact de chaque mail, ajoute éventuellement un message, et envoie : **aucun rappel ne part
seul**. Le ton suit le rang (rappel, deuxième rappel, dernier rappel) ; la facture est jointe ;
chaque envoi est conservé (`rappels` : destinataires, texte, reste dû) et audité.

## Rappels de cotisation

Un membre n'a pas de facture : sans rien de plus, personne ne lui dirait que sa cotisation a pris
fin. Quand `compta_settings.rappel_cotisation_auto` est activé (désactivé par défaut,
`/compta/parametres`), `rappelsCotisation.ts` envoie toutes les six heures un email aux membres
`en_grace` dont **la propre cotisation** a pris fin : date de fin, accès gardé jusqu'à la fin du
délai de grâce, ce qu'ils ont versé la dernière fois, IBAN, communication et lien vers
`/cotisation`. **Une seule fois par fin de cotisation** (`rappels_cotisation`, unique par tiers et
date de fin) ; un envoi qui échoue est retenté au passage suivant. Ce n'est pas un rappel de
paiement (rien n'est dû sur une facture), d'où l'envoi sans validation, contrairement aux rappels
ci-dessus. Un membre couvert seulement par une société n'est pas prévenu : c'est la société qui
est facturée, et relancée. Chaque envoi est audité ; un message Mattermost peut résumer qui a été
prévenu.

## Corrections

Tout ce qui est encodé se corrige depuis l'écran où on le voit : fiche, liens (rôles, siège,
dates), cotisations, abonnements, mouvements, factures reçues, notes de frais, rubriques. Deux
limites, voulues :

- **Une facture émise numérotée est figée** : elle a été envoyée, sa correction est une note de
  crédit suivie d'une nouvelle facture. (Un brouillon se modifie librement ; « marquée payée »
  s'annule.)
- **Un mouvement venu d'un extrait garde la date et le montant de la banque** ; son libellé, sa
  contrepartie et sa communication se complètent.

Ce qui a laissé une trace ailleurs se défait dans l'ordre : on retire le lettrage avant de
supprimer un mouvement ou une facture reçue, avant d'annuler un paiement ou une décision. Une
suppression est réservée à l'erreur d'encodage ; ce qui a existé se clôture (lien) ou s'annule
(cotisation). Chaque correction est auditée avec l'avant et l'après.

## Sorties comptables

Petite ASBL, comptabilité simplifiée : `/compta/journal`, par exercice civil, donne

- le **livre journal** (tous les mouvements de tous les comptes, virements internes exclus,
  chacun rangé d'après ses lettrages), exportable en CSV ;
- les **comptes annuels au schéma minimum normalisé** (AR du 29 avril 2019, annexe 8), en PDF :
  l'**état des recettes et dépenses** et l'**annexe** en cinq points — règles d'évaluation,
  adaptation de ces règles, informations complémentaires, **état du patrimoine**, droits et
  engagements.

Les rubriques sont celles du modèle (`$lib/rubriques.ts`) : cotisations, dons et legs, subsides,
autres recettes ; marchandises et services, rémunérations, services et biens divers, autres
dépenses. Chaque document a une rubrique par défaut (cotisation → cotisations ; facture reçue et
note de frais → services et biens divers ; vente et sponsoring → autres recettes, le sponsoring
ayant une contrepartie, il n'est pas un don). La rubrique d'une facture se change sur la
facture, et vaut pour tous ses paiements : le mouvement l'affiche sans la proposer. Celle d'une
cotisation, d'une note de frais ou d'un lettrage « autre » se change sur le mouvement. La rubrique décide du côté : un remboursement à un client diminue les recettes de sa
rubrique. Ce qui n'est pas lettré reste à part, et le PDF porte « Projet » tant qu'il en reste.

**Catégories des lignes** (`$lib/categories.ts`, colonne `facture_lignes.categorie`, migration 34).
Chaque ligne de facture peut porter une catégorie plus fine que la rubrique, pour la déclaration
d'impôt : recettes (cotisations, sponsoring, dons, subsides, ateliers, location, ventes,
événements, intérêts, autres) pour une facture émise, dépenses (matériel, consommables, boissons et
nourriture, loyer, énergie, assurances, internet, logiciels, entretien, honoraires, déplacements,
rémunérations, frais bancaires, taxes, autres) pour une reçue. Chaque catégorie appartient à une
rubrique officielle. Elle se choisit en saisissant la facture, et reste modifiable après la
validation (elle n'est pas imprimée), tracée dans l'audit et le journal de la facture. Une note de
crédit reprend la catégorie de la ligne qu'elle crédite.

Dans le journal, un paiement lettré sur une facture est réparti entre ses lignes au prorata de
leurs montants : une ligne catégorisée compte dans la rubrique de sa catégorie, une ligne sans
catégorie dans la rubrique de la facture (choisie ou par défaut). Une facture ou une cotisation qui
ouvre une cotisation ou un sponsoring prend ces catégories d'office. Le journal affiche les totaux
par catégorie, et l'export CSV a une colonne « Catégorie ».

Dans l'état du patrimoine, ce que les livres savent est calculé, tel que c'était au jour de la
clôture (31/12, ou aujourd'hui pour l'année en cours), et ne se saisit pas : un paiement ou une
note de crédit daté après la clôture ne compte pas encore. Liquidités : soldes des comptes banque
et caisse. Placements de trésorerie : soldes des comptes de type « placement » (épargne, compte à
terme, migration 36). Créances : ce que les factures émises doivent encore. Dettes envers les
fournisseurs : ce que les factures reçues doivent encore, sauf la part de leurs lignes en catégorie
« taxes » ou « rémunérations », qui va aux dettes fiscales, salariales et sociales. Dettes envers
les membres : notes de frais acceptées pas encore remboursées. Dettes financières : 0, Passport ne
suit pas d'emprunt. Les machines, le mobilier et les garanties données viennent de leurs registres
(ci-dessous). Un montant saisi autrefois pour une de ces lignes est ignoré.
Les règles d'évaluation (points 1 et 2) sont rédigées par Passport d'après ce qu'il applique
(`reglesEvaluation`, `$lib/comptesAnnuels.ts`). Les immeubles et les hypothèques, sans objet
pour l'association, ne sont plus à l'écran : le PDF les imprime à 0 pour garder le modèle
officiel. Le reste (informations complémentaires, stocks, autres actifs, autres dettes, droits,
autres engagements) se saisit par exercice
(`comptes_annuels`), comme la date d'approbation par l'assemblée générale. Pas de plan comptable
en partie double.

### Biens et garanties

Deux registres (migration 35, `biens.ts`) alimentent l'état du patrimoine à la date de clôture.

- **Biens** (`/compta/biens`) : machines, ou mobilier et matériel roulant, en pleine propriété ou
  non (leasing, mise à disposition). Un bien a une date et une valeur d'acquisition, une durée
  d'amortissement en années et, facultativement, la facture reçue qui l'a payé ; il se crée aussi
  depuis une ligne de facture reçue (« Enregistrer comme bien »). Amortissement linéaire au
  prorata des jours (`$lib/amortissement.ts`) : la valeur perd 1/N par année comptée d'une date
  anniversaire à la suivante, répartie sur ses jours. Un bien vendu, jeté ou donné a une date de
  sortie et ne vaut plus rien à partir de ce jour. La liste donne la valeur à n'importe quelle
  date, la fiche le tableau d'amortissement par année. L'achat reste une dépense de l'année où il
  est payé (comptabilité de caisse) : le registre ne change que le patrimoine.
- **Garanties données** (`/compta/garanties`) : un bénéficiaire (tiers), un objet, et un
  historique daté de montants donnés et récupérés. Un virement se lettre sur une garantie depuis
  la page du mouvement : il crée l'entrée d'historique, et ne compte ni en recette ni en dépense,
  comme un virement interne. Délettré, il l'emporte avec lui. Une garantie payée hors des comptes
  se saisit à la main. On ne récupère jamais plus que ce qui est en cours à la date. Le montant en
  cours à la clôture est la ligne « Garanties données » des engagements.

Le **solde d'ouverture** d'un compte est sa propriété (`comptes.solde_ouverture`), pas un
mouvement : la ligne « Solde initial » de Dolibarr y est convertie à l'import, et n'apparaît donc
pas comme une recette.

## Emails et notifications

Les emails passent par l'**API Gmail** (`gmail.ts`), depuis la boîte de la trésorerie : envoi des
factures et des rappels, lecture des factures reçues. Le client OAuth vient de l'environnement
(`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`) ; la boîte est connectée par un trésorier depuis
`/compta/parametres` (écran de consentement Google), et le jeton de rafraîchissement est conservé
chiffré (AES-256-GCM, clé dérivée du secret du client). Deux autorisations seulement : envoyer
(`gmail.send`) et lire (`gmail.readonly`).

Une facture émise est envoyée à son tiers — email du tiers plus les personnes « reçoit les
factures » de la société — avec PDF et UBL joints (`factureMail.ts`). Le bouton est sur la
facture ; le planificateur d'abonnements envoie lui-même dès l'émission quand une boîte est
connectée, et la facture garde la trace de l'envoi (`envoyee_le`, `envoyee_a`). Sans boîte
connectée, rien ne part et l'interface le dit.

**Mattermost** (`comptaNotifications.ts`, bot existant) : un canal et un interrupteur par
événement, tous éteints par défaut, réglés dans `/compta/parametres` — factures reçues à valider,
note de frais soumise, récapitulatif hebdomadaire des factures à relancer, factures d'abonnement
émises, membres prévenus que leur cotisation a pris fin. Un message signale et renvoie vers Passport ; il ne contient ni coordonnées bancaires ni
détail d'une dépense.

## Migration depuis Dolibarr

Tout l'historique est importé — tiers, adhérents et leurs souscriptions (indispensable pour les
trous de cotisation), factures avec leurs PDF archivés, comptes bancaires. L'import est un
script en ligne de commande, livré dans l'image (`build/reprise-dolibarr.js`, source
`repriseDolibarr.ts`) et lancé dans le conteneur Passport — il n'y a pas de bouton dans
l'interface, la reprise ne se fait qu'à la bascule. Il simule par défaut et n'écrit qu'avec
`--appliquer` ; il est idempotent (clefs `dolibarr_*_id`) et peut être rejoué. Correspondances :

| Dolibarr | Passport |
| --- | --- |
| adhérent `morphy = phy` | tiers `personne_physique` (+ lien vers le tiers de `fk_soc` s'il existe) |
| adhérent `morphy = mor` | tiers `personne_morale` (depuis `fk_soc`) ; nom/prénom de l'adhérent → personne physique liée, `est_contact` |
| type d'adhérent sans cotisation | `exempte_cotisation` |
| souscription `[dateh, datef]` | cotisation `[debut, datef + 1 jour)` |
| tiers `client` / `fournisseur` | `est_client` / `est_fournisseur` |
| facture client (statut ≥ validée) | facture `emise`, PDF archivé, numéro Dolibarr conservé dans `reference_externe` |
| facture fournisseur | facture `recue`, numéro du fournisseur, montant TTC payé |
| compte bancaire (type 1 banque, 2 caisse) et ses écritures | `comptes` et `mouvements` (`external_id` = `dolibarr-<id>`) |

Le rapprochement adhérent ↔ compte Authentik se fait par email à l'import (c'est tout ce que
Dolibarr a), puis `authentik_pk` fait foi.

### Bascule

1. **Répétition sur une copie** : restaurer une sauvegarde de la base de prod sur la préprod,
   pointer `DOLIBARR_URL` vers le Dolibarr de prod (lecture seule suffit), simuler puis appliquer
   l'import, et lire les avertissements :
   ```sh
   docker compose exec passport3 node build/reprise-dolibarr.js              # simulation
   docker compose exec passport3 node build/reprise-dolibarr.js --appliquer  # import
   ```
2. **Contrôle de la reprise** (`--controler`, n'écrit rien ; code de sortie 1 s'il y a un écart)
   juste après l'application :
   chaque adhérent et chaque tiers retrouvé, nombre et somme des factures émises et reçues (et
   statut et montant de chacune), cotisations, solde de chaque compte, et — ce qui décide qui
   entre au hackerspace — les adhérents en ordre aujourd'hui des deux côtés. La période de grâce
   de Passport n'existe pas dans Dolibarr : un membre en grâce compte comme « pas en ordre » des
   deux côtés. Chaque écart est listé pour être vérifié à la main.
3. **Même chose en prod**, puis quelques semaines **en parallèle** : les paiements continuent
   d'être saisis dans Dolibarr et importés (l'import est rejouable), la trésorerie compare les
   deux outils à chaque fin de mois.
4. **Première synchronisation avec Authentik** (`node build/synchro-comptes.js`) : les comptes
   que Dolibarr ne connaissait pas reçoivent leur tiers. L'ordre avec les imports n'importe pas,
   un import reprend les tiers déjà créés.
5. **Coupure** : on cesse d'écrire dans Dolibarr, dernier import et dernier contrôle. Une fois la
   reprise validée par le CA, `dolibarr.ts`, `importDolibarr.ts`, `controleDolibarr.ts` et les
   colonnes `dolibarr_*` peuvent être retirés.

## Phases

1. **Tiers, liens, cotisations, abonnements, rôle Trésorier, import Dolibarr** ; le statut de
   cotisation, l'historique et les IBAN sont lus dans Postgres. *(livré)*
2. **Factures émises et reçues** : lignes, numérotation, PDF, notes de crédit, abonnements et
   génération planifiée ; import des factures Dolibarr ; plus rien ne lit Dolibarr au runtime,
   `dolibarr.ts` ne sert plus qu'à l'import. *(livré)*
3. **Banque et caisse** : comptes, mouvements, import Belfius, lettrage (automatique sur la
   communication structurée, manuel sinon), virements internes ; import des comptes et écritures
   Dolibarr. *(livré)*
4. **UBL**, import d'UBL fournisseur, envoi des factures par email. *(livré)*
5. Notes de frais, livre journal et comptes annuels, désactivation Authentik automatique. *(livré)*
6. **API Gmail** (envoi et lecture), **réception des factures Doccle** avec contrôle d'origine
   et validation. *(livré)*
7. **Rappels de paiement**, envoyés après validation. *(livré)*
8. **Comptes annuels au modèle officiel**, rubriques de l'annexe 8, solde d'ouverture. *(livré)*
9. **Corrections** partout, notifications Mattermost, tables en cartes sur mobile. *(livré)*
10. **Historique des paiements** côté membre, **contrôle de la reprise** Dolibarr, tests sur une
    vraie Postgres (numérotation, lettrage, import). *(livré)*
11. **Tiers à la connexion** et première synchronisation Authentik, reprise et synchronisation en
    ligne de commande, **sociétés et sponsors** au tableau de bord, **abonnements de sponsoring**,
    cotisation proposée sur un virement, **rappels de cotisation** aux membres, **journal et notes
    internes** sur chaque facture. *(livré)*
