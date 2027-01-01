/* SPDX-License-Identifier: Apache-2.0
 *
 * A module for LocalSearch, GNOME's file indexer: with it, GNOME Files and the Activities search
 * find an .mdz file by the words inside it. LocalSearch loads it as mdzip.rule says.
 *
 * LocalSearch 3 has no public headers for modules, so what's used of it is declared here, with the
 * little that's needed of GLib and TinySPARQL. The extractor that loads the module has them all,
 * so nothing is linked. If a later LocalSearch lacks one, the module isn't loaded, and .mdz files
 * are found by name as before. */
#include "mdz.h"

#include <stdlib.h>

typedef int gboolean;
typedef struct GError GError;
typedef struct GFile GFile;
typedef struct GMappedFile GMappedFile;
typedef struct TrackerExtractInfo TrackerExtractInfo;
typedef struct TrackerResource TrackerResource;

extern char *g_build_filename(const char *first, ...);
extern char *g_file_get_path(GFile *file);
extern gboolean g_file_test(const char *path, int test);
extern void g_free(void *memory);
extern const char *g_get_user_config_dir(void);
extern void g_object_unref(void *object);
extern GMappedFile *g_mapped_file_new(const char *path, gboolean writable, GError **error);
extern size_t g_mapped_file_get_length(GMappedFile *file);
extern char *g_mapped_file_get_contents(GMappedFile *file);
extern void g_mapped_file_unref(GMappedFile *file);

extern TrackerResource *tracker_resource_new(const char *identifier);
extern void tracker_resource_add_uri(TrackerResource *resource, const char *property, const char *value);
extern void tracker_resource_set_string(TrackerResource *resource, const char *property, const char *value);

extern GFile *tracker_extract_info_get_file(TrackerExtractInfo *info);
extern char *tracker_extract_info_get_content_id(TrackerExtractInfo *info, const char *suffix);
extern int tracker_extract_info_get_max_text(TrackerExtractInfo *info);
extern void tracker_extract_info_set_resource(TrackerExtractInfo *info, TrackerResource *resource);

#define MAX_FILE (128u << 20) /* a larger file is found by its name */

/* Whether this person turned it off, in Studio's Help > System Integration. mdzip-text looks for the
 * same file. */
static gboolean turned_off(void) {
    char *path = g_build_filename(g_get_user_config_dir(), "mdzip-studio", "search-off", NULL);
    gboolean off = g_file_test(path, 1 << 4 /* G_FILE_TEST_EXISTS */);
    g_free(path);
    return off;
}

__attribute__((visibility("default")))
gboolean tracker_extract_get_metadata(TrackerExtractInfo *info, GError **error) {
    char *path = g_file_get_path(tracker_extract_info_get_file(info));
    if (!path) return 0;
    GMappedFile *file = g_mapped_file_new(path, 0, error);
    g_free(path);
    if (!file) return 0;

    /* A file that can't be read is still there, with nothing in it: found by its name, and not
     * tried again until it changes. */
    Text title = {0}, text = {0};
    size_t size = g_mapped_file_get_length(file);
    int max = tracker_extract_info_get_max_text(info);
    if (size <= MAX_FILE && max > 0 && !turned_off()) {
        mdz_read((const uint8_t *)g_mapped_file_get_contents(file), size, (size_t)max, inflate_entry, &title, &text);
    }
    g_mapped_file_unref(file);

    char *id = tracker_extract_info_get_content_id(info, NULL);
    TrackerResource *resource = tracker_resource_new(id);
    g_free(id);
    tracker_resource_add_uri(resource, "rdf:type", "nfo:TextDocument");
    if (title.length) tracker_resource_set_string(resource, "nie:title", title.data);
    if (text.length) tracker_resource_set_string(resource, "nie:plainTextContent", text.data);
    tracker_extract_info_set_resource(info, resource);
    g_object_unref(resource);
    free(title.data);
    free(text.data);
    return 1;
}
