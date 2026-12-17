#include "config.h"
#include "ass_compat.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <stdbool.h>
#include <math.h>

#include <ft2build.h>
#include FT_FREETYPE_H
#include FT_TRUETYPE_TABLES_H

#include "ass.h"
#include "ass_library.h"
#include "ass_render.h"
#include "ass_shaper.h"
#include "ass_font.h"
#include "ass_outline.h"
#include "ass_drawing.h"
#include "ass_bitmap.h"
#include "ass_bitmap_engine.h"
#include "ass_rasterizer.h"

struct ass_shaper {
    ASS_ShapingLevel shaping_level;
    int n_codepoints;
    int n_pars;
    FriBidiChar *event_text;
    FriBidiCharType *ctypes;
    FriBidiLevel *emblevels;
    FriBidiStrIndex *cmap;
    FriBidiParType *pbase_dir;
    FriBidiParType base_direction;
};

typedef struct {
    int glyph_index;
    int32_t pos_x;
    int32_t pos_y;
    int32_t offset_x;
    int32_t offset_y;
    int32_t advance_x;
    int32_t advance_y;
    int32_t shift_x;
    int32_t shift_y;
} DumpClusterGlyph;

typedef struct {
    uint32_t symbol;
    int glyph_index;
    int face_index;
    int shape_run_id;
    char *postscript_name;
    int32_t pos_x;
    int32_t pos_y;
    int32_t offset_x;
    int32_t offset_y;
    int32_t advance_x;
    int32_t advance_y;
    int32_t cluster_advance_x;
    int32_t cluster_advance_y;
    int32_t shift_x;
    int32_t shift_y;
    int asc;
    int desc;
    double scale_x;
    double scale_y;
    double scale_fix;
    double hspacing;
    int hspacing_scaled;
    int bold;
    int italic;
    unsigned flags;
    int linebreak;
    bool starts_new_run;
    bool skip;
    bool is_trimmed_whitespace;
    int effect_type;
    int effect_timing;
    int effect_skip_timing;
    double frx;
    double fry;
    double frz;
    double fax;
    double fay;
    bool is_drawing;
    double border_x;
    double border_y;
    int border_style;
    double shadow_x;
    double shadow_y;
    int bidi_level;
    int cmap_index;
    int n_cluster;
    DumpClusterGlyph *cluster;
} DumpGlyph;

typedef struct {
    double asc;
    double desc;
} DumpLine;

typedef struct {
    int32_t left, top, w, h, stride;
    uint8_t *data;
} DumpBitmap;

typedef struct {
    uint32_t c[4];
    int effect_type, effect_timing;
    int flags, be, blur_x, blur_y, shadow_x, shadow_y;
    int x, y;
    int bitmap_count;
    bool has_bm, has_bm_o, has_bm_s;
    DumpBitmap bm, bm_o, bm_s;
} DumpCombined;

typedef struct {
    ASS_Event *event;
    int event_index;
    int read_order;
    int layer;
    int length;
    int n_lines;
    int32_t border_top;
    int32_t border_bottom;
    int32_t border_x;
    DumpGlyph *glyphs;
    DumpLine *lines;
    int32_t *visual_order;
    int final_top;
    int initial_top;
    int final_left;
    int final_width;
    int final_height;
    int detect_collisions;
    bool has_eimg;
    bool has_initial_top;
    DumpCombined *combined;
    int n_combined;
    long long frame_time_ms;
} DumpEvent;

static ASS_Renderer *g_renderer = NULL;
static ASS_Track *g_track = NULL;
static bool g_capture = false;
static bool g_combined = false;
static bool g_capture_all = false;
static long long g_cur_time = 0;
static DumpEvent *g_events = NULL;
static int g_num_events = 0;
static int g_cap_events = 0;

static void print_json_str(const char *s) {
    putchar('"');
    if (s) {
        for (const unsigned char *p = (const unsigned char *)s; *p; p++) {
            unsigned char c = *p;
            if (c == '"') {
                fputs("\\\"", stdout);
            } else if (c == '\\') {
                fputs("\\\\", stdout);
            } else if (c == '\b') {
                fputs("\\b", stdout);
            } else if (c == '\f') {
                fputs("\\f", stdout);
            } else if (c == '\n') {
                fputs("\\n", stdout);
            } else if (c == '\r') {
                fputs("\\r", stdout);
            } else if (c == '\t') {
                fputs("\\t", stdout);
            } else if (c < 0x20) {
                printf("\\u%04x", (unsigned)c);
            } else {
                putchar((int)c);
            }
        }
    }
    putchar('"');
}

static void free_dump_events(void) {
    for (int i = 0; i < g_num_events; i++) {
        DumpEvent *ev = &g_events[i];
        if (ev->glyphs) {
            for (int g = 0; g < ev->length; g++) {
                free(ev->glyphs[g].postscript_name);
                free(ev->glyphs[g].cluster);
            }
            free(ev->glyphs);
        }
        free(ev->lines);
        free(ev->visual_order);
        for (int c = 0; c < ev->n_combined; c++) {
            free(ev->combined[c].bm.data);
            free(ev->combined[c].bm_o.data);
            free(ev->combined[c].bm_s.data);
        }
        free(ev->combined);
    }
    free(g_events);
    g_events = NULL;
    g_num_events = 0;
    g_cap_events = 0;
}

static const char *get_glyph_ps_name(const GlyphInfo *g) {
    if (!g->font || g->face_index < 0 || g->face_index >= g->font->n_faces)
        return NULL;
    FT_Face face = g->font->faces[g->face_index];
    return face ? FT_Get_Postscript_Name(face) : NULL;
}

static void copy_dump_bitmap(bool *present, DumpBitmap *out, const Bitmap *bm) {
    *present = bm && bm->buffer;
    if (!*present) return;
    out->left = bm->left;
    out->top = bm->top;
    out->w = bm->w;
    out->h = bm->h;
    out->stride = bm->stride;
    size_t size = (size_t)bm->stride * bm->h;
    out->data = malloc(size ? size : 1);
    if (!out->data) abort();
    memcpy(out->data, bm->buffer, size);
}

