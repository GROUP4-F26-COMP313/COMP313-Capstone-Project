# HolaThere: A Matchmaking Video App for Language Learners

**TAC Technical Report**

| | |
| --- | --- |
| Submitted by | Jumhar Chrysos Viernes, Moustafa Fadlalla, Kiana Kooshesh, Nguyen Trung Nguyen, Ernesse Marie Berlin, Deksan Said |
| Team | Group 4 |
| Course | Software Development Project 2 (COMP313-001) |
| Submitted to | Luiz Paulo Parente Ferraz Do Amaral |
| Institution | Centennial College, School of Engineering Technology and Applied Science |
| Date | 12 December 2026 |
| Status | Week-14 draft. Iteration 3 and Iteration 4 task tables are withheld until the group-call update of 16 December 2026 |
| Release date | 18 December 2026 |
| Baseline | Repository on 12 December 2026, branch `Documentation_Update` at `a2c9541`, which follows `main` through the reputation, report, friendship, and chat work |
| Source proposal | `docs/COMP313 Project Proposal - detailed.md`, submitted 27 September 2026 |

This report follows the Centennial TAC outline and the week-14 planning sheet: introduction, methodology and results, updated release plans, progress, acceptance tests, design, test plans, manuals, conclusions, and recommendations. It describes the prototype in the repository on 12 December 2026.

Student numbers are not stored in the repository. Add them on the title page, with signatures, before the Dropbox copy. Screenshot slots in Appendix C are marked for capture in that same copy. This file stays Markdown.

## Declaration of authorship

This report is joint coursework by the six students named above. The team wrote the proposal, the specification, and the software it describes. Later decisions that differ from the submitted proposal are recorded in `docs/proposal-deviations.md` and are restated here so the report stays consistent with the build. An entry in that log is the decision on its date. Where this report and an older entry disagree, this report describes the running app.

## Abstract

HolaThere is a web prototype that places two adult language learners in one live practice conversation. A learner creates an account, saves the languages they speak and the languages they want to practice, accepts the community guidelines, and joins a queue. The server pairs them using mutual languages and reputation pools, shows a partner card, and connects a direct browser-to-browser call. The call leaves a history row. A rolling minute can be kept when a participant files a misconduct report. After the call, each person can leave a rating. Friends can message, and a previous partner can be invited again.

The proposal set a four-month, two-iteration plan. Release 1.1 is the core loop: accounts, profiles, guidelines, the queue, the direct call, call history, and certificate review. Release 2.1, which this report treats as Iteration 2.1, is the behaviour that changes the next match and the later contact: reputation, blocks, reviews, misconduct review, friends, messages, and re-request. The professor asked for one extra feature beyond that release. The team is using a group video call for that feature. It is not finished in this draft. The update is expected on 16 December 2026, and the Iteration 3 and Iteration 4 task tables wait for it. The original promise of a TURN relay, and of no stored media at all, has changed. Those changes are documented below.

Story points in the release tables use a draft scale of 3, 5, and 8. They are a reading of story size, not a workshop estimate.

## List of figures

- Figure 1. Session path from sign-in to a stored call record.
- Figure 2. Week-by-week position against the proposal schedule.
- Figure 3. Use cases for a learner and an administrator.
- Figure 4. Domain classes.
- Figure 5. One matched pair.
- Figure 6. Components.
- Figure 7. Deployment.
- Figure 8. Packages.
- Figure 9. Activity from join to hang-up.
- Figure 10. Sign-in sequence.
- Figure 11. Match and call sequence.
- Figure 12. Report sequence.
- Figure 13. Entity relationship diagram.
- Figures L1–L8 and A1–A4. Manual captures, still to be taken for the Dropbox copy.

## List of tables

- Table 1. Consolidated user roles.
- Table 2. Personas carried forward from the proposal.
- Table 3. Release 1.1 Must-have stories.
- Table 4. Release 1.1 Should-have stories that did not finish in that release.
- Table 5. Release 1.1 plan.
- Table 6. Release 1.1 acceptance tests.
- Table 7. Release 2.1 Must-have stories.
- Table 8. Release 2.1 stories not completed, with the reason.
- Table 9. Release 2.1 plan.
- Table 10. Proposal statements that the build has changed.
- Table 11. Release 2.1 acceptance tests.
- Table 12. Testing tools.
- Table 13. Test schedule.
- Table 14. Test deliverables.

## 1.0 Introduction

Language learners can already study alone. Duolingo reported 133.1 million monthly active users in the fourth quarter of 2025 [1]. A live conversation is a different step. A tutor has to be chosen, booked, and paid. A language-exchange partner usually has to be searched for, messaged, and scheduled. Research on web-based tandem practice treats that logistical friction as a real barrier [2]. HolaThere is a four-month academic prototype aimed at that gap. It does not replace a course or a teacher. It asks how far a small peer-to-peer video system can carry a two-person practice call when matchmaking stays thin and monitoring happens after the call.

The industry context is a crowded set of language products that still leave this step open. italki and Preply sell a booked hour with a tutor [3], [9]. Babbel and Duolingo keep practice inside lessons [1], [10]. HelloTalk and Tandem already offer free peer exchange, and they ask the learner to find the partner [11], [12]. HolaThere takes the peer arrangement and removes the search. The learner sets a profile, joins a queue, speaks with one complementary person, and leaves a record of the session.

The report covers the prototype built in COMP313-001 from the approved proposal through the repository on 12 December 2026. It includes the problem, the literature the proposal relied on, the roles, both releases, the progress actually in the tree, and the tests that exist. It omits payments, native mobile applications, and any claim that the prototype has been measured with outside learners. The procedures are the ones in the proposal: two Agile iterations, a written specification before feature work, automated tests beside each feature, and a deviation log when the build leaves the proposal. A third slice of work, the group video call, is named and not planned in task tables yet.

The work was undertaken because the speaking gap is real, because a student team can finish a narrow version of it, and because the course requires a documented path from proposal to working software. The problem, restated as a build question, is whether one queue, one direct call, and a post-call record are enough for two adult learners to practice together without a directory, a tutor, or a stored conversation.

Week numbers assume the 27 September proposal closed weeks 1–2 of the schedule in section 10 of the detailed proposal. Under that reading, 17 November 2026 falls in week 10, and the release date is Friday 18 December 2026, week 14. If the section start date differs, the week label moves and the feature status does not.

## 2.0 Methodology and results

The team followed the Agile-inspired plan in the proposal. Iteration 1 builds the core loop: account, profile, guidelines, queue, match, and call. Iteration 2.1 adds the behaviour that needs that loop first: reputation, blocks, reviews, reports, friends, messages, and a way to meet a previous partner again. The team works in short cycles, reviews pull requests on GitHub, and records a decision in `docs/proposal-deviations.md` when it differs from the submitted proposal.

A written specification sits in front of the code. `specs/specs.md` holds the functional requirements, business rules, and acceptance criteria. `specs/contracts/` holds the HTTP, WebSocket, and domain contracts. `docs/engineering-guardrails.md` holds the shared rules for secrets, data access, sessions, errors, and privacy. The specification file is still marked Draft. Feature code has moved ahead of that status marker. This report does not change that line to Accepted.

The stack is TypeScript on both sides. The client is a Next.js application in `apps/client`. The API is a Node.js service in `apps/server`, with HTTP for records and Socket.IO for the queue, presence, chat, and WebRTC signalling. PostgreSQL stores accounts, profiles, guidelines acceptance, certificate submissions, call sessions, reviews, reports, friendships, conversations, blocks, and recording-clip metadata. The waiting queue and the active match live in memory in one server process. Media travels directly between the two browsers. WebRTC uses a public STUN server for address discovery. There is no TURN relay in the current call path.

Testing uses the Node.js built-in test runner for the server and Playwright for the browser. The proposal named Vitest. The suites that landed are the Node runner and Playwright. Server tests do not need the development servers. Playwright expects `npm run dev` to be running already and opens the local HTTPS site.

### 2.1 Literature review

The proposal's literature is the literature of this report. No new study was commissioned. The sources support a modest claim: many people study a language in an app, live practice with a person is priced separately, computer-mediated conversation can help and can also fail, and a smaller product has a smaller place for harm to repeat.

