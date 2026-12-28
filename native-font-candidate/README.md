# Exact Inter native candidate (not active in normal native build)
The clean web workspace already loads the committed Inter variable WOFF2.
This isolated candidate derives static native weights (400, 500, 550, 600,
650, 700, 720, 740, 750, 800, 900) from that exact original font. It preserves
glyph coverage and licence metadata, uses distinct native font names, and
applies the font only when the reference palette is enabled and the fonts have
loaded. Explicit font families and the entire original game/session/recovery
presentation are retained. No global native Text defaults are changed.

The Expo SDK already includes expo-font 58.0.12. The candidate declares that
exact installed package directly and rejects all unrelated lock changes.
Build-only Python fontTools and Brotli are pinned; no new fonts are downloaded.
Only the read-only verification runner receives the overlay. Normal native
dependencies and store gates remain unchanged. Successful compilation and
bundling are not proof of actual physical-device font loading. Native inline
styles and platform-specific type metrics still require rendered comparison.