static void capture_combined(DumpEvent *ev, const TextInfo *text_info) {
    ev->n_combined = (int)text_info->n_bitmaps;
    ev->combined = calloc(ev->n_combined ? (size_t)ev->n_combined : 1, sizeof(DumpCombined));
    if (!ev->combined) abort();
    for (int i = 0; i < ev->n_combined; i++) {
        const CombinedBitmapInfo *info = &text_info->combined_bitmaps[i];
        DumpCombined *d = &ev->combined[i];
        for (int k = 0; k < 4; k++) d->c[k] = info->c[k];
        d->effect_type = info->effect_type;
        d->effect_timing = info->effect_timing;
        d->flags = info->filter.flags;
        d->be = info->filter.be;
        d->blur_x = info->filter.blur_x;
        d->blur_y = info->filter.blur_y;
        d->shadow_x = info->filter.shadow.x;
        d->shadow_y = info->filter.shadow.y;
        d->x = info->x;
        d->y = info->y;
        d->bitmap_count = (int)info->bitmap_count;
        copy_dump_bitmap(&d->has_bm, &d->bm, info->bm);
        copy_dump_bitmap(&d->has_bm_o, &d->bm_o, info->bm_o);
        copy_dump_bitmap(&d->has_bm_s, &d->bm_s, info->bm_s);
    }
}

static void print_base64(const uint8_t *data, size_t len) {
    static const char tbl[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (size_t i = 0; i < len; i += 3) {
        uint32_t v = (uint32_t)data[i] << 16;
        if (i + 1 < len) v |= (uint32_t)data[i + 1] << 8;
        if (i + 2 < len) v |= data[i + 2];
        putchar(tbl[(v >> 18) & 63]);
        putchar(tbl[(v >> 12) & 63]);
        putchar(i + 1 < len ? tbl[(v >> 6) & 63] : '=');
        putchar(i + 2 < len ? tbl[v & 63] : '=');
    }
}

static void print_dump_bitmap(bool present, const DumpBitmap *b) {
    if (!present) {
        printf("null");
        return;
    }
    printf("{\"left\":%d,\"top\":%d,\"w\":%d,\"h\":%d,\"stride\":%d,\"data\":\"",
           b->left, b->top, b->w, b->h, b->stride);
    print_base64(b->data, (size_t)b->stride * b->h);
    printf("\"}");
}

static void print_combined(const DumpEvent *ev) {
    printf(",\"frameTimeMs\":%lld,\"combined\":[", ev->frame_time_ms);
    for (int i = 0; i < ev->n_combined; i++) {
        const DumpCombined *d = &ev->combined[i];
        if (i) putchar(',');
        printf("{\"c\":[%u,%u,%u,%u],\"effectType\":%d,\"effectTiming\":%d,"
               "\"filter\":{\"flags\":%d,\"be\":%d,\"blurX\":%d,\"blurY\":%d,\"shadowX\":%d,\"shadowY\":%d},"
               "\"x\":%d,\"y\":%d,\"bitmapCount\":%d,\"bm\":",
               d->c[0], d->c[1], d->c[2], d->c[3], d->effect_type, d->effect_timing,
               d->flags, d->be, d->blur_x, d->blur_y, d->shadow_x, d->shadow_y,
               d->x, d->y, d->bitmap_count);
        print_dump_bitmap(d->has_bm, &d->bm);
        printf(",\"bmO\":");
        print_dump_bitmap(d->has_bm_o, &d->bm_o);
        printf(",\"bmS\":");
        print_dump_bitmap(d->has_bm_s, &d->bm_s);
        putchar('}');
    }
    putchar(']');
}

void libass_dump_shaper_cleanup_hook(ASS_Shaper *shaper, TextInfo *text_info) {
    if (g_capture && g_renderer && g_track && text_info && g_renderer->state.event) {
        if (g_num_events == g_cap_events) {
            int next_cap = g_cap_events ? g_cap_events * 2 : 16;
            DumpEvent *next = realloc(g_events, (size_t)next_cap * sizeof(DumpEvent));
            if (!next) abort();
            g_events = next;
            g_cap_events = next_cap;
        }
        DumpEvent *ev = &g_events[g_num_events++];
        memset(ev, 0, sizeof(*ev));
        ev->event = g_renderer->state.event;
        ev->frame_time_ms = g_cur_time;
        ev->event_index = (int)(g_renderer->state.event - g_track->events);
        ev->read_order = g_renderer->state.event->ReadOrder;
        ev->layer = g_renderer->state.event->Layer;
        ev->length = text_info->length;
        ev->n_lines = text_info->n_lines;
        ev->border_top = text_info->border_top;
        ev->border_bottom = text_info->border_bottom;
        ev->border_x = text_info->border_x;
        if (g_combined) capture_combined(ev, text_info);

        for (int i = 0; i < g_renderer->eimg_size; i++) {
            if (g_renderer->eimg[i].event == ev->event) {
                ev->initial_top = g_renderer->eimg[i].top;
                ev->has_initial_top = true;
                break;
            }
        }

        if (text_info->length > 0 && text_info->glyphs) {
            ev->glyphs = calloc((size_t)text_info->length, sizeof(DumpGlyph));
            ev->visual_order = malloc((size_t)text_info->length * sizeof(int32_t));
            if (!ev->glyphs || !ev->visual_order) abort();
            FriBidiStrIndex *cmap = shaper ? ass_shaper_get_reorder_map(shaper) : NULL;
            FriBidiLevel *levels = shaper ? shaper->emblevels : NULL;
            for (int i = 0; i < text_info->length; i++) {
                const GlyphInfo *src = &text_info->glyphs[i];
                DumpGlyph *dst = &ev->glyphs[i];
                dst->symbol = src->symbol;
                dst->glyph_index = src->glyph_index;
                dst->face_index = src->face_index;
                dst->shape_run_id = src->shape_run_id;
                const char *ps = get_glyph_ps_name(src);
                dst->postscript_name = ps ? _strdup(ps) : NULL;
                dst->pos_x = src->pos.x;
                dst->pos_y = src->pos.y;
                dst->offset_x = src->offset.x;
                dst->offset_y = src->offset.y;
                dst->advance_x = src->advance.x;
                dst->advance_y = src->advance.y;
                dst->cluster_advance_x = src->cluster_advance.x;
                dst->cluster_advance_y = src->cluster_advance.y;
                dst->shift_x = src->shift.x;
                dst->shift_y = src->shift.y;
                dst->asc = src->asc;
                dst->desc = src->desc;
                dst->scale_x = src->scale_x;
                dst->scale_y = src->scale_y;
                dst->scale_fix = src->scale_fix;
                dst->hspacing = src->hspacing;
                dst->hspacing_scaled = src->hspacing_scaled;
                dst->bold = src->bold;
                dst->italic = src->italic;
                dst->flags = src->flags;
                dst->linebreak = src->linebreak;
                dst->starts_new_run = src->starts_new_run != 0;
                dst->skip = src->skip != 0;
                dst->is_trimmed_whitespace = src->is_trimmed_whitespace != 0;
                dst->effect_type = src->effect_type;
                dst->effect_timing = src->effect_timing;
                dst->effect_skip_timing = src->effect_skip_timing;
                dst->frx = src->frx;
                dst->fry = src->fry;
                dst->frz = src->frz;
                dst->fax = src->fax;
                dst->fay = src->fay;
                dst->is_drawing = src->drawing_text.str != NULL;
                dst->border_x = src->border_x;
                dst->border_y = src->border_y;
                dst->border_style = src->border_style;
                dst->shadow_x = src->shadow_x;
                dst->shadow_y = src->shadow_y;
                dst->bidi_level = levels ? (int)levels[i] : 0;
                dst->cmap_index = cmap ? (int)cmap[i] : i;
                for (const GlyphInfo *c = src->next; c; c = c->next)
                    dst->n_cluster++;
                if (dst->n_cluster) {
                    dst->cluster = calloc((size_t)dst->n_cluster, sizeof(DumpClusterGlyph));
                    if (!dst->cluster) abort();
                    int k = 0;
                    for (const GlyphInfo *c = src->next; c; c = c->next, k++) {
                        DumpClusterGlyph *d = &dst->cluster[k];
                        d->glyph_index = c->glyph_index;
                        d->pos_x = c->pos.x;
                        d->pos_y = c->pos.y;
                        d->offset_x = c->offset.x;
                        d->offset_y = c->offset.y;
                        d->advance_x = c->advance.x;
                        d->advance_y = c->advance.y;
                        d->shift_x = c->shift.x;
                        d->shift_y = c->shift.y;
                    }
                }
                ev->visual_order[i] = dst->cmap_index;
            }
        }
        if (text_info->n_lines > 0 && text_info->lines) {
            ev->lines = calloc((size_t)text_info->n_lines, sizeof(DumpLine));
            if (!ev->lines) abort();
            for (int l = 0; l < text_info->n_lines; l++) {
                ev->lines[l].asc = text_info->lines[l].asc;
                ev->lines[l].desc = text_info->lines[l].desc;
            }
        }
    }
    ass_shaper_cleanup(shaper, text_info);
}

static void dump_outline_json(const ASS_Outline *o) {
    printf("{\"nPoints\":%zu,\"nSegments\":%zu,\"points\":[", o->n_points, o->n_segments);
    for (size_t i = 0; i < o->n_points; i++) {
        if (i) putchar(',');
        printf("[%d,%d]", (int)o->points[i].x, (int)o->points[i].y);
    }
    printf("],\"segments\":[");
    for (size_t i = 0; i < o->n_segments; i++) {
        if (i) putchar(',');
        printf("%u", (unsigned)(unsigned char)o->segments[i]);
    }
    printf("]}");
}

static void silent_msg(int level, const char *fmt, va_list va, void *data) {
    (void)level;
    (void)fmt;
    (void)va;
    (void)data;
}

static int add_font_file(ASS_Library *lib, const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) return 0;
    if (fseek(f, 0, SEEK_END) != 0) {
        fclose(f);
        return 0;
    }
    long len = ftell(f);
    if (len <= 0 || fseek(f, 0, SEEK_SET) != 0) {
        fclose(f);
        return 0;
    }
    char *buf = malloc((size_t)len);
    if (!buf) {
        fclose(f);
        return 0;
    }
    size_t read_len = fread(buf, 1, (size_t)len, f);
    fclose(f);
    if (read_len != (size_t)len) {
        free(buf);
        return 0;
    }
    const char *base = strrchr(path, '/');
    const char *bslash = strrchr(path, '\\');
    if (bslash && (!base || bslash > base)) base = bslash;
    const char *name = base ? base + 1 : path;
    ass_add_font(lib, name, buf, (int)len);
    free(buf);
    return 1;
}

