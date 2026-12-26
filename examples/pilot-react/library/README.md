# Supplier onboarding with the React bridge

The [browser entry](../library-page.ts) exports `create` and `Page`. Call `create({ today, server, opens })` once outside render. Omit `opens` for a new supplier. A draft contains every input, including hidden fields, and a unique business key per row in each list. Render `Page` with that controller as `pilot` and the same `server`. Unmount the page and call `pilot.close()` when leaving.

The [form](form.ts) builds the [live supplier form](../../pilot/live.ts). Its nodes hold the field states. The [controls](controls.ts) subscribe with `useNode`, use the form's item keys for React rows and pass the state to the [shared inputs](../inputs.ts). Next checks just the current step. Submit checks every step and sends the parsed values with their derivations. The server returns issues by business key, a warning on transport failure or an empty list on success. A successful save makes the current values the baseline for Discard.

Run `bash scripts/build.sh`, then `node --test examples/pilot-react/library/page.test.ts`. The [DOM driver](../../../bench/pilot/pages.ts) reads the controls and their descriptions. The [React harness](../pages.mts) plays the interactions on esbuild's bundle and the acceptances on Rollup's. The checks cover the contents and state of the page. They do not measure layout, focus movement or paint.
