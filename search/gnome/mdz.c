/* SPDX-License-Identifier: Apache-2.0
 *
 * Reads the words of an .mdz file, as mdzip-text does. Nothing is extracted or written, and every
 * number a file gives is checked before it's used. */
#include "mdz.h"

#include <stdlib.h>
#include <string.h>

#define MAX_ENTRIES 20000
#define MAX_MANIFEST (1u << 20)
#define MAX_DOCUMENT (16u << 20) /* a longer one is left out */
#define MAX_WORK (64u << 20)     /* unpacked in all */
#define MAX_DEPTH 64

static bool add(Text *text, const char *from, size_t length, size_t max) {
    if (text->length >= max) return false;
    bool whole = length <= max - text->length;
    if (!whole) length = max - text->length;
    if (text->room - text->length < length + 1) {
        size_t room = (text->length + length + 1) * 2;
        char *data = realloc(text->data, room);
        if (!data) return false;
        text->data = data;
        text->room = room;
    }
    if (length) memcpy(text->data + text->length, from, length);
    text->length += length;
    text->data[text->length] = 0;
    return whole;
}

static bool is_word(uint8_t c) {
    /* Bytes above ASCII are parts of letters, or of signs that can be taken for one. */
    return c >= 0x80 || (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
}

/* The length of the base64 data: address at `at`: thousands of letters that mean nothing. */
static size_t data_uri(const uint8_t *at, size_t left) {
    if (left < 5 || memcmp(at, "data:", 5)) return 0;
    size_t head = left < 100 ? left : 100, i = 5;
    while (i + 8 <= head && memcmp(at + i, ";base64,", 8)) {
        if (at[i] <= ' ') return 0;
        i++;
    }
    if (i + 8 > head) return 0;
    for (i += 8; i < left; i++) {
        uint8_t c = at[i];
        if (c >= 0x80 || !(is_word(c) || (c && strchr("+/=%-_", c)))) break;
    }
    return i;
}

/* The length of the UTF-8 character at `at`, or 0 if it isn't one. */
static size_t character(const uint8_t *at, size_t left) {
    uint8_t c = at[0];
    size_t length = c < 0x80 ? 1 : c >= 0xC2 && c < 0xE0 ? 2 : (c & 0xF0) == 0xE0 ? 3 : c >= 0xF0 && c < 0xF5 ? 4 : 0;
    if (!length || length > left) return 0;
    for (size_t i = 1; i < length; i++) if ((at[i] & 0xC0) != 0x80) return 0;
    if ((c == 0xE0 && at[1] < 0xA0) || (c == 0xED && at[1] >= 0xA0) || (c == 0xF0 && at[1] < 0x90)
        || (c == 0xF4 && at[1] >= 0x90)) return 0;
    return length;
}

/* Adds Markdown as words: valid UTF-8, without data: addresses and the underscores around a word. */
static bool add_words(Text *text, const uint8_t *from, size_t size, size_t max) {
    uint8_t previous = ' ';
    size_t start = 0, i = 0;
    while (i < size) {
        size_t skip = 0, length = character(from + i, size - i);
        uint8_t c = from[i];
        if (!length) skip = 1;
        else if (c == 'd' && !is_word(previous)) skip = data_uri(from + i, size - i);
        else if (c == '_' && !(is_word(previous) && i + 1 < size && is_word(from[i + 1]))) skip = 1;
        else if ((c < ' ' && c != '\n' && c != '\t' && c != '\r') || c == 0x7F) skip = 1;
        if (skip) {
            if (!add(text, (const char *)from + start, i - start, max) || !add(text, " ", 1, max)) return false;
            i += skip;
            start = i;
            previous = c == '_' ? '_' : ' ';
        } else {
            i += length;
            previous = c;
        }
    }
    return add(text, (const char *)from + start, size - start, max);
}

/* --- manifest.json --- */

typedef struct {
    const uint8_t *at, *end;
    Text *title, *text;
    size_t max;
} Json;

static void blank(Json *json) {
    while (json->at < json->end && strchr(" \t\r\n", *json->at) && *json->at) json->at++;
}

static bool take(Json *json, char c) {
    blank(json);
    if (json->at >= json->end || *json->at != c) return false;
    json->at++;
    return true;
}

static int hex4(Json *json) {
    if (json->end - json->at < 4) return -1;
    int value = 0;
    for (int i = 0; i < 4; i++) {
        uint8_t c = *json->at++;
        int digit = c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : -1;
        if (digit < 0) return -1;
        value = value * 16 + digit;
    }
    return value;
}

static bool string(Json *json, Text *out) {
    if (!take(json, '"')) return false;
    if (!add(out, "", 0, SIZE_MAX)) return false;
    while (json->at < json->end) {
        uint8_t c = *json->at++;
        if (c == '"') return true;
        if (c != '\\') {
            if (!add(out, (char *)&c, 1, SIZE_MAX)) return false;
            continue;
        }
        if (json->at >= json->end) return false;
        c = *json->at++;
        if (c != 'u') {
            char plain = c == 'n' || c == 't' || c == 'r' || c == 'b' || c == 'f' ? ' ' : (char)c;
            if (!add(out, &plain, 1, SIZE_MAX)) return false;
            continue;
        }
        long code = hex4(json);
        if (code < 0) return false;
        if (code >= 0xD800 && code < 0xDC00 && json->end - json->at >= 6 && json->at[0] == '\\' && json->at[1] == 'u') {
            json->at += 2;
            int low = hex4(json);
            if (low < 0) return false;
            code = low >= 0xDC00 && low < 0xE000 ? 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00) : 0xFFFD;
        }
        if (code >= 0xD800 && code < 0xE000) code = 0xFFFD;
        char utf8[4];
        size_t length;
        if (code < 0x80) { utf8[0] = (char)code; length = 1; }
        else if (code < 0x800) { utf8[0] = (char)(0xC0 | code >> 6); length = 2; }
        else if (code < 0x10000) { utf8[0] = (char)(0xE0 | code >> 12); length = 3; }
        else { utf8[0] = (char)(0xF0 | code >> 18); length = 4; }
        for (size_t i = 1; i < length; i++) utf8[i] = (char)(0x80 | (code >> 6 * (length - 1 - i) & 0x3F));
        if (!add(out, utf8, length, SIZE_MAX)) return false;
    }
    return false;
}