Duolingo's shareholder letter supplies the scale of self-study demand: 133.1 million monthly active users, 52.7 million daily active users, and 12.2 million paid subscribers in the fourth quarter of 2025 [1]. That figure is evidence of a large learner population. It is not evidence that those users want HolaThere.

Bower and Kawaguchi's study of Japanese/English eTandem describes the practice this prototype is trying to make reachable: two learners helping each other across a language pair, with the practical difficulties of scheduling and commitment still in the way [2]. Lin's meta-analysis of 25 studies found a moderate positive effect of computer-mediated communication on second-language oral proficiency, and it also found that the effect depends on the task, the length of the activity, and the measure used [4]. Dooly and Vinagre warn that virtual-exchange gains are easy to overstate when assessment is thin [5]. York, Shibata, Tokutake, and Nakayama found that voice, video, and virtual-reality conversation all reduced foreign-language anxiety in a study of 30 Japanese university students, with no statistically significant difference among the three modes [6]. Together these sources justify a live video conversation as a plausible way to practice. They do not justify a claim that HolaThere produces fluency.

The cost comparison in the proposal uses public Preply English-tutor listings, which showed average rates around US$25 an hour for native speakers at the time of access [3]. One such hour each week is on the order of US$100 a month before a marketplace's own billing. HolaThere does not sell that professional hour.

Safety sources set the limit of the monitoring design. Pew Research Center found that 41 percent of U.S. adults had experienced at least one of the forms of online harassment it measured [7]. NIST's guide on protecting personally identifiable information states the minimization principle the proposal adopted: collect and retain less, and there is less to expose [8]. The proposal therefore excluded call recording. A later team decision, recorded on 25 October 2026, keeps the latest 60 seconds only when a misconduct report is filed. Section 2.4.6 and Table 10 describe that change. The literature still supports minimization. The buffer is a narrowing of the original privacy sentence, and the report does not pretend the original sentence is unchanged.

Product descriptions of italki, Babbel, HelloTalk, and Tandem locate the opening the prototype is built for [9], [10], [11], [12]. Paid tutors require a booking. Self-study apps never put two learners on a call. Social exchange apps already offer a free partner and still require a search. HolaThere's difference is the queue, the single call, and the post-call record.

### 2.2 Proposed solution

A learner fills in a profile, accepts community guidelines, and joins a queue for one or more saved target languages. The matchmaker pairs people only when each offers a language the other checked. Offered languages are the native language and every proficient language, verified or not. Reputation then splits the wait into three pools: good (weight 80–100), neutral (65–79), and bad (0–64). Same-pool pairs are reserved first. After both people have waited 30 seconds, a neutral user may match a good user, then a bad user. Good and bad never match. A block in either direction keeps the pair out of every stage. New accounts start at weight 75, which the screen shows as 4.0. The raw weight is not shown.

The match is automatic. The partner card is information, including the displayed score and feedback tags. There is no second accept or decline step, and there is no directory of people to browse.

Both browsers then open a one-to-one call. Signalling passes through the server. Audio and video go directly between the browsers when the network allows a direct path. The current build tells the user when that path fails to connect, waits through a short recovery, and ends the call. It does not fall back to a relay. That is a known gap against objective 2 in the proposal.

When the call ends, both participants receive a call-history record, including attempts that did not connect. The feedback screen can store a rating. A rating under 3 requires a written reason. Speaking-time totals on the dashboard are still empty. The three icebreaker prompts on the dashboard are a fixed list.

A participant can file a misconduct report during the call or from the held clip on the feedback screen. The report applies the weight and misconduct-count rules. The clip is uploaded when evidence storage is configured. An administrator reviews certificates and reports. The CEFR suggestion comes from versioned test templates in code for IELTS, CELPIP, TOEFL, TEF Canada, and TCF Canada. The administrator types the level that will be stored. The checkmark on a proficient language stays off until that approval.

Friends are mutual and can open a direct message or a group text chat. A previous partner can be invited again. A group video call, several people in one media session, is the extra feature and is not in this path yet. Group text chat is already separate from that feature.

Figure 1 shows the path a session takes.

```mermaid
flowchart LR
  signIn[Sign in] --> profileNode[Profile]
  profileNode --> guidelinesNode[Guidelines]
  guidelinesNode --> queueNode[Queue]
  queueNode --> matchNode[Mutual match]
  matchNode --> cardNode[Partner card]
  cardNode --> directCall[Direct call]
  directCall --> historyNode[Call history]
  directCall --> reviewNode[Rating]
  directCall --> reportNode[Misconduct report]
```

Figure 1. Session path from sign-in to a stored call record. The rating and the report are optional. A group video call is not on this path.

The client is served over HTTPS in development, on port 3000, with certificates generated for localhost and the host's LAN addresses so a phone on the same network can open the camera. The API listens on port 4000 and is reached through a same-origin rewrite. Production is an existing Lightsail application in `us-east-1`, with Caddy, PostgreSQL, and two services for the API and the web app. GitHub Actions on `main` is written to test, package, migrate, and switch that application, and to restore the previous release if local health checks fail. The deployment notes still record that the one-time installation of the dedicated deploy key was pending, so this report does not claim that every merge has already updated the public site.

### 2.3 User role modelling

#### 2.3.1 Brainstorm and group

The proposal's stakeholder table grouped people by proficiency and by authority. Beginner learners (A1–B1) need a partner who is comfortable in the target language and who is not so far ahead that the conversation collapses. Advanced learners (B2–C1) need a partner who can sustain an unscripted conversation. An administrator needs a way to review certificates, see reports, and see blocks.

A second pass during specification collapsed the two learner rows. Both rows want the same product action: join a queue and talk with one complementary person. Proficiency remains a field on the profile. It is not a matchmaking filter. The build therefore has one learner role, with a self-claimed CEFR on each proficient language and an optional verified flag after an administrator approves a certificate. Reputation, not the CEFR band, changes which pool the learner waits in.

The same pass split "signing in" from "being a learner." A person can arrive through the form or through Google. A brand-new Google account must choose a username before the rest of the application opens. An administrator is a learner account that has been given the admin role outside the public sign-up form. Public sign-up and Google sign-in create learners only. An administrator who presents a Google token for that email is refused.

Two roles from the proposal were discussed and left out of the build: a paying tutor, and a live moderator who watches calls. The proposal's out-of-scope section already excludes payments and live moderation. Harm is handled by ending the call, filing a report, blocking, and the reputation rules. Nobody on the team watches a session in progress.

#### 2.3.2 Consolidated user roles

Table 1. Consolidated user roles.

| Role | How the person enters | What the role can do | What is still open |
| --- | --- | --- | --- |
| Learner | Form sign-up, or Google sign-in with a new or existing learner email | Profile, guidelines, queue, match, call, history, rating, report, block, friends, messages, re-request, certificate upload | A relay when the direct path fails. Speaking-time totals. A prompt catalog. A group video call |
| New Google learner | Google sign-in for an email the system has never stored | Must save a username before continuing. The username is the display name | The proposal treated Google sign-in as the whole account system and did not specify a username |
| Administrator | Provisioned outside public sign-up. Password sign-in | Review certificates, open misconduct reports, play a retained clip, retry a transcript | User-management on the admin home has no screen yet. Guidelines text is a constant in code, not an admin editor |
| Anonymous visitor | No session | Sign-up and sign-in screens. A visit to a signed-in page returns to sign-in | Same |

A matched learner, or a learner who has finished a call with that person, may see the partner card: display name, displayed reputation, feedback tags, native language, proficient languages with the claimed CEFR, a verified mark when it is true, and target languages. There is no public profile page.

#### 2.3.3 Description of user roles and personas

Table 2. Personas carried forward from the proposal. They are illustrations of one session, not launch markets.

| Persona | Situation | What the current prototype can do for them | What it cannot do yet |
| --- | --- | --- | --- |
| University student in Toronto, learning Spanish on a weeknight | Wants a conversation without booking a tutor | Create a profile with Spanish as a target, join the queue, and enter a direct call with someone who offers Spanish and wants a language the student offers. Rate the call, block, or report | Filter by proficiency band, time zone, or availability. Fall back to a relay on a campus network that blocks direct connections. Join a group video call |
| Working professional in Osaka, learning English on a lunch break | Has a short window and does not want a long search | The same queue and call, from a mobile browser, with mute and hang-up kept reachable. Message a friend afterwards | A wait limit, a prompt chosen for the two proficiency levels, and speaking-time totals. The dashboard prompts are static |

