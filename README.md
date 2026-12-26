# Hodor · حضور

Aplicación web instalable (PWA) para **pasar lista y registrar ausencias y retrasos** en el
**Lycée Al Baroudi (ثانوية البارودي)**, curso **2026-2027**.
Prueba piloto en móviles Samsung (Android) con los grupos **2BACL-1, 2BACL-2 y 2BACL-3**; después, iPhone.

- **Frontend**: PWA estática (HTML/CSS/JS sin frameworks), publicada con GitHub Pages.
- **Backend**: Google Apps Script vinculado a una Google Sheet (`apps-script/Code.gs`).
- **Datos de alumnos**: solo en la Google Sheet. **Nunca** se guardan en este repositorio.

---

## Puesta en marcha (unos 15 minutos)

### 1. Crear la Google Sheet
1. Entra en <https://sheets.google.com> con la cuenta del centro y crea una hoja en blanco.
2. Ponle un nombre, por ejemplo **«Hodor – Absences 2026-2027»**.

### 2. Pegar `Code.gs`
1. En la hoja: **Extensiones › Apps Script**.
2. Borra el contenido de `Código.gs` y pega todo el contenido de [`apps-script/Code.gs`](apps-script/Code.gs).
3. (Opcional) En **Configuración del proyecto** (rueda dentada) marca «Mostrar el archivo de manifiesto
   appsscript.json» y pega el contenido de [`apps-script/appsscript.json`](apps-script/appsscript.json)
   (zona horaria `Africa/Casablanca`).
4. Guarda (icono de disquete).

> Si creaste el proyecto directamente en script.google.com (sin vincularlo a una hoja), no pasa nada:
> `setup()` crea automáticamente la hoja «Hodor – Absences 2026-2027» en tu Google Drive y muestra su
> enlace en el registro de ejecución.

### 3. Ejecutar `setup()`
1. En el desplegable de funciones elige **`setup`** y pulsa **Ejecutar**.
2. Acepta los permisos (Google avisará de que la app no está verificada: *Configuración avanzada › Ir a … (no seguro)*; es tu propio script).
3. Se crean las pestañas con encabezados y ejemplos:

| Pestaña | Columnas |
|---|---|
| **Élèves** | Classe · N° · Nom et prénom · Code Massar |
| **Professeurs** | Code (secret) · Nom · Matière · Classes (separadas por comas, `*` = todas) · Rôle (`prof`/`admin`) · Code personnel (lo rellena la app) |
| **Absences** | Date (yyyy-mm-dd, texto) · Séance · Classe · N° · Nom et prénom · Code Massar · Statut (Absent/Retard/Tous présents) · Professeur · Enregistré le · ID envoi · Matière |
| **Emploi du temps** | Jour · Séance · Classe · Professeur (se gestiona desde la app, pestaña Direction) |
| **Journal** | Registro técnico de cada envío (evita duplicados). No hace falta tocarla. |

4. **Rellena las listas reales**:
   - En **Élèves**, borra los ejemplos y pega las listas de 2BACL-1, 2BACL-2 y 2BACL-3 (exportadas de Massar).
     El nombre de la clase debe escribirse siempre igual (p. ej. `2BACL-1`).
   - Los **profesores se gestionan desde la app** (ver «Direction» más abajo). Basta con entrar con el
     código de ejemplo de la dirección (`admin-2026-q9z5`), que obliga a cambiarlo en la primera conexión.
5. Cada vez que cambies las listas, los profesores pulsan **Compte › Mettre à jour les listes** (o la app las actualiza sola al abrirse con conexión).

### 4. Implementar como aplicación web
1. En Apps Script: **Implementar › Nueva implementación**.
2. Tipo (rueda dentada): **Aplicación web**.
3. **Ejecutar como: Yo** · **Quién tiene acceso: Cualquier usuario**.
4. Pulsa **Implementar** y copia la **URL de la aplicación web** (termina en `/exec`).

> Si más adelante modificas `Code.gs`: **Implementar › Gestionar implementaciones › ✏️ › Versión: Nueva versión**.
> Así la URL no cambia.

### 5. Copiar la URL en `config.js`
Edita [`config.js`](config.js) (se puede hacer desde la web de GitHub con el lápiz ✏️):

```js
API_URL: 'https://script.google.com/macros/s/AKfy..../exec',
```

### 6. Activar GitHub Pages
1. En GitHub: **Settings › Pages**.
2. **Source: Deploy from a branch** · **Branch: `main`** · carpeta **`/ (root)`** · **Save**.
3. Al cabo de 1-2 minutos la app estará en `https://<usuario>.github.io/hodor/`.

### 7. Instalar en los móviles
- **Samsung / Android** (Chrome o Samsung Internet): abre la URL, pulsa **«Installer l'application»**
  (o menú ⋮ › *Añadir a pantalla de inicio*).
- **iPhone** (Safari): **Compartir** › **Añadir a pantalla de inicio**. La app muestra este aviso.

---

## Uso

### Professeur — Appel
1. Entra con su código (queda recordado en el móvil).
2. Elige la clase. La **fecha** es hoy y la **sesión** se propone según la hora de Marruecos
   (08:00-09:00 … 11:00-12:00, 14:00-15:00 … 17:00-18:00).
3. Todos aparecen **Présents**. Un toque = **Absent** (rojo), otro = **Retard** (naranja), otro = Présent.
   Los contadores se actualizan arriba.
4. **Envoyer**. Sin ausencias se registra «Tous présents».
5. Si la sesión ya tiene lista, se cargan las ausencias y el nuevo envío **sustituye** al anterior (no duplica).

### Códigos de acceso
- Cada profesor recibe un **código provisoire** (por ejemplo `mbenali@2027`: 1.ª letra del nombre + apellido + @año).
- En su **primera conexión la app le obliga a elegir un código personal** (6 caracteres mínimo).
  También puede cambiarlo cuando quiera en **Compte › Changer mon code**.
- Los códigos no distinguen mayúsculas de minúsculas.

### Calendario, bajas de profesores, salas, justificaciones y estadísticas
- **Direction › Calendrier**: vacaciones y días festivos (pestaña «Vacances»; vienen precargados los
  festivos de fecha fija) y **ausencias de profesores** (pestaña «Absences profs»: motivo, fechas,
  sustituto). Esos cursos salen en rojo «Prof absent» y no cuentan como «appel non fait»; el sustituto
  puede pasar lista en las clases del ausente durante ese periodo.
- **Salle**: columna «Salle» del horario; la app avisa si dos clases coinciden en la misma sala.
- **Justificación**: en el historial de un alumno (dirección), «Justifier» marca sus ausencias de un
  periodo (columna «Justification» de Absences). Salen como **J** en la hoja y el Excel.
- **Statistiques** (en Suivi): tasa de ausencia, por clase/materia/día/hora/semana, alertas por
  número de ausencias no justificadas y, para la dirección, % de appels hechos por profesor.

