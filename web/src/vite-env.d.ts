/** The LinkedIn companion's version built with this app (companionZip.ts): newer than one in a browser means "update it". */
declare const __COMPANION_VERSION__: string;
/** HyPlug's version (the VERSION file), shown in the top bar so anyone can tell which update they run. */
declare const __APP_VERSION__: string;
/** What's new in each version, newest first (docs/whats-new.md, read by web/whatsNew.ts when the app is built). */
declare const __WHATS_NEW__: readonly { version: string; lines: readonly string[] }[];
/** Where the CV viewer's own files are: character tables, stand-in fonts, scan readers (web/pdfFiles.ts). */
declare const __PDF_FILES__: string;
