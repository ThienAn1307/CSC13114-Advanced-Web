---
name: LeeTKOB
description: A C++ lab judge where a person confirms every deduction against the evidence lines.
colors:
  header: '#312e81'
  on-header: '#ffffff'
  brand-mark: '#a5b4fc'
  action: '#4f46e5'
  action-hover: '#4338ca'
  on-action: '#ffffff'
  page: '#eef2ff'
  card: '#ffffff'
  code: '#f5f7ff'
  ink: '#0f172a'
  label: '#334155'
  muted: '#475569'
  line: '#c7d2fe'
  field-line: '#64748b'
  soft: '#e0e7ff'
  soft-hover: '#c7d2fe'
  soft-ink: '#3730a3'
  ok: '#dcfce7'
  ok-ink: '#166534'
  waiting: '#fef3c7'
  waiting-ink: '#92400e'
  error: '#fee2e2'
  error-ink: '#991b1b'
typography:
  display:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '2.2rem'
    fontWeight: 700
    letterSpacing: '-0.04em'
  headline:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '1.2rem'
    fontWeight: 700
  title:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '1rem'
    fontWeight: 700
  body:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '1rem'
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '0.9rem'
    fontWeight: 600
  meta:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '0.8rem'
    fontWeight: 400
  eyebrow:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 700
    letterSpacing: '0.14em'
  brand:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '1.15rem'
    fontWeight: 800
    letterSpacing: '0.08em'
rounded:
  control: '0.4rem'
  card: '0.8rem'
  sheet: '1rem'
spacing:
  hairline-gap: '0.35rem'
  control: '0.7rem'
  stack: '1rem'
  column-gap: '1.25rem'
  card: '1.4rem'
  page: '2rem'
components:
  button-primary:
    backgroundColor: '{colors.action}'
    textColor: '{colors.card}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  button-primary-hover:
    backgroundColor: '{colors.action-hover}'
  button-secondary:
    backgroundColor: '{colors.soft}'
    textColor: '{colors.soft-ink}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  button-secondary-hover:
    backgroundColor: '{colors.soft-hover}'
  button-quiet:
    textColor: '{colors.card}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  button-quiet-hover:
    backgroundColor: '{colors.action-hover}'
  class-button:
    backgroundColor: '{colors.code}'
    textColor: '{colors.header}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  class-button-selected:
    backgroundColor: '{colors.soft}'
    textColor: '{colors.header}'
  card:
    backgroundColor: '{colors.card}'
    rounded: '{rounded.card}'
    padding: '{spacing.card}'
  input:
    backgroundColor: '{colors.card}'
    textColor: '{colors.ink}'
    rounded: '{rounded.control}'
    padding: '{spacing.control}'
  header:
    backgroundColor: '{colors.header}'
    textColor: '{colors.card}'
  notice:
    backgroundColor: '{colors.ok}'
    textColor: '{colors.ok-ink}'
    rounded: '{rounded.control}'
    padding: '0.8rem'
  error:
    backgroundColor: '{colors.error}'
    textColor: '{colors.error-ink}'
    rounded: '{rounded.control}'
    padding: '0.8rem'
---

# Design System: LeeTKOB

## Overview

**Creative North Star: "The Evidence Desk"**

LeeTKOB is a desk where a deduction is never shown on its own. The checker proposes, the TA confirms against numbered code lines, and only then does a student see a mark. The interface should feel like that desk: calm, plain and exact, with the decision and its evidence side by side and nothing competing for attention. It is a working tool used by three roles in three windows, often shared over a video call at 1280 px, so legibility and a clear "who am I, what state is this in" matter more than character.

Each hue has one meaning. Indigo acts and shows where you are, green means accepted or done, amber waits for a person, red is wrong. Until December 2026 green meant both "act" and "accepted", and a verdict that only waited for a TA looked like an error. A single deep indigo band at the top tells every window it is LeeTKOB. Depth comes from white cards with a hairline border on a pale ground, not from shadows.

We reject the look of a generic AI dashboard: no gradients, no gradient text, no glass panels, no stat-card grids, no emoji as icons, and no decorative illustration. Nothing on the screen should look like it scores the student before a person has decided.

**Key Characteristics:**