### Historial por alumno
En **Suivi**, toca un alumno en «Total par élève» (o pulsa «Historique d'un élève»): ves sus ausencias
y retrasos día por día (hora, materia, profesor), un resumen por materia y puedes descargarlo en Excel.
Por defecto el periodo empieza el 1 de septiembre (inicio del curso).

### Direction (rol `admin`: director y administradora)
Pestaña **Direction**, solo visible para el rol `admin`:
- **Aujourd'hui**: todos los cursos del día según el horario, con el estado del appel
  (✔ hecho con nº de ausencias, ✖ no hecho, à venir).
- **Feuille d'absences** (mañana, tarde o día completo): alumnos en filas, horas en columnas, con la
  **matière** y el profesor encima de cada hora. «Créer dans Google Sheets» crea la pestaña
  `Abs aaaa-mm-jj …` en la hoja Hodor, lista para pasar a Massar.
  «Télécharger Excel» descarga un archivo `.xlsx`: una pestaña «Résumé» con todos los ausentes
  (clase, N°, código Massar, horas y materias) y una pestaña por clase (alumnos × horas, con la
  materia y el profesor encima de cada hora; A = ausente, R = retraso, ? = appel no hecho).
- **Emploi du temps**: qué profesor da clase a qué clase, qué día y a qué hora (la app rechaza
  los solapamientos). Al pasar lista, la app propone automáticamente la clase según el horario.

En **Direction › Professeurs** la dirección puede:
- **añadir** un profesor (nombre, **matière**, clases, código provisional; el botón «Proposer» genera `mbenali@2027`);
- **modificar** su nombre, materia o clases;
- **restablecer** su código si lo olvida (nuevo código provisional, que tendrá que cambiar);
- **eliminarlo** (su código deja de funcionar; sus ausencias registradas se conservan).

La app nunca muestra los códigos personales. La matière de cada profesor se guarda con cada ausencia
y aparece en Suivi y en la exportación Excel.

### Matières y niveles
- **Matières** (lista desplegable en la ficha del profesor): Langue Arabe, Langue Française, Langue Anglaise,
  Langue Espagnole, Éducation Islamique, Histoire-Géographie, Philosophie, Mathématiques, Physique-Chimie,
  SVT, Informatique, Sport et EPS.
- **Niveaux**: se deducen del nombre de la clase: `TC…` → Tronc Commun, `1BAC…` → 1ère Année Bac,
  `2BAC…` → 2ème Année Bac. Las clases aparecen agrupadas por nivel, el Suivi se puede filtrar por nivel
  y las exportaciones incluyen la columna Niveau.

### Sin conexión
- La app y las listas quedan guardadas en el móvil (service worker + almacenamiento local).
- Sin red, el envío queda **en cola (IndexedDB)** y aparece **«En attente : N envois»**.
  Se sincroniza solo al volver la conexión (también en segundo plano en Android) o con **Synchroniser**.
- Cada envío lleva un **ID único**: aunque se reintente, nunca se duplica. Si un envío antiguo
  llega después de una corrección más reciente, se ignora.

### Suivi
- Profesor: solo sus clases. Admin: todas.
- Filtros: fechas (por defecto desde el día 1 del mes) y clase.
- **Total por alumno** (ausencias y retrasos, de mayor a menor) y **detalle por sesión**.
- **Exporter Excel**: CSV UTF-8 con BOM y `;` (se abre directamente en Excel) con el detalle por sesión
  para pasarlo a Massar. **Exporter totaux**: un CSV con los totales por alumno.

---

## Seguridad y privacidad
- El código del profesor se comprueba **en el servidor en cada petición**; un profesor solo puede
  leer y escribir en sus clases.
- Las escrituras usan `LockService` para evitar conflictos entre envíos simultáneos.
- El repositorio solo contiene código. Los nombres y códigos Massar están únicamente en la Google Sheet.
- Para revocar un acceso, borra o cambia el código en la pestaña **Professeurs**.

## Estructura

```
index.html, css/, js/app.js   Interfaz (francés)
js/queue.js                    Cola de envíos sin conexión (IndexedDB), compartida con el service worker
sw.js                          Service worker (caché + sincronización en segundo plano)
manifest.json, icons/          PWA instalable (iconos 192/512 px, maskable, apple-touch-icon)
config.js                      URL del backend (API_URL)
apps-script/Code.gs            Backend Google Apps Script (setup, login, session, submit, report)
tests/                         Pruebas con datos simulados (no se usan en producción)
```

## Pruebas (con datos simulados)
Requieren Node.js 18+ y Playwright:

```bash
node tests/backend.test.js   # 48 pruebas de Code.gs con una Google Sheet simulada
node tests/e2e.test.js       # 20 etapas de extremo a extremo en un Galaxy S9+ emulado
node tests/import-notes.test.js  # importar listas/horario, archivar, notas CC1/CC2
node tests/journee.test.js   # accueil «Ma journée» del profesor (hora fijada)
node tests/eleves.test.js    # inscripción y baja de un alumno
node tests/edt-grille.test.js  # horario en cuadrícula (clase, profesor, aula) e impresión
node tests/profs-mouv.test.js   # cambiar el horario desde la cuadrícula, profesor trasladado / nuevo
node tests/rapport-censeur.test.js  # el censeur envía al director el estado del cuaderno de textes
node tests/contacts.test.js       # contactos de los padres: alta, importación, llamar / WhatsApp
node tests/certificat.test.js      # el profesor envía el certificado médico; la dirección lo ve y lo valida
node tests/recherche-arabe.test.js  # nombres en árabe y francés: importación Massar y búsqueda
node tests/server.js 8080    # probar la app a mano en http://localhost:8080
                             # códigos: prof1234, prof5678, admin999
```

La prueba E2E cubre: login, toques Absent/Retard/Présent, envío, recarga y corrección sin duplicados,
«Tous présents», modo sin conexión (cola, app en caché, sincronización automática), servidor caído,
Suivi con exportación CSV, permisos admin/profesor y manifest.

## Actualizar la app
Tras cambiar archivos del frontend, sube la versión de `CACHE` en `sw.js` (p. ej. `hodor-v1.0.1`)
para que los móviles descarguen la nueva versión.

## Billets d'excuse y motivos

- **Motivos:** pestaña **Motifs** de la hoja (columna A «Motif»). Añade, cambia o borra líneas; la app los lee al conectarse (Compte › Mettre à jour les listes). En la app también hay «Autre… (écrire)» para un motivo libre.
- **Billet d'excuse:** Suivi › alumno › Historique. «🖨 Billet» (un día) o «🖨 Ajouter un billet» (periodo Du/Au) añaden un billete a la hoja; «🖨 Imprimer» imprime 8 billetes por A4 (1/8 de hoja). Cada billete marca ☒ Absence / ☒ Retard.

## Roles, rapports, cahier de textes, convocations, retrasos en la puerta, avisos, ficha del alumno (v1.9)

**Roles** (columna «Rôle» de la hoja Professeurs): `prof`, `directeur` (el antiguo `admin` cuenta como directeur), `censeur`, `surveillant`. Solo el directeur puede dar un rol de dirección (Direction › Profs › Modifier › Rôle).

| Rol | Pestaña | Qué ve |
|---|---|---|
| Professeur | Appel, Suivi, Rapports, Compte | sus clases, sus rapports, cahier de textes al pasar lista |
| Directeur | + Direction (8 apartados) | todo |
| Censeur (الناظر) | + Censeur | Aujourd'hui, Profs, Horaire, Calendrier, Cahier, Avis |
| Surveillant général | + Surveillance | Aujourd'hui (feuille Massar), Entrée, Parents, justificaciones y billets, rapports |

- **Rapports de comportement**: pestaña Rapports. Tipo, gravedad (Léger/Moyen/Grave) o «Positif», hechos, medida. El surveillant/directeur los marca «Vu» / «Traité» con el seguimiento. Hoja `Comportement`.
- **Cahier de textes**: campo bajo la lista de Appel. El censeur ve el % de cada profesor (Direction › Cahier). Hoja `Cahier de textes`.
- **Visa del cahier (v1.10)**: el censeur marca cada sesión **Visé · مؤشَّر عليه / Non visé · غير مؤشَّر**, puede dejar una remarque y usar «✔ Viser tout». Filtros: Tout / À viser / Visés / Non remplis (sesiones con appel pero sin texto). El profesor ve el visa y la remarque al reabrir la sesión. Si el profesor cambia el texto, el visa se quita. Columnas nuevas: Visa, Visé par, Visé le, Remarque du censeur.
- **Retards à l'entrée**: Surveillance › Entrée: buscar el nombre, tocar «+ Retard»; billet d'entrée; el profesor lo ve ya marcado «Retard». Hoja `Retards entrée`.
- **Convocations des parents**: Surveillance › Parents (o desde un rapport / la ficha). Carta bilingüe, 2 ejemplares por A4; estado À envoyer / Envoyée / Venu / Non venu. «⚠ Alertes absences» = alumnos con 10 h o más sin justificar. Hoja `Convocations`.
- **Avis**: Censeur/Direction › Avis. Para todos, solo profesores o solo administración, con fechas. Aparece arriba de Appel. Hoja `Avis`.
- **Fiche élève**: Historique del alumno (dirección): comportamiento, retrasos en la puerta, convocatorias; «🖨 Fiche élève» imprime una hoja A4 para el conseil de classe.

## Bilan du jour del Directeur (v1.11)

- Pestaña **Direction › Bilan** (solo el directeur): resumen del día por rol.
  - Professeurs: appels hechos o no hechos, profs ausentes, cahiers rellenados.
  - Censeur: cahiers visés.
  - Surveillance: retards en la puerta, convocations.
  - Élèves: ausentes, horas, retrasos, rapports.
- Debajo, el detalle en tablas.
- **Télécharger Excel** crea `Bilan_AAAA-MM-DD.xlsx` (Résumé + una hoja por tabla).
- **Créer dans Google Sheets** añade la pestaña `Bilan AAAA-MM-DD` a la hoja Hodor.
- El visa se escribe en la hoja como «Visé · مؤشَّر عليه» / «Non visé · غير مؤشَّر عليه».
- Billet de retard desde el historial del alumno: campo **Heure d'arrivée**; el billet imprime «Arrivée : HH:MM».

## Solo los profesores pasan lista (v1.12)

- Directeur, Censeur y Surveillant **no tienen la pestaña Appel**: al entrar llegan a «Aujourd'hui», que muestra las listas hechas (verde) y las pendientes (naranja).
- El servidor también rechaza un appel enviado por una cuenta que no sea `prof`.

## Billet digital y estadísticas semanales / mensuales (v1.14)

- **Billet digital**:
  - Cada retraso anotado en *Entrée* crea un billet que el profesor ve arriba de su lista (Appel) y confirma con **✔ Reçu**.
  - Desde el historial de un alumno, el surveillant puede mandar **📲 Billet digital au prof** (ausencia justificada o retraso).
  - Hoja `Billets`.
  - El Bilan del director muestra cuántos billets han recibido los profesores.
- **Suivi**:
  - Botones *Cette semaine / Semaine dernière / Ce mois / Mois dernier / Année scolaire*.
  - Tablas **Par semaine** y **Par mois** (absences, non justifiées, retards, élèves absents).
  - **Exporter les statistiques (Excel)**: hojas Par semaine, Par mois y Par classe.

## Billets de la surveillance, en 5 étapes (v1.16)

Tuile **Billets** (antes «Entrée»):
1. Tipo: **Retard** o **Absence**.
2. Fecha, clase, alumno.
3. Retard: **heure d'arrivée** + **matière** (se rellena con el horario de la clase). Absence: período; las horas y las materias se buscan solas.
4. **Motif** (lista de la hoja Motifs + «Autre…»).
5. **🖨 Billet papier** (8 por A4) y/o **📲 Billet digital** (al profesor). Se pueden hacer los dos; el retraso se guarda una sola vez. Una ausencia con motivo queda además justificada.

Nuevas columnas «Matière» al final de las hojas `Retards entrée` y `Billets`. Colores en las tuiles de Direction y en las tarjetas del Bilan.


## Importar, exportar, archivar y notas CC1 / CC2 (v1.17)

**Tuile «Importer»** (directeur; el censeur solo ve el horario):
- **Listas de alumnos**: archivo Excel `.xlsx` (también el que se exporta de Massar), CSV o copiar-pegar.
  Una hoja = una clase (o una sola hoja con columna «Classe»). Columnas reconocidas en francés o árabe:
  N° / ر.ت, Nom / النسب, Prénom / الاسم, Code Massar / رمز التلميذ. Vista previa, se pueden cambiar las columnas
  y el nombre de la clase. Cada clase importada **reemplaza** su lista; las demás no cambian.
- **Horario**: una línea por clase con Jour, Séance (`8h-9h`, `08:00-09:00`…), Classe, Professeur, Salle.
  «1. Vérifier» muestra los errores línea por línea; «2. Importer» en modo *Remplacer* o *Ajouter*.
- **Modelos Excel** para los dos, y **exportar** listas y horario a Excel (el export se puede volver a importar).
- **Archiver l'année** (solo directeur): todo lo fechado antes de una fecha (ausencias, retrasos, billets,
  cahiers, rapports, convocations, avis, notas) se mueve a un nuevo Google Sheets «Hodor – Archive…» en su Drive.
  Profesores, alumnos y horario no se tocan. Hay que escribir ARCHIVER para confirmar.

