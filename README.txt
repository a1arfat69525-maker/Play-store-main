PLAY STORE APP  (no npm install needed)

Run:       node server.js        (opens on http://localhost:3000)
Host:      any Node.js host (Render, Railway, Koyeb, a VPS, or Termux on Android).
           Start command: node server.js    Node 18 or newer.

FIRST ACCOUNT = ADMIN
  Open the site > You tab > Create account. The very first account becomes admin.
  Admin sees "Upload app": name, type, category, description, logo, APK.
  Everyone else can create a member account and download uploaded apps.

Data is saved in the data/ folder (db.json and uploads/).
  Free hosts often erase files on restart: mount a persistent disk and set
  DATA_DIR=/path/to/disk. Maximum APK size: MAX_APK_MB (default 300).

Forgot the admin password: stop the server, delete data/db.json
  (the next account created becomes admin again; the app list is cleared).

NEW IN THIS VERSION
  Admin > You tab > Upload: name, developer, age rating, note, full description, tags,
  logo, many screenshots, preview video (MP4/WebM), APK.
  Release an update: You tab > Your uploads > Edit > choose a new APK (add version name and
  "What's new") > Save. The version number goes up automatically.
  Users: Search shows suggestions while typing, then result cards, then the full app page
  (screenshots, video, About, What's new, ratings and reviews). If a newer version exists the
  button changes from Install to Update (it is remembered per browser).
  Optional env: MAX_VIDEO_MB (default 150), MAX_APK_MB (default 300).


=== ANDROID APK (GitHub Actions) ===
1. Put your logo as  plogo.png  next to server.js (repo root; square PNG, 512x512 is best). It becomes
   the app icon. For the website icon also copy it to public/plogo.png.
2. Open APP_URL.txt and write your server address, for example
      https://my-store.onrender.com        (hosted)
      http://127.0.0.1:3000                (node server.js running in Termux on the same phone)
3. Upload this whole folder to a GitHub repo (branch main). Do not upload the data/ folder.
4. GitHub > Actions > "Build APK" runs by itself on every push (or press "Run workflow").
5. Download:  Releases (right side of the repo) > latest build > Play-Store.apk
   (or Actions > the run > Artifacts > Play-Store.apk).
The APK is full screen (status bar and navigation bar hidden, swipe to show them) and the
download button of the store installs apps directly. Same signing key every build, so a new
APK installs over the old one. App name: android/app/src/main/res/values/strings.xml


=== v7 CHANGES ===
* Download animation like Google Play: Install > "Pending... Verified by Play Protect" (spinning ring) >
  "42% of 46.6 MB" (progress ring), Play (grey) + Cancel, "Auto-open when ready" switch, progress icon at top right.
  In the Android app the progress is real (DownloadManager). Rebuild the APK (GitHub Actions) to get it.
* Search results show a Play-style card: icon, name, developer, rating, size, Install/Update, then preview
  video first and screenshots. "Update available" label shows when a newer version exists.
* Admin > You tab > Your uploads > "Update" button: choose new APK, version name, "What's new" > "Release update".
* The server checks every APK before saving (valid ZIP, AndroidManifest.xml, classes.dex, signed, not an AAB).
  A bad file is refused with a clear message, so users never get "There was a problem parsing the package".
  Old bad uploads show "Unavailable" until the admin uploads a valid APK again.
