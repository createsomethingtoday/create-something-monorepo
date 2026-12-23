# Ground in Blood

The rewrite of Ground in Blood (`anomalyco/blood`), one slice at a time. The
Rust package in `packages/ground` stays the released engine and is the oracle for each slice.
Blood is pre-alpha (0.0.19): this build is for development only.

## Layout

- `core/`: package `ground_core`. All computations and the claim rules. No FFI, no host access:
  the parser and the file tree come in through two services (`Parser`, `Tree`).
- `ts/`: package `ground_ts`. tree-sitter (C) and one call that gives a parse as a flat table.
  The only package with C code. `ts/vendor` is not in git.
- `cli/`: package `ground_cli`. The `ground` command: arguments, files, the registry (SQLite
  through the pure-Blood `bsqlite` package) and the printed text. It declares FFI with no C
  symbols: that admits `std.os.Libc`, which gives a directory in the order of the OS.
  `cli/mcp.blood` is the `ground-mcp` server; `cli/mcp_static.blood` holds its fixed texts.
- `mcp/`: package `ground_mcp`. Only the program root of `ground-mcp`: a Blood package has one
  program root, and the server is a second program.
- `tools/`: the vendor script, the build script and the two compare tools.

## Build and test

```sh
export PATH="$HOME/.blood/bin:$PATH"          # blood 0.0.19
(cd .. && cargo fetch)                        # the tree-sitter sources come from the crates
sh tools/vendor-tree-sitter.sh
blood check && blood test
sh tools/build.sh                             # build/ground and build/ground-mcp
```

## Compare with the Rust engine

```sh
(cd .. && cargo build --release)
node tools/compare-oracle.mjs ../target/release/ground build/ground ../.. 300
```

The tool runs `compare` with each engine on real file pairs. The evidence record and the printed
text must be equal. Then each engine makes the claim from the evidence that the other engine
wrote: the two engines share one registry format. It does the same for `count uses` and the
dead-code claim, with symbols from the files, and for `check connections` and the orphan claim,
with modules from the files. Then it runs the commands that keep no claim, also `analyze`,
`find orphans`, the style and pattern checks and `doctor`. The full run on `packages/` takes
some minutes.

```sh
node tools/compare-mcp.mjs ../target/release/ground-mcp build/ground-mcp ../.. 10
```

This tool sends the same JSON-RPC lines to the two servers and compares the answers and the
desire path logs. It runs each session two times: with `--no-cache` (all of each answer is
compared) and with the cache (all but the cache counts is compared).

## Slice 1: compare, registry, duplicate claim

Commands: `compare`, `claim duplicate`, `status`, `init`, `build-info`, `--db`, `--version`.
Each other command prints that it is not in the Blood build, with exit code 2.

- `core/diff.blood`: the line ratio of the `similar` crate (patience diff, Myers search, 32-bit
  ratio).
- `core/tokens.blood`: the token overlap.
- `core/syntax.blood`, `core/fingerprint.blood`: the syntax tree as a node list, the structural
  fingerprint and its comparison.
- `core/similarity.blood`: the weighted score and the content hash.
- `core/evidence.blood`: the evidence record as the JSON text that the Rust engine writes.
- `core/claims.blood`: the claim gate (no evidence, stale evidence, below the threshold).
- `cli/registry.blood`: the tables and statements of the Rust registry.

Result on 2026-12-22: 405 file pairs, 0 differences in records, printed text and claims.

### One known difference: a Rust defect

The Rust engine 0.5.4 refuses some valid duplicate claims as "Evidence is stale" when no file
changed (48 of 405 pairs in the run above). It reads its own numbers back from JSON one step
off and then compares the structure score for exact equality. The Blood engine reads the number
exactly and makes the claim. With the `float_roundtrip` feature of `serde_json` the Rust engine
gives the same answers as the Blood engine on all 405 pairs.

## Slice 2: count uses, dead-code claim

Commands: `count uses <symbol> [path]`, `claim dead-code <symbol> <reason>`.

- `core/usage.blood`: the word search in a line, the three kinds of use (definition, type-only,
  use), the file extensions and the directory names that the search skips.
- `core/evidence.blood`: the use count record as the JSON text that the Rust engine writes.
- `core/claims.blood`: the dead-code gate (no use count, changed search result, a use).
- `cli/registry.blood`: the `usage_evidence` statements.
- `cli/main.blood`: the directory search. The order of the locations is the order in which the
  OS gives the directory entries, as in the Rust engine.

The port keeps these rules of the Rust engine as they are:

- The neighbor check counts characters at a byte position. Thus a symbol after a character of
  more than one byte in the same line can be missed.
- A line that starts with `symbol(` is a definition, not a use.
- A file that is not UTF-8 stops the count with an error.

