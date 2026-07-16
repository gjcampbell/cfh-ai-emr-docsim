# ADR 0002: Modular monolith and provider boundaries

Status: accepted

The first release is a TypeScript/pnpm/Nx modular monolith. Packages are introduced only when the
vertical slice gives them executable responsibility. Domain and application code depend on
abstract provider ports; CLI composition is the only initial location that selects concrete
recorded AI, Codex CLI, filesystem, and Playwright adapters.

Default verification is offline. The interactive Codex adapter runs only when explicitly selected.
