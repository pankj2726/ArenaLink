# UI

## 1. Direction

Warm brutalism. The palette is inspired by the look of Anthropic's public interfaces: warm ivory paper, near-black ink, one clay accent, and an editorial serif. The structure is brutalist: heavy ink borders, square corners, hard offset shadows, no gradients and no blur. It uses no Anthropic or Arena logos or brand assets.

## 2. Tokens

| Token | Value | Use | Contrast |
|---|---|---|---|
| paper | #F3EFE6 | page background | base |
| surface | #FBF9F4 | cards, inputs, sheets | base |
| ink | #161513 | text, borders, shadows | 15.9:1 on paper |
| ink-muted | #5E5A52 | secondary text | 6.0:1 on paper |
| clay | #A8481F | primary action, focus, active tab | 5.1:1 on paper; white on clay 5.8:1 |
| moss | #2F6B3F | saved, success | 5.6:1 on paper |
| brick | #8E1F1F | revoke, destructive | 7.7:1 on paper |

Dark mode is a later addition. Measure its contrast before shipping it.

Typography: Newsreader for headings (weights 500), Schibsted Grotesk for body and controls (400 and 600), JetBrains Mono for IDs, masked keys and numbers. Self-host the font files in src/arenalink/ui/static/fonts/, and check each family's licence before shipping. Scale: 13, 15, 17, 21, 27, 36 pixels.

```css
:root {
  --paper: #F3EFE6; --surface: #FBF9F4; --ink: #161513; --ink-muted: #5E5A52;
  --clay: #A8481F; --moss: #2F6B3F; --brick: #8E1F1F;
  --line: 2px solid var(--ink);
  --shadow: 4px 4px 0 var(--ink);
  --shadow-pressed: 2px 2px 0 var(--ink);
  --radius: 0;
  --touch: 44px;
}
```

Spacing on a 4-point grid: 4, 8, 12, 16, 24, 32, 48. Breakpoints: phone 360 to 599, tablet 600 to 959, desktop 960 and up.

## 3. Screens

| Screen | Purpose | Primary action |
|---|---|---|
| Unlock | Owner passphrase | Unlock |
| Home | Gateway status, providers, last usage | Open Direct |
| Direct | Conversations, prompt library, notes | New conversation |
| Battle | Two answers, vote, leaderboard | Vote A or B |
| Import | Paste text from arena.ai with a source label | Save import |
| Keys | Providers and connections | Add connection |
| Clients | Client tokens and scopes | Create client |
| Sync | Charter, sign-in, last sync, delete my summaries | Sync now |
| Settings | Host (read-only, 127.0.0.1), export, backup | Export |

Import and Battle carry the line: ArenaLink does not read or send anything to arena.ai.

## 4. Components

- Primary button: clay fill, white text, 2px ink border, 4px shadow. Pressed: shadow 2px, element moved 2px. Focus: 3px clay outline with 2px offset.
- Card: surface, 2px ink border, 4px shadow, 16px padding. No nested cards.
- Input: surface, 2px ink border, label above, hint below, error below in brick with the fix.
- Chip: square, 1px ink border, text always present. Colour is never the only signal.
- Sheet: used for the charter, confirmations and one-time token display.

## 5. Copy

- Buttons are verbs: Save import, Revoke token, Create client.
- Errors say what happened and what to do. No apologies. Never "oops".
- Examples: "Passphrase did not match. Try again." "Gateway is not running. Start it from Settings." "Copy the client token now. It will not be shown again."

## 6. Motion

One moment only: the battle reveal. After a vote, A and B change to the revealed sources within about 600 milliseconds. Press feedback is instant. There are no hover animations and no page-load effects. With reduced motion, the reveal shows at once.

## 7. Accessibility

- Text contrast at least 4.5:1; components at least 3:1.
- Touch targets at least 44 by 44 pixels.
- Visible focus on every control.
- Works at 200 percent text size on a phone without sideways scrolling, except data tables, which scroll in their own container.
- Every form field has a label. Errors are announced.
- Full keyboard use on desktop, with a visible tab order and focus trapped in sheets.