Result on 2026-12-22: 200 use counts on `packages/`, 200 dead-code claims across engines,
0 differences in records, printed text and claims.

Not the same as the Rust engine: the text of an IO error other than "not found", "permission
denied", "is a directory" and "not valid UTF-8"; a directory entry with a name that is not
UTF-8.

## Slice 3: check connections, orphan claim

Commands: `check connections <module>`, `claim orphan <module> <reason>`.

- `core/connectivity.blood`: the imports of a module, the files that import it (import and
  require lines, Svelte `use:` actions and `$store` subscriptions), and the connections from a
  deployment file: `wrangler.toml`, a browser extension `manifest.json`, `package.json`. It
  reads files only through the `Tree` service; `cli/main.blood` gives the real one.
- `core/toml.blood`: a TOML 1.0 reader for `wrangler.toml`. Blood has no TOML package.
- `core/evidence.blood`: the connectivity record as the JSON text that the Rust engine writes.
- `core/claims.blood`: the orphan gate (no analysis, changed connections, a connection).
- `cli/registry.blood`: the `connectivity_evidence` statements.

The port keeps these rules of the Rust engine as they are:

- The registry holds the resolved absolute path of the module, and the claim looks for the path
  as the caller gives it. Thus `claim orphan` with a relative path finds no evidence, also
  directly after `check connections` with the same relative path.
- An import is matched by the file name only, not by the directory. Two files with the same
  name in different directories count as one module.
- A script in `package.json` refers to a module without its extension only by the bare name
  (`tsx cli`), not by a path (`tsx ./src/cli`).

Result on 2026-12-22: 252 connection checks and 500 orphan claims across engines on `packages/`,
0 differences in records, printed text and claims. A direct run on 328 more modules (sources next
to the 96 `wrangler.toml` files, the three browser extensions) also gave 0 differences.

Not the same as the Rust engine: the TOML reader is written for this port. It refuses the
invalid documents in its tests, but it is not proven equal to the `toml` crate on each invalid
document. A `wrangler.toml` that one engine reads and the other refuses gives a different
answer. No such file was found in the runs above.

## Slice 4: environment safety, find dead-code, suggest

Commands: `check environment-safety <entry point>`, `find dead-code <symbol> [path]`,
`suggest <file a> <file b>`.

- `core/environment.blood`: the files that an entry point reaches through its relative imports,
  the Workers-only and Node.js-only APIs in them, and a warning with the import chain for each
  API of the other runtime. It reads files through the `Tree` service and resolves paths through
  the `Paths` service.
- `core/monorepo.blood`: the search for `pnpm-workspace.yaml` above a file, and the task command.
- `find dead-code` uses the use count of slice 2 and records it.

The port keeps these rules of the Rust engine as they are:

- An import path that gives a directory without an index file stops the analysis with an IO
  error. A reachable file that is not UTF-8 also stops it.
- An API name in a comment or in a string counts as a use.
- `suggest` looks for the workspace file only in the directories of the path as given. With a
  relative path, it does not look above the current directory.
- `suggest` has no specific suggestion for a pattern: in a workspace it gives the task command.

Result on 2026-12-22: 415 commands on the repository (256 entry points, of them 21 with warnings)
and 11 edge cases (import chain, link, directory import, non-UTF-8 file, missing file), 0
differences in printed text and exit code.

## Slice 5: find duplicates

Command: `find duplicates [path] [--threshold n] [--extensions list] [--max-files n] [--smart]`.
`--linear` is accepted. `--monorepo` is not done.

- `cli/main.blood`: the file collection in the order of the OS, the size groups, and one
  similarity record for each pair.
- `core/exceptions.blood`: the accepted findings (path pattern, file name, name pair, small
  files, re-export files), the defaults, the `.ground/config.toml` reader and the smart threshold.
- `core/glob.blood`: path patterns as the `glob` crate reads them with its default options.

The port keeps these rules of the Rust engine as they are:

- Only files in the same step of 100 bytes are compared. Two almost equal files on the two sides
  of a step are not compared.
- `*` and `?` in a pattern also match `/`.
- A name pair with an empty side (`":"`) accepts each pair.
- A configuration file with one wrong value gives all the defaults, with no message.
- `small_file_max_bytes` is read and not used.

Not the same as the Rust engine: the Rust engine lists findings of equal similarity in a random
order (it changes from run to run). The Blood build lists them in the order found. The compare
tool compares the findings as a sorted list.

Result on 2026-12-22: 36 runs on six directories with six sets of options (247 findings and 384
filtered findings in the Rust runs) and 18 runs on fixtures for each exception rule and for
valid and invalid configuration files: 0 differences in printed text, exit code and records.

## Slice 6: find duplicate-functions

Command: `find duplicate-functions [path] [--threshold n] [--max-files n] [--exclude-tests]
[--min-lines n]`, for `.ts`, `.tsx`, `.js` and `.jsx` files.