**Notas de los controles (CC1, CC2)**:
- El profesor tiene una pestaña **Notes**: clase, semestre, una casilla CC1 y CC2 por alumno (0–20, coma o punto),
  «Enregistrer et remettre» y Excel.
- Directeur, censeur y surveillant tienen la tuile **Notes CC**: por clase, cada materia en verde (completa),
  naranja (incompleta) o rojo (no entregada), con el profesor; tabla de la clase y **Excel** (una hoja por clase + hoja «Suivi»).
- Nueva hoja `Notes` en la Google Sheet (se crea sola).

## Tuiles grandes, clases según el horario, «Qui est où ?» (v1.18)

- Tuiles de Direction más grandes, 3 por fila, con degradado y la tuile activa rellena de color.
- **Las clases de cada profesor salen del horario**: al importar el horario, cada profesor ve al entrar las clases
  en las que tiene cours (además de las de la columna «Classes» de la hoja Professeurs). En «Profs» aparecen como «(horaire)».
  Un sustituto recibe también las clases del horario del profesor ausente.
- Tuile **Horaire** → tarjeta **«Qui est où ?»**: eliges día y hora (por defecto, ahora mismo) y ves cada clase con su
  profesor, su materia y su **sala**, las **salas libres** y las clases sin cours. Nuevo filtro **Salle**.

