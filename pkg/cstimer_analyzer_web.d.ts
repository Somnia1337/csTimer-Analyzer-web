/* tslint:disable */
/* eslint-disable */

/**
 * Release a cancelled or failed analysis. Safe after successful completion too.
 */
export function clear_analysis(): void;

/**
 * Provides number of sessions to be analyzed.
 */
export function get_session_count(): number;

/**
 * Initializes the analysis, parses options and sessions.
 */
export function init_analysis(options_txt: string, data_txt: Uint8Array | number[], locale: string): void;

/**
 * Converts the markdown content to HTML, a
 * more time-efficient equivalent to marked.js.
 */
export function render_markdown(input: string): any;

/**
 * Return only requested sections when extending an existing report.
 */
export function report_delta(n: number): string;

/**
 * Compute extra statistics only for the matching session on a full import.
 */
export function report_extra(n: number, options: string): string;

/**
 * Structured metadata for the interactive report, including parser diagnostics.
 */
export function report_info(): string;

/**
 * Serialize one session at a time so the browser can yield between sessions.
 */
export function report_session(n: number): string;

/**
 * Resolve a one-based PB window using exactly the same skipped rows as the report.
 */
export function window_scrambles(data: Uint8Array | number[], id: number, end: number, size: number): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly clear_analysis: () => void;
    readonly get_session_count: () => number;
    readonly init_analysis: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly render_markdown: (a: number, b: number) => any;
    readonly report_delta: (a: number) => [number, number, number, number];
    readonly report_extra: (a: number, b: number, c: number) => [number, number, number, number];
    readonly report_info: () => [number, number, number, number];
    readonly report_session: (a: number) => [number, number, number, number];
    readonly window_scrambles: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
