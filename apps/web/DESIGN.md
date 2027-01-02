---
name: LeeTKOB
description: A C++ lab judge where a person confirms every deduction against the evidence lines.
colors:
  header: '#312e81'
  on-header: '#ffffff'
  header-muted: '#dfdef6'
  header-line: '#5d5aa6'
  header-hover: '#433fa0'
  brand-mark: '#a9a7d8'
  action: '#3a34a0'
  action-hover: '#2b2778'
  on-action: '#ffffff'
  page: '#eceef7'
  card: '#ffffff'
  code: '#f4f5fb'
  ink: '#1c1b3a'
  label: '#3d3f5c'
  muted: '#555770'
  line: '#d8daea'
  field-line: '#777a99'
  soft: '#dcdff5'
  soft-hover: '#c9cdec'
  soft-ink: '#2b2778'
  ok: '#bfe2c9'
  ok-ink: '#14462a'
  waiting: '#f6dc90'
  waiting-ink: '#4a3200'
  error: '#f3c0c7'
  error-ink: '#7d1830'
  idle: '#e6e7ef'
typography:
  display:
    fontFamily: "'Source Serif 4', Georgia, serif"
    fontSize: '3.25rem'
    fontWeight: 600
    letterSpacing: '-0.015em'
  mark:
    fontFamily: "'Source Serif 4', Georgia, serif"
    fontSize: '4.75rem'
    fontWeight: 600
  headline:
    fontFamily: "'Source Serif 4', Georgia, serif"
    fontSize: '1.875rem'
    fontWeight: 600
  title:
    fontFamily: "'Source Serif 4', Georgia, serif"
    fontSize: '1.3125rem'
    fontWeight: 600
  body:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '1rem'
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: 'system-ui, sans-serif'
    fontSize: '0.9375rem'
    fontWeight: 600
  code:
    fontFamily: 'ui-monospace, Consolas, monospace'
    fontSize: '0.9375rem'
    fontWeight: 400
rounded:
  highlight: '2px'
  control: '4px'
spacing:
  hairline-gap: '0.35rem'
  stack: '1rem'
  column-gap: '1.25rem'
  card: '2rem'
  page: '2rem'
components:
  button-primary:
    backgroundColor: '{colors.action}'
    textColor: '{colors.card}'
    rounded: '{rounded.control}'
    padding: '0.4rem 1.1rem'
  button-primary-hover:
    backgroundColor: '{colors.action-hover}'
  button-secondary:
    backgroundColor: '{colors.card}'
    textColor: '{colors.action}'
    rounded: '{rounded.control}'
    padding: '0.4rem 1.1rem'
  button-secondary-hover:
    backgroundColor: '{colors.code}'
  button-quiet:
    textColor: '{colors.card}'
    rounded: '{rounded.control}'
    padding: '0.4rem 1.1rem'
  button-quiet-hover:
    backgroundColor: '{colors.header-hover}'
  class-button:
    textColor: '{colors.on-header}'
    rounded: '{rounded.control}'
    padding: '0.5rem 0.9rem'
  class-button-selected:
    backgroundColor: '{colors.card}'
    textColor: '{colors.ink}'
  highlight:
    backgroundColor: '{colors.waiting}'
    textColor: '{colors.ink}'
    rounded: '{rounded.highlight}'
  card:
    backgroundColor: '{colors.card}'
    padding: '{spacing.card}'
  input:
    backgroundColor: '{colors.card}'
    textColor: '{colors.ink}'
    rounded: '{rounded.control}'
    padding: '0.45rem 0.65rem'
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

Hướng đã chọn: A, "The Marked Page", the calmer version, 2027-01-01.

## Overview

**Creative North Star: "The Marked Page"**

A TA who grades on paper runs a highlighter over the line that breaks the rule. LeeTKOB does the same on the screen: the checker proposes, the TA confirms against numbered lines of code, and only then does a student see a mark. The highlight is the one thing a person should remember, and it is always information: this line is the evidence, this verdict still waits, this much was deducted.

