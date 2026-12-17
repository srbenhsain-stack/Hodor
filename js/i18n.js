/*
 * Hodor · حضور — langue de l'interface (français / arabe).
 * L'application est écrite en français ; en arabe, les textes affichés sont
 * traduits à la volée (dictionnaire ci-dessous) et la page passe de droite à gauche.
 * Les fichiers exportés (Excel, Google Sheets pour Massar) restent en français.
 */
(function () {
  'use strict';

  var KEY = 'hodor.lang';

  var AR = {
    // En-tête, barres
    'En attente :': 'في الانتظار:', 'envois': 'إرسالات', 'envoi': 'إرسال', 'Synchroniser': 'مزامنة',
    'Installez Hodor sur l\'écran d\'accueil.': 'ثبّت Hodor على الشاشة الرئيسية.',
    'Installer l\'application': 'تثبيت التطبيق',
    'Pour installer sur iPhone : touchez': 'للتثبيت على iPhone: اضغط', 'Partager': 'مشاركة', 'puis': 'ثم',
    '« Sur l\'écran d\'accueil »': '« إضافة إلى الشاشة الرئيسية »', 'Fermer': 'إغلاق',
    'En ligne': 'متصل', 'Hors ligne': 'غير متصل', 'Navigation': 'التنقل',

    // Connexion
    'Connexion': 'تسجيل الدخول', 'Lycée Al Baroudi ·': 'ثانوية البارودي ·', 'Lycée Al Baroudi': 'ثانوية البارودي',
    'Code professeur': 'رمز الأستاذ(ة)', 'Entrer': 'دخول',
    'Code incorrect.': 'الرمز غير صحيح.',
    'Pas de connexion. La première connexion nécessite Internet.': 'لا يوجد اتصال. أول دخول يحتاج إلى الإنترنت.',
    'Serveur non configuré (config.js).': 'الخادم غير مُعدّ (config.js).',
    'Erreur du serveur': 'خطأ في الخادم',
    'Votre code n\'est plus valide.': 'رمزك لم يعد صالحاً.',
    'Le serveur n\'est pas encore configuré : renseignez': 'الخادم غير مُعدّ بعد: أدخل', 'dans': 'في', '(voir README).': '(انظر README).',

    // Appel
    'Appel': 'الحضور', 'Suivi': 'التتبع', 'Direction': 'الإدارة', 'Compte': 'الحساب',
    'Classe': 'القسم', 'Classes': 'الأقسام', 'Date': 'التاريخ', 'Séance': 'الحصة', 'Séances': 'الحصص',
    'Présents': 'الحاضرون', 'Absents': 'الغائبون', 'Retards': 'التأخرات',
    'Présent': 'حاضر', 'Absent': 'غائب', 'Retard': 'متأخر', '→ Présent': '← حاضر',
    'Touchez un élève :': 'اضغط على تلميذ(ة):', 'Aucun élève dans cette classe.': 'لا يوجد تلاميذ في هذا القسم.',
    'Envoyer': 'إرسال', 'Envoyer · Tous présents': 'إرسال · الجميع حاضرون', 'Tous présents': 'الجميع حاضرون',
    '✔ Tous présents': '✔ الجميع حاضرون', 'Envoyé ✓': 'تم الإرسال ✓', 'Envoyé ✓ Tous présents': 'تم الإرسال ✓ الجميع حاضرون',
    'Vérification…': 'جارٍ التحقق…', 'Chargement…': 'جارٍ التحميل…', 'Création…': 'جارٍ الإنشاء…', 'Préparation…': 'جارٍ التحضير…',
    'Choisissez la classe, la date et la séance.': 'اختر القسم والتاريخ والحصة.',
    'L\'appel en cours n\'a pas été envoyé. Changer quand même ?': 'لم يتم إرسال الحضور الحالي. هل تريد التغيير رغم ذلك؟',
    'Hors ligne : appel enregistré, envoi automatique au retour du réseau.': 'غير متصل: تم حفظ الحضور، وسيُرسل تلقائياً عند عودة الشبكة.',
    'en attente d\'envoi': 'في انتظار الإرسال',
    '✔ Appel déjà enregistré': '✔ الحضور مسجل مسبقاً',
    'Refusé par le serveur :': 'رفضه الخادم:', 'Erreur :': 'خطأ:',
    '🗓 Emploi du temps :': '🗓 استعمال الزمن:', '— pas de cours prévus ce jour.': '— لا توجد حصص مبرمجة هذا اليوم.',
    'Pas de connexion pour le moment.': 'لا يوجد اتصال حالياً.',
    'Certains envois ont été refusés (voir Compte).': 'تم رفض بعض الإرسالات (انظر الحساب).',
    'Serveur injoignable, nouvel essai plus tard.': 'تعذر الوصول إلى الخادم، ستتم المحاولة لاحقاً.',
    'Listes mises à jour ✓': 'تم تحديث اللوائح ✓', 'Hors ligne : listes non mises à jour.': 'غير متصل: لم يتم تحديث اللوائح.',

    // Suivi
    'Suivi des absences': 'تتبع الغياب', 'Du': 'من', 'Au': 'إلى', 'Au (inclus)': 'إلى (ضمنه)', 'Niveau': 'المستوى',
    'Afficher': 'عرض', 'Historique d\'un élève': 'سجل غياب تلميذ(ة)', 'Absences': 'الغيابات',
    'Exporter Excel': 'تصدير Excel', 'Exporter totaux': 'تصدير المجاميع', 'Total par élève': 'المجموع حسب التلميذ',
    'Touchez un élève pour voir son historique.': 'اضغط على تلميذ(ة) لرؤية سجله.',
    'Élève': 'التلميذ(ة)', 'Abs.': 'غ.', 'Ret.': 'ت.', 'Statistiques': 'إحصائيات', 'Détail par séance': 'التفاصيل حسب الحصة',
    'Aucune absence ni retard sur la période.': 'لا غياب ولا تأخر خلال هذه الفترة.',
    'Aucune séance enregistrée sur la période.': 'لا توجد حصص مسجلة خلال هذه الفترة.',
    'Période invalide.': 'فترة غير صحيحة.', 'Le suivi nécessite une connexion Internet.': 'التتبع يحتاج إلى الإنترنت.',
    'Tronc Commun': 'الجذع المشترك', '1ère Année Bac': 'الأولى باكالوريا', '2ème Année Bac': 'الثانية باكالوريا',

    // Historique / justification
    'Afficher l\'historique': 'عرض السجل', 'Choisissez un élève.': 'اختر تلميذاً.',
    'L\'historique nécessite une connexion Internet.': 'السجل يحتاج إلى الإنترنت.',
    'Justifier des absences': 'تبرير الغيابات', 'Motif': 'السبب', 'Appliquer': 'تطبيق',
    'Certificat médical': 'شهادة طبية', 'Raison familiale': 'سبب عائلي', 'Convocation officielle': 'استدعاء رسمي',
    'Autorisation de la direction': 'إذن من الإدارة', 'Autre': 'آخر', '— Retirer la justification —': '— إزالة التبرير —',
    'Par matière': 'حسب المادة', 'Matière': 'المادة', 'Détail': 'التفاصيل', 'Justifiée :': 'مبرر:',
    'Justifier ce jour': 'تبرير هذا اليوم', 'Jours': 'الأيام', 'Excel': 'Excel',
    'Aucune absence ni retard sur cette période. 👍': 'لا غياب ولا تأخر خلال هذه الفترة. 👍',
    'Connexion nécessaire.': 'الاتصال ضروري.', 'Pas de données.': 'لا توجد بيانات.',
    '🖨 Billet d\'excuse': '🖨 ورقة تبرير الغياب', '🖨 Billet': '🖨 ورقة التبرير',
    'Aucune absence sur cette période.': 'لا توجد غيابات خلال هذه الفترة.',

    // Statistiques
    'Taux d\'absence par classe': 'نسبة الغياب حسب القسم', 'Absences par matière': 'الغيابات حسب المادة',
    'Absences par jour de la semaine': 'الغيابات حسب أيام الأسبوع', 'Absences par heure': 'الغيابات حسب الساعة',
    'Évolution par semaine': 'التطور حسب الأسبوع', 'Non just.': 'غير مبرر', 'Aucun élève au-dessus du seuil. 👍': 'لا يوجد تلميذ فوق العتبة. 👍',
    'Appels faits par professeur': 'الحضور المنجز حسب الأستاذ(ة)', 'Prévus': 'المبرمجة', 'Faits': 'المنجزة',
    'Pas encore d\'emploi du temps.': 'لا يوجد استعمال زمن بعد.', 'Taux': 'النسبة',

    // Code personnel
    'Votre code personnel': 'رمزك الشخصي',
    'Première connexion : choisissez un code personnel que vous seul connaissez. Il remplacera le code provisoire donné par la direction.':
      'أول دخول: اختر رمزاً شخصياً لا يعرفه غيرك. سيعوض الرمز المؤقت الذي سلمته الإدارة.',
    'Nouveau code (6 caractères minimum)': 'رمز جديد (6 أحرف على الأقل)', 'Confirmer le nouveau code': 'تأكيد الرمز الجديد',
    'Afficher le code': 'إظهار الرمز', 'Enregistrer mon code': 'حفظ رمزي', 'Annuler': 'إلغاء',
    'Choisissez un nouveau code personnel (6 caractères minimum, sans espace).': 'اختر رمزاً شخصياً جديداً (6 أحرف على الأقل، بدون فراغ).',
    'Au moins 6 caractères, sans espace.': '6 أحرف على الأقل، بدون فراغ.', 'Les deux codes ne sont pas identiques.': 'الرمزان غير متطابقين.',
    'Code personnel enregistré ✓': 'تم حفظ الرمز الشخصي ✓', 'Pas de connexion : réessayez avec Internet.': 'لا يوجد اتصال: أعد المحاولة مع الإنترنت.',

    // Direction
    'Aujourd\'hui': 'اليوم', 'Horaire': 'استعمال الزمن', 'Profs': 'الأساتذة', 'Calendrier': 'التقويم', 'Actualiser': 'تحديث',
    'Appels faits': 'الحضور المنجز', 'À faire': 'المتبقي', 'Prof absent': 'الأستاذ(ة) غائب(ة)', 'Rempl. :': 'النائب:',
    '✖ Appel non fait': '✖ لم يُسجَّل الحضور', 'À venir': 'قادمة', '(hors EDT)': '(خارج استعمال الزمن)',
    'Aucun cours prévu ni appel enregistré ce jour.': 'لا حصص مبرمجة ولا حضور مسجل هذا اليوم.', '— jour sans cours.': '— يوم بدون دروس.',
    'Feuille d\'absences': 'ورقة الغياب', 'Période': 'الفترة', 'Matin (8h-12h)': 'الصباح (8-12)', 'Après-midi (14h-18h)': 'بعد الزوال (14-18)',
    'Journée': 'اليوم كاملاً', 'Créer dans Google Sheets': 'إنشاء في Google Sheets', 'Télécharger Excel': 'تحميل Excel',
    'Élèves en lignes, heures en colonnes, avec la matière et le professeur de chaque heure. « Télécharger Excel » crée un fichier .xlsx (un résumé + un onglet par classe) ; « Créer dans Google Sheets » ajoute un onglet dans la feuille Hodor. Prêt à reporter dans Massar.':
      'التلاميذ في الأسطر والساعات في الأعمدة، مع مادة وأستاذ كل ساعة. « تحميل Excel » ينشئ ملف ‎.xlsx (ملخص + ورقة لكل قسم)؛ « إنشاء في Google Sheets » يضيف ورقة في ملف Hodor. جاهز للنقل إلى مسار.',
    'A = absent · J = absence justifiée · R = retard · ? = appel non fait': 'A = غائب · J = غياب مبرر · R = متأخر · ? = لم يُسجَّل الحضور',
    'Aucun cours ni appel sur cette période.': 'لا دروس ولا حضور خلال هذه الفترة.', 'Aucune classe.': 'لا توجد أقسام.',
    'Fichier Excel téléchargé ✓': 'تم تحميل ملف Excel ✓',
    'Professeur': 'الأستاذ(ة)', 'Professeurs': 'الأساتذة', '+ Ajouter un cours': '+ إضافة حصة',
    'Aucun cours. Ajoutez le premier avec « + Ajouter un cours ».': 'لا توجد حصص. أضف الأولى بـ « + إضافة حصة ».',
    'Absences des professeurs': 'غياب الأساتذة',
    'Maladie, congé, formation… Pendant l\'absence, ses cours apparaissent en rouge « Prof absent » (et non « appel non fait »). Le remplaçant peut faire l\'appel dans ses classes.':
      'مرض، رخصة، تكوين… خلال الغياب تظهر حصصه بالأحمر « الأستاذ(ة) غائب(ة) » (وليس « لم يُسجَّل الحضور »). ويمكن للنائب تسجيل الحضور في أقسامه.',
    '+ Déclarer une absence': '+ التصريح بغياب', 'Vacances et jours fériés': 'العطل والأعياد',
    'Ces jours-là, aucun appel n\'est attendu ; ils sont exclus des statistiques. Ajoutez les vacances du calendrier du Ministère et les fêtes religieuses.':
      'في هذه الأيام لا يُنتظر تسجيل الحضور، ولا تُحتسب في الإحصائيات. أضف عطل مقرر الوزارة والأعياد الدينية.',
    '+ Ajouter des vacances / un jour férié': '+ إضافة عطلة / يوم عيد', 'Aucune date.': 'لا توجد تواريخ.',
    'Aucune absence déclarée.': 'لا يوجد غياب مصرح به.', 'Modifier les vacances': 'تعديل العطلة', 'Vacances / jour férié': 'عطلة / يوم عيد',
    'Modifier l\'absence': 'تعديل الغياب', 'Absence d\'un professeur': 'غياب أستاذ(ة)', '— Aucun —': '— لا أحد —',
    'Enregistré ✓': 'تم الحفظ ✓', 'Pas de connexion.': 'لا يوجد اتصال.', 'Supprimer ?': 'حذف؟', 'Supprimé': 'تم الحذف',
    'Ajoutez un professeur avec un code provisoire : il devra le changer à sa première connexion. En cas d\'oubli, donnez-lui un nouveau code provisoire.':
      'أضف أستاذاً برمز مؤقت: عليه تغييره عند أول دخول. في حالة النسيان، أعطه رمزاً مؤقتاً جديداً.',
    '+ Ajouter un professeur': '+ إضافة أستاذ(ة)', 'Aucun professeur.': 'لا يوجد أساتذة.', 'Nouveau professeur': 'أستاذ(ة) جديد(ة)',
    'Connexion nécessaire pour gérer les professeurs.': 'الاتصال ضروري لتدبير الأساتذة.', 'Toutes les classes': 'جميع الأقسام',
    'Code personnel': 'رمز شخصي', 'Code provisoire': 'رمز مؤقت', 'Proposer': 'اقتراح', 'Enregistrer': 'حفظ',
    'Supprimer ce professeur': 'حذف هذا الأستاذ', 'Nouveau code provisoire (si oubli)': 'رمز مؤقت جديد (في حالة النسيان)',
    'Laissez vide pour ne pas changer son code.': 'اتركه فارغاً لعدم تغيير رمزه.',
    'À communiquer au professeur. Il devra le changer à sa première connexion.': 'يُسلَّم للأستاذ(ة)، وعليه تغييره عند أول دخول.',
    'Le nom est obligatoire.': 'الاسم إلزامي.', 'Cochez au moins une classe.': 'اختر قسماً واحداً على الأقل.',
    'Indiquez un code provisoire (bouton « Proposer »).': 'أدخل رمزاً مؤقتاً (زر « اقتراح »).', 'Professeur supprimé': 'تم حذف الأستاذ(ة)',
    'Nom et prénom': 'الاسم الكامل', 'Rôle': 'الدور', 'Direction (toutes les classes)': 'الإدارة (جميع الأقسام)',
    '— Choisir —': '— اختر —', 'Cours': 'الحصة', 'Jour': 'اليوم', 'Heure': 'الساعة', 'Salle (facultatif)': 'القاعة (اختياري)',
    'Supprimer ce cours': 'حذف هذه الحصة', 'Modifier le cours': 'تعديل الحصة', 'Nouveau cours': 'حصة جديدة',
    'Ajoutez d\'abord des professeurs (onglet Professeurs).': 'أضف الأساتذة أولاً (تبويب الأساتذة).',
    'Cours enregistré ✓': 'تم حفظ الحصة ✓', 'Supprimer ce cours de l\'emploi du temps ?': 'حذف هذه الحصة من استعمال الزمن؟', 'Cours supprimé': 'تم حذف الحصة',
    'Professeur absent': 'الأستاذ(ة) الغائب(ة)', 'Libellé': 'التسمية', 'Remplaçant (facultatif)': 'النائب (اختياري)', 'Supprimer': 'حذف',
    'Maladie': 'مرض', 'Congé': 'رخصة', 'Formation': 'تكوين', 'Mission': 'مهمة', 'Congé de maternité': 'رخصة الولادة',
    'Code Massar': 'رمز مسار', 'Salle': 'القاعة',

    // Compte
    'Mettre à jour les listes': 'تحديث اللوائح', 'Changer mon code': 'تغيير رمزي', 'Se déconnecter': 'تسجيل الخروج',
    'Mon emploi du temps': 'استعمال الزمن الخاص بي', 'Envois en attente': 'إرسالات في الانتظار', 'Aucun envoi en attente.': 'لا توجد إرسالات في الانتظار.',
    'Se déconnecter de Hodor sur ce téléphone ?': 'تسجيل الخروج من Hodor على هذا الهاتف؟',
    'Supprimer cet envoi en attente ? Il ne sera jamais envoyé.': 'حذف هذا الإرسال؟ لن يُرسل أبداً.',
    'Application installée ✓': 'تم تثبيت التطبيق ✓', 'Hodor · حضور — v': 'Hodor · حضور — الإصدار ',

    // Matières
    'Langue Arabe': 'اللغة العربية', 'Langue Française': 'اللغة الفرنسية', 'Langue Anglaise': 'اللغة الإنجليزية',
    'Langue Espagnole': 'اللغة الإسبانية', 'Éducation Islamique': 'التربية الإسلامية', 'Histoire-Géographie': 'التاريخ والجغرافيا',
    'Philosophie': 'الفلسفة', 'Mathématiques': 'الرياضيات', 'Physique-Chimie': 'الفيزياء والكيمياء', 'SVT': 'علوم الحياة والأرض',
    'Informatique': 'المعلوميات', 'Sport et EPS': 'التربية البدنية',

    // Jours
    'Lundi': 'الإثنين', 'Mardi': 'الثلاثاء', 'Mercredi': 'الأربعاء', 'Jeudi': 'الخميس', 'Vendredi': 'الجمعة', 'Samedi': 'السبت', 'Dimanche': 'الأحد',
    'Lun': 'إثن', 'Mar': 'ثلا', 'Mer': 'أرب', 'Jeu': 'خمي', 'Ven': 'جمع', 'Sam': 'سبت'
  };

  // Textes avec des nombres ou des noms : remplacements par motif.
  var RULES = [
    [/^(\d+) envois synchronisés ✓$/, '$1 إرسالات تمت مزامنتها ✓'],
    [/^(\d+) envoi synchronisé ✓$/, 'تمت مزامنة إرسال واحد ✓'],
    [/^(\d+) absence\(s\) justifiée\(s\) ✓$/, 'تم تبرير $1 غياب ✓'],
    [/^Justification retirée \((\d+)\)$/, 'تمت إزالة التبرير ($1)'],
    [/^Supprimer (.+) \? Son code ne fonctionnera plus\. Les absences déjà enregistrées sont conservées\.$/,
      'حذف $1؟ لن يعمل رمزه بعد الآن. تبقى الغيابات المسجلة محفوظة.'],
    [/^Enregistré ✓ Code provisoire : (.+)$/, 'تم الحفظ ✓ الرمز المؤقت: $1'],
    [/^Feuille « (.+) » créée ✓$/, 'تم إنشاء الورقة « $1 » ✓'],
    [/^Modifier : (.+)$/, 'تعديل: $1']
  ];

  // Mots isolés traduits à l'intérieur d'un texte plus long (dates, compteurs…).
  var FRAG = {
    'Absences': 'الغيابات', 'Absence': 'غياب', 'absence(s)': 'غياب', 'retard(s)': 'تأخر', 'jour(s)': 'يوم',
    'Retards': 'التأخرات', 'Jours': 'الأيام', 'dont': 'منها', 'jusqu\'au': 'إلى غاية',
    'en cours': 'جارية', 'remplacé par': 'ينوب عنه', 'Matière :': 'المادة:', 'Classes :': 'الأقسام:',
    'séances': 'حصص', 'séance': 'حصة', 'Salle': 'القاعة', 'Prof absent': 'الأستاذ(ة) غائب(ة)', 'VACANCES :': 'عطلة:',
    'Appels non faits :': 'الحضور غير المنجز:', 'absent :': 'غائب:', 'justifiées :': 'مبررة:',
    'taux d\'absence (absences ÷ élèves attendus sur': 'نسبة الغياب (الغيابات ÷ التلاميذ المنتظرين في',
    'séances)': 'حصص)', 'jour(s) de classe': 'يوم دراسة', 'jour(s) de vacances exclus': 'يوم عطلة مستثنى',
    '⚠ Alertes : élèves avec au moins': '⚠ تنبيهات: تلاميذ لديهم على الأقل', 'absences non justifiées': 'غيابات غير مبررة',
    'Massar': 'مسار', 'N°': 'رقم', 'abs.': 'غياب', 'ret.': 'تأخر', 'Rempl. :': 'النائب:'
  };
  ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche', 'Absent', 'Retard', 'Présent',
   'Maladie', 'Congé', 'Formation', 'Mission', 'Autre', 'Certificat médical', 'Raison familiale', 'Convocation officielle',
   'Autorisation de la direction', 'Langue Arabe', 'Langue Française', 'Langue Anglaise', 'Langue Espagnole',
   'Éducation Islamique', 'Histoire-Géographie', 'Philosophie', 'Mathématiques', 'Physique-Chimie', 'SVT',
   'Informatique', 'Sport et EPS', 'Tronc Commun', '1ère Année Bac', '2ème Année Bac', 'Justifiée :'].forEach(function (k) { FRAG[k] = AR[k]; });

  var L = 'À-ÖØ-öø-ÿA-Za-z';
  var fragKeys = Object.keys(FRAG).sort(function (a, b) { return b.length - a.length; });
  var fragRe = new RegExp('(^|[^' + L + '])(' + fragKeys.map(function (k) {
    return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('|') + ')(?=$|[^' + L + '])', 'g');

  var cache = {};
  function tr(s) {
    var k = String(s).replace(/\s+/g, ' ').trim();
    if (!k || !/[A-Za-zÀ-ÿ]/.test(k)) return null;
    if (cache.hasOwnProperty(k)) return cache[k];
    var out = AR.hasOwnProperty(k) ? AR[k] : null;
    if (out == null) {
      for (var i = 0; i < RULES.length && out == null; i++) if (RULES[i][0].test(k)) out = k.replace(RULES[i][0], RULES[i][1]);
    }
    if (out == null) {
      var f = k.replace(fragRe, function (m, pre, w) { return pre + FRAG[w]; });
      if (/\d{2}\/\d{2}\/\d{4}/.test(f)) f = f.replace(/(^|\s)du(?=\s)/g, '$1من').replace(/(^|\s)au(?=\s)/g, '$1إلى');
      if (f !== k) out = f;
    }
    cache[k] = out;
    return out;
  }

  var lang = 'fr';
  try { lang = localStorage.getItem(KEY) === 'ar' ? 'ar' : 'fr'; } catch (e) { /* stockage indisponible */ }

  var ATTRS = ['placeholder', 'title', 'aria-label', 'label'];
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1 };

  function skipped(el) {
    for (; el && el.nodeType === 1; el = el.parentNode) {
      if (SKIP[el.tagName] || el.hasAttribute('data-noi18n')) return true;
    }
    return false;
  }

  function doText(node) {
    var p = node.parentNode;
    if (!p || skipped(p)) return;
    if (lang === 'fr') {
      if (node._fr != null && node.nodeValue === node._ar) node.nodeValue = node._fr;
      node._fr = node._ar = null;
      return;
    }
    if (node._ar != null && node.nodeValue === node._ar) return;      // déjà traduit
    var src = node.nodeValue;
    // garder la valeur d'une <option> sans attribut value (le code lit .value)
    if (p.tagName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', src.replace(/\s+/g, ' ').trim());
    var t = tr(src);
    if (t == null) { node._fr = node._ar = null; return; }
    var m = /^(\s*)[\s\S]*?(\s*)$/.exec(src);
    node._fr = src;
    node._ar = m[1] + t + m[2];
    node.nodeValue = node._ar;
  }

  function doAttrs(el) {
    if (skipped(el)) return;
    var store = el._frA || (el._frA = {});
    ATTRS.forEach(function (a) {
      if (!el.hasAttribute(a)) return;
      var v = el.getAttribute(a);
      if (lang === 'fr') {
        if (store[a] && v === store[a].ar) el.setAttribute(a, store[a].fr);
        delete store[a];
        return;
      }
      if (store[a] && v === store[a].ar) return;
      var t = tr(v);
      if (t == null) { delete store[a]; return; }
      store[a] = { fr: v, ar: t };
      el.setAttribute(a, t);
    });
  }

  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || SKIP[root.tagName]) return;
    doAttrs(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) doText(n); else doAttrs(n);
    }
  }

  var busy = false;
  var obs = new MutationObserver(function (list) {
    if (busy || lang === 'fr') return;
    busy = true;
    list.forEach(function (m) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttrs(m.target);
    });
    obs.takeRecords();
    busy = false;
  });

  function apply() {
    var html = document.documentElement;
    html.lang = lang;
    html.dir = lang === 'ar' ? 'rtl' : 'ltr';
    busy = true;
    walk(document.body);
    obs.takeRecords();
    busy = false;
    var b = document.getElementById('langBtn');
    if (b) {
      b.textContent = lang === 'ar' ? 'FR' : 'ع';
      b.setAttribute('aria-label', lang === 'ar' ? 'Passer en français' : 'التبديل إلى العربية');
      b.setAttribute('data-noi18n', '');
    }
  }

  function setLang(l) {
    lang = l === 'ar' ? 'ar' : 'fr';
    try { localStorage.setItem(KEY, lang); } catch (e) { /* ignorer */ }
    apply();
  }

  // Boîtes de dialogue natives
  var nativeConfirm = window.confirm.bind(window);
  window.confirm = function (msg) { return nativeConfirm(lang === 'ar' ? (tr(msg) || msg) : msg); };

  function start() {
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    var b = document.getElementById('langBtn');
    if (b) b.addEventListener('click', function () { setLang(lang === 'ar' ? 'fr' : 'ar'); });
    apply();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  self.HodorI18n = { tr: tr, get lang() { return lang; }, setLang: setLang };
})();
