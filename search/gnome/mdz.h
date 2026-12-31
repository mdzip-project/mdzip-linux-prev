/* SPDX-License-Identifier: Apache-2.0 */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
    char *data; /* always ends in a zero byte once anything was added */
    size_t length, room;
} Text;

/* Unpacks raw deflate data into exactly `out_size` bytes. */
typedef bool Inflate(const uint8_t *in, size_t in_size, uint8_t *out, size_t out_size);

/* The words of an .mdz file held in memory: the manifest's title, description, authors and
 * keywords, then every Markdown document, `max_text` bytes at most. `title` gets the manifest's
 * title. False if the file isn't a ZIP archive. The caller frees both. */
bool mdz_read(const uint8_t *file, size_t size, size_t max_text, Inflate *inflate, Text *title, Text *text);

/* The Inflate that the module uses. */
Inflate inflate_entry;
