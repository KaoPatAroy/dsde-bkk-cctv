# Dashboard (Person B)

Vite + React + TypeScript dashboard for B1–B3:

- B1: shared application shell and navigation
- B2: Bangkok camera map with filters and contextual layers
- B3: interactive camera-detail workspace and timeline
- B4: camera-weighted comparison by context and exported rain-vs-dry analysis
- B5: trust-gate coverage heatmap and model-evaluation status
- B6: ranked manual-count priorities, map highlight, CSV export, and limitations

The app reads the generated contract files in `public/data/`. Do not edit those
files by hand; regenerate them with `python -m pipeline.export` from the repository
root.

```bash
cd dashboard
npm ci
npm run dev
```

Run `npm run build` before submitting dashboard changes.

## Map tiles

The demo map uses the public `vector.openstreetmap.org` tile service with OpenStreetMap
attribution. The service does not provide an uptime guarantee, so a production deployment
should use a managed tile provider or a self-hosted tile service.
