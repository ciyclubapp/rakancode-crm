# Mika's training — CIY.Club

What Mika knows and how she drafts for CIY.Club in Rakancode CRM. Training material only: nothing here is loaded by the app. Mika reads only what is saved in **Settings → Mika** on the CRM (decision 0008).

| File | What it is | Where it goes |
| --- | --- | --- |
| `settings-brand.txt` | Facts and style for every CIY.Club pipeline | Paste into Settings → Mika → whole brand |
| `settings-pipeline-licensing.txt` | How to draft for licensing (B2B) leads, +60 10-810 6870 | Paste into Settings → Mika → Licensing (B2B) |
| `knowledge.md` | Full fact sheet the two texts are taken from, with sources and decisions | Reference only |
| `centres.md` | Centre directory with addresses and staff contacts | Reference only; never pasted into Mika |
| `tests.json` | 42 lead messages with what a good draft must and must not contain | Used by `test.mjs` |
| `test.mjs` | Runs the tests with the CRM's own draft prompt and money and grant guard | Run by a person |

The parents' pipeline (+60 10-302 9630) has no text yet: it waits for the parents' chat history.

## How Mika uses these texts

Mika writes **drafts** that a staff member checks, edits and sends, in that person's name. So the texts:

- are plain guidance, not JSON or actions;
- never ask Mika to introduce herself (the CRM opens a first message with "this is [staff] from CIY.Club");
- never contain a money amount or a grant (the CRM holds back any draft that does);
- stay under 8,000 characters each (the Settings limit).

## Changing a fact

1. Change it in `knowledge.md`, then in the Settings text that carries it. Replace the old wording; never keep two versions.
2. Raise the version and date at the top of each file you changed.
3. Add or adjust a test in `tests.json`.
4. Check and test:

```sh
node --experimental-strip-types mika/ciyclub/test.mjs --check     # lengths, money, tests; no API calls
ANTHROPIC_API_KEY=... node --experimental-strip-types mika/ciyclub/test.mjs     # all drafts; report in test-results/
```

5. After the pull request is merged, paste the new text into Settings → Mika on crm-staging.ciyclub.app, try a few drafts there, then do the same on live.

Sources of truth: packages from biznezpartners.com/ciyclub; learning pathway from ciyclubedu.com; centres, programmes and parent FAQs from ciyclub.com.my; partner support and steps from the Malaysia Business Preview 2027 deck. Prices, fees and grants stay with Ms. Rosy and the directors.
