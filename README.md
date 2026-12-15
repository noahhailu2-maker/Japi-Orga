# Japi 🐾

Die Familien-App für Japi: Wer hat schon gefüttert, wer war Gassi? Live auf allen Handys der Familie.
PWA (React + Vite + TypeScript + Tailwind), Hosting auf Vercel, Daten in Supabase. Kosten: 0 €.

> **Komplett getrennt von Nexus.** Eigenes GitHub-Repo, eigenes Vercel-Projekt, eigener Datenbank-Bereich (`japi`).
> Hier stehen nie Werte aus Nexus drin, und Nexus wird nirgends angefasst.

## Einrichtung (einmalig, ca. 15 Minuten)

### 1. Supabase
Japi liegt im Schema `japi` des Yadahome-Projekts, getrennt von Yadahome (Schema `public`).
1. `supabase/japi_schema.sql` einmal ausführen.
2. **Data API → Exposed schemas**: `japi` ergänzen. **Authentication → Sign In / Providers**: anonyme Anmeldung an.
3. Edge Function `japi-push` aus `supabase/functions/japi-push` anlegen, **ohne JWT-Prüfung**, mit dem Secret `JAPI_VAPID_PRIVATE_KEY`.

**Achtung:** Anonyme Nutzer haben im ganzen Projekt die Rolle `authenticated`. Neue Yadahome-Tabellen deshalb nie mit
`to authenticated using (true)` freigeben. Die Dateien in `supabase/alt/` waren für ein eigenes Projekt.

### 2. Vercel
`VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` aus dem Yadahome-Projekt eintragen.

### 3. Familie einrichten
1. Auf deinem Handy die Vercel-Adresse öffnen.
   - **iPhone:** in Safari → Teilen → „Zum Home-Bildschirm". Danach nur noch über das Symbol öffnen.
   - **Android:** in Chrome → ⋮ → „App installieren".
2. **Neue Familie gründen** → Namen + Emoji wählen → es erscheint ein QR-Code.
3. Die anderen scannen den QR-Code mit der Kamera (oder geben den 6-stelligen Code ein) und wählen Namen + Emoji.

## Entwickeln

```bash
cp .env.example .env   # Werte vom Japi-Supabase-Projekt eintragen
npm install
npm run dev
```

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `src/lib/session.tsx` | Anonyme Anmeldung, Familie gründen/beitreten, Live-Mitgliederliste |
| `src/screens/` | Willkommen, Gründen, Beitreten (Code oder QR-Link `/j/CODE`), Startseite, Einladen, Profil |
| `supabase/japi_schema.sql` | Datenbank-Schema mit Row Level Security: jede Familie sieht nur sich selbst |

## Fahrplan
1. ✅ Grundgerüst + Familien-Login
2. ✅ Live-Checkliste + Verlauf (Futter, Gassi, Spielen, eigene Aufgaben, Doppelt-Füttern-Warnung, 10 s Rückgängig)
3. NFC-Sticker (Kühlschrank = Futter, Flur = Gassi) mit Gedrückt-halten-Bestätigung
4. Push-Erinnerungen (pg_cron + Edge Function, Web Push)
5. Extras