## Tuiles en una fila, «Équipe» del censeur, notas oficiales en rojo (v1.19)

- Las tuiles de Direction están en **una sola fila horizontal**: se desliza con el dedo y la tuile abierta se centra sola.
- Tuile **Équipe** (censeur y directeur): cada profesor con su **materia**, sus **clases**, sus **salas**, sus horas por semana
  y el **avance del cahier de textes** (sesiones con appel → cahier rellenado → visado, en barras verde/naranja/rojo).
  Botón **✉ Message** para escribirle a un profesor y **✉ Rappel à tous** («apportez le cahier de textes pour le visa»).
- Tuile **Avis**: tipos *Avis*, *Note ministérielle*, *Note interne*, *Urgent* (en **rojo**) y *Rappel cahier* (naranja);
  destinatarios: todos, todos los profesores, la administración o **un profesor**.
  Los avisos aparecen arriba en todas las pantallas; el profesor pulsa **«Lu ✓»** y la dirección ve **quién lo ha leído**
  (nueva hoja `Avis lus`).
- Ficha de profesor: si aún no hay clases, un aviso explica que hay que importar las listas; se puede guardar el profesor sin clases
  (las recibe al importar el horario).

## Notas CC: relevé para firmar e importar Excel (v1.20)

- Tuile **Notes CC** → clase → **🖨 Imprimer pour signature**: relevé A4 apaisado con las notas de la clase y,
  por materia, el profesor, la fecha de entrega en Hodor y una **casilla de firma**; abajo, visa de la surveillance y del director.
  El Excel de la clase lleva también las filas Professeur / Remis le / Signature.
- Profesor, pestaña **Notes** → **📥 Importer mes notes (Excel)**: archivo con N° (o Code Massar), CC1 y CC2;
  las notas se colocan en la tabla, se revisan y se pulsa «Enregistrer et remettre».

## Accueil «Ma journée» del profesor (v1.21)

- Al abrir la app, el profesor ve la nueva pestaña **Accueil**: su clase **de ahora** en grande (clase, hora, sala, número de alumnos)
  con un solo botón **«Faire l'appel»**: la clase, la fecha y la séance ya están elegidas.
- Debajo, **su día** según el horario importado: cada clase con su estado — ✓ *Appel fait* (también si se hizo desde otro móvil),
  ⏳ *En attente d'envoi*, ⚠ *Appel à faire* (olvidado), *Maintenant*, *À venir*. Un toque abre la lista de esa clase.
- Los avisos aparecen resumidos («1 avis non lu · dont 1 officiel — Voir ›») para no tapar la clase; en las demás pestañas, completos.
- Sin horario importado, o en vacaciones / domingo, la tarjeta lo indica y el botón abre el appel normal.
- Solo cambia la app (no hay que tocar Apps Script).

## Buscar un alumno y Contrôle du jour del director (v1.22)

- **Buscar un alumno** (director, censeur, surveillance): arriba del espacio Direction / Surveillance,
  escriba el **nombre**, el **Code Massar** o la **clase** (p. ej. «2BACL-1» lista toda la clase).
  Un toque abre su **ficha completa** del año: absences por día y por materia (con justificación),
  rapports de comportement, retrasos en la puerta, convocations, Excel e impresión de la ficha.
- Tuile **Contrôle** (solo el director): las tareas del día de cada servicio, para cualquier fecha:
  - **Professeurs**: appels faits / prévus, cahiers remplis, **appels non faits** de los cursos ya terminados
    (con congé y remplaçant), detalle por profesor; botón **✉ Envoyer un rappel** (mensaje personal a cada uno).
  - **Surveillance**: retrasos en la puerta, billets (y no recibidos), convocations del día y por enviar,
    **rapports à traiter**, quién los ha registrado.
  - **Censeur**: cahiers visés en el día, mensajes y rappels enviados, profesores ausentes y su remplaçant.
  - **Avis et notes**: avisos en curso y **quién no los ha leído**.
- **Hay que actualizar `Code.gs`** en Apps Script (nueva acción `controle`) y volver a implementar
  (*Implementar → Gestionar implementaciones → Editar → Nueva versión*).

## Inscripciones y bajas de alumnos (v1.23)

- Tuile **Inscriptions**, reservada al **director**.
- **➕ Inscrire un nouvel élève**: clase, nombre, Code Massar, fecha y centro de origen.
  El alumno se añade **al final de la lista** de su clase (N° siguiente) y aparece enseguida en las listas de los profesores.
  Un Code Massar ya inscrito se rechaza.
- **🚪 Demande de départ**: *Abandon*, *Transfert* (con el centro de destino) u *Autre*, motivo y quién la pide
  (el alumno, el padre…). Se imprime para firmar y el director **concede o rechaza la autorización**.
  Concedida: el alumno **sale de las listas de appel**, su historial (ausencias, rapports, notas) se conserva.
  «Annuler» lo vuelve a poner en su clase.
- **🖨 Imprimer**: la demanda en A4 con las firmas del alumno o padre, de la surveillance y del director.
- Todo queda registrado en la nueva hoja **`Mouvements élèves`**. Hay que actualizar `Code.gs` y crear una nueva versión.

## Emploi du temps en grille (v1.24)

- Tuile **Horaire** → **🗓 Emploi du temps**: la semana en cuadrícula (horas × días) con materia, profesor y **aula**,
  **por clase, por profesor o por aula**, generada automáticamente a partir del horario importado (o añadido a mano).