// "FontName|FontSize|Primary|Secondary|Outline|Back|Bold|Italic|Underline|StrikeOut|ScaleX|ScaleY|
// Spacing|Angle|BorderStyle|Outline|Shadow|Alignment|MarginL|MarginR|MarginV|Encoding|Blur|Justify"
static bool parse_user_style(char *text, ASS_Style *st) {
    char *f[24];
    int n = 0;
    for (char *p = strtok(text, "|"); p && n < 24; p = strtok(NULL, "|")) f[n++] = p;
    if (n != 24) return false;
    memset(st, 0, sizeof(*st));
    st->Name = "user";
    st->FontName = f[0];
    st->FontSize = atof(f[1]);
    st->PrimaryColour = (uint32_t)strtoul(f[2], NULL, 0);
    st->SecondaryColour = (uint32_t)strtoul(f[3], NULL, 0);
    st->OutlineColour = (uint32_t)strtoul(f[4], NULL, 0);
    st->BackColour = (uint32_t)strtoul(f[5], NULL, 0);
    st->Bold = atoi(f[6]);
    st->Italic = atoi(f[7]);
    st->Underline = atoi(f[8]);
    st->StrikeOut = atoi(f[9]);
    st->ScaleX = atof(f[10]);
    st->ScaleY = atof(f[11]);
    st->Spacing = atof(f[12]);
    st->Angle = atof(f[13]);
    st->BorderStyle = atoi(f[14]);
    st->Outline = atof(f[15]);
    st->Shadow = atof(f[16]);
    st->Alignment = atoi(f[17]);
    st->MarginL = atoi(f[18]);
    st->MarginR = atoi(f[19]);
    st->MarginV = atoi(f[20]);
    st->Encoding = atoi(f[21]);
    st->Blur = atof(f[22]);
    st->Justify = atoi(f[23]);
    return true;
}

static void print_images(const ASS_Image *img) {
    printf(",\"images\":[");
    for (bool first = true; img; img = img->next, first = false) {
        if (!first) putchar(',');
        printf("{\"x\":%d,\"y\":%d,\"w\":%d,\"h\":%d,\"stride\":%d,\"color\":%u,\"data\":\"",
               img->dst_x, img->dst_y, img->w, img->h, img->stride, (unsigned)img->color);
        for (int y = 0; y < img->h; y++)
            for (int x = 0; x < img->w; x++)
                printf("%02x", img->bitmap[(size_t)y * img->stride + x]);
        printf("\"}");
    }
    printf("]");
}

