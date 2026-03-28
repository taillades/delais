# Delais MVP

## Product Brief

`Delais` is a Swiss legal deadline calculator designed for law firms and legal staff. The initial product is a guided, explainable tool that helps users compute deadlines from a small set of structured inputs, with a strong focus on reliability, usability, and traceability.

## Problem

Swiss legal deadline calculation is error-prone, scattered across statutes and exceptions, and often delegated to trainees or assistants. Missing a deadline can have serious financial or procedural consequences. General-purpose AI can sometimes help, but it is not specialized enough, not predictable enough, and often raises trust and confidentiality concerns.

## Core Idea

Users answer a short guided questionnaire about their situation:

- what kind of matter they are dealing with
- what triggered the deadline
- the relevant date
- the procedural or legal context
- any exceptions or special conditions

The tool returns:

- the deadline date
- the calculation steps
- the legal basis used
- a short explanation of why that result applies
- a disclaimer that the tool is informational and not legal advice

## Target Users

Primary users:

- legal assistants
- trainees
- junior lawyers
- small and mid-sized Swiss law firms

Secondary users:

- more senior lawyers who want a quick verification tool
- legal teams handling repetitive procedural work

## Why It Wins

The product is not trying to replace legal reasoning in general. It is trying to solve one painful workflow very well:

- faster than manual calculation
- safer than memory or ad hoc spreadsheet logic
- more trustworthy than generic chat tools
- easier to use than searching statutes manually
- more explainable than a black-box answer

## MVP Scope

The MVP should be narrow and deterministic.

Recommended MVP:

- Switzerland only
- one legal domain first
- structured questionnaire only
- no document upload
- no email scanning
- no open-ended "ask anything" interface

Best first domain:

- Swiss criminal procedure or judicial deadlines, because the rules may be more concentrated and easier to model than broader civil/commercial scenarios

## User Experience

The ideal interface is closer to Typeform or a decision tree than to ChatGPT:

- one question at a time
- mostly checkboxes, radio buttons, and date pickers
- branching questions based on prior answers
- minimal typing
- clear final answer
- printable or copyable explanation

This should feel like "Akinator for legal deadlines," but serious and professional.

## Functional Requirements

The MVP should support:

- entering a triggering date
- selecting the type of action or event
- selecting the relevant procedure/context
- selecting known modifiers or exceptions
- calculating the deadline date
- showing the legal references used
- explaining the calculation path
- surfacing uncertainty where rules are ambiguous

The MVP should also support:

- auditability of results
- multilingual UI later, but not necessarily at launch
- admin-editable rule definitions eventually, even if not in v1

## Non-Functional Requirements

The product must optimize for:

- correctness
- explainability
- confidentiality
- speed
- clean UI

Important constraints:

- avoid requiring client-identifying information
- assume Swiss hosting/security expectations may matter commercially
- avoid copyrighted secondary sources as a hard dependency in the MVP
- prefer statute-based rules first

## Out of Scope for MVP

Do not include in the first version:

- upload arbitrary legal documents and detect deadlines automatically
- inbox/email scanning
- broad all-domain Swiss legal coverage
- doctrine/jurisprudence-heavy reasoning engine
- cross-country support
- fully generative legal analysis

These can become later-stage features if the core engine proves valuable.

## Key Risks

Main risks:

- liability if the answer is wrong
- legal ambiguity where authorities disagree
- scattered rule sources
- overpromising with AI-driven automation
- confidentiality concerns if users expect document ingestion

Main mitigation:

- narrow domain
- explicit legal basis
- transparent calculation steps
- disclaimers
- careful source curation
- human-review positioning at launch

## Product Positioning

This is best positioned as:

- a specialized legal operations tool
- not a general legal AI assistant
- not a document review platform
- not legal advice

A strong positioning line would be something like:

"Compute Swiss legal deadlines quickly, clearly, and with traceable legal basis."

## Monetization Hypothesis

Likely model:

- SaaS subscription for firms
- free trial
- per-seat or firm-tier pricing
- premium plan later for team features, audit logs, and broader legal coverage

The commercial bet is that deadline mistakes are costly enough that even a narrow reliable tool has clear ROI.

## Suggested MVP Workflow

1. User selects legal area.
2. User selects triggering event.
3. User enters the relevant date.
4. Tool asks follow-up questions dynamically.
5. Tool computes the deadline.
6. Tool displays:
   - final date
   - governing rule(s)
   - explanation
   - assumptions
   - disclaimer

## Example MVP Use Case

A user selects:

- criminal procedure
- received penal order
- date received: March 26, 2026

The app returns:

- response deadline: April 5, 2026
- legal basis
- short explanation of the counting method
- any assumptions or exceptions to verify

## Build Strategy

Phase 1:

- choose one narrow legal domain
- build a rule map manually with expert input
- create a branching questionnaire
- produce deterministic outputs with explanation

Phase 2:

- test with assistants/stagiaires in real workflows
- identify the most common mistakes and missing branches
- improve rule coverage and UX

Phase 3:

- expand to adjacent Swiss domains
- add better internal rule management
- explore secure document-assisted workflows only if truly needed

## Open Questions

Before building, you should answer:

- which exact legal domain is easiest and commercially useful enough for v1?
- who is the first real user: stagiaire, assistant, or lawyer?
- does the user need one deadline or a list of all possible deadlines from a situation?
- how often do ambiguities require doctrine/jurisprudence rather than statute alone?
- what level of hosting/security is required to make Swiss firms comfortable?

## One-Sentence Spec

A clean, guided Swiss legal deadline calculator that uses structured inputs and encoded legal rules to produce a deadline date plus an explainable legal basis.