- One deep indigo header band; everything below sits on a pale indigo ground.
- White cards with a 1px hairline border, flat, one task per card.
- A single indigo for every primary action; a soft indigo for secondary actions and selection.
- System UI type at a modest scale; code and evidence in the browser's monospace.
- State should be written in words, never carried by colour alone. New work never adds a raw code such as `AC` as the only label.

## Colors

The palette starts from the indigo and green one of the `ui-ux-pro-max` skill, with amber added and some shades changed so that text is readable. Every colour is a variable in `:root` of `src/style.css` and is used by its name. `src/colors.test.ts` checks that, and that each pair of text and background reaches 4.5:1.

### Action and place

- **Action** (`--action`, hover `--action-hover`): primary buttons, the current page, the focus ring, and the mark on a chosen line of code.
- **Header** (`--header`, text `--on-header`): the header band, the brand word on white, and the name of the current page or class.
- **Brand mark** (`--brand-mark`): "TKOB", the border of Sign out and its focus ring, on the header only.
- **Soft** (`--soft`, hover `--soft-hover`, text `--soft-ink`): secondary buttons, the selected class, a chosen line of code, a count next to a page name, and a label that is not a result: an Open lab, or a submission without a result (Queued, Judging, Judged, Could not be judged).

### Neutral

- **Page** (`--page`) behind every card, **Card** (`--card`) for cards and inputs, **Code** (`--code`) behind the submitted code and a class that is not selected.
- **Ink** (`--ink`) for text, **Label** (`--label`) for form labels and line numbers, **Muted** (`--muted`) for paragraphs and small lines.
- **Line** (`--line`) for card borders and rules, **Field line** (`--field-line`) around inputs, at least 3:1 on white.

### State

- **Ok** (`--ok`, text `--ok-ink`): Accepted, and a message that an action worked.
- **Waiting** (`--waiting`, text `--waiting-ink`): a verdict without a TA decision.
- **Error** (`--error`, text `--error-ink`): a wrong result, and a message that an action failed.

### Named Rules

**The One Meaning Rule.** Do not use a state colour for an action, or the action colour for a state. The words always say the state; the colour only supports them.

**The One Action Rule.** A form has at most one button in the action colour; the others are secondary. A list of forms, such as the review queue with one Save decision per item, has one per item.

**The Brand Mark Stays On The Header Rule.** It is a light colour for a dark band. On white it cannot be read.

## Typography

**Body Font:** the platform UI font (`system-ui, sans-serif`), chosen so Vietnamese diacritics render with the operating system's own glyphs and nothing loads over the network. **Mono:** the browser's default monospace inside `pre`, used for test input, expected output and numbered evidence lines.

### Hierarchy

Heading weights are the browser's bold default for `h1`–`h3`; the stylesheet sets only their sizes.

- **Display** (`h1`, 700, 2.2rem, tracking -0.04em): one per screen, the greeting or page title.
- **Headline** (`h2`, 700, 1.2rem): card titles such as Classes, Select a class, Submit a solution, Review queue.
- **Title** (`h3`, 700, 1rem): a subsection inside a card (Labs, New lab, Constraints, Hidden test cases) and the title of a review item. Lab names in the list are bold body text.
- **Body** (400, 1rem, line-height 1.5, Muted): explanatory paragraphs and lab statements.
- **Label** (600, 0.9rem, Label): every form label, stacked above its control.
- **Meta** (400, 0.8rem, Muted): ids, dates and counts under a list item.
- **Eyebrow** (700, 0.75rem, tracking 0.14em, Action, text written in capitals): a short section label above the display line.
- **Brand** (800, 1.15rem, tracking 0.08em): "LEE" plus "TKOB" in the brand mark on the header, and in the action colour on the sign-in sheet.

## Layout

Content is centred in a 1200px column with 2rem top, 1.5rem side and 4rem bottom padding; the header band spans the full width and keeps its content within a 1200px span, so the brand sits about 1.5rem left of the main content. The TA and the student have a title with the classes beside it, a row of links to the pages, and one page below. The administrator has a two-column grid: a sidebar of 220–300px for classes and a flexible content column, 1.25rem apart. In the review queue the submitted code is beside the decision. Inside cards, a vertical stack with a 1rem gap holds forms and lists. Below 720px these grids collapse to one column and page padding becomes 1.5rem top and 1rem sides; mobile is not a target yet.