static int cmd_frame(int argc, char **argv) {
    if (argc < 1) {
        fprintf(stderr, "Usage: libass_dump frame <ass-path> [--time ms] [--width w] [--height h] [--storage-w w] [--storage-h h] [--fonts-dir dir] [--font-file path] [--sysfonts]\n");
        return 2;
    }
    const char *ass_path = argv[0];
    long long times[256];
    int n_times = 0;
    int width = 1280;
    int height = 720;
    int storage_w = 0;
    int storage_h = 0;
    const char *fonts_dir = NULL;
    const char *font_files[256];
    int n_font_files = 0;
    bool sysfonts = false;
    bool large_tiles = false;
    bool dump_images = false;
    bool no_storage = false;
    bool have_font_scale = false, have_margins = false, have_use_margins = false;
    bool have_line_position = false, have_pixel_aspect = false, have_override_bits = false;
    bool have_user_style = false;
    double font_scale = 1, line_position = 0, pixel_aspect = 0;
    int margins[4] = {0, 0, 0, 0}; // top, bottom, left, right
    int use_margins = 0, override_bits = 0;
    char *user_style_text = NULL;
    int features[16];
    int feature_values[16];
    int n_features = 0;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--combined") == 0) {
            g_combined = true;
        } else if (strcmp(argv[i], "--capture-all") == 0) {
            g_capture_all = true;
        } else if (strcmp(argv[i], "--large-tiles") == 0) {
            large_tiles = true;
        } else if (strcmp(argv[i], "--time") == 0 && i + 1 < argc) {
            if (n_times < 256) times[n_times++] = _strtoi64(argv[++i], NULL, 10);
            else i++;
        } else if (strcmp(argv[i], "--width") == 0 && i + 1 < argc) {
            width = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--height") == 0 && i + 1 < argc) {
            height = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--storage-w") == 0 && i + 1 < argc) {
            storage_w = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--storage-h") == 0 && i + 1 < argc) {
            storage_h = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--fonts-dir") == 0 && i + 1 < argc) {
            fonts_dir = argv[++i];
        } else if (strcmp(argv[i], "--font-file") == 0 && i + 1 < argc) {
            if (n_font_files < 256) font_files[n_font_files++] = argv[++i];
            else i++;
        } else if (strcmp(argv[i], "--sysfonts") == 0) {
            sysfonts = true;
        } else if (strcmp(argv[i], "--images") == 0) {
            dump_images = true;
        } else if (strcmp(argv[i], "--no-storage") == 0) {
            no_storage = true;
        } else if (strcmp(argv[i], "--font-scale") == 0 && i + 1 < argc) {
            font_scale = atof(argv[++i]);
            have_font_scale = true;
        } else if (strcmp(argv[i], "--margins") == 0 && i + 1 < argc) {
            if (sscanf(argv[++i], "%d,%d,%d,%d", &margins[0], &margins[1], &margins[2], &margins[3]) != 4) return 2;
            have_margins = true;
        } else if (strcmp(argv[i], "--use-margins") == 0 && i + 1 < argc) {
            use_margins = atoi(argv[++i]);
            have_use_margins = true;
        } else if (strcmp(argv[i], "--line-position") == 0 && i + 1 < argc) {
            line_position = atof(argv[++i]);
            have_line_position = true;
        } else if (strcmp(argv[i], "--pixel-aspect") == 0 && i + 1 < argc) {
            pixel_aspect = atof(argv[++i]);
            have_pixel_aspect = true;
        } else if (strcmp(argv[i], "--override-bits") == 0 && i + 1 < argc) {
            override_bits = atoi(argv[++i]);
            have_override_bits = true;
        } else if (strcmp(argv[i], "--user-style") == 0 && i + 1 < argc) {
            user_style_text = argv[++i];
            have_user_style = true;
        } else if (strcmp(argv[i], "--feature") == 0 && i + 1 < argc && n_features < 16) {
            // "<ASS_Feature number>=<0 or 1>", for example "1=1"
            if (sscanf(argv[++i], "%d=%d", &features[n_features], &feature_values[n_features]) != 2) return 2;
            n_features++;
        } else {
            fprintf(stderr, "Unknown option: %s\n", argv[i]);
            return 2;
        }
    }

    ASS_Library *lib = ass_library_init();
    if (!lib) return 1;
    ass_set_message_cb(lib, silent_msg, NULL);
    ass_set_extract_fonts(lib, 1);
    if (fonts_dir) ass_set_fonts_dir(lib, fonts_dir);
    for (int i = 0; i < n_font_files; i++) {
        if (!add_font_file(lib, font_files[i])) {
            fprintf(stderr, "Failed to read font file: %s\n", font_files[i]);
            ass_library_done(lib);
            return 1;
        }
    }

    ASS_Renderer *renderer = ass_renderer_init(lib);
    if (!renderer) {
        ass_library_done(lib);
        return 1;
    }
    if (g_combined || large_tiles) {
        // C kernels with the requested tile size, whatever the CPU supports
        ass_rasterizer_done(&renderer->state.rasterizer);
        renderer->engine = ass_bitmap_engine_init(large_tiles ? ASS_FLAG_LARGE_TILES : 0);
        if (!ass_rasterizer_init(&renderer->engine, &renderer->state.rasterizer, 16)) {
            ass_renderer_done(renderer);
            ass_library_done(lib);
            return 1;
        }
    }
    ass_set_frame_size(renderer, width, height);
    if (no_storage)
        ass_set_storage_size(renderer, 0, 0);
    else
        ass_set_storage_size(renderer, storage_w ? storage_w : width, storage_h ? storage_h : height);
    if (have_font_scale) ass_set_font_scale(renderer, font_scale);
    if (have_margins) ass_set_margins(renderer, margins[0], margins[1], margins[2], margins[3]);
    if (have_use_margins) ass_set_use_margins(renderer, use_margins);
    if (have_line_position) ass_set_line_position(renderer, line_position);
    if (have_pixel_aspect) ass_set_pixel_aspect(renderer, pixel_aspect);
    if (have_user_style) {
        ASS_Style user;
        if (!parse_user_style(user_style_text, &user)) {
            fprintf(stderr, "Bad --user-style\n");
            return 2;
        }
        ass_set_selective_style_override(renderer, &user);
    }
    if (have_override_bits) ass_set_selective_style_override_enabled(renderer, override_bits);
    ass_set_fonts(
        renderer,
        NULL,
        "sans-serif",
        sysfonts ? ASS_FONTPROVIDER_AUTODETECT : ASS_FONTPROVIDER_NONE,
        NULL,
        1
    );

    ASS_Track *track = ass_read_file(lib, ass_path, NULL);
    if (!track) {
        fprintf(stderr, "Failed to read ASS file: %s\n", ass_path);
        ass_renderer_done(renderer);
        ass_library_done(lib);
        return 1;
    }

    for (int i = 0; i < n_features; i++) {
        if (ass_track_set_feature(track, (ASS_Feature)features[i], feature_values[i]) != 0) {
            fprintf(stderr, "libass does not support feature %d\n", features[i]);
            return 3;
        }
    }

    if (n_times == 0)
        times[n_times++] = 0;
    long long time_ms = times[n_times - 1];

    ASS_Image *last_image = NULL;
    g_renderer = renderer;
    g_track = track;
    for (int t = 0; t < n_times; t++) {
        if (!renderer->eimg || renderer->eimg_size < track->n_events + 1) {
            int next_size = track->n_events + 1;
            EventImages *next_eimg = realloc(renderer->eimg, (size_t)next_size * sizeof(EventImages));
            if (!next_eimg) abort();
            renderer->eimg = next_eimg;
            renderer->eimg_size = next_size;
        }
        memset(renderer->eimg, 0, (size_t)renderer->eimg_size * sizeof(EventImages));
        g_cur_time = times[t];
        g_capture = g_capture_all || (t == n_times - 1);
        int detect_change = 0;
        last_image = ass_render_frame(renderer, track, times[t], &detect_change);
    }
    g_capture = false;

    for (int i = 0; i < renderer->eimg_size; i++) {
        EventImages *ei = &renderer->eimg[i];
        if (!ei->event) continue;
        for (int j = 0; j < g_num_events; j++) {
            if (g_events[j].event == ei->event) {
                g_events[j].has_eimg = true;
                g_events[j].final_top = ei->top;
                g_events[j].final_left = ei->left;
                g_events[j].final_width = ei->width;
                g_events[j].final_height = ei->height;
                g_events[j].detect_collisions = ei->detect_collisions;
            }
        }
    }

    printf("{\"frameWidth\":%d,\"frameHeight\":%d,\"storageWidth\":%d,\"storageHeight\":%d,\"timeMs\":%lld,\"events\":[",
           width, height, storage_w ? storage_w : width, storage_h ? storage_h : height, time_ms);
    for (int i = 0; i < g_num_events; i++) {
        const DumpEvent *ev = &g_events[i];
        int initial_top = ev->has_initial_top ? ev->initial_top : ev->final_top;
        int collision_shift_y = (ev->has_eimg && ev->has_initial_top) ? (ev->final_top - ev->initial_top) : 0;
        if (i) putchar(',');
        printf("{\"eventIndex\":%d,\"readOrder\":%d,\"layer\":%d,"
               "\"borderTop\":%d,\"borderBottom\":%d,\"borderX\":%d,"
               "\"hasEimg\":%s,\"initialTop\":%d,\"collisionShiftY\":%d,"
               "\"finalTop\":%d,\"finalLeft\":%d,\"finalWidth\":%d,\"finalHeight\":%d,\"detectCollisions\":%d,"
               "\"lines\":[",
               ev->event_index, ev->read_order, ev->layer,
               ev->border_top, ev->border_bottom, ev->border_x,
               ev->has_eimg ? "true" : "false",
               initial_top, collision_shift_y,
               ev->final_top, ev->final_left, ev->final_width, ev->final_height, ev->detect_collisions);
        for (int l = 0; l < ev->n_lines; l++) {
            if (l) putchar(',');
            printf("{\"asc\":%.17g,\"desc\":%.17g}",
                   ev->lines[l].asc, ev->lines[l].desc);
        }
        printf("],\"glyphs\":[");
        for (int g = 0; g < ev->length; g++) {
            const DumpGlyph *dg = &ev->glyphs[g];
            if (g) putchar(',');
            printf("{\"index\":%d,\"symbol\":%u,\"glyphIndex\":%d,\"faceIndex\":%d,\"shapeRunId\":%d,\"postScriptName\":",
                   g, dg->symbol, dg->glyph_index, dg->face_index, dg->shape_run_id);
            print_json_str(dg->postscript_name);
            printf(",\"posX\":%d,\"posY\":%d,\"offsetX\":%d,\"offsetY\":%d,"
                   "\"advanceX\":%d,\"advanceY\":%d,\"clusterAdvanceX\":%d,\"clusterAdvanceY\":%d,"
                   "\"shiftX\":%d,\"shiftY\":%d,\"asc\":%d,\"desc\":%d,"
                   "\"scaleX\":%.17g,\"scaleY\":%.17g,\"scaleFix\":%.17g,\"hspacing\":%.17g,\"hspacingScaled\":%d,"
                   "\"bold\":%d,\"italic\":%d,\"flags\":%u,\"linebreak\":%d,"
                   "\"startsNewRun\":%s,\"skip\":%s,\"isTrimmedWhitespace\":%s,"
                   "\"effectType\":%d,\"effectTiming\":%d,\"effectSkipTiming\":%d,"
                   "\"frx\":%.17g,\"fry\":%.17g,\"frz\":%.17g,\"fax\":%.17g,\"fay\":%.17g,"
                   "\"isDrawing\":%s,\"borderX\":%.17g,\"borderY\":%.17g,\"borderStyle\":%d,"
                   "\"shadowX\":%.17g,\"shadowY\":%.17g,\"bidiLevel\":%d,\"cmapIndex\":%d,\"cluster\":[",
                   dg->pos_x, dg->pos_y, dg->offset_x, dg->offset_y,
                   dg->advance_x, dg->advance_y, dg->cluster_advance_x, dg->cluster_advance_y,
                   dg->shift_x, dg->shift_y, dg->asc, dg->desc,
                   dg->scale_x, dg->scale_y, dg->scale_fix, dg->hspacing, dg->hspacing_scaled,
                   dg->bold, dg->italic, dg->flags, dg->linebreak,
                   dg->starts_new_run ? "true" : "false",
                   dg->skip ? "true" : "false",
                   dg->is_trimmed_whitespace ? "true" : "false",
                   dg->effect_type, dg->effect_timing, dg->effect_skip_timing,
                   dg->frx, dg->fry, dg->frz, dg->fax, dg->fay,
                   dg->is_drawing ? "true" : "false",
                   dg->border_x, dg->border_y, dg->border_style,
                   dg->shadow_x, dg->shadow_y, dg->bidi_level, dg->cmap_index);
            for (int k = 0; k < dg->n_cluster; k++) {
                const DumpClusterGlyph *d = &dg->cluster[k];
                if (k) putchar(',');
                printf("{\"glyphIndex\":%d,\"posX\":%d,\"posY\":%d,\"offsetX\":%d,\"offsetY\":%d,"
                       "\"advanceX\":%d,\"advanceY\":%d,\"shiftX\":%d,\"shiftY\":%d}",
                       d->glyph_index, d->pos_x, d->pos_y, d->offset_x, d->offset_y,
                       d->advance_x, d->advance_y, d->shift_x, d->shift_y);
            }
            printf("]}");
        }
        printf("]");
        if (g_combined) print_combined(ev);
        printf("}");
    }
    printf("]");
    if (dump_images) print_images(last_image);
    printf("}\n");

    g_renderer = NULL;
    g_track = NULL;
    free_dump_events();
    ass_free_track(track);
    ass_renderer_done(renderer);
    ass_library_done(lib);
    return 0;
}

