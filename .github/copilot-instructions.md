## Quick orientation for AI coding agents

This repo is a multi-crate Rust workspace (core crates under the workspace in `Cargo.toml`) with a Next.js + Tauri desktop app (`screenpipe-app-tauri`) and several supporting JS/TS packages (`screenpipe-js`, pipes/). Use the files below to understand high-level intent and concrete workflows.

Key places to look
- `README.md` (repo-level architecture, plugin "pipe" system, links to docs)
- `CONTRIBUTING.md` (platform-specific build & install steps for macOS / Windows / Linux)
- `.cursorrules` (project-specific coding / agent rules and style conventions)
- `Cargo.toml` (workspace members: screenpipe-core, screenpipe-vision, screenpipe-audio, screenpipe-server, integrations, events, db)
- `screenpipe-app-tauri/` (Next + Tauri UI and the embedded Rust sidecar in `src-tauri`)

Quick mental model
- Recording & indexing stack: Rust backend records screen/mic, extracts OCR/STT, indexes data, exposes APIs.
- UI & plugins: Desktop app is built with Next.js/Tauri. Developers write "pipes" (plugins) in TS/Bun which run in a sandbox and can be published.
- Store/workflow: `screenpipe-js/cli` helps create/register/publish pipes; each pipe directory should have a `README.md` (the CLI requires it for description).

Build / run / test commands (explicit examples)
- Build core (Linux/macOS): `cargo build --release --features metal` (or `cuda` depending on NPU)
- Run locally: `./target/release/screenpipe` or with non-default ports/data-dir: `./target/release/screenpipe --port 3035 --data-dir /tmp/sp`
- Tests: `cargo test` across crates
- Benchmarks: `cargo bench`
- DB migrations: `sqlx migrate add <name>` (requires `sqlx-cli`)
- OpenAPI: start the app and open `http://localhost:3030/openapi.yaml`

Desktop app (Tauri / Next) build
- In `screenpipe-app-tauri/`:
  - `bun install`
  - `bun tauri build`

Pipes (developer plugin workflow)
- Create: `bunx --bun @screenpipe/dev@latest pipe create`
- Register: `bunx --bun @screenpipe/dev@latest pipe register --name <name>` (CLI reads pipe's `README.md` for description)
- Publish: `bun run build` then `bunx --bun @screenpipe/dev@latest pipe publish --name <name>`

Project-specific coding conventions to follow (from `.cursorrules`)
- Rust: prefer `anyhow` for errors, use `tokio` for async, prefer channels over mutexes when possible.
- JS/TS / Next: Tailwind + TypeScript + shadcn + lucide + magicui + framer-motion for UI.
- Logging & UI: use lower-case logging; prefer skeletons/spinners and in-UI error messages (avoid toasts for errors).
- Do NOT remove `@ts-ignore` unless explicitly asked.
- DB path and artifacts: `$HOME/.screenpipe/db.sqlite` and recordings at `$HOME/.screenpipe/*.mp4` — scripts and tests assume these locations.

Debugging & diagnostics
- Tokio console: run with `RUST_LOG="tokio=debug,runtime=debug" RUSTFLAGS="--cfg tokio_unstable" cargo run --bin screenpipe --features debug-console` then run `tokio-console` locally.
- Address/Leak sanitizers: set `RUSTFLAGS` accordingly for memory debugging.
- To debug migrations issues, search for `_sqlx_migrations` table in `~/.screenpipe/db.sqlite` and follow the steps in `CONTRIBUTING.md`.

Patterns and gotchas discovered in the codebase
- Many tools assume a `README.md` present in a pipe directory; the JS CLI will fail if it's missing (see `screenpipe-js/cli`).
- `screenpipe-app-tauri/src-tauri` is excluded from the Cargo workspace; the Tauri sidecar is built with web toolchain commands instead of `cargo` workspace flow.
- The repository mixes Rust (performance / recording), and TS/Bun for developer-facing plugins and UI — changes that touch both often require building both sides.

When editing code
- Run unit tests for the crate you changed (`cargo test -p <crate>`), then run top-level `cargo test` if you changed shared code.
- If you modify UI components, run `bun dev` / `bun install` in `screenpipe-app-tauri` to verify.

Where to add more instructions
- If you find repeated manual steps while working on a feature, add a short snippet to `CONTRIBUTING.md` and update `.cursorrules` if it affects agent rules.

If anything above is unclear or you'd like specific examples (e.g., common PR patterns, example pipe repo layout, or a short dev checklist for debugging recording), tell me which area to expand and I will iterate.