The people who use it all day are teaching assistants, many of them over thirty, at work. The first version of this direction had slanted strokes and animation, and was turned down as childish. So the highlight is flat and straight, the type is a book serif, and nothing moves.

An indigo slab covers the top of every page and says in one large line what waits for this person. Below it lies a white sheet, joined to the tab that is open. Depth comes from thin rules and white on a pale ground, not from shadows.

We reject the look of a generic AI dashboard: no gradients, no gradient text, no glass panels, no grid of rounded cards, no cards inside cards, no pill badges, no spaced capitals as labels, no emoji as icons and no decorative illustration. Nothing on the screen should look like it scores the student before a person has decided.

**Key Characteristics:**

- One indigo slab with the brand, the large line, the classes and the page tabs; one white sheet below it.
- A flat highlight for state, in four tones, always under or next to the words that say the state.
- A serif for what is read first, the system font for what is worked with, monospace for code.
- One solid indigo button per form; the others are outlined.
- State is written in words, never carried by colour alone. New work never adds a raw code such as `AC` as the only label.

## The Highlight

The highlight is a plain background behind words or a line of code, with straight ends and a 2px radius. On a text that wraps, each line gets its own (`box-decoration-break: clone`). Its text is Ink.

| Tone   | Variable    | Says                            | Where                                                                                                                                        |
| ------ | ----------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Yellow | `--waiting` | A person still has to act       | the number in the large line, a count on a tab, "n not reviewed", a pending verdict or appeal, the evidence of a verdict that waits for a TA |
| Rose   | `--error`   | This breaks a rule, or is wrong | the evidence and the decision of a confirmed violation, the points deducted                                                                  |
| Green  | `--ok`      | Accepted, or passed             | an accepted result, a pass                                                                                                                   |
| Grey   | `--idle`    | Nothing to do                   | a rejected proposal, "Not published", "Closed", "Not submitted"                                                                              |

While a verdict waits for a TA, its evidence is yellow, because rose would say that the student is already wrong. A verdict outside the review queue has no tone: its evidence is grey, and only a line of code that the TA selects there is yellow.

Indigo tint (`--soft`) is not a highlight. It marks a choice the user made, such as a chosen entry of a list, and the Open label of a lab. A selected line of code has the highlight.

**The Never Alone Rule.** The tones are pale: on white they reach only 1.2 to 1.6 to 1. A highlight therefore never replaces the word. Remove all four colours and the page must still say everything.

**The Evidence Rule.** In code, only the lines that a verdict cites are highlighted. A page with half of its lines in colour shows nothing.

## Colors

Every colour is a variable in `:root` of `src/style.css` and is used by its name. `src/colors.test.ts` checks that, and that each pair of text and background reaches 4.5:1. The indigo is the one the team chose in December 2026.

### Action and place

- **Action** (`--action`, hover `--action-hover`): primary buttons, the outline and text of secondary ones, and the focus ring.
- **Header** (`--header`, text `--on-header`): the slab at the top of a page and of a dialog. **Header muted** (`--header-muted`) for its small text, **Header line** (`--header-line`) for its rule, **Header hover** (`--header-hover`) for a control under the pointer.
- **Brand mark** (`--brand-mark`): the border of a button on the slab and its focus ring, on the slab only.
- **Soft** (`--soft`, text `--soft-ink`): a chosen entry of a list, and a label that is not a result: a lab that is not closed, or a submission without a result (Queued, Judging, Judged, Could not be judged).

### Neutral

- **Page** (`--page`) behind the sheet, **Card** (`--card`) for sheets and inputs, **Code** (`--code`) behind the submitted code.
- **Ink** (`--ink`) for text, **Label** (`--label`) for form labels and line numbers, **Muted** (`--muted`) for paragraphs and small lines.
- **Line** (`--line`) for borders and rules, **Ink** for the one strong rule under the head of a table, **Field line** (`--field-line`) around inputs, at least 3:1 on white.