static void apply_libass_font_metrics(FT_Face face) {
    TT_OS2 *os2 = FT_Get_Sfnt_Table(face, FT_SFNT_OS2);
    if (os2 && ((short)os2->usWinAscent + (short)os2->usWinDescent != 0)) {
        face->ascender = (short)os2->usWinAscent;
        face->descender = -(short)os2->usWinDescent;
        face->height = face->ascender - face->descender;
    }
    if (face->ascender - face->descender == 0 || face->height == 0) {
        if (os2 && (os2->sTypoAscender - os2->sTypoDescender) != 0) {
            face->ascender = os2->sTypoAscender;
            face->descender = os2->sTypoDescender;
            face->height = face->ascender - face->descender;
        } else {
            face->ascender = face->bbox.yMax;
            face->descender = face->bbox.yMin;
            face->height = face->ascender - face->descender;
        }
    }
}

static int cmd_outline_glyph(int argc, char **argv) {
    const char *font_path = NULL;
    int face_index = 0;
    long cp = -1;
    long gid = -1;
    int bold = 400;
    int italic = 0;
    int vertical = 0;
    unsigned flags = 0;
    int border_style = 1;
    int32_t border_x = 0;
    int32_t border_y = 0;
    int32_t eps = 16;

    for (int i = 0; i < argc; i++) {
        if (strcmp(argv[i], "--font") == 0 && i + 1 < argc) {
            font_path = argv[++i];
        } else if (strcmp(argv[i], "--face-index") == 0 && i + 1 < argc) {
            face_index = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--cp") == 0 && i + 1 < argc) {
            cp = strtol(argv[++i], NULL, 0);
        } else if (strcmp(argv[i], "--gid") == 0 && i + 1 < argc) {
            gid = strtol(argv[++i], NULL, 0);
        } else if (strcmp(argv[i], "--bold") == 0 && i + 1 < argc) {
            bold = atoi(argv[++i]);
            if (bold == 1) bold = 700;
        } else if (strcmp(argv[i], "--italic") == 0 && i + 1 < argc) {
            italic = atoi(argv[++i]);
            if (italic == 1) italic = 100;
        } else if (strcmp(argv[i], "--vertical") == 0 && i + 1 < argc) {
            vertical = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--flags") == 0 && i + 1 < argc) {
            flags = (unsigned)strtoul(argv[++i], NULL, 0);
        } else if (strcmp(argv[i], "--border-style") == 0 && i + 1 < argc) {
            border_style = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--border-x") == 0 && i + 1 < argc) {
            border_x = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--border-y") == 0 && i + 1 < argc) {
            border_y = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--eps") == 0 && i + 1 < argc) {
            eps = atoi(argv[++i]);
        } else {
            fprintf(stderr, "Unknown option: %s\n", argv[i]);
            return 2;
        }
    }
    if (!font_path || (cp < 0 && gid < 0)) {
        fprintf(stderr, "Usage: libass_dump outline-glyph --font path (--cp N | --gid N) [...]\n");
        return 2;
    }

    ASS_Library *lib = ass_library_init();
    if (!lib) return 1;
    ass_set_message_cb(lib, silent_msg, NULL);

    FT_Library ftlib = NULL;
    if (FT_Init_FreeType(&ftlib) != 0) {
        ass_library_done(lib);
        return 1;
    }

    FT_Face face = ass_face_open(lib, ftlib, font_path, NULL, face_index);
    if (!face) {
        FT_Done_FreeType(ftlib);
        ass_library_done(lib);
        return 1;
    }
    ass_charmap_magic(lib, face);
    apply_libass_font_metrics(face);
    ass_face_set_size(face, 256.0);

    int glyph_index = gid >= 0 ? (int)gid : (int)FT_Get_Char_Index(face, ass_font_index_magic(face, (uint32_t)cp));

    ASS_Font font;
    memset(&font, 0, sizeof(font));
    font.library = lib;
    font.ftlibrary = ftlib;
    font.desc.bold = bold;
    font.desc.italic = italic;
    font.desc.vertical = vertical;
    font.faces[0] = face;
    font.n_faces = 1;

    if (!ass_font_get_glyph(&font, 0, glyph_index, ASS_HINTING_NONE)) {
        FT_Done_Face(face);
        FT_Done_FreeType(ftlib);
        ass_library_done(lib);
        return 1;
    }

    ASS_Outline outline = {0};
    int32_t advance = 0;
    if (!ass_get_glyph_outline(&outline, &advance, face, flags)) {
        ass_outline_free(&outline);
        FT_Done_Face(face);
        FT_Done_FreeType(ftlib);
        ass_library_done(lib);
        return 1;
    }

    ASS_Outline border = {0};
    ASS_Outline border2 = {0};
    bool has_border = false;
    if (border_x > 0 || border_y > 0) {
        if (border_style == 3) {
            ASS_Rect bbox;
            ass_outline_update_cbox(&outline, &bbox);
            if (bbox.x_min < bbox.x_max && bbox.y_min < bbox.y_max) {
                ass_outline_alloc(&border, 4, 4);
                ass_outline_add_rect(&border,
                                     bbox.x_min - border_x, bbox.y_min - border_y,
                                     bbox.x_max + border_x, bbox.y_max + border_y);
                has_border = true;
            }
        } else {
            has_border = ass_outline_stroke(&border, &border2, &outline,
                                            border_x, border_y, eps);
        }
    }

    printf("{\"glyphIndex\":%d,\"advance\":%d,\"outline\":", glyph_index, advance);
    dump_outline_json(&outline);
    printf(",\"border\":");
    if (has_border) dump_outline_json(&border);
    else printf("null");
    printf(",\"borderInner\":");
    if (has_border && border2.n_points > 0) dump_outline_json(&border2);
    else printf("null");
    printf("}\n");

    ass_outline_free(&outline);
    ass_outline_free(&border);
    ass_outline_free(&border2);
    FT_Done_Face(face);
    FT_Done_FreeType(ftlib);
    ass_library_done(lib);
    return 0;
}