/* What a string is for: the title, or words to search, or nothing. */
typedef enum { NOTHING, TITLE, WORDS, AUTHOR } Use;

static bool value(Json *json, Use use, int depth) {
    blank(json);
    if (json->at >= json->end || depth > MAX_DEPTH) return false;
    if (*json->at == '"') {
        Text got = {0};
        bool ok = string(json, &got);
        if (ok && use != NOTHING) {
            add_words(json->text, (uint8_t *)got.data, got.length, json->max);
            add(json->text, "\n", 1, json->max);
            if (use == TITLE) {
                json->title->length = 0;
                add_words(json->title, (uint8_t *)got.data, got.length, 1000);
            }
        }
        free(got.data);
        return ok;
    }
    if (take(json, '[')) {
        if (take(json, ']')) return true;
        do if (!value(json, use == TITLE ? NOTHING : use, depth + 1)) return false;
        while (take(json, ','));
        return take(json, ']');
    }
    if (take(json, '{')) {
        if (take(json, '}')) return true;
        do {
            Text key = {0};
            bool ok = string(json, &key) && take(json, ':');
            Use next = NOTHING;
            if (ok && depth == 0) {
                next = !strcmp(key.data, "title") ? TITLE
                     : !strcmp(key.data, "description") || !strcmp(key.data, "keywords") ? WORDS
                     : !strcmp(key.data, "author") || !strcmp(key.data, "authors") ? AUTHOR : NOTHING;
            } else if (ok && use == AUTHOR && !strcmp(key.data, "name")) {
                next = WORDS;
            }
            free(key.data);
            if (!ok || !value(json, next, depth + 1)) return false;
        } while (take(json, ','));
        return take(json, '}');
    }
    /* A number, true, false or null. */
    const uint8_t *start = json->at;
    while (json->at < json->end && (is_word(*json->at) || *json->at == '-' || *json->at == '+' || *json->at == '.')) json->at++;
    return json->at > start;
}