The administrator persona is a member of the team operating the certificate queue and the report queue, not a full-time moderator. That person can approve a certificate and open a report, including a short-lived playback URL for a stored clip. They cannot edit the guidelines text in the product.

#### 2.3.4 Additional documentation

Role behaviour is specified in `specs/specs.md` (FR-001, FR-002, FR-003, FR-006, FR-012, and FR-013) and in `docs/engineering-guardrails.md` section 3. The partner-card exception is the deviation dated 22 October 2026. Reputation pools are in `docs/reputation-matchmaking.md`. Conduct history is in `docs/reputation-details.md`.

### 2.4 Release 1.1

Release 1.0 was the core loop from the proposal's iteration one: sign-in, profile, guidelines, Find Partner, a completed one-to-one call, session metadata, and certificate approval. This section is the revised plan, relabeled Release 1.1. Stories that did not finish in that release are moved to Release 2.1 in section 2.5, with the reason.

Priorities follow the core loop. A story is Must when the demonstration cannot start without it. A story is Should when the proposal named it for iteration one and the loop can still be shown without it. Payments, live moderation, and a group video call were never part of Release 1.

#### 2.4.1 User stories

Table 3. Release 1.1 Must-have stories. Points are the draft 3/5/8 scale.

| Story | Points | State |
| --- | --- | --- |
| A new learner can sign up with email, username, and password, and land in the profile | 5 | Done. Password rules require 12 characters with a digit, an uppercase letter, a lowercase letter, and a special character. Usernames are 1–32 characters, start with a letter, and are unique without regard to case |
| A learner can sign in with an email or a username | 5 | Done |
| A learner can sign in with Google. A new Gmail creates a learner account and asks for a username. An existing learner email signs in to that same account. An administrator cannot use this path | 5 | Done. One email is one account |
| A learner can save one native language, one or more proficient languages with a claimed CEFR, any number of target languages, and a short introduction | 5 | Done for English, Spanish, and French |
| A learner who has not accepted the current guidelines cannot reach the dashboard | 3 | Done in the client. The workspace redirects to `/guidelines` |
| A learner can join the queue with one or more checked target languages, see elapsed wait, and leave | 8 | Done. The queue is in memory. One entry per account. The joining tab owns the entry |
| Two learners match only when each offers a language the other checked | 8 | Done. Reputation pools, added in Release 2.1, now sit on top of this rule |
| Both learners see a partner card and the call starts with no accept or decline. Either person can mute, hang up, switch camera, and, on desktop, share a screen | 8 | Done. There is no TURN relay |
| A finished or failed attempt appears in both participants' call history | 5 | Done |
| A learner can upload a certificate, and an administrator can approve a CEFR | 5 | Done. Templates for IELTS, CELPIP, TOEFL, TEF Canada, and TCF Canada live in code |

Table 3 totals 57 draft points.

Table 4. Release 1.1 Should-have stories that did not finish in Release 1. Each one is moved to Release 2.1.

| Story | Points | Why it missed Release 1 |
| --- | --- | --- |
| After hang-up, each person submits a rating, tags, and, when the rating is under 3, a reason | 5 | The screen was still on another branch at the week-10 snapshot. It is in the repository now and is counted under Release 2.1 |
| When a direct path is blocked, the call relays and both people are told which path is in use | 8 | `specs/peer-call.md` records the decision to ship direct WebRTC with STUN and no TURN server. The story is still open |
| The profile stores time zone and availability, and the matcher uses them | 3 | Those fields were not built. The queue treats a learner as free because they joined |
| The matcher prefers a nearby proficiency | 5 | The matcher uses mutual languages, waiting time, reputation pools, and blocks. Proficiency band is not a filter |

Could-have work that did ship inside the call, and is not a separate release story, is desktop screen share and microphone or speaker switching. Won't-have for Release 1.1, because the proposal put them later or out of scope, are reputation, blocks, friend calls, group video calls, payments, credits, lessons, and live moderation.

#### 2.4.2 Additional documentation

- `specs/specs.md` FR-001 through FR-013, and acceptance criteria AC-001 through AC-014.
- `specs/matchmaking.md` and `specs/peer-call.md`.
- `specs/contracts/interfaces.md`, `specs/contracts/events.md`, and `specs/contracts/domain.md`.
- `docs/proposal-deviations.md`.
- `docs/postgresql-setup.md` and the root `README.md`.

#### 2.4.3 Release plan 1.1

Release 1.1 is complete enough to demonstrate when a learner can do all of the following on a desktop browser and on a mobile browser, against a LAN HTTPS session:

1. Create an account or sign in with Google, except for the administrator, who uses the password.
2. Save a native language, at least one proficient language, and at least one target language.
3. Accept the guidelines and open the dashboard.
4. Join the queue and match with a complementary partner who is already waiting.
5. See the partner card and complete a direct call, including mute and hang-up.
6. Find the ended call in history after reload.
7. As an administrator, approve a certificate so the proficient language shows verified.

The release is not complete against the written objectives until the relay path exists. The rating, which Table 4 moved out of Release 1, is now in Release 2.1. Time zone, availability, and proficiency proximity are recorded as dropped or replaced, not as work still queued under their original wording.

Table 5. Release 1.1 plan. Dates are a reading of section 10 of the proposal, not a claim that each merge happened on the first day of the range. The release date of the product is 18 December 2026.

| Iteration | Begin | End | Stories |
| --- | --- | --- | --- |
| Iteration 1 | 12 October 2026 | 17 November 2026 | Table 3. Accounts through certificate review |
| Moved to Iteration 2.1 | 18 November 2026 | 12 December 2026 | Table 4. Rating completed there. Relay, availability, and proficiency proximity did not |

#### 2.4.4 Iteration plan for release 1.1

Table 5 is the iteration allocation. Disaggregated task tables, with an owner and a day estimate for each task, are the Iteration 3 and Iteration 4 sheets. Those sheets are withheld until the group-call update on 16 December 2026. They are not filled with the Release 2.1 stories, because that work is Iteration 2.1.

Figure 2 is the same schedule as a position marker.

| Weeks | Proposal milestone | Result by 12 December 2026 |
| --- | --- | --- |
| 1–2 | Approved scope and requirements | Proposal submitted 27 September 2026 |
| 3–4 | Architecture, database design, repository | Spec, contracts, guardrails, and SQL migrations through `020_reputation_details.sql` are in the repository. The spec status line still says Draft |
| 5–6 | Google sign-in, profiles, guidelines | Accounts, profiles, and the guidelines page are in the tree, with the additions in Table 10 |
| 7–8 | Queue, matching rules, WebRTC signalling | Queue, mutual matchmaking, partner card, and signalling are in the tree. Pools from Release 2.1 now affect who is paired |
| 9–10 | Call controls, session records, post-call reports, integrated MVP | Call controls, history, and certificate review are in the tree. The rating landed in Iteration 2.1 |
| 11 | Selected iteration-two features | Reputation, blocks, reviews, reports, friends, messages, and re-request are in the tree. See Release 2.1 |
| 12 | Functional, integration, security, and usability results | Automated suites exist. A numbered usability study does not |
| 13 | High-priority fixes and staging | Deployment workflow is in the repository. The deploy-key installation noted in `docs/automatic-deployment.md` was still pending |
| 14 | Demonstration and final documentation | This draft. Release date 18 December 2026. Group-call update expected 16 December 2026 |

```mermaid
gantt
  title Proposal schedule with 12 December marked
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section In the repository
  Scope and proposal           :done, scope, 2026-09-14, 2026-09-27
  Architecture and spec        :done, arch, 2026-09-28, 2026-10-11
  Accounts profiles guidelines :done, accounts, 2026-10-12, 2026-10-25
  Queue and signalling         :done, queueplan, 2026-10-26, 2026-11-08
  History and certificates     :done, historyplan, 2026-11-09, 2026-11-17
  Reputation reports friends   :done, release2, 2026-11-18, 2026-12-12
  section Still open
  Group video call update      :active, groupcall, 2026-12-12, 2026-12-16
  Relay and formal evaluation  :relay, 2026-12-16, 2026-12-18
```

Figure 2. Week-by-week position. The marker sits on 12 December 2026. The dates are a reading of the 14-week table, not a claim that each merge happened on those calendar days.

