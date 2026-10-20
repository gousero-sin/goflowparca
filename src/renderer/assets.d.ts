// Files bundled by esbuild's loaders: each import is the file's URL next to the page.
declare module '*.css';
declare module '*.svg' { const url: string; export default url; }
declare module '*.mp4' { const url: string; export default url; }
declare module '*.ttf' { const url: string; export default url; }
declare module '*.png' { const url: string; export default url; }