- **🖨 Imprimer** (A4 apaisado) o **🖨 Tout imprimer** (una página por clase, profesor o aula).
- En la pantalla de entrada, el botón del ojo (ojo / ojo tachado) muestra u oculta el código.

## Cambiar el horario · profesor trasladado o nuevo (v1.25)

- **Cambiar el horario**: Direction → *Emploi du temps* → en la cuadrícula, **toca un curso** para cambiar día, hora,
  aula o profesor, o **toca una casilla vacía** para añadir un curso (día, hora y clase ya rellenados).
- **Profesor trasladado (mutation), jubilado…**: *Professeurs* → *Modifier* → **🚪 Mutation / départ**. Se elige el motivo,
  la fecha, el instituto de destino y a quién pasan sus cursos: otro profesor, o **« Poste vacant »**.
  Su código deja de funcionar; sus ausencias y su cuaderno de textos se conservan.
- **Profesor nuevo**: *+ Ajouter un professeur* → « Venant de » y **« Reprend les cours de »** (puesto vacante):
  recibe directamente todo el horario del profesor que se fue.
- Los puestos vacantes salen en rojo en la cuadrícula y en *Professeurs*. Todo queda registrado en la hoja
  **« Mouvements profs »** y en la lista « Arrivées et départs des professeurs ».
- Requiere copiar el nuevo `Code.gs` (nueva versión de la implementación).

## Motivos de salida y de llegada de los alumnos (v1.26)

- **Demande de départ**: el motivo se elige de una lista (francés · árabe), con un campo « Précisions » opcional.
- **Inscription**: « ¿Por qué dejó su antiguo instituto? » con la misma clase de lista (opcional).
- Motivos agrupados: *Famille* (traslado o trabajo de los padres, mudanza, problemas familiares, dificultades económicas,
  matrimonio, salida al extranjero / vuelta del extranjero), *Distance* (lejos de casa, transporte, internado, acercarse a casa),
  *Scolarité* (fracaso escolar, falta de motivación, rama no disponible, formación profesional, enseñanza privada,
  vuelta a la escuela, consejo de disciplina), *Personnel* (salud, trabajo del alumno, violencia o acoso, conflicto), *Autre*.
- Un cuadro « Pourquoi les élèves partent / arrivent » cuenta los motivos. La hoja de salida impresa muestra el motivo en francés y en árabe.
- Solo cambia la aplicación: no hace falta tocar Apps Script.

## Cuaderno de textos más claro para el censeur (v1.27)

- Cada sesión es una tarjeta con casillas: **Professeur**, **Matière**, **Classe**, **Séance**, y el contenido.
- Debajo, tres casillas para marcar: **Visé le (fecha)** / **Non visé**, **Complet** e **Incomplet · à compléter**
  (con « À ajouter : … » para decir al profesor qué falta). El profesor lo ve en su pantalla de pase de lista.
- Nuevo filtro « Incomplets » y columnas Matière, Complets, Incomplets en el seguimiento por profesor.
- Nueva columna « État » en la hoja Cahier de textes. Requiere copiar el nuevo `Code.gs` (nueva versión).

## Rapport del censeur al director (v1.28)

- En *Cahier*, el seguimiento por profesor muestra nombre, materia y **✅ À jour / ⚠ En retard** (sesiones no rellenadas o incompletas).
- Tarjeta **« 📨 Rapport au directeur »**: observación opcional por cada profesor en retraso, comentario general, y envío.
  El censeur ve sus rapports enviados con « Lu ✓ / Non lu ».
- El director lo recibe en su pantalla **Aujourd'hui** (« Rapports du censeur », con « nouveau »): profesores en retraso,
  detalle por profesor, comentario, y botón 🖨 Imprimir (con firmas del censeur y del director). Al abrirlo queda marcado como leído.
- Nueva hoja « Rapports du censeur ». Requiere copiar el nuevo `Code.gs` (nueva versión).

## Contactos de los padres (v1.29)

- Director y surveillance générale: *Parents* → **📇 Contacts des parents**. Por clase: padre/madre/tutor, lien, teléfono 1 y 2,
  dirección, observación. Filtro « Sans téléphone » y contador « 3/18 élèves avec un téléphone ».
- Importar muchos de golpe copiando desde Excel: `Code Massar ; Parent ; Lien ; Tél 1 ; Tél 2` o `Classe ; N° ; Parent ; Lien ; Tél 1 ; Tél 2`.
- Botones **📞 llamar** y **WhatsApp** (mensaje ya escrito en árabe y francés). En cada convocatoria el mensaje lleva fecha, hora y motivo.
- También en la ficha del alumno (búsqueda). El censeur y los profesores **no** ven los teléfonos.
- Los números solo se guardan en la Google Sheet (hoja « Contacts parents »), nunca en el repositorio. Requiere el nuevo `Code.gs`.

## Certificados médicos de los profesores (v1.30)

- **Profesor** · Accueil → botón « 🩺 Mes certificats · شواهدي »: elige las fechas y el tipo (certificado médico, baja, convocatoria…), hace una **foto** del certificado o elige un **PDF**, y pulsa Envoyer. La foto se comprime en el móvil. En « Mes dépôts » ve el estado: Reçu / Validé / Refusé (con el motivo).
- **Director y censeur** · Aujourd'hui → recuadro « 🩺 Certificats des professeurs » con el número de nuevos: **Voir** (abre la foto o el PDF en la app), **✔ Valider** (añade la ausencia al calendario de ausencias de los profesores) o **Refuser** (pide el motivo).
- Los archivos se guardan en la carpeta **privada** de Google Drive « Hodor · Certificats médicaux des professeurs » (se crea sola) y el registro en la hoja « Certificats profs ». **No compartas esa carpeta**: son datos de salud.
- Al implementar esta versión, Apps Script pide **permiso de Google Drive**: Revisar permisos → tu cuenta → Configuración avanzada → Ir a … (no seguro) → Permitir.

## Contraseñas seguras (v1.31)

- El **código provisional** lo da la dirección (por ejemplo, inicial del nombre + apellido + @ + número: `mbenali@01`). En la primera conexión la app **obliga** a cambiarlo.
- El **código personal** debe tener **6 caracteres como mínimo, con al menos una letra y una cifra** (ej. « baroudi27 »; las mayúsculas no cuentan). Tras 5 códigos falsos el teléfono queda bloqueado 15 minutos. La app marca en verde cada regla cumplida, y Apps Script lo comprueba también.
- **Solo el director** da o cambia contraseñas (códigos provisionales). El censeur puede añadir un profesor, pero queda « Sans code » hasta que el director le dé uno.
- El profesor ya **no ve la pestaña Suivi** (recuento semanal y mensual de ausencias): es trabajo de la surveillance y la dirección.
- El director ve en Aujourd'hui los **mensajes que el censeur (u otro miembro) envía a los profesores**, con « Lu » / « Non lu ».
- Compte muestra la versión de la **aplicación** y la del **Apps Script**. Si Apps Script está atrasado, el director ve un aviso rojo en su pantalla.
- **Colores de los avisos para el profesor**: ⚠ **Urgent** en **rojo** (arriba del todo), 📌 **Note ministérielle / Note interne** en **azul**, 📘 Rappel cahier en naranja, 📣 Avis normal en amarillo. Quien escribe (director o censeur) elige el tipo con los botones de colores.

