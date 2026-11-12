# Dashboard (Person B)

Vite + React + TypeScript dashboard for B1–B3:

- B1: shared application shell and navigation
- B2: Bangkok camera map with filters and contextual layers
- B3: interactive camera-detail workspace and timeline

The app reads the generated contract files in `public/data/`. Do not edit those
files by hand; regenerate them with `python -m pipeline.export` from the repository
root.

```bash
cd dashboard
npm ci
npm run dev
```

Run `npm run build` before submitting dashboard changes.