static int cmd_outline_drawing(int argc, char **argv) {
    const char *text = NULL;
    int border_style = 1;
    int32_t border_x = 0;
    int32_t border_y = 0;
    int32_t eps = 16;

    for (int i = 0; i < argc; i++) {
        if (strcmp(argv[i], "--text") == 0 && i + 1 < argc) {
            text = argv[++i];
        } else if (strcmp(argv[i], "--border-style") == 0 && i + 1 < argc) {
            border_style = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--border-x") == 0 && i + 1 < argc) {
            border_x = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--border-y") == 0 && i + 1 < argc) {
            border_y = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--eps") == 0 && i + 1 < argc) {
            eps = atoi(argv[++i]);
        } else {
            fprintf(stderr, "Unknown option: %s\n", argv[i]);
            return 2;
        }
    }
    if (!text) {
        fprintf(stderr, "Usage: libass_dump outline-drawing --text <drawing> [...]\n");
        return 2;
    }

    ASS_Library *lib = ass_library_init();
    if (!lib) return 1;
    ass_set_message_cb(lib, silent_msg, NULL);

    ASS_Outline outline = {0};
    ASS_Rect cbox = {0};
    if (!ass_drawing_parse(&outline, &cbox, text, lib)) {
        ass_outline_free(&outline);
        ass_library_done(lib);
        return 1;
    }

    ASS_Outline border = {0};
    ASS_Outline border2 = {0};
    bool has_border = false;
    if (border_x > 0 || border_y > 0) {
        if (border_style == 3) {
            ASS_Rect bbox;
            ass_outline_update_cbox(&outline, &bbox);
            if (bbox.x_min < bbox.x_max && bbox.y_min < bbox.y_max) {
                ass_outline_alloc(&border, 4, 4);
                ass_outline_add_rect(&border,
                                     bbox.x_min - border_x, bbox.y_min - border_y,
                                     bbox.x_max + border_x, bbox.y_max + border_y);
                has_border = true;
            }
        } else {
            has_border = ass_outline_stroke(&border, &border2, &outline,
                                            border_x, border_y, eps);
        }
    }

    printf("{\"cbox\":[%d,%d,%d,%d],\"outline\":",
           cbox.x_min, cbox.y_min, cbox.x_max, cbox.y_max);
    dump_outline_json(&outline);
    printf(",\"border\":");
    if (has_border) dump_outline_json(&border);
    else printf("null");
    printf(",\"borderInner\":");
    if (has_border && border2.n_points > 0) dump_outline_json(&border2);
    else printf("null");
    printf("}\n");

    ass_outline_free(&outline);
    ass_outline_free(&border);
    ass_outline_free(&border2);
    ass_library_done(lib);
    return 0;
}