### State

The four tones of the highlight. **Ok** also carries the message that an action worked, and **Error** the message that it failed, with `--ok-ink` and `--error-ink` as their text.

### Named Rules

**The One Meaning Rule.** Do not use a state colour for an action, or the action colour for a state. The words always say the state; the colour only supports them.

**The One Action Rule.** A form has at most one button in the action colour; the others are secondary. A list of forms, such as the review queue with one Save decision per item, has one per item.

**The Brand Mark Stays On The Header Rule.** It is a light colour for a dark slab. On white it cannot be read.

## Typography

**Titles:** Source Serif 4, served from `src/fonts` with the app, in the Latin and Vietnamese subsets (65 KB, SIL Open Font License; the licence is beside the files). It was made for reading on a screen, it has every Vietnamese letter, and it looks like a book instead of a dashboard. **Work:** the platform UI font (`system-ui`), for forms, tables and everything that is scanned. **Code:** `ui-monospace, Consolas, monospace`, for code, test data and evidence lines.

The content security policy of the deployment allows only files from our own host, so a font from a CDN would be blocked. While the font loads, the page shows Georgia (`font-display: swap`).

### Hierarchy

- **Display** (serif, 600, up to 3.25rem, line-height 1.2): the large line on the slab, one per screen. It is about three times the body text, because it answers the first question of every visit: is there something for me to do?
- **Mark** (serif, 600, up to 4.75rem): a published mark, only on the page of the student it belongs to.
- **Headline** (`h2`, serif, 600, 1.875rem): the title of a sheet or a dialog.
- **Title** (`h3`, serif, 600, 1.3125rem): a constraint under review, a section of a dialog. A lab title in a table is 1.25rem.
- **Body** (400, 1rem, line-height 1.5): paragraphs, statements, table values. A paragraph stops at 64 characters; the bar of a message takes the width of its sheet.
- **Label** (600, 0.9375rem, Label): the caption above a control, the head of a column.
- **Small** (0.875rem at least, Muted): ids, dates and counts.

Three weights: 400, 600 and, for the brand and the number of a selected code line, 700. No spaced capitals.

## Layout

Content is centred in a 1200px column; the slab spans the full width and keeps its content in the same column. The slab has the brand and the account in one row, then the large line with the classes beside it, then the page tabs. The sheet starts right under the tabs. The administrator has a two-column grid: a sidebar of 220–300px for classes and a flexible content column, 1.25rem apart. In the review queue the submitted code is on the left and the decision in a panel of 22rem on the right, which stays in view while the code scrolls. Inside a sheet, a vertical stack with a 1rem gap holds forms and lists. The review grid becomes one column at 1000px, the others at 720px. At 720px the sheet also touches the sides of the screen and its padding becomes 1rem. The numbers of the large line keep their place while they load, so that the page does not jump.

## Elevation & Depth

Flat. The sheet lies on the pale ground, separated by a 1px border and the change to white, not by shadow.

**The Flat Desk Rule.** Sheets, panels, lists and highlights never cast shadows. Only the list of a lab picker, which opens over other content, has one.

## Shapes

Two radii: 2px for a highlight and a label, 4px for controls, panels and dialogs; the band of a decision has 3px on its top corners. A sheet has square corners. Borders are 1px, and 2px only around the selected class of the administrator and for the Ink rules under a table head, under the pressed view and between two verdicts. Evidence and test data wrap instead of scrolling sideways (`white-space: pre-wrap`, `overflow-wrap: anywhere`).

## Components

### Buttons

Compact, one weight (600) for every label, at least 2.6rem high.

- **Primary:** Action with white text; hover Action hover. A disabled button is grey, with a not-allowed cursor.
- **Secondary:** Card with Action text and a 1px Action border; hover Code. Used for actions that open, add or toggle.
- **Quiet:** transparent with a Brand mark border and white text; hover Header hover. It exists only on the slab (Sign out).
- **Focus:** a 3px outline 2px outside the control, in Action; on the slab in Brand mark, because Action is too dark there.

