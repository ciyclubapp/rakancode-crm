# 0014 Lead colours

23 December 2026. Approved by the Director from a mockup.

Every lead has one status, worked out when a screen is opened (`packages/core/src/leadColours.ts`), never stored or set by hand.

| Status | Colour | When |
|---|---|---|
| Late in response | red | New or waiting for us longer than the brand's limit (CIY.Club: 3 working hours), or no follow-up for 3 working days |
| Require action now | yellow | The lead wrote last, or a hand-off is waiting for a person |
| New | blue | Nobody, Mika included, has contacted them |
| Actively following up | green | A person or Mika followed up last |
| Win / Not success | turquoise / black | Won / lost |

- **Follow-up** by a person is a WhatsApp message (CRM or phone), a note they wrote, or a stage they moved, because calls aren't recorded otherwise. Notes the CRM writes itself (`auto`) don't count.
- **A hand-off** from Mika stays yellow until a person follows up, although Mika's closing line came after it.
- **Tags** say who has the lead: "With Mika" (she wrote last and would answer by herself), "Mika handed over", "KIV". Mika is never an owner, so each lead is counted once and a person stays responsible. KIV leads stay green and never turn red.
- **Working time** is per brand: hours, days and holidays, in the brand's time zone (Settings → Lead colours).
- **Who sees what** is unchanged (`leadScope`). On Team & roles, only people who see all leads get everyone's bar.
- Won and lost leads stay in "By person" and the bars for 30 days.