- `core/tree.blood`: the syntax tree as a list of nodes with fields, and the TypeScript
  projection that blanks type-only imports.
- `core/functions.blood`: the functions of a file (declarations, arrow functions, methods), the
  normalized body, the similarity, and the pairs across files.
- `cli/main.blood`: the options, the file collection and the printed text. A value of an option
  that starts with a hyphen gives the same error as the Rust build, for this command and for
  `find duplicates`.

Not the same as the Rust engine: the Rust engine lists the functions, and the files of one
function, in a random order. The Blood build lists them in the order found. The intra-file mode
and the focus mode of the Rust library are used only by the MCP server and are not done.

Result on 2026-12-22: 88 runs on eleven directories with eight sets of options (255 findings in
the Rust runs) and 19 runs on fixtures (function shapes, a file with a syntax error, option
errors): 0 differences in exit code, first error line and findings.

## Slice 7: find dead-exports

Command: `find dead-exports <module> [--scope dir]`.

- `core/imports.blood`: the imports, the exports and the export edges of a TypeScript, JavaScript
  or Svelte file, from the syntax tree.
- `core/graph.blood`: the symbol graph of a directory, the rules that bind a module name to a
  file (package `exports`, `tsconfig.json` and `jsconfig.json` paths, `$lib`, relative paths), and
  the search for a use of each export, also through barrels and `export *`.
- `core/json.blood`: a JSON and JSON5 reader. `core/paths.blood`: path text as the Rust standard
  library reads it. `core/monorepo.blood`: the package directories of a pnpm workspace.

The port keeps these rules of the Rust engine as they are:

- One file with a syntax error in the scope stops the command.
- A link with no target in the scope stops the command.
- A default import counts under its local name, not under `default`.
- `export const { a, b } = x` is one export with the name `{ a, b }`.

Not the same as the Rust engine: the `ground` command of the Blood build has no cache (see
"The cache" for the server). `pnpm-workspace.yaml` is read by a small reader that knows a block
list and a one-line list in brackets, not all of YAML. A directory that cannot be read is empty
for the Blood build and an error for the Rust engine.

Result on 2026-12-22: 39 runs on fixtures (the cases of the Rust unit tests, package exports,
aliases, Svelte, errors) and 58 runs on repository modules in nine scopes (225 unused exports
and 9 error runs in the Rust runs): 0 differences in printed text and exit code.

## Slice 8: analyze, diff, find orphans

Commands: `analyze [directory]`, `diff [directory] --base <ref>`, `find orphans [directory]`,
with `--checks`, `--entry-points`, `--cross-package`, `--timeout-ms`, `--workers`, `--advisory`.

- `core/tools.blood`: the tool handlers that the command and the MCP server share. They get the
  machine through the `Host` service (`core/host.blood`): files, directories, the clock, `git`.
- `core/reachability.blood`, `core/framework.blood`: the files that the entry points reach, and
  the files that a framework loads by convention.
- `core/config.blood`, `core/yaml.blood`: the repository policy (`.ground.yml`) and a YAML reader.

Result on 2026-12-22: `analyze` 176 runs, `diff` 55 runs: 0 differences in output and exit code.

## Slice 9: style checks

Commands: `find specificity`, `find animations`, `find custom-properties`, each with
`--format json`.

- `core/styles.blood`, `cli/styles.blood`: the CSS rules of `.css` and `.svelte` files and the
  three checks.

Not the same as the Rust engine: `find custom-properties` suggests a token for an unknown
property; for two tokens at the same distance the Rust engine gives one of them at random.

Result on 2026-12-22: 1192 runs. The only differences: that suggestion, and usage text.

## Slice 10: design patterns

Commands: `find drift`, `find adoption-ratio`, `find patterns`, `find explain`.

- `core/patterns.blood`: the hard-coded values of a file, the adoption ratio, the pattern
  registry (`.ground/project-specific.yml`, `.ground/design-patterns.yml`), the mined patterns,
  the value clusters, the suggested tokens, and the token suggestions for one file.
- `cli/patterns.blood`: the options and the printed text.

Not the same as the Rust engine: the Rust engine lists categories, contexts, and patterns with
equal counts in the order of a hash map, and takes the first value of a cluster in that order.
The Blood build uses the order of the names or the order found. An error of the YAML reader has
no line and column.

Result on 2026-12-22: `find drift` and `find adoption-ratio` as JSON 394 runs, 0 differences;
as text with `find explain` 427 runs, 1 difference (hash order); registry fixtures 156 runs,
0 differences; `find patterns` 1990 runs, 7 differences (all tie order in the Rust engine).

## Slice 11: doctor, find duplicates --monorepo

Commands: `doctor [directory] [--json] [--expected-source-sha sha]`,
`find duplicates --monorepo`.