#### 2.4.5 Additional documentation

Pull requests on `main` are the progress record for Release 1.1. Representative merges include account and profile work, the guidelines gate, matchmaking, the partner card, responsive call controls, call history, the CEFR templates and certificate review, local HTTPS for LAN testing, the rolling recording buffer, and the deployment workflow.

#### 2.4.6 Progress monitoring

Release 1.1, as a demonstrable loop, is in the repository. A learner can sign in, set languages, accept guidelines, match, talk on a direct path, and see the call in history. An administrator can review a certificate.

The gaps that still belong to the original Release 1 wording are concrete:

- **Relay.** The call uses STUN and a direct path. Setup that cannot connect ends after the recovery window. The proposal's measure for "which path was used" has nothing to count until a relay exists.
- **Profile fields.** Time zone and availability were in objectives 1 and 3 and are absent from the form and the validator.
- **Match filters.** Nearby proficiency was in the proposal's Find Partner description. The matcher uses mutual languages, reputation pools, blocks, and waiting time.
- **Privacy sentence.** The proposal said the audio and video are not stored. On 25 October 2026 the team decided to keep the latest 60 seconds when a misconduct report is filed, and to discard the buffer otherwise. The buffer encodes locally, uploads a WebM under about 60 seconds to a private bucket when evidence storage is configured, expires objects on a seven-day lifecycle, and allows playback only to an administrator. Transcription runs when `TURBOSCRIBE_API_URL` and `TURBOSCRIBE_API_KEY` are set. Otherwise the transcript stays pending.
- **Specification status.** `specs/specs.md` still says Draft. The repository has feature code anyway. This report does not mark the spec Accepted.

Table 10. Proposal statements that the build has changed.

| Date | Proposal | Build |
| --- | --- | --- |
| 20 Oct 2026 | JavaScript on the client and the server | TypeScript in both workspaces |
| 20 Oct 2026 | Google Sign-In is the account system | Form sign-up and login, with Google as an added path. Display name is the username |
| 21 Oct 2026 | Google covers login and logout | A Google session is bound to that token's subject. Logout of a Google session also revokes the Google credential in the browser. The raw ID token is not stored |
| 21 Oct 2026 | Users, including the wording around administrators, register with Google | Sign-up and Google create learners only. An administrator Google sign-in returns 403 and sets no cookie |
| 22 Oct 2026 | Queue entries as database records, all saved targets active, a one-way fallback after 60 seconds | In-memory queue. The learner checks targets for this attempt. Mutual fit only. No one-way fallback |
| 22 Oct 2026 | A user cannot read another user's profile | A matched partner, and a past partner from history, may see the partner card |
| 25 Oct 2026 | Calls are not recorded | Latest 60 seconds can be kept with a misconduct report. Admins can open the clip. Transcription is optional |
| 25 Oct 2026 | Administrators add exam templates without a code change | Templates live in the CEFR module and change by pull request |
| 26 Nov 2026 | An admin decision applies the warning or the ban | Filing the report applies the weight change. Confirm does not apply it again. Dismiss reverses it |
| 28 Nov 2026 | A block is never named on the client | The person who blocks is told. The other person is not told in an error |
| 28 Nov 2026 | A review has no written note | A rating under 3 stores a reason |
| During the call work | Relay when the direct path is blocked, and a notice of which path was used | Direct path and STUN only |
| During reputation work | Weight starts at 70, and a single lower-priority pool begins under 45 | New accounts start at 75. Pools are good, neutral, and bad, with a 30-second cross-pool wait |

Verification that does exist is recorded with the features. Call-history work is covered by server tests and by a Playwright test that an ended direct call appears for both users and survives a reload. Queue and matchmaking tests cover checked targets, blocks, pools, and a mutual match. Profile, sign-up, login, and session tests cover the account loop. Review, report, block, friendship, chat, and reputation tests cover Release 2.1. The recording verification note dated 17 November 2026 reports a clip of 59.6 seconds after more than a minute of capture, and an administrator playback check against the private bucket. Those numbers belong to that note. They are not a usability study, and this draft does not replace them with a new pass count.

#### 2.4.7 Acceptance tests for release 1.1

Table 6 restates the specification's release-1 criteria and the result in this repository. "Covered" means an automated test or a documented verification exercise exists for the behaviour the build actually has. "Partial" means the product behaviour is present and the written criterion is not fully met. "Replaced" means a later decision changed the criterion.

| ID | Criterion | Result |
| --- | --- | --- |
| AC-001 | A first Google sign-in creates a user, a profile at weight 70, and a session cookie | Replaced. New profiles start at weight 75 and display 4.0. The session cookie is covered by the account tests. This draft does not cite one end-to-end test that asserts the number 75 |
| AC-002 | Saving native, proficient, and target languages stores them, with proficient languages unverified | Covered by profile server tests and Playwright profile tests |
| AC-003 | `POST /queue` without guidelines acceptance returns 403 `GUIDELINES_REQUIRED` | Partial. The workspace redirects until the current version is accepted. The queue returns `GUIDELINES_REQUIRED` when a reputation warning is open. A direct join does not, by itself, re-check a missing first acceptance |
| AC-004 | An eligible user with no partner stays queued with no maximum wait | Covered by queue tests |
| AC-005 | Mutual fit is required for the whole wait | Covered. There is no one-way fallback. After 30 seconds the reputation pools may widen, and language fit still applies |
| AC-006 | `match.ready` shows the partner card and starts connecting, with no accept or reject | Covered by the two-user queue browser test and the call tests |
| AC-007 | A direct path is announced as direct, and a blocked path is announced as relay | Partial. Direct connection is tested. The relay half is not built |
| AC-008 | Mute and hang-up work on a mobile viewport, and hang-up ends the call for both people | Covered by the call browser tests |
| AC-009 | Hang-up before 6 seconds sets early drop-off, and hang-up at 6 seconds does not | Partial. The column exists on `call_sessions`. This draft does not cite a test that asserts the 6-second boundary |
| AC-010 | An administrator can read wait, connected, path, duration, and leave flags, with no media in that payload | Partial. History stores the call record for the participants. A dedicated admin metadata view is not the history screen |
| AC-011 | A finished call with a review and no report leaves no video object | Covered as a rule. A rating stores no media. A report is a separate action and can store a clip |
| AC-012 | Report stores the latest 60 seconds, sends the file to TurboScribe, and keeps the reported user's id | Partial. The report row and the clip upload exist. TurboScribe runs only when both environment values are set |
| AC-013 | An administrator approval stores that administrator's CEFR and sets verified | Covered by the certificate review flow and its tests |
| AC-014 | IELTS 8.5 maps to a proposed C2, IELTS 8.0 is borderline, and CELPIP returns four components | Covered by the CEFR module tests |

### 2.5 Release 2.1

Release 2.0 was the proposal's second iteration: reputation, a block list, session history, a way to request a previous partner, optional prompts, and matchmaker settings the team can adjust. The specification also described friend calls and a bounded group call. The proposal's out-of-scope section had excluded group calls. This revised plan is Release 2.1. It contains Iteration 2.1, which is the behaviour already in the repository, plus the Release 1 stories that Table 4 moved here.

Group text chat is part of messages and is in this release. A group video call is not. That video call is the extra feature the professor asked for. It is in progress, with an update expected on 16 December 2026. `call_sessions.kind` may already store the value `group`. That constraint is not a finished multi-person call.

#### 2.5.1 User stories

Table 7. Release 2.1 Must-have stories. These are Iteration 2.1.

| Story | Points | State |
| --- | --- | --- |
| After a call, a learner submits a rating. Under 3, a reason is required. Tags adjust weight. The rating stores no media | 5 | Done. Moved from Release 1 |
| Weight places the learner in a good, neutral, or bad pool, and the next match follows those pools | 8 | Done. New accounts start at 75. A warning opens when weight crosses from above 50 to 50 or below. The older "under 45" pool is not the rule in code |
| A learner can block a partner, and the pair is not matched again | 5 | Done. The blocker is told. The other person is not told in an error |
| A learner can re-request a previous partner and give them 30 seconds to accept | 5 | Done. A partner who is already on a call is reported as busy, and that attempt does not spend the 5-minute cooldown |
| Two people who have already talked can become friends and start from an invite | 5 | Done. Friendship is mutual |
| Friends can exchange direct messages, and a friend can open a group text chat | 8 | Done. This is text, not a group video call |
| A misconduct report keeps the evidence, applies the weight change, and an administrator can confirm, dismiss, or mark it abusive | 8 | Done. Dismiss restores the pre-report weight when nothing else has changed it. Marking a report abusive caps the reporter's weight at 20 |

