/* SPDX-License-Identifier: Apache-2.0
 *
 * Unpacks an entry with GLib's decompressor, declared here so that building needs no headers. */
#include "mdz.h"

typedef struct GConverter GConverter;
extern GConverter *g_zlib_decompressor_new(int format);
extern int g_converter_convert(GConverter *converter, const void *in, size_t in_size, void *out, size_t out_size,
                               int flags, size_t *read, size_t *written, void **error);
extern void g_object_unref(void *object);

bool inflate_entry(const uint8_t *in, size_t in_size, uint8_t *out, size_t out_size) {
    enum { RAW = 2, AT_END = 1, CONVERTED = 1, FINISHED = 2 };
    GConverter *converter = g_zlib_decompressor_new(RAW);
    size_t done = 0;
    int result = CONVERTED;
    /* One byte more than there should be, to notice an entry that's longer than it says: `out` has it. */
    while (result == CONVERTED && done <= out_size) {
        size_t read = 0, written = 0;
        result = g_converter_convert(converter, in, in_size, out + done, out_size + 1 - done, AT_END, &read, &written, NULL);
        if (result != CONVERTED && result != FINISHED) break;
        if (result == CONVERTED && !read && !written) break;
        in += read;
        in_size -= read;
        done += written;
    }
    g_object_unref(converter);
    return result == FINISHED && done == out_size;
}