## Nombres en árabe y en francés (v1.32)

- La hoja « Élèves » tiene una 5ª columna **« Nom (arabe) »** (opcional).
- Al **importar la lista de Massar**, la app reconoce sola las columnas de nombre en francés (Nom, Prénom) y en árabe (النسب، الاسم). Si la lista solo está en árabe, el nombre árabe pasa a ser el nombre principal.
- El **buscador** (dirección y surveillance) encuentra al alumno escribiendo su apellido **en francés o en árabe**, con o sin acentos, vocales o hamza (« الادريسي » encuentra « الإدريسي »). Salen los dos nombres.
- Al **inscribir** un alumno nuevo se puede escribir también su nombre en árabe.
- Las listas ya importadas no tienen el nombre árabe: hay que **volver a importar** la lista de Massar de cada clase (Importer) para añadirlo.

## Simplificación de la pantalla de dirección (v1.32)

- **Contrôle** se ha quitado (su información ya está en Aujourd'hui y en Bilan). **Bilan** se mantiene.
- **Équipe** ya no es una casilla aparte: está dentro de **Profs**, en la pestaña « 📊 Suivi (cahier, appels) ». La pestaña « 👩‍🏫 Professeurs » es la lista de siempre (altas, mutaciones, contraseñas).
- **Importer** (listas Massar, horario y archivo del año) sigue siendo una casilla de Direction.
- **Contacts des parents** se mantiene (casilla Parents).

## Notes ministérielles jointes (v1.33)

- En **Direction → Avis**, la direction o el censeur pueden adjuntar la nota (PDF o foto) con « 📎 Joindre la note ».
- El profesor ve el aviso en Accueil con el botón « 📄 Ouvrir la note jointe » y la abre dentro de la app.
- Solo la abren los destinatarios del aviso. Los archivos se guardan en la carpeta privada de Drive « Hodor · Notes ministérielles et avis » (no compartirla). Al borrar el aviso, el archivo va a la papelera.
- Hay que actualizar Apps Script (nueva versión) y aceptar de nuevo el permiso de Drive si Google lo pide.
- Prueba: `node tests/avis-piece-jointe.test.js`.

## Dos surveillants generales y censeur (v1.34)

- Cada **surveillant général** puede tener su **secteur** (sus clases). El director lo asigna en Profs → Modifier → rol « Surveillant général » → casillas « Secteur ». Sin ninguna casilla marcada = todas las clases.
- El surveillant ve por defecto « Mon secteur » en Aujourd'hui y en Suivi, y puede pasar a « Toutes les classes » (por ejemplo si su compañero falta).
- Para el **segundo surveillant**: Profs → « + Ajouter un professeur » → rol Surveillant général, código provisional y secteur.
- El **censeur** ya no ve las ausencias de los alumnos (ni pestaña Suivi, ni buscador de alumnos, ni hoja de ausencias) ni las Notes CC.
- Prueba: `node tests/secteurs.test.js`.

## Importar la lista de profesores (v1.34)

- Direction → **Importer** → « 👩‍🏫 Liste des professeurs » (solo el director).
- Excel con columnas Nom, Prénom, Matière, Classes, Rôle (vacío = profesor). Descarga el « Modèle Excel ».
- Cada cuenta recibe la contraseña provisional **inicial + apellido @ 01, 02…** (ej. mbenali@01); el profesor la cambia en la primera conexión.
- Después: « 🖨 Fiches à découper » (una ficha por persona con su código, el enlace y los 3 pasos) y « ⬇ Excel des codes ».
- Orden recomendado: 1) listas de alumnos (Massar) → 2) lista de profesores → 3) horario (las clases de cada profesor se completan solas con el horario).
- Prueba: `node tests/import-profs.test.js`.

## Hoja de notas al modelo Massar (v1.35)

- **Profesor → Notes**: cuadro « 📄 Feuille Massar · مطبوع نقط المراقبة المستمرة ». Elige el control (الفرض الأول / الفرض الثاني / hoja vacía) → « 🖨 Imprimer » o « ⬇ Excel ». La hoja tiene el mismo modelo que Massar (academia, dirección, centro, nivel, clase, semestre, asignatura, control; columnas رقم التلميذ · اسم التلميذ · النقطة; nombre del profesor y firma) con las notas ya escritas.
- **Director → Importer → Listes d'élèves**: acepta también la hoja de notas de Massar en **PDF**, en Excel o copiada y pegada. Se reconocen la clase, los Codes Massar y los nombres en árabe. Si la clase ya existe, se conservan los nombres en francés y se añade el nombre en árabe (búsqueda en los dos idiomas).
- Los datos de la cabecera (académie, direction, établissement) están en `config.js`.
- Una **foto** no se puede leer de forma fiable: usar el PDF de Massar.
- Prueba: `node tests/massar-feuille.test.js` (nombres y códigos inventados).

## Cahier de textes en lista y reparto de clases (v1.36)

- **Censeur → Cahier**: vista « Liste » (por defecto): una línea por sesión, en colores: 🟥 no visado · 🟨 no al día (sin rellenar) · 🔹 incompleto · 🟦 visado completo. Botones ✔ (visado completo) y ◐ (incompleto, el profesor recibe la observación). « Détail » muestra el contenido completo.
- El **censeur** solo ve el horario en Importer; ya no ve Rapports (comportamiento de los alumnos), ni listas de alumnos, ausencias o notas.
- **Director → Profs → 🏫 Classes**: elegir una clase y marcar sus profesores (se guarda al momento). Las clases del horario se añaden solas.
- Añadir un alumno: Direction → **Inscriptions** → « Nouvelle inscription ».
- Prueba: `node tests/cahier-liste.test.js`.

## Importer más fácil (v1.37)

- Importer en **3 pasos numerados**: ① Alumnos (fichero Massar, Excel o PDF) · ② Profesores · ③ Horario. Cada paso dice en verde lo ya hecho y en naranja lo que falta.
- **Horario en cuadrícula**, como en papel: « Modèle à remplir » descarga un Excel con **una hoja por profesor** ya nombrada (días × sesiones). En cada casilla: clase y sala, p. ej. « TCS-1 Salle 3 ». Casilla vacía = sin clase.
- Al elegir el fichero, la verificación se hace sola: solo queda pulsar « 2. Importer ». La lista antigua (una línea por clase) sigue funcionando.
- Prueba: `node tests/import-simple.test.js`.