## Elevation & Depth

Flat. Cards sit on the pale ground and are separated by a 1px border and the change to white, not by shadow.

**Shadow Vocabulary**

- `0 12px 40px var(--shadow)`: the sign-in sheet only, the one surface that stands alone on an empty page.

**The Flat Desk Rule.** Cards, lists and the review queue never cast shadows. A shadow is allowed only on a surface that floats with nothing around it.

## Shapes

Three radii: 0.4rem for controls and message boxes, 0.8rem for cards, 1rem for the sign-in sheet. Borders are 1px and pale. Evidence and test data wrap instead of scrolling sideways (`white-space: pre-wrap`, `overflow-wrap: anywhere`).

## Components

### Buttons

Solid and compact, one weight (700) for every label.

- **Primary:** Action with white text, 0.7rem by 1rem, 0.4rem radius; hover Action hover. Disabled buttons drop to 50% opacity with a not-allowed cursor.
- **Secondary:** Soft with Soft ink; hover Soft hover. Used for actions that add or toggle within a form.
- **Quiet:** transparent with a Brand mark border and white text; on hover it fills like a primary button. It exists only on the header (Sign out).
- **Focus:** a 3px outline 2px outside the control, in Action; on the header in Brand mark, because Action is too dark there.

### Class list

Left-aligned buttons that show the class code with the class name as a small line below: in a row beside the title, and full-width in the administrator's sidebar. The selected class takes Soft and a 4px Action edge, so it does not depend on the background alone.

### Page links

Links with an address such as `#review`. The current one has Header text and a 3px Action line below. A count of waiting work follows the name; `!` means that the list could not load.

### Views

Two secondary buttons above the review page switch between the queue and all submissions. The pressed one keeps Soft and takes a 3px Action line below, like a page link; the other is on Card.

### Tables

The labs, the review queue and the appeals are tables: a bold name on the left, short values centred under their column names, and one Soft "Open" button on the right. Above the table stand one search field and one filter per column, with the number of rows found; ten rows make a page. A phone hides the columns that the details repeat.

An open review lab or appeal takes the place of the table, with a bare arrow button to go back. A lab opens in a dialog instead, because it is read and not worked on.

### Dialogs

Card with a 1px Line border and 1rem radius, over `--backdrop`. The buttons stay in reach at the bottom while the content scrolls. Closing one keeps what was typed.

### Cards

White, 1px Line border, 0.8rem radius, 1.4rem padding. A card should hold one task: a form, a list of labs, the review queue, or a member form.

### Inputs

Full width, 0.7rem padding, Field line border, 0.4rem radius, Ink text on white. Every input sits inside a `label` that stacks the caption above it with a 0.35rem gap. The search field and filters of a table are the exception: they name themselves in the field and have an `aria-label`.

### Messages

Error and notice boxes share a 0.4rem radius and 0.8rem padding, coloured by status. They report the outcome of the last action.

### Header

Full-width Header band, brand on the left, role and Sign out on the right.

## Do's and Don'ts

### Do:

- **Do** use Action for the one button in a form that changes data, and Soft for the others.
- **Do** add a new colour as a named variable, with its pair in `colors.test.ts`.
- **Do** keep cards flat: white, 1px Line border, 0.8rem radius, no shadow.
- **Do** write every new state as a word a person would say (for example "Compile error", "Not reviewed"); colour may support it, never replace it.
- **Do** show code with numbered lines, wrapped, never cropped sideways.
- **Do** keep the label above every input of a form, inside the same `label` element.

### Don't:

- **Don't** put the brand mark on white or on the page background.
- **Don't** add a gradient, glass panel, glow, stat-card grid, emoji icon or illustration.
- **Don't** add a webfont; Vietnamese text must render with the system font.
- **Don't** add a shadow to a card, list or the review queue; only the stand-alone sign-in sheet has one.
- **Don't** introduce another hue; green, amber and red exist only for states.
- **Don't** add a new raw code (`AC`, `CE`, `unsure · guardrail`) as the only label for a state; the existing ones are to be replaced.