### Class list

Left-aligned buttons that show the class code with the class name as a small line below: in a row on the slab, and full-width in the administrator's sidebar. On the slab the selected class is white with Ink text; in the sidebar it takes Soft and a 2px Action border on all four sides, so it does not depend on the background alone.

### Page links

Links with an address such as `#review`, drawn as tabs on the slab. The current one is white and joined to the sheet. A count of waiting work follows the name in yellow; `!` means that the list could not load.

### Views

Two secondary buttons above the review page switch between the queue and all submissions. The pressed one has Ink text and a 2px Ink line below; the other is Muted.

### Tables

The labs, the review queue and the appeals are tables: a name in the serif on the left, short values under their column names, and one outlined "Open" button on the right. A strong rule closes the head. Above the table stand one search field and one filter per column, with the number of rows found; ten rows make a page. A phone hides the columns that the details repeat.

A long name breaks over more lines, and a long constraint is cut to one line, so a table never leaves its sheet. "My submissions" has rows of the same kind without column names: the state on the left, the lab and its time in the middle, the button on the right.

An open review lab or appeal takes the place of the table, with a bare arrow button to go back. A lab opens in a dialog instead, because it is read and not worked on.

### Dialogs

A slab with the title, and on white what it is about, over `--backdrop`. The buttons stay in reach at the bottom while the content scrolls. Closing one keeps what was typed.

### Sheets

White, 1px Line border, no radius, 1.75rem padding above and 2rem on the other sides. A sheet holds one page: the labs, the review queue, the appeals or the students. A sheet or a panel is never inside another sheet with its own border, except the decision panel of a review.

### Decision panel

A 1px Field line border and a band at the top in the tone of the state: yellow while the verdict waits, then the tone of the decision. The band carries the title of the form, such as "Your decision"; the words of the state are in the label at the top of the verdict. The TA answer to an appeal has the same panel: its band is yellow while the appeal is pending, grey when it was rejected and green when it was accepted. The form is below the band.

### Inputs

Full width, Field line border, 4px radius, Ink text on white, as high as a button. Every input sits inside a `label` that stacks the caption above it with a 0.35rem gap. The search field and filters of a table are the exception: they name themselves in the field and have an `aria-label`.

### Messages

Error and notice boxes share a 4px radius, coloured by status. They report the outcome of the last action.

### Slab

Row one: the brand, the name of the workspace, the account and Sign out. Row two: the large line and the classes. The large line names the work that waits and highlights its number, such as "5 verdicts to review". With nothing waiting it says so; while the number is unknown it does not guess one.

## Do's and Don'ts

### Do:

- **Do** use Action for the one button in a form that changes data, and an outlined button for the others.
- **Do** add a new colour as a named variable, with its pair in `colors.test.ts`.
- **Do** keep sheets flat: white, 1px Line border, square corners, no shadow.
- **Do** put the state in words next to every highlight.
- **Do** write every new state as a word a person would say (for example "Compile error", "Not reviewed"); colour may support it, never replace it.
- **Do** show code with numbered lines, wrapped, never cropped sideways.
- **Do** keep the label above every input of a form, inside the same `label` element.

### Don't:

- **Don't** put the brand mark on white or on the page background.
- **Don't** add a gradient, glass panel, glow, grid of cards, pill badge, emoji icon or illustration.
- **Don't** slant, animate or roughen the highlight, and don't use it for decoration.
- **Don't** load a font or any other file from another host, and don't add a second webfont.
- **Don't** use the serif for a form, a button or a table value; the name of a lab is a title, not a value.
- **Don't** add a shadow to a sheet, a panel or a list.
- **Don't** introduce another hue; yellow, rose and green exist only for states.
- **Don't** add a new raw code (`AC`, `CE`, `unsure · guardrail`) as the only label for a state; the existing ones are to be replaced.
