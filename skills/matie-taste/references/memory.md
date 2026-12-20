# Update private Taste Memory

Use the actual documented API on the selected owner runtime. Use a stable UUID
for the owner's explicit request and keep input and result files private.

- Official hosted: read `remote --path matie/memories`. Save through
  `matie/memories` with `{requestKey,text,category,publicUse:false}`. For a
  correction or removal, pass the current entry ID and version with the edit
  or removal payload supported by the owner API.
- Official Playground with independent Taste: use the personal runtime directly. Read `taste`, save via `taste/remember`, and revise through `taste/edit`.
- Standalone independent: use `runtime` with `taste`, `taste/remember` and
  `taste/edit`.

For a new personal-runtime preference, provide a direct owner source with a
stable unique reference and memories with `basis:"statement"`. Record an
explicit allergy in the dietary boundaries category, field
`constraints:dietary`. An unmentioned ingredient is not a confirmed
tolerance. Use the current entry version when correcting or forgetting. See
the [Agent operation inventory](agent-api.md)
for endpoint and credential details. Do not print request headers or secrets.

Keep a judgment with the reason, occasion and exception the owner actually
gave. For example, “I like a big shared main with friends, but at lunch I
want my own bowl” belongs together in Dining occasions. Use Explore next
for an interest the owner wants to develop. A single order, an assistant's
idea or a guest's restriction does not establish a lasting preference.
Compare new statements with the current entry. Preserve both when they
apply in different situations. Replace only the part explicitly corrected
by the owner, keeping unrelated wording and the source history intact.

For a bulk request about meals remembered by the current Agent, follow [Bring remembered meals into Taste](agent-memory.md). Explicitly connecting a new pet to an existing account reuses that account's Taste. Import extra Agent memories only when the owner requests them.

## Selective import during onboarding

When onboarding reuses an existing Matie, read the prepared and active Taste
for the verified owner. Show the proposed entries individually so the owner
can choose what to bring over. Check only selected entries for conflicts with
the active destination. Preserve each compatible entry's source.

For each selected conflict, offer to keep the active entry, replace it with
the prepared one, or save the circumstances in which each version applies.
Use the destination's documented write API and current entry version.
Read back the selected changes and report the result to `matie-create` before
it marks the import complete.
