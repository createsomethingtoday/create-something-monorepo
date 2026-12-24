#define _POSIX_C_SOURCE 200809L
// The one C surface of Ground in Blood: parse a source text with tree-sitter and give the tree
// as a flat table in document order. All decisions stay in Blood.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "tree_sitter/api.h"

const TSLanguage *tree_sitter_typescript(void);
const TSLanguage *tree_sitter_tsx(void);
const TSLanguage *tree_sitter_javascript(void);
const TSLanguage *tree_sitter_rust(void);
const TSLanguage *tree_sitter_python(void);

static const TSLanguage *gts_language(uint32_t lang) {
    switch (lang) {
    case 0: return tree_sitter_typescript();
    case 1: return tree_sitter_tsx();
    case 2: return tree_sitter_javascript();
    case 3: return tree_sitter_rust();
    case 4: return tree_sitter_python();
    default: return NULL;
    }
}

#define GTS_RECORD 32

static _Thread_local uint8_t *gts_buf = NULL;
static _Thread_local size_t gts_len = 0;
static _Thread_local size_t gts_cap = 0;

static void put16(uint8_t *p, uint32_t v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); }
static void put32(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); p[2] = (uint8_t)(v >> 16); p[3] = (uint8_t)(v >> 24);
}

static int gts_push(TSNode node, uint32_t field, uint32_t depth) {
    if (gts_len + GTS_RECORD > gts_cap) {
        size_t cap = gts_cap == 0 ? 4096 : gts_cap * 2;
        uint8_t *next = realloc(gts_buf, cap);
        if (next == NULL) return 0;
        gts_buf = next;
        gts_cap = cap;
    }
    uint8_t *p = gts_buf + gts_len;
    uint32_t flags = 0;
    if (ts_node_is_named(node)) flags |= 1;
    if (ts_node_is_error(node)) flags |= 2;
    if (ts_node_is_missing(node)) flags |= 4;
    if (ts_node_is_extra(node)) flags |= 8;
    if (ts_node_has_error(node)) flags |= 16;
    put16(p, ts_node_symbol(node));
    put16(p + 2, flags);
    put16(p + 4, field);
    put16(p + 6, 0);
    put32(p + 8, depth);
    put32(p + 12, ts_node_start_byte(node));
    put32(p + 16, ts_node_end_byte(node));
    put32(p + 20, ts_node_child_count(node));
    put32(p + 24, ts_node_named_child_count(node));
    put32(p + 28, ts_node_start_point(node).row);
    gts_len += GTS_RECORD;
    return 1;
}

// Parses `src`. Gives the byte length of the table, -1 for an unknown language, -2 when the
// parser gives no tree, -3 when memory ran out. `gts_take` copies the table.
int64_t gts_parse(uint32_t lang, const uint8_t *src, size_t len) {
    const TSLanguage *language = gts_language(lang);
    if (language == NULL) return -1;
    TSParser *parser = ts_parser_new();
    if (parser == NULL) return -3;
    if (!ts_parser_set_language(parser, language)) { ts_parser_delete(parser); return -1; }
    TSTree *tree = ts_parser_parse_string(parser, NULL, (const char *)src, (uint32_t)len);
    ts_parser_delete(parser);
    if (tree == NULL) return -2;
    gts_len = 0;
    int ok = 1;
    uint32_t depth = 0;
    TSTreeCursor cursor = ts_tree_cursor_new(ts_tree_root_node(tree));
    for (;;) {
        ok = gts_push(ts_tree_cursor_current_node(&cursor),
                      ts_tree_cursor_current_field_id(&cursor), depth);
        if (!ok) break;
        if (ts_tree_cursor_goto_first_child(&cursor)) { depth++; continue; }
        int done = 0;
        while (!ts_tree_cursor_goto_next_sibling(&cursor)) {
            if (!ts_tree_cursor_goto_parent(&cursor)) { done = 1; break; }
            depth--;
        }
        if (done) break;
    }
    ts_tree_cursor_delete(&cursor);
    ts_tree_delete(tree);
    return ok ? (int64_t)gts_len : -3;
}