/* --- the archive --- */

static uint32_t le16(const uint8_t *at) { return at[0] | (uint32_t)at[1] << 8; }
static uint32_t le32(const uint8_t *at) { return le16(at) | le16(at + 2) << 16; }

/* An entry's bytes, unpacked, or NULL. */
static uint8_t *unpack(const uint8_t *file, size_t size, const uint8_t *entry, Inflate *inflate) {
    uint32_t method = le16(entry + 10), packed = le32(entry + 20), length = le32(entry + 24);
    size_t at = le32(entry + 42);
    if (le16(entry + 8) & 1) return NULL; /* encrypted */
    if (size < 30 || at > size - 30 || le32(file + at) != 0x04034B50) return NULL;
    at += 30 + (size_t)le16(file + at + 26) + le16(file + at + 28);
    if (at > size || packed > size - at || (method == 0 && packed != length)) return NULL;
    uint8_t *out = malloc((size_t)length + 1);
    if (!out) return NULL;
    if (method == 0) memcpy(out, file + at, length);
    else if (method != 8 || !inflate(file + at, packed, out, length)) {
        free(out);
        return NULL;
    }
    return out;
}

static bool ends_with(const char *name, size_t length, const char *end) {
    size_t n = strlen(end);
    if (length < n) return false;
    for (size_t i = 0; i < n; i++) {
        char c = name[length - n + i];
        if ((c >= 'A' && c <= 'Z' ? c + 32 : c) != end[i]) return false;
    }
    return true;
}

static bool is_document(const char *name, size_t length) {
    /* The archive's own files that explain the format would make every archive match the same words. */
    if ((length == 9 && (ends_with(name, length, "readme.md") || ends_with(name, length, "agents.md")))) return false;
    return ends_with(name, length, ".md") || ends_with(name, length, ".markdown");
}

bool mdz_read(const uint8_t *file, size_t size, size_t max_text, Inflate *inflate, Text *title, Text *text) {
    /* The directory's own record is at the end, before a comment of up to 65535 bytes. */
    const uint8_t *record = NULL;
    for (size_t back = 22; back <= size && back <= 22 + 65535; back++) {
        if (le32(file + size - back) == 0x06054B50 && le16(file + size - back + 20) == back - 22) {
            record = file + size - back;
            break;
        }
    }
    if (!record) return false;
    size_t count = le16(record + 10), start = le32(record + 16), end = (size_t)(record - file);
    if (start > end || count > MAX_ENTRIES) return false;

    size_t work = 0;
    /* The manifest first, then the documents. */
    for (int documents = 0; documents < 2; documents++) {
        size_t at = start;
        for (size_t i = 0; i < count; i++) {
            if (end - at < 46 || le32(file + at) != 0x02014B50) break;
            const uint8_t *entry = file + at;
            size_t length = le16(entry + 28), next = 46 + length + le16(entry + 30) + le16(entry + 32);
            if (next > end - at) break;
            at += next;
            const char *name = (const char *)entry + 46;
            bool wanted = documents ? is_document(name, length) : length == 13 && !memcmp(name, "manifest.json", 13);
            uint32_t unpacked = le32(entry + 24);
            if (!wanted || unpacked > (documents ? MAX_DOCUMENT : MAX_MANIFEST)) continue;
            if (text->length >= max_text || (work += unpacked) > MAX_WORK) return true;
            /* A damaged document doesn't keep the others from being found. */
            uint8_t *bytes = unpack(file, size, entry, inflate);
            if (!bytes) continue;
            if (documents) {
                add_words(text, bytes, unpacked, max_text);
                add(text, "\n", 1, max_text);
            } else {
                Json json = { bytes, bytes + unpacked, title, text, max_text };
                if (unpacked >= 3 && !memcmp(bytes, "\xEF\xBB\xBF", 3)) json.at += 3;
                blank(&json);
                if (json.at < json.end && *json.at == '{') value(&json, NOTHING, 0);
            }
            free(bytes);
            if (!documents) break;
        }
    }
    return true;
}
