# Research notes (2026-12-11)

## Reference site: bpetrynski.github.io/apple-m-chips-benchmarks
- By u/bar_pet (GitHub: bpetrynski). CPU-focused: Geekbench 7 (single/multi/Metal), Geekbench 6, Cinebench 2026/2024.
- Uses the *best-scoring* config per chip from Geekbench Browser (we use medians / official averages instead).
- No license on the repo: we credit it and link to it, and copy no data.
- Data is hard-coded in `<td data-v>` cells. There's no data file.

## r/mac post "All M series Geekbench scores, updated through M6" (u/bar_pet, ~Nov 2026)
Original chart by u/AlborzDesign (2024, r/mac/comments/1gl3ora). Points worth turning into features:
- **Axis choice:** commenters asked for single-core charts starting at 0. → Chart toggle: "start axis at 0" vs fit.
- **Upgrade question dominates:** many owners still use M1 Pro/Max and ask "is it worth upgrading?" → "Upgrade from my Mac" view: pick the current machine, see the % gain of each candidate per metric.
- **Synthetic ≠ workflow:** a top comment says Geekbench alone says little about real workflows. → Real-world metrics (Blender, llama.cpp, sustained loop, battery) and a use-case wizard.
- **Fan noise / thermals:** opinions differ on M1 Pro vs M1 Air, and M5 Pro 16" is "loud at 100% CPU". → Noise under load (dB, Notebookcheck) and a fan yes/no column.
- **Battery:** the M1 Max 16" is called the worst battery among Apple-silicon laptops. → Measured battery hours per variant, not just Apple's rating.
- **GPU generation jump at M3:** hardware ray tracing and mesh shading arrived with M3. → `hw_raytracing` / `mesh_shading` chip flags.
- **Prices:** comments mention memory/parts shortages raising prices. → Every price has an observed date.
- **OLED:** comments mention demoing a "new MacBook OLED" in store. → Verify whether M6 Pro/Max OLED models have shipped (status field).

## Lineup sources found during planning
- M5 Air + M5 Pro/Max MBP: announced 2026-03-03 (TechCrunch, TidBITS)
- MacBook Neo (A18 Pro, $599): announced 2026-03-04 (MacRumors)
- M6 14" MBP: announced 2026-10-27 (MacRumors, TechCrunch). 12-core CPU (2 super + 4 P + 6 E), 12-core GPU, 16–32 GB.
