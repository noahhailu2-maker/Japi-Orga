# Japi 🐾

Die Familien-App für Japi: Wer hat schon gefüttert, wer war Gassi? Live auf allen Handys der Familie.
PWA (React + Vite + TypeScript + Tailwind), Hosting auf Vercel, Daten in Supabase. Kosten: 0 €.

> **Komplett getrennt von Nexus.** Eigenes GitHub-Repo, eigenes Vercel-Projekt, eigener Datenbank-Bereich (`japi`).
> Hier stehen nie Werte aus Nexus drin, und Nexus wird nirgends angefasst.

## Einrichtung (einmalig, ca. 15 Minuten)

### 1. Supabase
Japi liegt im Schema `japi` eines bestehenden Supabase-Projekts, getrennt von der anderen App (Schema `public`).
1. **Vorher prüfen:** Die anonyme Anmeldung gilt für das ganze Projekt. Anonyme Nutzer haben die Rolle `authenticated`.
   Regeln der anderen App wie `to authenticated using (true)` wären damit für jeden offen. Erst absichern, dann einschalten.
2. `supabase/japi_schema.sql` einmal im SQL Editor ausführen.
3. **Data API → Exposed schemas**: `japi` ergänzen (die vorhandenen stehen lassen).
4. **Authentication → Sign In / Providers → Allow anonymous sign-ins** einschalten.

Die alten Dateien in `supabase/alt/` waren für ein eigenes Projekt und werden nicht mehr gebraucht.

### 2. Vercel
Environment Variables: siehe `.env.example`. Schlüssel für Push erzeugen: `npx web-push generate-vapid-keys`.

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
3. ✅ NFC-Sticker (Link unter Einstellungen), Push an die Familie bei jedem Eintrag
4. Erinnerungen, wenn noch nicht gefüttert wurde
5. Extras
