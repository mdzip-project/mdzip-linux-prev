/* SPDX-License-Identifier: Apache-2.0
 * For test_search.py: prints an .mdz file's title and text as the module would read them, or, with
 * a count, reads that many damaged copies of it, which must neither crash nor hang. */
#include "mdz.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
    FILE *file = argc > 1 ? fopen(argv[1], "rb") : NULL;
    if (!file) return 2;
    fseek(file, 0, SEEK_END);
    size_t size = (size_t)ftell(file);
    rewind(file);
    uint8_t *bytes = malloc(size ? size : 1), *copy;
    if (fread(bytes, 1, size, file) != size) return 2;
    fclose(file);
    int rounds = argc > 2 ? atoi(argv[2]) : 0;
    if (!rounds) {
        Text title = {0}, text = {0};
        bool ok = mdz_read(bytes, size, 1 << 20, inflate_entry, &title, &text);
        printf("%s\n%s", title.data ? title.data : "", text.data ? text.data : "");
        free(title.data);
        free(text.data);
        free(bytes);
        return ok ? 0 : 1;
    }
    srand(1);
    size_t read = 0;
    for (int i = 0; i < rounds; i++) {
        /* An exact-size copy, so that reading past its end is caught. */
        size_t length = i % 4 == 0 && size ? (size_t)rand() % size : size;
        copy = malloc(length ? length : 1);
        memcpy(copy, bytes, length);
        for (int n = rand() % 8; n > 0 && length; n--) {
            static const uint8_t odd[] = {0, 1, 0x7F, 0x80, 0xFF, '"', '\\', '{', '['};
            copy[(size_t)rand() % length] = rand() % 2 ? odd[rand() % sizeof odd] : (uint8_t)rand();
        }
        Text title = {0}, text = {0};
        read += mdz_read(copy, length, 1 + (size_t)rand() % 5000, inflate_entry, &title, &text);
        if (text.length > 5000) abort();
        free(title.data);
        free(text.data);
        free(copy);
    }
    printf("%zu of %d read\n", read, rounds);
    free(bytes);
    return 0;
}