Table 8. Release 2.1 stories not completed, with the reason.

| Story | Points | Why it is not done |
| --- | --- | --- |
| Relay when the direct path is blocked, and a notice of which path was used | 8 | Moved from Release 1. The call feature shipped direct-only |
| Prompts during the call follow the two proficiency levels and the target language | 5 | The dashboard shows three static prompts. There is no stored catalog |
| The team can change proficiency range, reputation thresholds, and maximum wait at runtime, and then measure the effect | 5 | The pool boundaries and the 30-second wait are constants in code |
| Speaking time and conversations-per-language are shown on the dashboard | 3 | Those aggregates are not stored. The screen shows N/A |
| The proposal's evaluation counts are computed from real sessions | 5 | Automated tests exist. A scripted study with outside learners does not |

Could-have for this release is transcription of a retained clip when the TurboScribe settings are present. Won't-have, carried forward from the proposal, are payments, credits, lessons, native applications, and live moderation. The group video call is not in this Won't list. It is the extra feature, and its task tables are not in this draft.

#### 2.5.2 Additional documentation

Release 2 behaviour is specified in `specs/specs.md` FR-014 through FR-024 and AC-015 through AC-028. Pool rules are in `docs/reputation-matchmaking.md`. The recording boundary is `docs/recording-buffer.md`. The verification note is `docs/recording-verification.md`.

#### 2.5.3 Release plan 2.1

Release 2.1 is complete enough to evaluate the second half of the project question when the Must stories in Table 7 are true, which they are in this repository:

1. Every ended call can collect a rating, and a rating stores no media.
2. Weight changes who gets matched next, through the three pools and the 30-second wait.
3. A block prevents a later queue match.
4. Session history can start a re-request.
5. Report evidence is tied to a misconduct report and can be reviewed by an administrator.
6. Friends and messages exist after a shared connection.

The measures named in the proposal are not yet computed: median time from joining the queue to a connected call, the share of waits that end with no partner, the share of calls that run to completion, the share that end in the first moments, and the number of reports per completed call. The relay is still open. Until those exist, the prototype can demonstrate that a report and a rating change the next match, and it cannot yet publish the proposal's field numbers.

Table 9. Release 2.1 plan. Points on the completed column are the Table 7 draft total, 44. Points still open are the Table 8 draft total, 26.

| Iteration | Begin | End | What it contains |
| --- | --- | --- | --- |
| Iteration 2.1 | 18 November 2026 | 12 December 2026 | Table 7, completed in the repository |
| Still open inside Release 2.1 | 13 December 2026 | 18 December 2026 | Table 8. Relay, prompt catalog, runtime settings, speaking-time totals, and the scripted measures |
| Extra feature | Update 16 December 2026 | Release 18 December 2026 | Group video call. Iteration 3 and Iteration 4 task tables are withheld |

#### 2.5.4 Iteration plan for the extra feature

The professor asked for one feature beyond Release 2.1. The team will use a group video call: more than two learners in one media session, entered by inviting friends, with media staying among the people who accepted. That feature is being built. It is not claimed as done in this draft. The teammate's update is expected on Wednesday 16 December 2026.

Iteration 3 and Iteration 4 task tables, with tasks, day estimates, and owners, are held until that update. This section does not invent them, and it does not reuse the Iteration 2.1 stories as if they were the extra feature.

#### 2.5.5 Additional documentation

`specs/implementation-plan.md` still says it is pending spec acceptance and contains a wave outline rather than task briefs. The order that was actually built is Table 9. The extra-feature briefs wait for 16 December.

#### 2.5.6 Progress monitoring

Release 2.1 is largely in the repository. The behaviour that makes it a different product from Release 1.1 is the part that changes the next match, and that part is present: pools, blocks, reviews, and reports. Friends, messages, and re-request are present with it.

Risks that should be watched through the release date:

- **The privacy claim and the buffer can drift apart.** Learners see a disclosure on the report dialog. The community guidelines need to say the same thing before a demonstration, including who can open the file and how long the bucket keeps it.
- **In-memory queue and match state die on restart.** That was accepted for a single server. It will confuse a staging test if the API restarts mid-wait, and it will not survive a second API process.
- **Direct-only calls will fail in some classrooms and cafés.** A demonstration plan that assumes every network can punch a direct path will fail for reasons that look like product bugs.
- **The deployment key.** The workflow is careful: a forced command, a digest check, a database backup, and a rollback. It cannot deploy until the dedicated public key is installed on the instance.
- **The group video call is the remaining product risk.** The database can store a `group` kind. The call the learner can join is still one-to-one. Treating group text chat as the group call would overstate the extra feature.
- **Spec drift.** The Draft banner remains. A reader who stops at the banner will think feature work has not started. This report is the description of the repository.

#### 2.5.7 Acceptance tests for release 2.1

Table 11. Release 2.1 acceptance tests. Several written criteria describe the older weight formula. The result column says what the code does.

| ID | Criterion | Result |
| --- | --- | --- |
| AC-015 | A rating changes weight by the specified amount and stores no video | Partial. Reviews store the rating, tags, and a reason when the rating is under 3, and they store no video. This draft does not re-derive the original +14 example as the only legal total |
| AC-016 | A user at weight 44 can match a regular-queue user. Weight 45 stays in the regular pool | Replaced. Pools are good 80–100, neutral 65–79, and bad 0–64. Cross-pool matching waits 30 seconds. Reputation tests cover the new boundaries |
| AC-017 | Two lower-priority users can match each other | Replaced by same-pool matching. Two bad-pool users can match each other. Good and bad cannot |
| AC-018 | A re-request with no answer for 30 seconds shows no response, and a repeat inside 5 minutes returns 429 | Covered for the quiet and the cooldown cases. A partner who is already on a call is told they are busy, and that attempt does not spend the cooldown. That busy message is a later deviation |
| AC-019 | Signalling toward a user who has blocked the sender is not forwarded | Partial. A block keeps the pair out of the queue. The sender who is blocked sees the ordinary no-answer result |
| AC-020 | An accepted friend invite starts a call without the queue | Covered by the invite path for a previous partner or a friend. This is still a two-person call |
| AC-021 | A group invite is capped and media stays among the participants who accepted | Not done. This is the extra feature. Group text chat does not satisfy it |
| AC-022 | Crossing the warning threshold blocks the queue until the current guidelines are accepted again | Covered for the weight crossing at 50. `POST /queue` returns `GUIDELINES_REQUIRED` while the warning gate is open |
| AC-023 | A 24-hour ban lifts by clearing `banned_until` and adding 1 to weight | Partial. Join is refused while `banned_until` is in the future. This draft does not cite a test of the +1 on lift |
| AC-024 | Three misconduct reports with no positive review between them ban the user | Partial. Filing a report updates the misconduct count and can suspend. The exact "three reports" path should be read from the report tests before a demonstration claims it |
| AC-025 | The partner card shows a displayed score and tags, and does not show the raw weight | Covered. Score is `Math.round(weight / 10) / 2`. Tags and counts are on the card |
| AC-026 | Dismissing a report reverses the filing change. A non-admin cannot fetch the video | Covered. Non-admin playback is refused. Dismiss restores the captured prior weight and count |
| AC-027 | Marking a report abusive sets the reporter's weight to at most 20 and requires the guidelines again | Covered by the report decision path |
| AC-028 | A prompt with a translation in the matched target language is shown in that language | Not done. The dashboard prompts are three fixed English strings |

## 3.0 Conclusions

The prototype answers the first half of the project question. Two learners can create accounts, declare complementary languages, accept guidelines, match without browsing a directory, and hold a direct video call that leaves a history row. Certificate review gives the administrator a concrete way to turn a claimed CEFR into a verified one. That loop is Release 1.1, and it is in the repository.

The prototype also answers more of the second half than the 17 November snapshot could. A rating and a misconduct report change weight. Weight changes the pool, and the pool changes the next match. A block keeps a pair apart. Friends can message, and a previous partner can be invited again. An administrator can open the report and the clip. That is Release 2.1.