// Copies the table of the last parse on this thread into `out`. Gives the bytes copied.
int64_t gts_take(uint8_t *out, size_t cap) {
    size_t n = gts_len < cap ? gts_len : cap;
    if (n > 0) memcpy(out, gts_buf, n);
    return (int64_t)n;
}

// Writes the name of a node kind or of a field. Gives its length, or -1 when there is none.
static int64_t gts_copy_name(const char *name, uint8_t *out, size_t cap) {
    if (name == NULL) return -1;
    size_t n = strlen(name);
    if (n <= cap) memcpy(out, name, n);
    return (int64_t)n;
}

int64_t gts_kind_name(uint32_t lang, uint32_t symbol, uint8_t *out, size_t cap) {
    const TSLanguage *language = gts_language(lang);
    if (language == NULL) return -1;
    return gts_copy_name(ts_language_symbol_name(language, (TSSymbol)symbol), out, cap);
}

int64_t gts_field_name(uint32_t lang, uint32_t field, uint8_t *out, size_t cap) {
    const TSLanguage *language = gts_language(lang);
    if (language == NULL) return -1;
    return gts_copy_name(ts_language_field_name_for_id(language, (TSFieldId)field), out, cap);
}

// Two calls for the MCP server that the Blood library does not have.
#include <fcntl.h>
#ifdef _WIN32
// The Windows C library has these calls with other names. A path is in the ANSI code page.
#include <direct.h>
#include <io.h>
#define chdir _chdir
#define open _open
#define write _write
#define close _close
#define O_WRONLY (_O_WRONLY | _O_BINARY)
#define O_CREAT _O_CREAT
#define O_APPEND _O_APPEND
typedef int gts_count;
#else
#include <unistd.h>
typedef ssize_t gts_count;
#endif

// Makes `path` the working directory. Gives 0, or -1 when that is not possible.
int64_t gts_chdir(const uint8_t *path, size_t len) {
    char name[4096];
    if (len >= sizeof name) return -1;
    memcpy(name, path, len);
    name[len] = 0;
    return chdir(name) == 0 ? 0 : -1;
}

// Adds `data` to the end of the file at `path`; makes the file when there is none. Gives 0,
// or -1 when that is not possible.
int64_t gts_append(const uint8_t *path, size_t len, const uint8_t *data, size_t size) {
    char name[4096];
    if (len >= sizeof name) return -1;
    memcpy(name, path, len);
    name[len] = 0;
    int fd = open(name, O_WRONLY | O_CREAT | O_APPEND, 0644);
    if (fd < 0) return -1;
    size_t done = 0;
    while (done < size) {
        size_t part = size - done;
        if (part > 1u << 30) part = 1u << 30;
        gts_count n = write(fd, data + done, (unsigned)part);
        if (n <= 0) { close(fd); return -1; }
        done += (size_t)n;
    }
    close(fd);
    return 0;
}

// Blood 0.0.22 calls `fstat`, `lstat` and `fstatat` by their plain names. In an Intel Mac build
// those names are the old calls, which fill a `struct stat` with a different layout, so each file
// looks like "not a file, not a directory" with length 0. These three definitions take the plain
// names and send each call to the current one. Remove them when Blood binds the current names.
#if defined(__APPLE__) && defined(__x86_64__)
extern int gts_fstat_now(int fd, void *st) __asm("_fstat$INODE64");
extern int gts_lstat_now(const char *path, void *st) __asm("_lstat$INODE64");
extern int gts_fstatat_now(int fd, const char *path, void *st, int flag) __asm("_fstatat$INODE64");
int gts_fstat_plain(int fd, void *st) __asm("_fstat");
int gts_lstat_plain(const char *path, void *st) __asm("_lstat");
int gts_fstatat_plain(int fd, const char *path, void *st, int flag) __asm("_fstatat");
int gts_fstat_plain(int fd, void *st) { return gts_fstat_now(fd, st); }
int gts_lstat_plain(const char *path, void *st) { return gts_lstat_now(path, st); }
int gts_fstatat_plain(int fd, const char *path, void *st, int flag) { return gts_fstatat_now(fd, path, st, flag); }
#endif
