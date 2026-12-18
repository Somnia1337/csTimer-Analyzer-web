/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const analysis_info: () => [number, number, number];
export const analyze_nth_session: (a: number) => [number, number, number];
export const clear_analysis: () => void;
export const get_session_count: () => number;
export const get_timings: () => [number, number, number];
export const init_analysis: (a: number, b: number, c: number, d: number, e: any, f: number, g: number) => [number, number];
export const render_markdown: (a: number, b: number) => any;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __wbindgen_exn_store: (a: number) => void;
export const __externref_table_alloc: () => number;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_start: () => void;