The prototype does not yet answer the proposal's field question. The relay was deliberately left out of the call feature. Speaking-time totals are empty. The prompt list is static. The counts of wait, failure, completion, early hang-up, and reports have no study behind them. A group video call, the extra feature, is in progress and is not part of the result this draft interprets.

Several written decisions are now the real design and should be treated as such in the demonstration: TypeScript, form accounts plus Google, an in-memory mutual queue, reputation pools from a starting weight of 75, a partner card, code-reviewed CEFR templates, a 60-second evidence buffer with admin-only playback, and a reason on a rating under 3. The sentences in the September proposal that contradict those decisions are historical. `docs/proposal-deviations.md` is the correction.

The specification's Draft banner is still a documentation defect. The code, the tests, and the deviation log have outrun it. This report is the snapshot that puts those sources in one place. It leaves the status line unchanged.

## 4.0 Recommendations

1. Add the Iteration 3 and Iteration 4 task tables after the group-call update on 16 December 2026. Keep those tables about the group video call. Do not copy Iteration 2.1 into them.
2. Keep group text chat described as messages. Do not demonstrate it as the group video call.
3. Update the community guidelines, before any external demonstration, so they describe the rolling minute, the seven-day private retention, and administrator access.
4. Add the TURN relay and the on-screen path notice, or amend objective 2 so the prototype is explicitly direct-only and the demonstration networks are chosen with that limit.
5. Install the dedicated deploy key and run one observed deployment from `main`, including a failed-health rollback drill, before calling the staging objective done.
6. Run the proposal's measures on a staging build with scripted pairs before claiming wait time, completion, or report rate. Automated tests passing is the gate the proposal set for the suite. It is not a substitute for those measures.
7. Leave `specs/specs.md` marked Draft until a person accepts it. This report is not that acceptance.
8. Add the student numbers and signatures to the title page, paste the Appendix C captures into the Dropbox copy, and attach the approved proposal when the course submission asks for it as a separate file.

## Credits, license, and references

### Credits

The six authors of the proposal are the authors of the prototype. Proposal sections name a first drafter for some chapters: Jumhar Chrysos Viernes for target users and stakeholders, Moustafa Fadlalla for the feature list, and Kiana Kooshesh for the technical requirements, architecture, and requirements tables. Implementation has been shared through the team repository. This report does not rank contribution by commit count.

The rolling-buffer verification cited in section 2.4.6 is the team's note in `docs/recording-verification.md`, dated 17 November 2026.

### License

The repository is private coursework. No open-source license file is present. Third-party packages are used under their own licenses through npm. Product names in the literature review (Duolingo, Preply, italki, Babbel, HelloTalk, Tandem) belong to their owners and are cited as comparable products, not as endorsements.

### References

[1] Duolingo, Inc., "Q4 and full year 2025 shareholder letter," Feb. 26, 2026. [Online]. Available: https://www.sec.gov/Archives/edgar/data/1562088/000162828026012513/q4fy25duolingo12-31x25shar.htm. Accessed: Sep. 22, 2026.

[2] J. Bower and S. Kawaguchi, "Negotiation of meaning and corrective feedback in Japanese/English eTandem," *Language Learning & Technology*, vol. 15, no. 1, pp. 41–71, Feb. 2011, doi: 10.64152/10125/44237.

[3] Preply, "Online English tutors and teachers for private classes." [Online]. Available: https://preply.com/en/online/english-tutors. Accessed: Sep. 22, 2026.

[4] H. Lin, "Computer-mediated communication (CMC) in L2 oral proficiency development: A meta-analysis," *ReCALL*, vol. 27, no. 3, pp. 261–287, Sep. 2015, doi: 10.1017/S095834401400041X.

[5] M. Dooly and M. Vinagre, "Research into practice: Virtual exchange in language teaching and learning," *Language Teaching*, vol. 55, no. 3, pp. 392–406, 2022, doi: 10.1017/S0261444821000069.

[6] J. York, K. Shibata, H. Tokutake, and H. Nakayama, "Effect of SCMC on foreign language anxiety and learning experience: A comparison of voice, video, and VR-based oral interaction," *ReCALL*, vol. 33, no. 1, pp. 49–70, Jan. 2021, doi: 10.1017/S0958344020000154.

[7] E. A. Vogels, "The state of online harassment," Pew Research Center, Jan. 13, 2021. [Online]. Available: https://www.pewresearch.org/internet/2021/01/13/the-state-of-online-harassment/. Accessed: Sep. 22, 2026.

[8] E. McCallister, T. Grance, and K. Scarfone, "Guide to protecting the confidentiality of personally identifiable information (PII)," National Institute of Standards and Technology, Gaithersburg, MD, USA, NIST Special Publication 800-122, Apr. 2010.

[9] italki, "What is italki and how does it work?" [Online]. Available: https://www.italki.com/en/blog/what-is-italki. Accessed: Sep. 22, 2026.

[10] Babbel, "How does Babbel work?" [Online]. Available: https://www.babbel.com/how-babbel-works. Accessed: Sep. 22, 2026.

[11] HelloTalk, "Learn languages through language exchange." [Online]. Available: https://www.hellotalk.com/en. Accessed: Sep. 22, 2026.

[12] Tandem, "Tandem language exchange." [Online]. Available: https://www.tandem.net/. Accessed: Sep. 22, 2026.

[13] HolaThere team, "Engineering guardrails," `docs/engineering-guardrails.md`, version 2026-12-12.

[14] HolaThere team, "Proposal deviations," `docs/proposal-deviations.md`, entries dated 20 October 2026 through 29 November 2026.

[15] HolaThere team, "HolaThere spec," `specs/specs.md`, version 0.1, status Draft, last updated 2026-10-17, with later behaviour described by the deviation log and by this report.

[16] M. Cohn, *User Stories Applied: For Agile Software Development*. Boston, MA, USA: Addison-Wesley, 2004. The 3/5/8 points in Tables 3, 4, 7, and 8 are a draft scale in that spirit, not estimates from a planning workshop.

## Appendix A. Design document

The diagrams describe the repository on 12 December 2026. They do not include a group video session, because that feature is not built. Group text chat is included as conversations.

### A.1 Use cases

```mermaid
flowchart LR
  learner[Learner]
  admin[Administrator]
  subgraph learnerActions ["Learner actions"]
    signUp[Sign up or sign in]
    saveProfile[Save profile]
    acceptGuidelines[Accept guidelines]
    joinQueue[Join queue]
    callPartner[Hold a direct call]
    rateCall[Rate the call]
    fileReport[File a report]
    blockUser[Block]
    friends[Add a friend and message]
    rerequest[Re-request a previous partner]
  end
  subgraph adminActions ["Administrator actions"]
    reviewCert[Review a certificate]
    reviewReport[Review a report]
  end
  learner --> signUp
  learner --> saveProfile
  learner --> acceptGuidelines
  learner --> joinQueue
  learner --> callPartner
  learner --> rateCall
  learner --> fileReport
  learner --> blockUser
  learner --> friends
  learner --> rerequest
  admin --> reviewCert
  admin --> reviewReport
```

Figure 3. Use cases for a learner and an administrator. A group video call is not a use case in this draft.

### A.2 Class diagram

```mermaid
classDiagram
  class User {
    id
    email
    username
    role
  }
  class Profile {
    weight
    nativeLanguage
    warningGateOpen
    bannedUntil
    guidelinesVersionAccepted
  }
  class QueueEntry {
    targetLanguages
    joinedAt
    connectionId
  }
  class Match {
    id
    participants
  }
  class CallSession {
    kind
    connected
    path
    startedAt
    endedAt
  }
  class Review {
    rating
    tags
    reason
  }
  class MisconductReport {
    reporterId
    subjectId
    sessionId
  }
  class Block {
    blockerId
    blockedId
  }
  class Friendship {
    status
  }
  class Conversation {
    type
  }
  User "1" --> "1" Profile
  User "1" --> "0..1" QueueEntry
  Match "1" --> "1" CallSession
  CallSession "1" --> "0..*" Review
  CallSession "1" --> "0..*" MisconductReport
  User "1" --> "0..*" Block
  User "1" --> "0..*" Friendship
  Friendship "0..*" --> "0..*" Conversation
```

