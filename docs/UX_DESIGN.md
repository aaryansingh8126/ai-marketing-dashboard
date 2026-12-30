# UX and design

## Who it is for

| Person | First question | First page |
| --- | --- | --- |
| Founder | Are we making money today? | Today |
| Performance marketer | Where is money wasted? | Leaks, Campaigns |
| Creative strategist | What should we make next? | Creative |
| Agency lead | Which client needs me? | Brand menu, Projects |

## Structure

Eight sections, in the order of the working day: Today, Performance, Creative, Store, Growth, Work, Insight, Setup. Only the open section shows its pages. "Jump to" (Ctrl K or ⌘ K) reaches any page.

## Wireframes

Frame, used by every page:

```
+-----------+------------------------------------------------+
| Growth OS | Brand v        Dates v    Approvals  Alerts  K |
|           +------------------------------------------------+
| Today     | Page title                        [One action] |
| Performan.| One sentence that says what the page is for    |
|  Dashboard|                                                |
|  Channels | Content                                        |
| Creative  |                                                |
| Store     |                                                |
| ...       |                                                |
| Person    |                                                |
+-----------+------------------------------------------------+
```

Today:

```
What is happening in my business today?   [Run Full Marketing Audit]
| Revenue | Ad spend | ROAS | Orders | CAC | Profit |
Brief: three or four sentences built from the figures
| Biggest leak           | Biggest opportunity       |
Do these first
 1  Action   why   money at stake   [Open data] [Add task]
```

Analysis page (Leaks, Campaigns, Stock and others):

```
Summary strip:  figure | figure | figure
Filter   Sort
| Item | Label | Figures ......... | What to do |
Row opens the evidence behind it
```

Studio page (Production, Copy, Personas):

```
Tabs: Board | Matrix | List                     [New test matrix]
| Idea | Brief | Script | Design | Review | Approved | ... |
```

Phone: the sidebar becomes a menu, figures sit two in a row, and wide tables scroll inside their own box.

## Look

| Part | Value |
| --- | --- |
| Type | IBM Plex Sans; IBM Plex Sans Condensed for labels and table figures |
| Page, surface | `#f4f5f2`, white |
| Text, second text, lines | `#16191d`, `#59616c`, `#daddd7` |
| Main action | Navy `#1b2a41` |
| Place marker | Marigold `#e8a317`, only for where you are |
| Chart series, fixed order | `#1d63b8`, `#e07020`, `#129070` |
| Corners | 3 to 4 px |

## Rules

- No gradients, glow, robot icons or large round cards. Lines and spacing make the order.
- One main action per page.
- Every figure says where it comes from or opens its data.
- "Not available" is written out, with the step that would make it available.
- Status is always a word, never colour alone.
- One axis per chart, a legend for two or more series, and a table view.
- Buttons say what happens: "Request a pause", not "Submit".
