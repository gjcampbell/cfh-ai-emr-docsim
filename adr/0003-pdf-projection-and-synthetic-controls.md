# ADR 0003: PDF projection and synthetic controls

Status: accepted

PDFs are projections of validated `DocumentAst` artifacts. The renderer may arrange or style facts
but may not create clinical content. Every page displays `SYNTHETIC - NOT FOR CLINICAL USE`, and
bundle metadata carries the same machine-readable classification.

The initial renderer uses Playwright with pinned lockfile dependencies, deterministic locale and
timezone settings, structural/text checks, rasterized visual review, and no vendor logos or copied
trade dress.