static int cmd_transform(int argc, char **argv) {
    const char *text = NULL;
    double m[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    int32_t min_x = INT32_MAX;

    for (int i = 0; i < argc; i++) {
        if (strcmp(argv[i], "--text") == 0 && i + 1 < argc) {
            text = argv[++i];
        } else if (strcmp(argv[i], "--matrix") == 0 && i + 1 < argc) {
            char *p = argv[++i];
            for (int k = 0; k < 9; k++) {
                char *end;
                m[k / 3][k % 3] = strtod(p, &end);
                if (end == p) {
                    fprintf(stderr, "--matrix needs 9 comma-separated numbers\n");
                    return 2;
                }
                p = (*end == ',') ? end + 1 : end;
            }
        } else if (strcmp(argv[i], "--min-x") == 0 && i + 1 < argc) {
            min_x = (int32_t)strtol(argv[++i], NULL, 0);
        } else {
            fprintf(stderr, "Unknown option: %s\n", argv[i]);
            return 2;
        }
    }
    if (!text) {
        fprintf(stderr, "Usage: libass_dump transform --text <drawing> [--matrix m00,..,m22] [--min-x n]\n");
        return 2;
    }

    ASS_Library *lib = ass_library_init();
    if (!lib) return 1;
    ass_set_message_cb(lib, silent_msg, NULL);

    ASS_Outline outline = {0};
    ASS_Rect cbox = {0};
    if (!ass_drawing_parse(&outline, &cbox, text, lib)) {
        ass_outline_free(&outline);
        ass_library_done(lib);
        return 1;
    }

    double m2[2][3] = {{m[0][0], m[0][1], m[0][2]}, {m[1][0], m[1][1], m[1][2]}};
    ASS_Outline out2d = {0};
    ASS_Outline out3d = {0};
    bool ok2d = ass_outline_transform_2d(&out2d, &outline, m2);
    bool ok3d = ass_outline_transform_3d(&out3d, &outline, m);
    ass_outline_update_min_transformed_x(&outline, m, &min_x);

    printf("{\"ok2d\":%s,\"out2d\":", ok2d ? "true" : "false");
    if (ok2d) dump_outline_json(&out2d);
    else printf("null");
    printf(",\"ok3d\":%s,\"out3d\":", ok3d ? "true" : "false");
    if (ok3d) dump_outline_json(&out3d);
    else printf("null");
    printf(",\"minX\":%d}\n", min_x);

    ass_outline_free(&outline);
    ass_outline_free(&out2d);
    ass_outline_free(&out3d);
    ass_library_done(lib);
    return 0;
}

// Reads "nPoints nSegments", then nPoints x/y pairs, then nSegments codes. Whitespace separated.
static bool read_outline_block(FILE *f, ASS_Outline *o) {
    long n_points, n_segments;
    if (fscanf(f, "%ld %ld", &n_points, &n_segments) != 2 || n_points < 0 || n_segments < 0)
        return false;
    if (!ass_outline_alloc(o, (size_t)n_points + 1, (size_t)n_segments + 1))
        return false;
    for (long i = 0; i < n_points; i++) {
        long x, y;
        if (fscanf(f, "%ld %ld", &x, &y) != 2) return false;
        ASS_Vector pt = {(int32_t)x, (int32_t)y};
        o->points[o->n_points++] = pt;
    }
    for (long i = 0; i < n_segments; i++) {
        long s;
        if (fscanf(f, "%ld", &s) != 1) return false;
        o->segments[o->n_segments++] = (char)s;
    }
    return true;
}

static int cmd_raster(int argc, char **argv) {
    const char *text = NULL;
    const char *outline_file = NULL;
    int tile_order = 4;

    for (int i = 0; i < argc; i++) {
        if (strcmp(argv[i], "--text") == 0 && i + 1 < argc) {
            text = argv[++i];
        } else if (strcmp(argv[i], "--outline-file") == 0 && i + 1 < argc) {
            outline_file = argv[++i];
        } else if (strcmp(argv[i], "--tile-order") == 0 && i + 1 < argc) {
            tile_order = atoi(argv[++i]);
        } else {
            fprintf(stderr, "Unknown option: %s\n", argv[i]);
            return 2;
        }
    }
    if ((!text && !outline_file) || (tile_order != 4 && tile_order != 5)) {
        fprintf(stderr, "Usage: libass_dump raster (--text <drawing> | --outline-file <path>) [--tile-order 4|5]\n");
        return 2;
    }

    ASS_Library *lib = ass_library_init();
    if (!lib) return 1;
    ass_set_message_cb(lib, silent_msg, NULL);
    ASS_Renderer *renderer = ass_renderer_init(lib);
    if (!renderer) {
        ass_library_done(lib);
        return 1;
    }
    // C kernels with the requested tile size, whatever the CPU supports
    ass_rasterizer_done(&renderer->state.rasterizer);
    renderer->engine = ass_bitmap_engine_init(tile_order == 5 ? ASS_FLAG_LARGE_TILES : 0);
    if (!ass_rasterizer_init(&renderer->engine, &renderer->state.rasterizer, 16)) {
        ass_renderer_done(renderer);
        ass_library_done(lib);
        return 1;
    }

    ASS_Outline outline0 = {0};
    ASS_Outline outline1 = {0};
    bool ok = true;
    if (text) {
        ASS_Rect cbox = {0};
        ok = ass_drawing_parse(&outline0, &cbox, text, lib);
    } else {
        FILE *f = fopen(outline_file, "r");
        ok = f && read_outline_block(f, &outline0) && read_outline_block(f, &outline1);
        if (f) fclose(f);
    }
    if (!ok) {
        fprintf(stderr, "Failed to read the outline\n");
        ass_outline_free(&outline0);
        ass_outline_free(&outline1);
        ass_renderer_done(renderer);
        ass_library_done(lib);
        return 1;
    }

    Bitmap bm = {0};
    bool ok_bitmap = ass_outline_to_bitmap(&renderer->state, &bm, &outline0, outline1.n_points ? &outline1 : NULL);
    if (ok_bitmap) {
        printf("{\"ok\":true,\"left\":%d,\"top\":%d,\"w\":%d,\"h\":%d,\"stride\":%d,\"hex\":\"",
               (int)bm.left, (int)bm.top, (int)bm.w, (int)bm.h, (int)bm.stride);
        for (int32_t i = 0; i < bm.stride * bm.h; i++)
            printf("%02x", bm.buffer[i]);
        printf("\"}\n");
        ass_free_bitmap(&bm);
    } else {
        printf("{\"ok\":false}\n");
    }

    ass_outline_free(&outline0);
    ass_outline_free(&outline1);
    ass_renderer_done(renderer);
    ass_library_done(lib);
    return 0;
}

// Blur, \be and shift kernels on a bitmap given as hex, with the C engine.
static int cmd_filter(int argc, char **argv) {
    const char *file = NULL;
    int be = 0, shift_x = 0, shift_y = 0;
    double r2x = 0, r2y = 0;
    for (int i = 0; i < argc; i++) {
        if (strcmp(argv[i], "--file") == 0 && i + 1 < argc) file = argv[++i];
        else if (strcmp(argv[i], "--be") == 0 && i + 1 < argc) be = atoi(argv[++i]);
        else if (strcmp(argv[i], "--r2x") == 0 && i + 1 < argc) r2x = atof(argv[++i]);
        else if (strcmp(argv[i], "--r2y") == 0 && i + 1 < argc) r2y = atof(argv[++i]);
        else if (strcmp(argv[i], "--shift-x") == 0 && i + 1 < argc) shift_x = atoi(argv[++i]);
        else if (strcmp(argv[i], "--shift-y") == 0 && i + 1 < argc) shift_y = atoi(argv[++i]);
        else {
            fprintf(stderr, "Unknown option: %s\n", argv[i]);
            return 2;
        }
    }
    if (!file) {
        fprintf(stderr, "Usage: libass_dump filter --file <path> [--r2x N --r2y N --be N --shift-x N --shift-y N]\n");
        return 2;
    }
    FILE *f = fopen(file, "r");
    int w = 0, h = 0, left = 0, top = 0;
    if (!f || fscanf(f, "%d %d %d %d", &w, &h, &left, &top) != 4 || w < 1 || h < 1) return 1;
    BitmapEngine engine = ass_bitmap_engine_init(0);
    Bitmap bm = {0};
    if (!ass_alloc_bitmap(&engine, &bm, w, h, true)) return 1;
    bm.left = left;
    bm.top = top;
    for (int y = 0; y < h; y++) {
        for (int x = 0; x < w; x++) {
            unsigned v;
            if (fscanf(f, "%2x", &v) != 1) return 1;
            bm.buffer[y * bm.stride + x] = (uint8_t)v;
        }
    }
    fclose(f);

    ass_synth_blur(&engine, &bm, be, r2x, r2y);
    if (shift_x || shift_y) ass_shift_bitmap(&bm, shift_x, shift_y);

    printf("{\"left\":%d,\"top\":%d,\"w\":%d,\"h\":%d,\"stride\":%d,\"hex\":\"",
           (int)bm.left, (int)bm.top, (int)bm.w, (int)bm.h, (int)bm.stride);
    for (int32_t i = 0; i < bm.stride * bm.h; i++)
        printf("%02x", bm.buffer[i]);
    printf("\"}\n");
    ass_free_bitmap(&bm);
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "Usage: libass_dump <frame|outline-glyph|outline-drawing|transform|raster|filter> ...\n");
        return 2;
    }
    if (strcmp(argv[1], "frame") == 0)
        return cmd_frame(argc - 2, argv + 2);
    if (strcmp(argv[1], "outline-glyph") == 0)
        return cmd_outline_glyph(argc - 2, argv + 2);
    if (strcmp(argv[1], "outline-drawing") == 0)
        return cmd_outline_drawing(argc - 2, argv + 2);
    if (strcmp(argv[1], "transform") == 0)
        return cmd_transform(argc - 2, argv + 2);
    if (strcmp(argv[1], "raster") == 0)
        return cmd_raster(argc - 2, argv + 2);
    if (strcmp(argv[1], "filter") == 0)
        return cmd_filter(argc - 2, argv + 2);
    fprintf(stderr, "Unknown subcommand: %s\n", argv[1]);
    return 2;
}