Figure 4. Domain classes. Queue entries and matches are in memory. The other types are rows in PostgreSQL.

### A.3 Object diagram

```mermaid
flowchart TB
  ada["Ada: User weight 75 pool neutral targets es"]
  bea["Bea: User weight 82 pool good offers es targets en"]
  match["Match id m1"]
  session["CallSession kind queue connected true path direct"]
  ada --> match
  bea --> match
  match --> session
```

Figure 5. One matched pair. Ada waited in the neutral pool. After 30 seconds she can match Bea in the good pool, because each offers a language the other checked. The raw weights are not shown on the partner card.

### A.4 Components

```mermaid
flowchart LR
  browserA[Learner A browser]
  browserB[Learner B browser]
  api[Node API]
  socket[Socket.IO]
  memory[In-memory queue and matches]
  db[(PostgreSQL)]
  s3[Private S3 bucket]
  webrtc[Direct WebRTC]
  browserA --> api
  browserB --> api
  browserA --> socket
  browserB --> socket
  socket --> memory
  api --> db
  api --> s3
  browserA --- webrtc
  browserB --- webrtc
```

Figure 6. Components. The browser never opens PostgreSQL. Media bytes go to S3 only for a retained report clip. Two browsers share one direct media path.

| Component | Responsibility |
| --- | --- |
| Next.js client | Sign-in, profile, guidelines, dashboard, queue, call, history, rating, report, friends, messages, admin certificates, admin reports |
| Node API | Sessions, profiles, guidelines acceptance, queue HTTP, invites, reviews, reports, blocks, friendships, chat, certificates, recording upload |
| Socket.IO | Queue state, `match.ready`, call signalling, presence, and chat notifications |
| In-memory queue and match | One waiting entry per user. One active pair. Lost on process restart |
| PostgreSQL | The durable rows in Figure 13 |
| Object storage | Optional private bucket for evidence clips. The database stores the object key, not the bytes |
| WebRTC | Direct media, with STUN. No TURN relay |

### A.5 Deployment

```mermaid
flowchart TB
  user[Browser]
  subgraph lightsail [Lightsail us-east-1]
    caddy[Caddy HTTPS]
    web[holathere-web]
    apiSvc[holathere-api]
    pg[(PostgreSQL holathere)]
  end
  actions[GitHub Actions on main]
  bucket[S3 recordings bucket]
  user --> caddy
  caddy --> web
  caddy --> apiSvc
  apiSvc --> pg
  apiSvc --> bucket
  actions --> lightsail
```

Figure 7. Deployment. Local development uses the same two processes on ports 3000 and 4000, with certificates from `scripts/dev-client.mjs`. The Actions deploy key was still pending installation when `docs/automatic-deployment.md` was written.

### A.6 Packages

```mermaid
flowchart TB
  subgraph client [apps/client]
    appDir[app routes]
    components[components]
    lib[lib]
  end
  subgraph server [apps/server]
    controllers[controllers]
    services[services]
    repositories[repositories]
    sql[sql migrations]
  end
  appDir --> components
  components --> lib
  controllers --> services
  services --> repositories
  repositories --> sql
```

Figure 8. Packages. `apps/client` is the Next.js workspace. `apps/server` is `@holathere/server`. Tests sit beside each workspace, and browser tests sit in `e2e/`.

### A.7 Activity

```mermaid
flowchart TD
  startNode[Signed in and guidelines accepted] --> join[Join queue with checked targets]
  join --> wait[Wait in a reputation pool]
  wait --> paired{Mutual language and pool rule}
  paired -->|No| wait
  paired -->|Yes| card[Show partner card]
  card --> media[Direct call]
  media --> hangUp[Either person hangs up]
  hangUp --> hist[Write call history]
  hist --> choice{Optional follow-up}
  choice --> rate[Store a rating]
  choice --> file[File a report and keep the clip]
  choice --> leave[Return to the dashboard]
```

Figure 9. Activity from join to hang-up. A block skips the pair at the pool rule. A group video call is not a branch.

### A.8 Sequence diagrams

```mermaid
sequenceDiagram
  participant Browser
  participant API
  participant DB
  Browser->>API: POST /session/login
  API->>DB: Find user by email or username
  DB-->>API: Account
  API-->>Browser: Set holathere_session
```

Figure 10. Sign-in sequence. Google sign-in is the same cookie with a subject check. An administrator presenting a Google token receives 403 and no cookie.

```mermaid
sequenceDiagram
  participant A as Learner A
  participant API
  participant B as Learner B
  A->>API: POST /queue
  B->>API: POST /queue
  API-->>A: match.ready
  API-->>B: match.ready
  A->>B: WebRTC media, direct
  B->>A: WebRTC media, direct
```

Figure 11. Match and call sequence. Signalling crosses the server. Media does not. The server authorizes call events against the match and the owning tab.

```mermaid
sequenceDiagram
  participant Browser
  participant API
  participant DB
  participant S3
  Browser->>API: POST /calls/id/report
  API->>DB: Insert misconduct report and apply weight
  Browser->>API: POST /calls/id/recordings
  API->>S3: Store WebM
  API->>DB: Attach object key
```

Figure 12. Report sequence. The report is stored even when the clip cannot be uploaded. Playback is a later admin request and returns a short-lived URL.

### A.9 Entity relationship diagram

```mermaid
erDiagram
  users ||--|| profiles : has
  users ||--o{ proficient_languages : speaks
  users ||--o{ target_languages : wants
  users ||--o{ certificate_submissions : uploads
  call_sessions ||--o{ call_participants : includes
  users ||--o{ call_participants : joins
  call_sessions ||--o{ reviews : receives
  call_sessions ||--o{ misconduct_reports : may_have
  misconduct_reports ||--o| retained_media : keeps
  call_sessions ||--o{ recording_clips : may_have
  users ||--o{ friendships : requests
  users ||--o{ blocks : creates
  conversations ||--o{ conversation_members : has
  conversations ||--o{ messages : contains
  users ||--o{ report_outcome_notices : receives
```

Figure 13. Entity relationship diagram for the tables created by `apps/server/src/db/migrate.ts`. Queue entries are not a table. `profiles.weight` defaults to 75 after `019_reputation_matchmaking.sql`. `call_sessions.kind` allows `queue`, `friend`, `group`, and `rerequest`. A `group` value is reserved for the extra feature and is not evidence that a group video call exists.

### A.10 Session rule

The session cookie is HTTP-only. A Google session stores the Google subject inside the signed cookie payload and accepts a later request only while that subject still matches the account. A password session has no Google subject. Logout clears the cookie. Logout after Google sign-in also disables automatic Google sign-in in that browser.

## Appendix B. Test plan

### B.1 Goals

The testing strategy in the proposal has seven levels: unit, integration, system, user acceptance, usability, security, and performance. This appendix states what the repository runs, what it does not run, and what would have to be true before the evaluation numbers in the proposal can be published. The five plans the week-14 sheet names are B.6.1 through B.6.5.

### B.2 Assumptions

- Local PostgreSQL is migrated with `npm run migrate`, and the root `.env` is present.
- Playwright runs against an already started `npm run dev`.
- Browser media tests use synthetic camera and microphone devices.
- The recording upload test can run without Amazon Web Services. A separate opt-in exercises the real bucket.
- Server tests use in-memory repositories where they are testing rules. PostgreSQL reputation tests run only when `REPUTATION_TEST_DATABASE_URL` is set.
- A group video call is out of this plan until the 16 December update.

### B.3 Risks and assets

The asset is a large automated suite around accounts, matching, calls, certificates, reviews, reports, blocks, friendships, chat, and the recording window. The risk is treating that suite as the usability and performance study the proposal promised. A second risk is a green direct-path test hiding the missing relay. A third is running Playwright against a stale process and blaming the product. A fourth is counting group-chat tests as group-call tests.

### B.4 Scope

Features to be tested: accounts and sessions, profile validation, guidelines acceptance, queue membership, mutual matchmaking, reputation pools, partner card, call setup and hang-up, mobile controls, screen share, call history, reviews, misconduct reports, blocks, friendships, direct and group text chat, invites, CEFR mapping, certificate review, recording-window length, and recording authorization.

Features not tested as if they were done: the TURN relay, proficiency-based prompts, speaking-time totals, runtime matchmaker settings, a group video call, and any measure that needs a population of learners.

