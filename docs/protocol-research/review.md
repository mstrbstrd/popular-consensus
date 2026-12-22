# How to review a proposed rule

A person reading a rule should be able to predict what will happen to them.
An engineer should be able to reproduce that outcome. An independent reviewer
should be able to point to the evidence and say where it stops.

Use this process for a proposed change or experiment. Work in invented
communities with fictional records. This document proposes a review process.
It confers no authority on a reviewer, developer, AI system or repository owner.

## 1. Write the decision before running the experiment

Copy the record below into a new study. State the real choice in one sentence.
Read the affected [constitutional commitments](../protocol-foundation/constitution.md),
[open decisions](../protocol-foundation/decisions.md) and
[threat model](threat-model.md). Give each affected group a way to challenge
the assumptions. Record why any apparently relevant rule is out of scope.

| Study record | What to enter |
| --- | --- |
| Identity | Study ID, revision, parent version, proposed scope, decision IDs and responsible human body or “unassigned” |
| Member explanation | What changes for me, what I can decline, who sees what, time limits, costs, appeal route and what cannot be undone |
| Rule | Actors and powers, initial state, allowed and forbidden transitions, clock, ordering, exact boundary cases and recovery |
| Failure conditions | Invariant IDs, affected parties, minimum evidence per claim and one observation that would disprove it |
| Design alternatives | Simplest feasible baseline, competing options, shared assumptions and reasons for excluding alternatives |
| Experiment | Pinned source revision, fixture, sample or full enumeration, seed if random, controls, limits, metrics and stopping rule |
| Observations | Per-case expected and observed effects, denominator, exceptions, uncertainty, negative results, worst case and reproduction commands |
| Evidence | Which facts come from a model, executable code, integration, field observations or independent reproduction. Record restricted evidence separately |
| Review | Reviewers, roles, relationships, disagreement, missing expertise, remedies, unresolved risks and conditions for reopening |
| Disposition | Rejected, incomplete or ready for deliberation. Link any separate community decision, version, activation conditions and appeal deadline |

Freeze the proposed rule and evaluation criteria before comparing implementations.
Keep the previous version and any failed fixtures if a criterion changes.
Re-run every affected candidate against both versions and explain the difference.

## 2. Separate rights from performance

Use one row per candidate, invariant and scope. A changed deployment, trust
assumption or affected population needs fresh evidence.

| Finding | Consequence |
| --- | --- |
| A forbidden outcome occurred | Reject the candidate for this claim. Keep the smallest reproducing case. |
| Evidence is absent, conflicting or too narrow | Mark the claim unresolved. Identify the next observation needed. |
| The expected outcome was observed within a stated boundary | Describe that boundary and the cases checked. Keep wider claims open. |

A single failed requirement blocks advancement in its scope. Missing evidence
also blocks approval. Do not average these findings into a score. Exploratory
metrics for incomplete candidates can guide the next experiment, never waive
a requirement.

For eligible alternatives, publish the raw trade-offs using the same scenarios,
budgets and denominators. Measure who bears the cost. For example, report the
worst delay to hear an appeal and the number of people left without recourse
alongside median delay. For representation, compare the largest sustained
influence of any group and the distribution of opportunities to take part.
If the metrics disagree, give people the choice and explain what each option
costs. Include the option of keeping the existing rule or declining to proceed.

## 3. Review independently

1. The author describes the rule and submits the example, expected observations,
   implementation or model, and a way to rerun it from a fresh state.
2. A different reviewer derives expected results from the rule before seeing
   the author's totals. Repeat the work with a separate calculation or test,
   one changed assumption and a case the author did not supply.
3. A privacy reviewer considers each observer and plausible combinations of
   observers. A governance reviewer checks exclusions, financial influence,
   appeals and loss of the founding operator. Identify any further expertise
   needed. Publish only safe summaries of sensitive findings.
4. Ask people affected by the change to critique the explanation. Preserve
   disagreement, including minority objections, and show any resulting edits.
5. Record who could change the implementation, evidence or decision. Disclose
   common employers, maintainers, sponsors and infrastructure. If independence
   is missing, record it as missing. A second AI can find mistakes. It cannot
   supply independent public oversight or speak for members.

## 4. Test comprehension before asking for consent

Use the plain-language explanation and a concrete story. Give people the
same facts they would receive before acting. Ask them to explain the consequences
in their own words without showing the answer key. Offer accessible formats,
preferred languages, assistive technology and an option to stop. The
[scenario questions](scenarios.json) are starting points. Never grade
a participant's worth or restrict their membership based on answers.

Before a human study, agree on the audiences, recruitment, consent, protections,
sample size rationale, critical misconceptions and minimum acceptable results.
For each question count correct predictions, misconceptions, uncertainty and
skips. Report the denominator and missing groups. Review differences by access
needs only when safe. Do not publish identifiable responses or tiny subgroups.

Suppose a person believes that withdrawing
permission deletes every downloaded report. Pause the affected rollout, revise
the explanation or rule, then repeat with fresh readers. An average score
cannot excuse a known misleading promise. No participant study has been run by
the scripts here.

## 5. Make a change without rewriting the past

Bring the options, limitations, dissent and member explanation to the body
already authorized under the community's existing rules. If authority, quorum,
conflict handling or appeal procedure is undefined, leave the choice open.
A merged pull request does not supply that authority.

For an adopted change, record the approved version, who decided and under what
mandate, notice period, effective time, expiry, review date and appeal process.
Classify compatibility with earlier clients, records, permissions, observations
and commitments. A proposed expansion of data use needs its own permission.
Preserve the wording, trust level and rules that applied to each earlier round.

Rehearse upgrade, interruption, recovery and independent exit on synthetic
copies. Publish the old and new verification instructions. Define who can
pause activation, when emergency powers lapse and which operations remain
available. Stop if histories diverge or protected facts would become visible.
Recover to an agreed state without erasing later evidence, reviving withdrawn
permissions or cancelling earned compensation. If safe recovery is unclear,
keep the affected action paused and provide a route to challenge the delay.

Revisit the decision after a material incident, evidence of misunderstanding,
new dependencies or a change in who can see protected information. Update the
[claims record](../protocol-claims.md) only through its own evidence requirements.

## Further reading

The review questions draw on [OWASP's threat modeling guidance](https://owasp.org/www-community/Threat_Modeling),
the [NIST Privacy Framework](https://www.nist.gov/privacy-framework)
and [W3C guidance on cognitive accessibility](https://www.w3.org/TR/coga-usable/).
These references are guidance. They do not certify this protocol.
