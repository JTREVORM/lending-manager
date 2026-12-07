# Lending Manager — the manuals

Nine documents, written for the people who use the system rather than for the people who built
it. No system vocabulary, no screen names that nobody says out loud, no instruction that
assumes you already know where something is.

| | Document | Who reads it | When |
| --- | --- | --- | --- |
| **D6** | [Opening a business](D6-opening-a-business.md) | whoever sets the system up | once, on the first day |
| **D1** | [Owner and Administrator](D1-owner-administrator.md) | the business owner | kept open on the desk |
| **D2** | [Manager](D2-manager.md) | branch and operations managers | kept open on the desk |
| **D3** | [At the counter](D3-counter.md) | the Secretary/Treasurer | kept open on the desk |
| **D4** | [Your account — a guide for customers](D4-customer-guide.md) | an ordinary customer | read once, handed over at registration |
| **D5** | [Your membership — a guide for members](D5-member-guide.md) | a registered member | read once, handed over at enrolment |
| **D7** | [Staff training checklist](D7-staff-training-checklist.md) | the trainer | once per member of staff, then at reassessment |
| **D8** | [When something will not work](D8-troubleshooting.md) | everybody | pinned up beside the counter |
| **D9** | [Showing the system to the client](D9-demonstration-checklist.md) | whoever demonstrates it | before each demonstration |

---

## What state these drafts are in

**Drafted, not approved.** These are first drafts written during the preliminary integration,
under §9 of the acceptance order of 7 December 2026. They cover the twelve subjects that order
names, and they are written against the integrated application as it stands today.

**Every screenshot is real.** Each was taken from the running application on an isolated
installation, with synthetic data — invented people, invented money, invented phone numbers.
No screenshot shows a real customer, a real figure, or anybody's password. They live in
[`../evidence/manuals/`](../evidence/manuals/) and are named `K-xx`, which is the register in
`CLIENT-DOCUMENTATION-PLAN.md` §9.1.

**Two areas are deliberately missing, and will stay missing until the work behind them is
finished.**

| Missing | Why |
| --- | --- |
| **Agent Banking and Mobile Money** | **Phase 6 is accepted**, so the rail's shape is settled — but Phase 7 is still changing how providers, categories and payment channels work. A manual written now would teach the wrong buttons |
| **Anything that names a payment method** | The same: the list of payment methods is being made configurable. Where a screen shows one today, this manual says "choose how the money came in" rather than naming them |

When those land, the missing chapters are written and the manuals are reissued. Nothing else
is waiting.

---

## The three added on 7 December 2026

§7 of the accelerated acceptance order asks for nine documents. Six existed; these three did
not.

| | What it is, and why it is shaped that way |
| --- | --- |
| **D7 — Staff training checklist** | One sheet per role, and **every line is something the person does while the trainer watches**, not something the trainer explains. Several lines deliberately ask them to do a thing the system will refuse, because seeing the refusal and being able to say what it means is the competence that matters. Six out of six on the assessment, not five: each of the six is something that costs the business money if the person cannot do it |
| **D8 — When something will not work** | Organised by **the message on the screen**, because that is what somebody has in front of them when they need this page. It opens by saying that most apparent faults are the system refusing something, and it quotes the real wording of the refusals — each one taken from the application or observed during the Phase 10 acceptance run, not invented |
| **D9 — Showing the system to the client** | A running order, with what to show and what to say, following the same sequence as the acceptance suite so that **everything in the demonstration has been verified**. §10 is the part that matters most: the questions a client actually asks, with honest answers — including "can we start on Monday", where the answer is not yes |

---

## Screenshots: what is reused, and what is held

**No new screenshot was taken for D7, D8 or D9.** They reuse the register in
[`../evidence/manuals/`](../evidence/manuals/) — 40 approved captures, K-01 to K-53 — and D9
refers to the Phase 10 acceptance evidence as well, which is the same journey in the same
order:

| Set | Where | What it covers |
| --- | --- | --- |
| Manual register | `../evidence/manuals/` | 40 captures of the screens these manuals describe |
| Phase 10 acceptance | `../evidence/phase-10/scenario-a` … `scenario-g` | 55 captures of a business being run from nothing, step by step. **D9's running order is these screens in sequence** |

### Held, with their numbers reserved

| Numbers | What | Released when |
| --- | --- | --- |
| **K-70 to K-84** | Agent Banking and Mobile Money: the rail, provider categories, provider registration and approval, agent accounts and float, transactions, float trade, cash banking, commission and settlement, agency reports | Phase 7 is certified and integrated |
| **K-28, K-30, K-31, K-22, K-33** | Already captured, and **will need recapturing** — each shows a payment-method list that Phase 7 makes configurable | The same |

> **The K-70 range is deliberate.** The hold list was originally written as K-47 to K-61,
> which collided with seven screenshots already delivered and committed. Capturing against
> those numbers would have overwritten approved images and the manuals would have silently
> begun showing the wrong pictures. See `CLIENT-DOCUMENTATION-PLAN.md` §9.2.

---

## Preparing the PDFs

**Not generated yet, and deliberately.** A PDF is a thing people print, file and treat as
final; issuing one that names payment methods Phase 7 is about to change would put the wrong
instructions on a desk, permanently.

What is ready for generation, and what is not:

| | State |
| --- | --- |
| Markdown source, one file per document | **Ready.** Nine files, in this directory |
| Headings in a single consistent hierarchy | **Ready.** `#` title, `##` numbered section |
| Relative image paths | **Ready**, all pointing into `../evidence/` |
| Cross-document links | **Ready**, relative, so they survive being rendered together |
| Line length and table widths | **Checked** against Prettier, so nothing overruns an A4 column |
| The held chapters | **Closed.** D1 §10, D2 §7, D3 §10 and D7 Sheet 6 are written |
| The payment-method screens | **Closed.** F17 landed and all five are retaken; see §9.3 of the documentation plan |
| The Agency captures K-70 to K-86 | **Closed.** All seventeen taken, 25 files |
| Client approval of the wording | **Outstanding.** These are drafts, and only the client can close this |
| A renderer | **Ready.** `scripts/build-manual-pdfs.mjs` |

**Two of the three are closed.** The third is not ours to close, and it is the only thing left.

### The renderer

`scripts/build-manual-pdfs.mjs` renders all nine, in the order below, with pandoc for the
Markdown and Chromium's own print-to-PDF for the page — there is no LaTeX engine in the build
container, and the browser is the one the screenshots were measured in, so the images land at
the size they were taken at. Each page footer carries the date and the commit, which is this
file's own requirement rather than a decoration.

It **requires** `--out` and has no default, deliberately: generating into this directory would
imply the wording is approved. Proven end to end on 7 December 2026 into a scratch directory —
nine of nine, A4, D1 at 23 pages, D8 at 6 — so when approval lands this is one command, not a
project.

```
node scripts/build-manual-pdfs.mjs --out /tmp/manual-pdfs
```

Generate in this order, so the result is reviewable:

1. D6, then D1, D2, D3 — the three desk manuals and the setup guide, as one bound document
   per role.
2. D4 and D5 — short, handed to customers and members, printed separately and in quantity.
3. D7, D8, D9 — internal. D8 is the one worth printing on a single sheet and pinning beside
   the counter.

Each PDF carries the date it was generated and the commit it was generated from, so that a
manual found on a desk in a year's time can be checked against the system it describes.