### B.5 Tools

Table 12. Testing tools.

| Tool | Use |
| --- | --- |
| Node.js test runner | `npm run test:server` and `npm test -w @holathere/server` |
| Playwright | `npm test` and `npm run test:e2e`, against `https://localhost:3000` |
| Node coverage | `npm run test:coverage`, writes `coverage/server.lcov` |
| PostgreSQL | Optional reputation integration tests |

### B.6 Testing procedures

The objective is to show that each shipped story has an automated check, and to keep unshipped stories out of the pass list. Entry requires a migrated database for the suites that use one, and a running dev server for Playwright. Exit for this draft is an honest result column in Tables 6 and 11, not a claim that every proposal target has been measured.

#### B.6.1 Unit test plan

Unit and module tests live in `apps/server/test/`. They cover account rules, Google admin refusal, session binding, profile rules, the CEFR module, certificate validation, queue rules, matchmaking, reputation pools, call authorization, call history, reviews, reports, blocks, friendships, chat rules, invites, and the recording window. They use in-memory repositories unless the test name says PostgreSQL. Subsystems selected for unit tests are the ones with a pure rule: matchmaking, reputation, account validation, and report decisions. The group video call has no unit tests yet.

#### B.6.2 Integration test plan

Integration tests check a boundary between two parts. Playwright drives the client against the running API for sign-up, login, profile, queue, matchmaking, the two-browser call, history, recording, reputation, and reviews. Server files whose names end in `integration` or `Postgres` check friendships, chat, presence, call history, and reputation against a database or a socket. Order of integration for a demonstration is account, profile, guidelines, queue, call, history, then rating or report. Chat and friendships integrate after a shared connection. The client does not integrate with PostgreSQL directly.

#### B.6.3 Functional test plan

Functional tests are the story checks in Tables 6 and 11. They are black-box where a Playwright spec exists, and module-level where only the server suite exists. Order of acceptance by function is the learner loop first, then the administrator certificate and report screens, then friends and messages. A function with no spec is listed as Partial, Replaced, or Not done. Test cases in those tables are the criteria, not a separate spreadsheet.

#### B.6.4 Acceptance test plan

Acceptance is Tables 6 and 11, plus the demonstration script in Appendix C. A story is accepted for the demonstration when a learner can see the success state, or when an administrator can see the certificate or the report. The proposal's 90 percent unaided-completion target is not this plan. No outside learner has run that script for a recorded score. The group video call is excluded until 16 December.

#### B.6.5 Non-functional test plan

Security checks that exist: a missing session returns 401, an administrator Google sign-in returns 403, a learner cannot open recording playback, and a login-injection case is rejected in the browser before the request is sent. Privacy checks that exist: media bytes are not a database column, and playback is admin-only and short-lived.

Performance, stress, and usability are not run as studies. The proposal's targets remain: match within 20 seconds when a complement is already waiting, connect within 5 seconds on a direct path in similar geography, media around 150 ms in that lab, and 90 percent of scripted users finishing unaided. The in-memory queue is specified for one process and a small concurrent set. That matches a prototype and does not match a load target. Limits that are enforced in code, and are not capacity tests, are a recording clip of about 60 seconds and 12 MiB, an introduction of at most 500 characters, and a password of at least 12 characters with the four character classes.

### B.7 Schedule and deliverables

Table 13. Test schedule. Weeks follow section 10 of the proposal.

| When | Task |
| --- | --- |
| Weeks 5–10 | Tests added beside Release 1.1 features |
| Weeks 11–13 | Tests added beside Release 2.1 features |
| Week 14 | This plan. The scripted user-acceptance pass and the proposal's field measures are still unscheduled |
| After 16 December 2026 | Add tests with the group video call. Do not mark that feature passed in advance |

Table 14. Test deliverables.

| Deliverable | Where it is |
| --- | --- |
| Unit test | `apps/server/test/` |
| System and integration test | Playwright `e2e/`, plus the server integration files |
| Acceptance test | Tables 6 and 11 |
| Stress test | Not produced |
| Performance test | Not produced |
| Screen prototypes | Appendix C slots, captures still required for Dropbox |
| Defect reports | GitHub issues and the deviation log. This draft does not attach a new defect summary |
| Test logs | Local `test-results/` and the 17 November recording note. A fresh log is produced by re-running the suites |

## Appendix C. End-user and administrator manuals

These steps match the repository on 12 December 2026. The root `README.md` is the install guide. Secret values stay with the project owner. Each figure is a slot. Take the capture on a running local session and paste it into the Dropbox copy. The local site is `https://localhost:3000` after `npm run dev`.

### C.1 Learner

1. Open the site over HTTPS. Accept the browser's certificate warning for the local certificate, then allow the camera and microphone.

Figure L1. Sign-in page. Capture the email, username, and password form and the Google button.

2. Create an account with an email, a username, and a password, or use the Google button. A new Google account stops on the username step. The username is the name partners see. The seeded learner `ada.email@example.com` / `AdaByEmail` uses the password in the README.

Figure L2. Profile editor. Capture one native language, one proficient language with a CEFR, and one target language.

3. Read the community guidelines and accept them. The dashboard stays closed until you do.

Figure L3. Guidelines page. Capture the accept control.

4. On the dashboard, leave checked the target languages you want for this attempt. Join the queue. Leave the queue if you want to stop. Matching is automatic. The partner card introduces the other person, including the displayed score, and does not ask you to approve them.

Figure L4. Dashboard queue. Capture the target checklist and Join queue.

5. In the call, mute, turn the camera off, hang up, and, on a desktop browser, share a screen. Hang-up ends the call for both people.

Figure L5. Call. Capture mute, camera, hang-up, and Report.

6. On the feedback screen, submit a rating. A rating under 3 asks for a reason. Open history to see past attempts, including ones that did not connect.

Figure L6. Feedback and history. Capture the rating control and one history row.

7. During a call, Report freezes the preceding minute. Confirming files the report and uploads the clip when storage is configured. You can block and leave, leave, or keep talking. You will not get a preview or a download.

Figure L7. Report dialog. Capture the disclosure and Report user.

8. Open Friends to add a mutual friend, and Messages to open a direct chat or a group text chat. Re-request a previous partner from history. A group video call is not in this manual.

Figure L8. Friends or messages. Capture one conversation. Do not caption it as a group video call.

### C.2 Administrator

1. Sign in with the administrator password account `ada.admin@example.com` / `AdaAdmin`. Google sign-in will not open an administrator account. The session opens `/admin`.

Figure A1. Admin home. Capture Certificate Management and Misconduct reports. User Management has no destination yet. Leave that tile out of the capture, or show it and say it has no page.

2. Open the certificate queue. Each submission shows the uploaded file, the scores, and the level the CEFR module suggests. Type the CEFR you are willing to store, then approve or reject. Approval sets the verified mark.

Figure A2. Certificate review. Capture one submission and the approve control.

3. Open Misconduct reports. A report shows the clip when one was stored, the transcript when it is ready, and the actions confirm, dismiss, and mark abusive. Playback is a short-lived link to the private object.

Figure A3. Report review. Capture one report and the decision controls.

### C.3 Operator

1. Install dependencies from the repository root, copy `.env.example` to `.env`, create the PostgreSQL database named `holathere`, and run `npm run migrate`. Seed with `npm run seed` only on a development database.

Figure A4. Migrate output. Capture the terminal listing the SQL files through `020_reputation_details.sql`.

2. `npm run dev` starts the API and the HTTPS client together.
3. `npm run test:server` runs the backend suite. `npm test` runs Playwright and expects the dev servers to be up.
4. Production deploys from GitHub Actions on `main` into the existing Lightsail application, with a database backup and a rollback if health checks fail. Complete the one-time deploy-key installation in `docs/automatic-deployment.md` before relying on that workflow. Do not commit `.env` or the deploy private key.

## Appendix D. What this draft withholds

Iteration 3 and Iteration 4 are the extra feature, a group video call. Their task tables, owners, and day estimates are not in this file. Add them after the update expected on 16 December 2026. Release 1.1 and Release 2.1 above are complete enough to read without those tables.

The approved proposal remains `docs/COMP313 Project Proposal - detailed.md` and `docs/Project_Proposal.md`. Attach them to the course submission when a separate file is required.
