# Registering an agency partner with one Owner and one Manager

**Status: investigation. No authorization or approval rule has been changed.**
Awaiting a decision.

---

## 1. The problem, stated precisely

Taking a new agency partner live needs four acts. Two capabilities gate them, and both
are held by `owner_admin` alone:

| Act | Function | Capability |
|---|---|---|
| Register the partner | `register_agency_provider` | `agency:providers` |
| Record its commission terms | `revise_agency_provider_terms` | `agency:providers` |
| Set a ceiling per service | `set_agency_service_limit` | `agency:providers` |
| Register the agent line (till) | `register_agency_agent_line` | `agency:providers` |
| **Approve the commercial terms** | `approve_agency_provider_terms` | **`agency:provider_approval`** |
| **Approve the float facility** | `set_agency_float_facility` | **`agency:provider_approval`** |
| **Make it live** | `activate_agency_provider` | **`agency:provider_approval`** |

On top of the capability, three of those refuse the person who registered the partner:

- *"You registered X, so you cannot approve its commercial terms. A different Owner or
  Administrator must."*
- *"You registered X, so you cannot also approve its float facility…"*
- *"You registered X, so you cannot also authorize it to go live…"*

So with **one** Owner the chain cannot be completed: the Owner is the only person who can
register, and the only person who can approve, and may not be both. A Manager cannot help
at any step. Verified on an empty database — the Owner registered a partner and was
refused at all three approval steps; the Manager was refused for want of the capability.

**This does not affect the nine partners that ship with the system** (MTN Mobile Money,
Airtel Money, Stanbic Bank Agency, UEDCL, NWSC, DStv, GOtv, Lycamobile, School Fees).
Their `registered_by` is NULL, so the maker-checker guard does not fire, and a sole Owner
took MTN, Airtel and Stanbic from terms to live without help. Only a **new** partner is
blocked.

---

## 2. What `agency:providers` actually carries

This matters, because the obvious fix is "give the Manager `agency:providers`", and that
capability is not one power. It gates twelve functions:

`register_agency_provider`, `revise_agency_provider_terms`,
`set_agency_provider_commission_source`, `set_agency_provider_float_model`,
`set_agency_service_limit`, `set_agency_service_threshold`,
`register_agency_agent_line`, `update_agency_agent_line`,
`set_agency_agent_line_suspended`, `close_agency_agent_line`,
`ensure_agency_float_account`, and staff assignment (via `agency_staffing_actor`).

Two of those are controls in their own right:

- **`set_agency_service_limit`** sets the largest single transaction the counter may put
  through. It is a limit on exposure.
- **`set_agency_service_threshold`** sets the amount above which a transaction needs a
  second person. It is the high-value approval line.

A Manager holding `agency:providers` could raise both on their own. The float facility
ceiling would still need the Owner, and so would activation — but the per-transaction
ceiling and the approval threshold would not, and those are the two numbers that decide
how much can move through a till before anybody else looks.

---

## 3. Options

### Option A — Create a second Owner/Administrator account
**No code change. Strongest control. Recommended as the immediate answer.**

The business adds a second `owner_admin` — a co-director, the accountant, a spouse who is
genuinely a second pair of eyes. One registers, the other approves.

- Maker-checker intact exactly as designed.
- Nothing to build, nothing to review, nothing to regress.
- Works today.
- Cost: a second privileged account exists, and whoever holds it can approve capital,
  disburse loans and reverse postings. That is a real cost and it should be a named,
  trusted person rather than a convenience login.

### Option B — A narrow capability for *proposing* a partner
**Recommended if the client will not add a second Administrator.**

Add one permission — say `agency:provider_propose` — granted to `manager` and
`owner_admin`, and accept it in `register_agency_provider` **only**:

```
if auth.uid() is not null
   and not ((select public.user_has_permission('agency:providers'))
         or (select public.user_has_permission('agency:provider_propose'))) then
```

Everything else stays Owner-only. The Manager can bring a partner into existence as
provisional, and nothing more: no terms, no ceilings, no thresholds, no agent line, no
facility, no activation.

The Owner then does the whole configuration and approval chain. Because
`registered_by` is the Manager, the three maker-checker guards are satisfied without
being touched.

- The control that matters is strengthened, not weakened: the Owner still approves
  everything, and now a second person is genuinely involved.
- It follows a pattern already in the schema. `agency_staffing_actor()` accepts
  `agency:providers` **or** `agency:settlements` for exactly this reason, which is why a
  Manager can already assign counter staff to a till.
- Cost: one migration (a permission, a grant, one function replaced), plus tests. The
  function body changes by three lines.
- A Manager can create provisional partner rows, which are inert — they transact nothing
  until an Owner approves and activates them. The worst case is clutter.

### Option C — Let the sole Owner approve what they registered
**Not recommended.**

Relax the three guards when the actor is the only holder of
`agency:provider_approval`, with the reason recorded.

- Removes the second pair of eyes from the commercial terms, the float facility ceiling
  and the go-live decision — the three numbers that decide how much of the business's
  money sits with a partner.
- "Only one Owner exists" is a condition that changes silently: add a second Owner and
  the rule tightens again, which means the control is strongest exactly when it is least
  needed and absent when it is most needed.
- It is also the kind of exception that gets copied. Capital would be next.

### Option D — Ship more partners pre-registered
**Useful as a supplement, not an answer.**

A migration inserting further provisional partners with `registered_by` left NULL, the
way the nine already are. A sole Owner could then configure them, as verified for MTN.

- Reuses the mechanism that already works; weakens no rule.
- Only helps for partners known in advance. It answers "we also need Centenary and
  Umeme", not "we need to be able to add partners".
- It is worth knowing that this is what makes the nine work, and it is a loophole in the
  guard rather than a designed exemption — see §4.

---

## 4. One thing worth flagging either way

The three maker-checker guards are written as:

```
if v_actor is not null and pr.registered_by is not null and v_actor = pr.registered_by
```

`registered_by is not null` is what lets the nine shipped partners through. It is the
right call for rows a migration created, where there is no registrar to be a second
pair of eyes to. But it means **any** partner row with a NULL registrar can be approved
by whoever registered it in practice, and `registered_by` is `ON DELETE SET NULL` —
so deleting the registrar's profile would blank it and reopen the row to self-approval.

Profiles are not deleted in normal operation, and `audit_log.actor_profile_id` references
them `ON DELETE RESTRICT`, which makes deletion hard. I am not reporting this as a live
vulnerability. It is a sharp edge to know about before anything is built on the NULL
behaviour, which Option D would be.

---

## 5. Recommendation

**For tomorrow: Option A.** Nothing to build, and the nine shipped partners cover the
Mobile Money and agency banking the client is demonstrating. If a partner needs adding
later, a second Administrator is the cleanest route and the one the system was designed
around.

**If the client will not add a second Administrator: Option B**, as a small, well-scoped
migration. I have not written it, because it changes an authorization rule and you asked
to see the proposal first.

I would not do Option C, and I would only do Option D alongside A or B, for a named list
of partners the client has asked for.
