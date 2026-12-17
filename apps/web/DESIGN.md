---
name: LeeTKOB
description: A C++ lab judge where a person confirms every deduction against the evidence lines.
colors:
  forest-header: '#123f39'
  gate-green: '#176a53'
  gate-green-pressed: '#0c5742'
  seafoam-mark: '#70c6a8'
  eyebrow-green: '#397965'
  mist-ground: '#f2f5f4'
  paper: '#ffffff'
  ink: '#1c2830'
  field-ink: '#172821'
  label-ink: '#354941'
  muted-moss: '#61716c'
  meta-moss: '#687b72'
  hairline: '#e0e8e4'
  list-rule: '#e5eeea'
  field-border: '#becfc6'
  quiet-border: '#93c5b5'
  secondary-wash: '#e7f2ed'
  secondary-wash-hover: '#cfe5da'
  secondary-ink: '#175641'
  list-wash: '#f3f7f5'
  list-wash-selected: '#dcefe7'
  list-ink: '#24483b'
  error-ink: '#812c2c'
  error-wash: '#fff0ef'
  notice-ink: '#205d43'
  notice-wash: '#e2f5e9'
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
    backgroundColor: '{colors.gate-green}'
    textColor: '{colors.paper}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  button-primary-hover:
    backgroundColor: '{colors.gate-green-pressed}'
  button-secondary:
    backgroundColor: '{colors.secondary-wash}'
    textColor: '{colors.secondary-ink}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  button-secondary-hover:
    backgroundColor: '{colors.secondary-wash-hover}'
  button-quiet:
    textColor: '{colors.paper}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  button-quiet-hover:
    backgroundColor: '{colors.gate-green-pressed}'
  class-button:
    backgroundColor: '{colors.list-wash}'
    textColor: '{colors.list-ink}'
    rounded: '{rounded.control}'
    padding: '0.7rem 1rem'
  class-button-selected:
    backgroundColor: '{colors.list-wash-selected}'
    textColor: '{colors.forest-header}'
  card:
    backgroundColor: '{colors.paper}'
    rounded: '{rounded.card}'
    padding: '{spacing.card}'
  input:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.field-ink}'
    rounded: '{rounded.control}'
    padding: '{spacing.control}'
  header:
    backgroundColor: '{colors.forest-header}'
    textColor: '{colors.paper}'
  notice:
    backgroundColor: '{colors.notice-wash}'
    textColor: '{colors.notice-ink}'
    rounded: '{rounded.control}'
    padding: '0.8rem'
  error:
    backgroundColor: '{colors.error-wash}'
    textColor: '{colors.error-ink}'
    rounded: '{rounded.control}'
    padding: '0.8rem'
---

# Design System: LeeTKOB

## Overview

**Creative North Star: "The Evidence Desk"**

LeeTKOB is a desk where a deduction is never shown on its own. The checker proposes, the TA confirms against numbered code lines, and only then does a student see a mark. The interface should feel like that desk: calm, plain and exact, with the decision and its evidence side by side and nothing competing for attention. It is a working tool used by three roles in three windows, often shared over a video call at 1280 px, so legibility and a clear "who am I, what state is this in" matter more than character.

Colour is deliberately narrow: one family of greens on a pale mist ground, with a single deep forest band at the top that tells every window it is LeeTKOB. Green carries action and confirmation; the only other hues are the red and green of error and notice messages. Depth comes from white cards with a hairline border on the mist ground, not from shadows.

We reject the look of a generic AI dashboard: no purple or blue gradients, no gradient text, no glass panels, no stat-card grids, no emoji as icons, and no decorative illustration. Nothing on the screen should look like it scores the student before a person has decided.

**Key Characteristics:**

- One deep forest header band; everything below sits on a pale mist ground.
- White cards with a 1px hairline border, flat, grouped in a sidebar-plus-content grid.
- A single green for every primary action; washed greens for secondary actions and list selection.
- System UI type at a modest scale; code and evidence in the browser's monospace.
- State should be written in words, never carried by colour alone. Today most states still appear as raw codes (`queued`, `AC`, `unsure · guardrail`); new work replaces them, never adds more.