- `core/monorepo.blood`: the workspace root, the package names and the dependency pairs.
- `core/config.blood`: the policy as the JSON text whose hash `doctor` prints.

Result on 2026-12-22: `doctor` 80 runs, 12 differences, all of a known kind (YAML error
position, usage text, the build identity); `find duplicates --monorepo` 6 runs, 0 differences.

## Slice 12: ground-mcp

Program: `ground-mcp [--db path] [--workspace directory] [--no-cache]`. JSON-RPC on standard
input and output: `initialize`, `tools/list` (21 tools), `tools/call`, `resources/list`,
`resources/read`, `prompts/list`, `prompts/get`.

- `cli/mcp.blood`: the message loop, the tools that record evidence (`ground_compare`,
  `ground_count_uses`, `ground_check_connections`, the two claims) and the desire path log.
  The claims and the checks use the same functions as the `ground` command.
- `core/tools.blood`: the other tools. `ground_build_graph` keeps one graph for
  `ground_query_dead`.
- `cli/mcp_static.blood`: the tool list, the prompts and the Duplicate Explorer page, as the
  Rust server gives them. It is made from the output of the Rust server.
- `ts/c/gts_shim.c`: two C calls that the Blood library does not have (change the working
  directory, add a line to a file).

The port keeps these rules of the Rust engine as they are:

- `ground_claim_duplicate` is in no tool list and gives "Unknown tool".
- A blocked claim is an answer, not an error of the tool.
- `ground_claim_orphan` finds the evidence only with the resolved absolute path (see slice 3).

Not the same as the Rust engine:

- The counts in `_meta.ground_cache` with the cache on (see "The cache"). With `--no-cache` the
  field is the same.
- A line that is not JSON, or a field of the wrong type: the error code is the same (-32700),
  the text is not. The text for a missing field is the same.
- A number with a fraction inside an array or an object used as the id keeps its text.
- Lists that the Rust server gives in the order of a hash map (see the compare tool).
- `cached_hint` comes from an exact set; the Rust server uses a Bloom filter.
- A long argument in the desire path log is cut at the start of a character; the Rust server
  cuts at byte 100 and stops if that is inside a character.
- The log lines inside a tool call are not written; the start, the end and the time are.
- The help text, and the text of a failure to start.

Result on 2026-12-23: 930 answers in 8 sessions (4 with `--no-cache`, 4 with the cache) on ten
directories of `packages/` and one fixture, 0 differences. A live exchange (one message, one answer, then the next) and the
options `--workspace` and `--db` behave as in the Rust server.

## The cache

`core/graph_cache.blood` is the port of `derived_cache.rs`: a store for one process, at most
512 records and 16 MiB, nothing on disk. `ground-mcp` uses it unless `--no-cache` is given. The
`ground` command does not use it (`--cache` is accepted and changes nothing).

- A file record is used only for the same resolved path and the same bytes. A graph is used
  only for the same root, files, bytes, aliases and module names. All files are read on each
  query to make the key.
- After a graph is built, the key is made again. If it changed, the answer is the Rust error
  "Source or resolution inputs changed during graph construction; retry analysis".
- A graph with a parse error is not kept. The graph used last is not removed by file records.

Not the same as the Rust engine:

- Only `ground_find_dead_exports` and `ground_build_graph` use the cache. The Rust engine also
  uses file records in other tools.
- One record for each file; the Rust engine keeps three (imports, exports, edges). Thus
  `entries`, `misses`, `parse_hits` and `evictions` are not the Rust numbers.
- `payload_bytes` is an estimate from the text lengths, not the size of serialized JSON.
- A file that is not text: the graph is built with no key and is not kept. The Rust engine
  gives the error "Cannot read ...".

Result on 2026-12-23: `scripts/ground-incremental-verify.mjs` passes (13 cases, 12 real
queries). A repeated query on `packages/agency/src` takes 28 to 35 ms with the cache and 250 to
270 ms without it.

## Release gates

On 2026-12-23 these pass with the Blood build on `aarch64-apple-darwin`: the seeded trial, the
execution check, the incremental check, the native review test and the release smoke test (the
smoke test needs a build from a clean commit). `cargo test --test ga_calibration` calls the
Rust library and cannot test this build; `tools/calibration.test.mjs` runs the same twelve
fixtures through a `ground-mcp` program:

```sh
GROUND_MCP_BINARY=build/ground-mcp node --test tools/calibration.test.mjs
```

Twelve of twelve pass with the Blood build and with the Rust build. The release workflow and
the calibration receipt script still use `cargo test`.

## Not done

`build-info` has one more field (`engine`). The help and usage text of the argument parser is
not that of the Rust build. The release route is not done: the npm package still downloads
the Rust binaries, and the Blood build is made only on this Mac (`aarch64-apple-darwin`).
