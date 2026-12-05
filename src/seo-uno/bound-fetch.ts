/**
 * Workers' native `fetch` throws "Illegal invocation: function called with
 * incorrect `this` reference" when it is stored or passed unbound — for
 * example `const f = fetch; f()`, `{ fetch }` then `deps.fetch()`, or
 * `options.fetch ?? fetch` called as a free alias. Wrap or bind it before
 * storing, defaulting, or passing it into an adapter.
 */
export const boundGlobalFetch: typeof fetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => fetch(input, init);