## Colors

A restrained green-on-mist palette where one saturated green means "act" and everything else stays quiet.

### Primary

- **Gate Green** (#176a53): every primary button (Sign in, Create lab, Save decision). White text on it reaches 6.5:1.
- **Gate Green Pressed** (#0c5742): hover state of primary buttons only.
- **Forest Header** (#123f39): the header band, the brand word on white, and the text of a selected class. White on it reaches 11.7:1.

### Secondary

- **Seafoam Mark** (#70c6a8): the "TKOB" half of the brand and, today, the focus ring. It reaches 5.8:1 on Forest Header but only 2.0:1 on white and 1.9:1 on mist. Two current uses break the rule below: the focus ring on white, and "TKOB" on the white sign-in sheet.
- **Eyebrow Green** (#397965): small section labels written in capitals, such as "YOUR WORKSPACE".
- **Secondary Wash** (#e7f2ed, hover #cfe5da) with **Secondary Ink** (#175641): secondary buttons such as Add constraint, Add test and View test verdicts.
- **List Wash** (#f3f7f5, selected #dcefe7) with **List Ink** (#24483b): the class list in the sidebar.

### Neutral

- **Mist Ground** (#f2f5f4): page background behind every card.
- **Paper** (#ffffff): cards, inputs and the sign-in sheet.
- **Ink** (#1c2830): default text; **Field Ink** (#172821) inside inputs; **Label Ink** (#354941) for form labels.
- **Muted Moss** (#61716c): paragraph text. **Meta Moss** (#687b72): small meta lines under list items. It is exactly 4.5:1 on white, the floor, so it falls short on the class list's washes (4.2:1 on List Wash, 3.8:1 when selected).
- **Hairline** (#e0e8e4) card borders and **List Rule** (#e5eeea) between lab rows.
- **Field Border** (#becfc6) around inputs and **Quiet Border** (#93c5b5) around the header's Sign out button.

### Status

- **Error** (#812c2c on #fff0ef) and **Notice** (#205d43 on #e2f5e9): the only non-green hues, used only for messages about the last action.

### Named Rules

**The One Action Green Rule.** Gate Green is reserved for the action that submits a form and changes data. A form has at most one Gate Green button; the others are secondary. A list of forms, such as the review queue with one Save decision per item, has one per item.

**The Seafoam Lives On Forest Rule.** Seafoam Mark is a light colour for the dark header. On white or mist it fails contrast (about 2:1), so it must not carry text, borders or focus rings there.

## Typography

**Body Font:** the platform UI font (`system-ui, sans-serif`), chosen so Vietnamese diacritics render with the operating system's own glyphs and nothing loads over the network. **Mono:** the browser's default monospace inside `pre`, used for test input, expected output and numbered evidence lines.

### Hierarchy

Heading weights are the browser's bold default for `h1`–`h3`; the stylesheet sets only their sizes.

- **Display** (`h1`, 700, 2.2rem, tracking -0.04em): one per screen, the greeting or page title.
- **Headline** (`h2`, 700, 1.2rem): card titles such as Classes, Select a class, Submit a solution, Review queue.
- **Title** (`h3`, 700, 1rem): a subsection inside a card (Labs, New lab, Constraints, Hidden test cases) and the title of a review item. Lab names in the list are bold body text.
- **Body** (400, 1rem, line-height 1.5, Muted Moss): explanatory paragraphs and lab statements.
- **Label** (600, 0.9rem, Label Ink): every form label, stacked above its control.
- **Meta** (400, 0.8rem, Meta Moss): ids, dates and counts under a list item.
- **Eyebrow** (700, 0.75rem, tracking 0.14em, Eyebrow Green, text written in capitals): a short section label above the display line.
- **Brand** (800, 1.15rem, tracking 0.08em): "LEE" plus "TKOB" in Seafoam, in the header and on the sign-in sheet.

## Layout

Content is centred in a 1200px column with 2rem top, 1.5rem side and 4rem bottom padding; the header band spans the full width and keeps its content within a 1200px span, so the brand sits about 1.5rem left of the main content. Signed-in screens use a two-column grid: a sidebar of 220–300px for classes and a flexible content column, 1.25rem apart, aligned to the top. Inside cards, a vertical stack with a 1rem gap holds forms and lists. Below 720px the grid collapses to one column and page padding becomes 1.5rem top and 1rem sides; mobile is not a target yet.

## Elevation & Depth

Flat. Cards sit on the mist ground and are separated by a 1px hairline border and the change from mist to white, not by shadow.

**Shadow Vocabulary**

- `0 12px 40px #123f3912`: the sign-in sheet only, the one surface that stands alone on an empty page.

**The Flat Desk Rule.** Cards, lists and the review queue never cast shadows. A shadow is allowed only on a surface that floats with nothing around it.

## Shapes

Three radii: 0.4rem for controls and message boxes, 0.8rem for cards, 1rem for the sign-in sheet. Borders are 1px and pale. Evidence and test data wrap instead of scrolling sideways (`white-space: pre-wrap`, `overflow-wrap: anywhere`).

## Components

### Buttons

Solid and compact, one weight (700) for every label.

- **Primary:** Gate Green with white text, 0.7rem by 1rem, 0.4rem radius; hover Gate Green Pressed. Disabled buttons drop to 50% opacity with a not-allowed cursor.
- **Secondary:** Secondary Wash with Secondary Ink; hover the darker wash. Used for actions that add or toggle within a form.
- **Quiet:** transparent with a Quiet Border and the white text every button has; on hover it fills with Gate Green Pressed like a primary button. It exists only on the forest header (Sign out).
- **Focus:** a 3px outline 2px outside the control, today in Seafoam Mark.

### Class list

Full-width, left-aligned buttons in List Wash, showing the class code with the class name as a meta line below. The selected class takes the darker list wash and Forest Header text, which differs from the resting wash by only 1.1:1. Known defect: hovering the selected class lets the primary hover (#0c5742) win over the selected wash, leaving Forest Header text on it at 1.4:1.

### Cards

White, 1px Hairline border, 0.8rem radius, 1.4rem padding. A card should hold one task: a form, a list of labs, the review queue, or a member form. Today the TA's class card holds both the lab list and the New lab form.

### Inputs

Full width, 0.7rem padding, Field Border, 0.4rem radius, Field Ink text on white. Every input sits inside a `label` that stacks the caption above it with a 0.35rem gap.

### Messages

Error and notice boxes share a 0.4rem radius and 0.8rem padding, coloured by status. They report the outcome of the last action.

### Header

Full-width Forest Header band, brand on the left, role and Sign out on the right.

## Do's and Don'ts

### Do:

- **Do** use Gate Green (#176a53) for the one action in a form that changes data, and Secondary Wash (#e7f2ed) for the others.
- **Do** keep cards flat: white, 1px Hairline (#e0e8e4) border, 0.8rem radius, no shadow.
- **Do** write every new state as a word a person would say (for example "Compile error", "Not reviewed"); colour may support it, never replace it.
- **Do** show code and evidence in `pre` with numbered lines, wrapped, never cropped.
- **Do** check small text against its real background: Meta Moss (#687b72) is exactly 4.5:1 on white and below that on any wash.
- **Do** keep the label above every input, inside the same `label` element.

### Don't:

- **Don't** put Seafoam Mark (#70c6a8) on white or mist for text, borders or focus rings; it measures 2.0:1 on white and 1.9:1 on mist.
- **Don't** add a gradient, glass panel, glow, stat-card grid, emoji icon or illustration.
- **Don't** add a webfont; Vietnamese text must render with the system font.
- **Don't** add a shadow to a card, list or the review queue; only the stand-alone sign-in sheet has one.
- **Don't** introduce a second accent hue; red and green exist only for error and notice messages.
- **Don't** add a new raw code (`AC`, `CE`, `unsure · guardrail`) as the only label for a state; the existing ones are to be replaced.
