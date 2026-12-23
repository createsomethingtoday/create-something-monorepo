This is a Blood workspace (`workspace.blood`, three packages). Run `blood guide` for the language
and `blood guide std` for the standard library. Run `blood check` and `blood test` after edits.
Decisions go in `core/`; `cli/` only reads, writes and prints. A slice is done when
`tools/compare-oracle.mjs` gives 0 differences against the Rust engine.