## Horarios sin bloqueos (v1.38)

- **Ya no hay que borrar nada**: por defecto, importar un horario reemplaza **solo a los profesores que vienen en el fichero**. Un horario rechazado se corrige y se vuelve a importar; los demás no cambian. (Modos: « Remplacer seulement les professeurs de ce fichier », « Ajouter », « Tout effacer ».)
- Formatos: **Excel (.xlsx), CSV, PDF** en cuadrícula (días × horas; la asignatura escrita en la casilla se ignora). En cuadrícula, el nombre del profesor se elige en una lista y se reconoce aunque esté escrito distinto (« Test » → « M. Test »).
- **Foto o papel**: « ✏️ Saisir à la main »: eliges el profesor, ves la foto o el PDF arriba y, día por día, eliges la **clase** en una lista y escribes la **sala** en su propia casilla (v1.38.1). En Excel: « 2BL-1 / 12 » (la barra separa clase y sala). Las casillas con error salen en rojo con el motivo.
- `.xls` antiguo: guardarlo como .xlsx.

## Listas « لائحة التلاميذ » como Massar (v1.39)

- Import: la lista de alumnos de Massar (ر.ت · الرمز · النسب · الإسم · النوع · تاريخ الإزدياد · مكان الازدياد), con la clase leída en « القسم ». Se guardan también el sexo, la fecha y el lugar de nacimiento (columnas nuevas de la hoja Élèves, solo en la Google Sheet).
- Export (Importer → Exporter): « Listes d'élèves (Excel) » sale con el mismo modelo, una hoja por clase, de derecha a izquierda. « 🖨 لائحة التلاميذ (Massar) » imprime una página por clase (o todas).
- Estos datos (nacimiento, lugar) solo los ven la dirección y los surveillants; nunca llegan al móvil de los profesores.
- `config.js`: `COMMUNE_AR` para la línea « الجماعة ».
- Prueba: `node tests/listes-massar.test.js` (alumnos ficticios).

## Exportar por nivel, filière y opción (v1.40)

- Importer → 📤 Exporter: cuatro listas **Niveau → Filière → Option → Classe**. Cada lista solo propone lo que existe (p. ej. 2e année Bac → SVT, PC, Sciences maths, Lettres…).
- Filières (v1.40.1): Lettres et Sciences Humaines – Option Lettres / – Option Sciences Humaines (sin opción de idioma); Sciences Physiques (PC), SVT, Sciences Mathématiques A (SM-A) y B (SM-B), cada una con Option arabe / Option française. Códigos: 2BACSMA-1, 2BACSM-A-1, 2BACSMBF-2…
- Se deduce del nombre de la clase: TCS / TCL / TCT, 1BACSEXP, 1BACSM, 1BACSE, 1BACL, 1BACSH, 2BACSVT, 2BACPC, 2BACSM, 2BACSE, 2BACL, 2BACSH. **Opción francesa** si el código lleva BIOF, FR o una F pegada a la filière (TCSF-1, 2BACPCF-2, 2BACSVT-BIOF-1); si no, opción árabe.
- « ⬇ Listes (Excel) » y « 🖨 لائحة التلاميذ » exportan/imprimen exactamente las clases elegidas.

## Rapports traités y archivados desde la ficha del alumno (v1.41)

- En la ficha del alumno, cada rapport de comportamiento tiene dos botones: **☐ Traité** y **🗄 Archiver**.
- Archivado: desaparece de la lista de Rapports del director y de los avisos; sigue en la ficha, en « Rapports archivés », y se puede « rétablir ». No se borra nada.
- En la lista de Rapports: filtro « En cours » por defecto; « Archivé » para ver los archivados.
- Prueba: `node tests/rapport-fiche.test.js`.

## Suprimir un profesor · horario enviado por el profesor (v1.42)

- Suprimir: Direction → Profs → tocar el profesor → « Supprimer ce professeur » (directeur o censeur). Sus cursos se quitan también del horario; las ausencias ya registradas se conservan.
- El profesor, en « Compte » → « 📤 Envoyer mon emploi du temps », envía una foto o un PDF (Drive privado « Hodor · Emplois du temps des professeurs »; un nuevo envío reemplaza el anterior).
- En Importer → saisie à la main, los profesores que han enviado su horario llevan 📎; al elegirlos, el archivo aparece solo y queda fijo arriba mientras se rellena la cuadrícula.

## Copia del semestre · búsqueda en francés de nombres árabes (v1.43)

- Direction → Import → « 📑 Copie du semestre »: crea un Google Sheets « Hodor – Copie S1 … » con todo lo del periodo (y las notas del semestre, y la lista de alumnos). **No borra nada** en Hodor.
- Búsqueda de alumno: si la lista Massar sólo tiene nombres en árabe, escribir en francés funciona (« benani » → بناني, « khadija » → خديجة, « cherkaoui » → الشرقاوي), comparando las consonantes.

## Borrar la lista de una clase · NOM antes del prénom (v1.44)

- Import → paso 1 → « 🗑 Effacer la liste d'une classe »: elegir la clase y volver a escribir su nombre. Las ausencias se conservan. Reimportar una clase ya reemplaza su lista.
- Listas con columnas Nom / Prénom separadas: se guarda el prénom (nueva columna « Prénom » en la hoja Élèves). La búsqueda muestra primero los que empiezan por el **nombre de familia** (« MARMAR Youssef ») y luego los prénoms (« ALAMI Maria »).

## Surveillants: sólo su sector (v1.45)

- En la ficha de un surveillant général el director elige **« Tout le lycée »** o **« Classes choisies »**.
- Con clases elegidas, el surveillant **sólo ve y gestiona esas clases**: el servidor no le envía nada de las demás y rechaza cualquier acción sobre otra clase. Ya no hay botón « Toutes les classes ».
- Sólo el director puede cambiar el sector.

## Horario: días a la izquierda, horas en horizontal (v1.46)

- La cuadrícula del horario (pantalla e impresión A4 apaisada) pone los días en filas y las horas de 8 a 18 h de izquierda a derecha, con un hueco para la pausa del mediodía.

## Seguridad de los códigos y copia de seguridad (v1.47)

- **Códigos ocultos**: en la hoja Professeurs ya no se guarda el código, sólo una huella (« h1$… »). Los códigos antiguos en claro se convierten solos en la primera conexión. Un código olvidado se sustituye desde Profs → Modifier → nuevo código provisional.
- **Bloqueo**: 5 códigos falsos en un mismo teléfono → bloqueado 15 minutos (los demás teléfonos no se ven afectados).
- **Copia de seguridad**: Import → « 💾 Sauvegarde automatique » → « Activer chaque dimanche ». Copia completa de la Sheet cada domingo hacia las 20 h en la carpeta Drive privada « Hodor · Sauvegardes »; se guardan las 8 últimas. Si Google pide autorización, ejecutar una vez `activerSauvegarde` desde el editor de Apps Script.

