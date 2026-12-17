export class FontDatabase {
    list = [];
    nextUid = 1;
    get records() {
        return this.list;
    }
    /** ass_font_provider_add_font. */
    add(info, source, coverage) {
        const record = this.createRecord(info, source, coverage);
        this.list.push(record);
        return record;
    }
    /** A record with a uid that is not in the list, so selection by name never finds it. */
    createRecord(info, source, coverage) {
        return {
            uid: this.nextUid++,
            families: info.families,
            fullNames: info.fullNames,
            postScriptName: info.postScriptName,
            isPostScript: info.isPostScript,
            weight: info.weight,
            styleFlags: info.styleFlags,
            fontClass: info.fontClass,
            codePages: info.codePages ?? 0,
            source,
            coverage,
        };
    }
    /** ass_font_provider_free for one origin: drops its faces and keeps the order of the rest. */
    removeOrigin(origin) {
        let w = 0;
        for (const r of this.list)
            if (r.source.origin !== origin)
                this.list[w++] = r;
        this.list.length = w;
    }
}