## v1.48.0 — Tableau del día compacto, ventana « Élèves » y códigos más simples

- **Aujourd'hui (director y vigilantes)**: en lugar de una larga lista de « Appel fait », una barra de horas (08h … 17h: verde = todos los llamados hechos, rojo = falta alguno) y los botones Matin / Après-midi / Journée. Se ven solo: ⚠ los llamados no hechos, 🤒 los profesores ausentes y 👥 los alumnos ausentes **agrupados por clase y por alumno, con sus horas** (tocar un nombre abre su ficha). Los llamados hechos quedan plegados en pastillas.
- **Ventana « Élèves »** (director y vigilantes, cada uno solo su sector): autorizaciones y dispensas: dispensa de EPS con certificado, competición deportiva, salida, entrada, actividad paraescolar. Foto o PDF del certificado en una carpeta Drive privada (« Hodor · Autorisations et dispenses des élèves »), un billete imprimible en 2 ejemplares y la lista de la clase. El profesor ve « 🩺 Dispensé EPS » junto al nombre al pasar lista, y la ficha del alumno muestra sus autorizaciones.
- **Códigos personales**: 6 caracteres como mínimo, con una letra y una cifra (ej. « baroudi27 »). Al dar un código provisional, la app lo muestra en una ventana para apuntarlo: en la Sheet queda oculto (« h1$… »).

## v1.49.0 — Pasar lista en 10 segundos

- **Cuadrícula** (por defecto): toda la clase en una pantalla, 3 columnas con número y « Apellido I. ». 1 toque = ABS, 2 = RET, 3 = presente. Botón ▦ / ☰ para volver a la lista larga (se recuerda).
- **Números**: escribir `3 7 12 25r` y OK → 3, 7, 12 ausentes, 25 retraso; `-12` lo vuelve a poner presente.
- **Ausentes de la hora anterior**: borde punteado y « absent 08h » en la casilla, y un botón « Les marquer absents » para marcarlos en un toque.

## v1.49.1 — Tablero mural (director y vigilantes)

- « Aujourd'hui » ya no muestra listas largas: un **tablero clases × horas**, una casilla por clase y hora. Verde = llamado hecho (la cifra es el número de ausentes), rojo « ! » = no hecho, gris = por venir, azul « P » = profesor ausente. Al tocar una casilla se ven el profesor, la materia, la sala y los nombres de los ausentes.
- Una sola línea de resumen: « ⚠ 2 non faits · ✔ 14 / 16 faits · 🤒 1 prof. absent ».
- **Actualización automática cada 2 minutos** mientras la pantalla está abierta. Cada llamado nuevo sale en un aviso corto (« ✅ Appel reçu — 2BACL-1 09h : 2 abs. ») que desaparece solo; queda registrado en el tablero.
- Los ausentes por clase quedan plegados cuando hay muchas clases.

## v1.50.0 — Nombres completos, horarios en cuadrícula (app y Sheets), censor

- **Pasar lista**: las casillas muestran el **nombre y apellido completos** (2 columnas; 3 en tableta). El campo de números queda escondido detrás del botón « ⌨ N° ».
- **Profesor** (Compte → Mon emploi du temps): su horario en cuadrícula, días a la izquierda y horas de 8 a 18 en horizontal, con clase y sala.
- **Censor**: en su pantalla de inicio, « Emploi du temps des professeurs » en la misma cuadrícula, con clase, materia y sala. No ve las ausencias de los alumnos (solo el director y los vigilantes generales 1 y 2).
- **Google Sheets**: botón « 📊 Créer dans Google Sheets (même grille) » en Emploi du temps. Crea la pestaña « EDT grilles professeurs » (o « classes ») con un cuadro por profesor: días a la izquierda y horas 08:00–09:00, 09:00–10:00… en horizontal.

## v1.50.2 — Vuelta a la lista simple para pasar lista

- Se quitan la cuadrícula, los números para escribir y la búsqueda. Queda la **lista de siempre**: un alumno por línea con su nombre completo. Al tocar un alumno pasa a Absent, luego a Retard y luego vuelve a Présent.
- Se mantienen: el aviso « absent plus tôt aujourd'hui » (con un botón para marcarlos ausentes de un toque) y la marca 🩺 de las dispensas.

## v1.51.0 — Color de la aplicación

- La aplicación indica al teléfono que es una página clara (`color-scheme: only light`): el « modo oscuro forzado » de Chrome o Samsung Internet ya no la vuelve negra.
- En **Compte → 🎨 Couleur de l'application**: Azul (por defecto), Verde, Burdeos, Violeta o Pizarra. Cambia la barra de arriba, los botones y los títulos. La elección queda guardada en cada teléfono.

## v1.52.0 — Notas: importar Excel o PDF, y dictar con el micrófono

- **📥 Importer mes notes (Excel ou PDF)**: el PDF se lee en el teléfono (nada se envía fuera). Cada línea debe tener el N°, el Código Massar o el nombre del alumno, y luego CC1 / CC2. Las notas leídas aparecen en amarillo para revisarlas antes de « Enregistrer et remettre ».
- **🎤 Dicter les notes**: elegir CC1 o CC2 y el idioma (francés o árabe), pulsar y decir solo la nota (« 14,5 », « quatorze et demi », « douze virgule vingt-cinq », « أربعة عشر ونص »). Hodor la escribe y pasa al alumno siguiente. Palabras: « suivant » (saltar), « précédent », « numéro 7 » (ir a un alumno), « stop ». Una nota fuera de 0–20 se rechaza. Funciona en Chrome de Android (hay que permitir el micrófono).

## v1.53.0 — Ficha del profesor: teléfono y WhatsApp (director)

- En **Direction → Professeurs → Modifier**, el director puede escribir el **teléfono** y el **e-mail** de cada profesor o miembro del personal.
- En la lista aparecen los botones **📞 Llamar**, **WhatsApp** (mensaje de saludo bilingüe ya escrito) y **✉ E-mail**.
- Solo el director ve y modifica estos datos; el censeur no los ve y sus cambios no los borran. Se guardan en la Google Sheet, hoja Professeurs, columnas **Téléphone** y **E-mail** (se crean solas).
- La importación Excel de profesores acepta también una columna « Téléphone » (y « E-mail »).

## v1.54.0 — Botón rojo para quitar un archivo equivocado

- En **Importer**, al cargar un archivo (listas de alumnos, profesores o emploi du temps) aparece arriba un botón rojo **🗑 Retirer ce fichier (erreur)**: quita el archivo cargado por error sin importar ni borrar nada.
- Para el director, debajo del emploi du temps: botón rojo **🗑 Effacer tout l'emploi du temps** (hay que escribir EFFACER para confirmar). Sirve después de una importación equivocada; las ausencias ya pasadas se conservan.
