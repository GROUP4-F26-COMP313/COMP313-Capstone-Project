# HolaThere: A Matchmaking Video App for Language Learners

**TAC Technical Report**

| | |
| --- | --- |
| Submitted by | Jumhar Chrysos Viernes, Moustafa Fadlalla, Kiana Kooshesh, Nguyen Trung Nguyen, Ernesse Marie Berlin, Deksan Said |
| Team | Group 4 |
| Course | Software Development Project 2 (COMP313-001) |
| Submitted to | Luiz Paulo Parente Ferraz Do Amaral |
| Institution | Centennial College, School of Engineering Technology and Applied Science |
| Date | 17 November 2026 |
| Baseline | `main` at the merge of the deployment workflow and the rolling recording buffer |
| Source proposal | `docs/COMP313 Project Proposal - detailed.md`, submitted 27 September 2026 |

This report follows the Centennial TAC technical-report outline: introduction, methodology and results, release plans, progress, acceptance tests, conclusions, recommendations, and appendices. It describes the prototype as merged on `main`. Work that exists only on other branches is named as not yet released.

Student numbers are not stored in the repository. Add them on the title page before submission.

## Declaration of authorship

This report is joint coursework by the six students named above. The team wrote the proposal, the specification, and the software it describes. Later decisions that differ from the submitted proposal are recorded in `docs/proposal-deviations.md` and are restated here so the report stays consistent with the build.

## Abstract

HolaThere is a web prototype that places two adult language learners in one live practice conversation. A learner creates an account, saves the languages they speak and the languages they want to practice, accepts the community guidelines, and joins a queue. The server pairs them with the longest-waiting person whose languages fit in both directions, shows a partner card, and connects a direct browser-to-browser call. Session facts are stored. A rolling minute of the call can be kept only when a participant saves report evidence.

The proposal set a four-month, two-iteration plan. By 17 November 2026, which this report treats as week 10, release 1 is largely on `main`: accounts, profiles, guidelines, the queue, matchmaking, the call, call history, certificate review, and a staging deployment workflow. Release 2 is only partly started. Call history and the evidence buffer arrived early. Reputation, blocks, friend calls, group calls, re-request, and the post-call rating screen are not on `main`. The original promise of a TURN relay, and of no stored media at all, has changed. Those changes are documented below.

## List of figures

- Figure 1. Session path from sign-in to a stored call record.
- Figure 2. Week-by-week position against the proposal schedule.

## List of tables

- Table 1. Consolidated user roles.
- Table 2. Personas carried forward from the proposal.
- Table 3. Release 1 user stories and their state on `main`.
- Table 4. Release 1 iteration plan against the 14-week schedule.
- Table 5. Release 1 acceptance tests.
- Table 6. Release 2 user stories and their state on `main`.
- Table 7. Release 2 acceptance tests.
- Table 8. Proposal statements that the build has changed.
- Table 9. Automated test suites on `main`.

## 1.0 Introduction

Language learners can already study alone. Duolingo reported 133.1 million monthly active users in the fourth quarter of 2025 [1]. A live conversation is a different step. A tutor has to be chosen, booked, and paid. A language-exchange partner usually has to be searched for, messaged, and scheduled. Research on web-based tandem practice treats that logistical friction as a real barrier [2]. HolaThere is a four-month academic prototype aimed at that gap. It does not replace a course or a teacher. It asks how far a small peer-to-peer video system can carry a two-person practice call when matchmaking stays thin and monitoring happens after the call.

The industry context is a crowded set of language products that still leave this step open. italki and Preply sell a booked hour with a tutor [3], [9]. Babbel and Duolingo keep practice inside lessons [1], [10]. HelloTalk and Tandem already offer free peer exchange, and they ask the learner to find the partner [11], [12]. HolaThere takes the peer arrangement and removes the search. The learner sets a profile, joins a queue, speaks with one complementary person, and leaves a record of the session.

The report covers the prototype built in COMP313-001 from the approved proposal through the software on `main` on 17 November 2026. It includes the problem, the literature the proposal relied on, the roles, both releases, the progress actually merged, and the tests that exist. It omits business plans, payments, native mobile applications, and any claim that the prototype has been measured with outside learners. The procedures are the ones in the proposal: two Agile iterations, a written specification before feature work, automated tests beside each feature, and a deviation log when the build leaves the proposal.

The work was undertaken because the speaking gap is real, because a student team can finish a narrow version of it, and because the course requires a documented path from proposal to working software. The problem, restated as a build question, is whether one queue, one direct call, and a post-call record are enough for two adult learners to practice together without a directory, a tutor, or a stored conversation.

Week numbers in this report assume the 27 September proposal closed weeks 1–2 of the schedule in section 10 of the detailed proposal. Under that reading, 17 November 2026 falls in week 10. If the section start date differs, the week label moves and the feature status does not.

## 2.0 Methodology and results

The team followed the Agile-inspired plan in the proposal. Iteration 1 builds the core loop: account, profile, guidelines, queue, match, and call. Iteration 2 adds the behaviour that needs that loop first: reputation, blocks, a way to meet a previous partner again, and prompts. The team works in short cycles, reviews pull requests on GitHub, and records a decision in `docs/proposal-deviations.md` when it differs from the submitted proposal.

A written specification sits in front of the code. `specs/specs.md` holds the functional requirements, business rules, and acceptance criteria. `specs/contracts/` holds the HTTP, WebSocket, and domain contracts. `docs/engineering-guardrails.md` holds the shared rules for secrets, data access, sessions, errors, and privacy. The specification file is still marked Draft. Feature code on `main` has moved ahead of that status marker. The deviation log is the place where those later decisions are written down.

The stack on `main` is TypeScript on both sides. The client is a Next.js application in `apps/client`. The API is a Node.js service in `apps/server`, with HTTP for records and Socket.IO for the queue and for WebRTC signalling. PostgreSQL stores accounts, profiles, guidelines acceptance, certificate submissions, call sessions, and recording-clip metadata. The waiting queue and the active match live in memory in one server process. Media travels directly between the two browsers. WebRTC uses a public STUN server for address discovery. There is no TURN relay in the current call path.

Testing uses the Node.js built-in test runner for the server and Playwright for the browser. The proposal named Vitest. The suites that landed are the Node runner and Playwright. Server tests do not need the development servers. Playwright expects `npm run dev` to be running already and opens the local HTTPS site.

### 2.1 Literature review

The proposal's literature is the literature of this report. No new study was commissioned. The sources support a modest claim: many people study a language in an app, live practice with a person is priced separately, computer-mediated conversation can help and can also fail, and a smaller product has a smaller place for harm to repeat.

Duolingo's shareholder letter supplies the scale of self-study demand: 133.1 million monthly active users, 52.7 million daily active users, and 12.2 million paid subscribers in the fourth quarter of 2025 [1]. That figure is evidence of a large learner population. It is not evidence that those users want HolaThere.

Bower and Kawaguchi's study of Japanese/English eTandem describes the practice this prototype is trying to make reachable: two learners helping each other across a language pair, with the practical difficulties of scheduling and commitment still in the way [2]. Lin's meta-analysis of 25 studies found a moderate positive effect of computer-mediated communication on second-language oral proficiency, and it also found that the effect depends on the task, the length of the activity, and the measure used [4]. Dooly and Vinagre warn that virtual-exchange gains are easy to overstate when assessment is thin [5]. York, Shibata, Tokutake, and Nakayama found that voice, video, and virtual-reality conversation all reduced foreign-language anxiety in a study of 30 Japanese university students, with no statistically significant difference among the three modes [6]. Together these sources justify a live video conversation as a plausible way to practice. They do not justify a claim that HolaThere produces fluency.

The cost comparison in the proposal uses public Preply English-tutor listings, which showed average rates around US$25 an hour for native speakers at the time of access [3]. One such hour each week is on the order of US$100 a month before a marketplace's own billing. HolaThere does not sell that professional hour.

Safety sources set the limit of the monitoring design. Pew Research Center found that 41 percent of U.S. adults had experienced at least one of the forms of online harassment it measured [7]. NIST's guide on protecting personally identifiable information states the minimization principle the proposal adopted: collect and retain less, and there is less to expose [8]. The proposal therefore excluded call recording. A later team decision, recorded on 25 October 2026, keeps the latest 60 seconds only when report evidence is saved. Section 2.4.6 and Table 8 describe that change. The literature still supports minimization. The buffer is a narrowing of the original privacy sentence, and the report does not pretend the original sentence is unchanged.

Product descriptions of italki, Babbel, HelloTalk, and Tandem locate the opening the prototype is built for [9], [10], [11], [12]. Paid tutors require a booking. Self-study apps never put two learners on a call. Social exchange apps already offer a free partner and still require a search. HolaThere's difference is the queue, the single call, and the post-call record.

### 2.2 Proposed solution

A learner fills in a profile, accepts community guidelines, and joins a queue for one or more saved target languages. The matchmaker selects the longest-waiting partner such that each person offers at least one language the other checked. Native and proficient languages count, whether or not a certificate has been approved. The match is automatic. The partner card is information. There is no second accept or decline step, and there is no directory of people to browse.

Both browsers then open a one-to-one call. Signalling (the session description and the network candidates) passes through the server. Audio and video go directly between the browsers when the network allows a direct path. The current build tells the user when that path fails to connect, waits through a short recovery, and ends the call. It does not fall back to a relay. That is a known gap against objective 2 in the proposal, which asked for a relay when the direct path is blocked and a plain notice of which path was used.

When the call ends, both participants receive a call-history record, including attempts that did not connect. Speaking-time totals on the dashboard are still empty, because those aggregates are not computed yet. Icebreaker prompts on the dashboard are a fixed list.

An administrator reviews uploaded proficiency certificates. The CEFR suggestion comes from versioned test templates in code for IELTS, CELPIP, TOEFL, TEF Canada, and TCF Canada. The administrator types the level that will be stored. The checkmark on a proficient language stays off until that approval.

Figure 1 shows the path a session takes on `main`.

```mermaid
flowchart LR
  signIn[Sign in] --> profile[Profile]
  profile --> guidelines[Guidelines]
  guidelines --> queue[Queue]
  queue --> match[Mutual match]
  match --> card[Partner card]
  card --> call[Direct call]
  call --> history[Call history]
  call --> evidence[Report evidence]
```

Figure 1. Session path from sign-in to a stored call record. Report evidence is optional and exists only after the in-call Report action. The rating screen from the proposal is not on this path yet.

The client is served over HTTPS in development, on port 3000, with certificates generated for localhost and the host's LAN addresses so a phone on the same network can open the camera. The API listens on port 4000 and is reached through a same-origin rewrite. Production is an existing Lightsail application in `us-east-1`, with Caddy, PostgreSQL, and two services for the API and the web app. GitHub Actions on `main` is written to test, package, migrate, and switch that application, and to restore the previous release if local health checks fail. The deployment notes still record that the one-time installation of the dedicated deploy key was pending, so this report does not claim that every merge has already updated the public site.

### 2.3 User role modelling

#### 2.3.1 Brainstorm and group

The proposal's stakeholder table grouped people by proficiency and by authority. Beginner learners (A1–B1) need a partner who is comfortable in the target language and who is not so far ahead that the conversation collapses. Advanced learners (B2–C1) need a partner who can sustain an unscripted conversation. An administrator needs a way to review certificates, see reports, manage blocks, and adjust matchmaking thresholds.

A second pass during specification collapsed the two learner rows. Both rows want the same product action: join a queue and talk with one complementary person. Proficiency remains a field on the profile. It is not yet a matchmaking filter. The build therefore has one learner role, with a self-claimed CEFR on each proficient language and an optional verified flag after an administrator approves a certificate.

The same pass split "signing in" from "being a learner." A person can arrive through the form or through Google. A brand-new Google account must choose a username before the rest of the application opens. An administrator is a learner account that has been given the admin role outside the public sign-up form. Public sign-up and Google sign-in create learners only. An administrator who presents a Google token for that email is refused.

Two roles from the proposal were discussed and left out of the build: a paying tutor, and a live moderator who watches calls. The proposal's out-of-scope section already excludes payments and live moderation. Harm is handled by ending the call, saving report evidence, and, in release 2, blocking and reputation. Nobody on the team watches a session in progress.

#### 2.3.2 Consolidated user roles

Table 1. Consolidated user roles.

| Role | How the person enters | What the role can do on `main` | What the proposal still expects |
| --- | --- | --- | --- |
| Learner | Form sign-up, or Google sign-in with a new or existing learner email | Profile, guidelines, queue, match, call, call history, certificate upload, in-call report evidence | Post-call rating, tags, and note; block; re-request a previous partner |
| New Google learner | Google sign-in for an email the system has never stored | Must save a username before continuing. The username is the display name | The proposal treated Google sign-in as the whole account system and did not specify a username |
| Administrator | Provisioned outside public sign-up. Password sign-in | Review certificate submissions, approve or reject, see the module's suggested CEFR, open a stored recording only through the admin playback route | Review misconduct reports, transcripts, blocks, and matchmaker settings |
| Anonymous visitor | No session | Sign-up and sign-in screens. A visit to a signed-in page returns to sign-in | Same |

A matched learner may see the partner card: display name, native language, proficient languages with the claimed CEFR, a verified mark when it is true, and target languages. There is no public profile page. Other users still cannot read another user's profile, reports, or history through the API.

#### 2.3.3 Description of user roles and personas

Table 2. Personas carried forward from the proposal. They are illustrations of one session, not launch markets.

| Persona | Situation | What the current prototype can do for them | What it cannot do yet |
| --- | --- | --- | --- |
| University student in Toronto, learning Spanish on a weeknight | Wants a conversation without booking a tutor | Create a profile with Spanish as a target, join the queue, and enter a direct call with someone who offers Spanish and wants a language the student offers | Filter by proficiency band, time zone, or availability. Fall back to a relay on a campus network that blocks direct connections |
| Working professional in Osaka, learning English on a lunch break | Has a short window and does not want a long search | The same queue and call, from a mobile browser, with mute and hang-up kept reachable | A wait limit, a reputation gate, or a prompt chosen for the two proficiency levels. The dashboard prompts are static |

The administrator persona is a member of the team operating the certificate queue, not a full-time moderator. On `main` that person can open the admin certificate screens and can request a short-lived playback URL for a stored clip. They cannot yet dismiss a misconduct report, reverse a tag, or edit guidelines in a rich admin workflow beyond the guidelines acceptance record.

#### 2.3.4 Additional documentation

Role behaviour is specified in `specs/specs.md` (FR-001, FR-002, FR-003, FR-006, FR-012, and FR-013) and in `docs/engineering-guardrails.md` section 3. The partner-card exception to "no one reads another user's profile" is the deviation dated 22 October 2026.

### 2.4 Release 1.0

Release 1 is the core loop from the proposal's iteration one, plus the account and certificate work the team pulled into the first build: sign-in, profile, guidelines, Find Partner, a completed one-to-one call, session metadata, and enough administration to approve a proficiency certificate.

#### 2.4.1 User stories

Table 3. Release 1 user stories and their state on `main`.

| Story | State on `main` |
| --- | --- |
| A new learner can sign up with email, username, and password, and land in the profile | Done. Password rules require 12 characters with a digit, an uppercase letter, a lowercase letter, and a special character. Usernames are 1–32 characters, start with a letter, and are unique without regard to case |
| A learner can sign in with an email or a username | Done |
| A learner can sign in with Google. A new Gmail creates a learner account and asks for a username. An existing learner email signs in to that same account | Done. One email is one account. Administrators cannot use this path |
| A learner can save one native language, one or more proficient languages with a claimed CEFR, any number of target languages, and a short introduction | Done for English, Spanish, and French. Time zone and availability, which the proposal required before queueing, are not fields on the profile |
| A learner who has not accepted the current guidelines cannot reach the dashboard | Done in the client. The dashboard redirects to the guidelines page. The queue service itself still checks username, native language, a saved target, and an active ban. It does not yet return the spec's `GUIDELINES_REQUIRED` error |
| A learner can join the queue with one or more checked target languages, see elapsed wait, and leave | Done. The queue is in memory. One entry per account. The joining tab owns the entry. Refresh or disconnect removes it. Reconnect does not auto-join |
| Two learners match only when each offers a language the other checked, and the longest-waiting compatible person is chosen | Done. Compatibility does not relax with time. Proficiency proximity and availability overlap are not filters |
| Both learners see a partner card and the call starts connecting, with no accept or decline | Done |
| Either person can mute, hang up, switch camera, and, on desktop, share a screen or change the microphone and speaker | Done. Mobile has no screen-share control and can still receive a desktop share. Call controls were checked at a phone-sized layout |
| A finished or failed attempt appears in both participants' call history | Done |
| A learner can upload a certificate, and an administrator can approve a CEFR | Done. Templates for IELTS, CELPIP, TOEFL, TEF Canada, and TCF Canada live in code. CELPIP stays as four component results until the administrator chooses one level |
| When a direct path is blocked, the call relays and both people are told which path is in use | Not done. The call uses STUN and a direct path. Setup that cannot connect ends after the recovery window |
| After hang-up, each person submits a rating, tags, and an optional note, and no media is stored | Not on `main`. History is stored. The rating screen is on another branch. A separate in-call action can store up to about 60 seconds of evidence; see release 2 |

#### 2.4.2 Additional documentation

- `specs/specs.md` FR-001 through FR-013, and acceptance criteria AC-001 through AC-014.
- `specs/matchmaking.md` and `specs/peer-call.md`.
- `specs/contracts/interfaces.md`, `specs/contracts/events.md`, and `specs/contracts/domain.md`.
- `docs/proposal-deviations.md`.
- `docs/postgresql-setup.md` and the root `README.md`.

#### 2.4.3 Release plan 1.0

Release 1 is complete enough to demonstrate when a learner can do all of the following on a desktop browser and on a mobile browser, against the staging site or a LAN HTTPS session:

1. Create an account or sign in with Google, except for the administrator, who uses the password.
2. Save a native language, at least one proficient language, and at least one target language.
3. Accept the guidelines and open the dashboard.
4. Join the queue and match with a complementary partner who is already waiting.
5. See the partner card and complete a direct call, including mute and hang-up.
6. Find the ended call in history after reload.
7. As an administrator, approve a certificate so the proficient language shows verified.

The release is not complete against the written objectives until the relay path exists, the post-call rating is on `main`, the server itself refuses the queue without guidelines acceptance, and the profile either stores availability or the proposal is formally amended.

#### 2.4.4 Iteration plan for release 1.0

Table 4 maps the proposal schedule onto the work. Figure 2 is the same plan as a position marker.

| Weeks | Proposal milestone | Result by 17 November 2026 |
| --- | --- | --- |
| 1–2 | Approved scope and requirements | Proposal submitted 27 September 2026 |
| 3–4 | Architecture, database design, repository | Spec, contracts, guardrails, and SQL migrations are in the repository. The spec status line still says Draft |
| 5–6 | Google sign-in, profiles, guidelines | Accounts, profiles, and the guidelines page are on `main`, with the additions in Table 8 |
| 7–8 | Queue, matching rules, WebRTC signalling | Queue, mutual matchmaking, partner card, and signalling are on `main` |
| 9–10 | Call controls, session records, post-call reports, integrated MVP | Call controls, history, certificate review, and the evidence buffer are on `main`. The post-call rating is not |
| 11 | Selected iteration-two features | See release 2. History and the evidence buffer landed early. Reputation and blocks have not |
| 12 | Functional, integration, security, and usability results | Automated suites exist. A numbered usability study does not |
| 13 | High-priority fixes and staging | Deployment workflow is on `main`. The deploy-key installation noted in `docs/automatic-deployment.md` was still pending |
| 14 | Demonstration and final documentation | This report is a week-10 snapshot, not the final submission |

Figure 2. Week-by-week position. The marker sits in week 10. Solid bars are milestones with a merged result. The open tail is release 2 and formal evaluation.

```mermaid
gantt
  title Proposal schedule with week 10 marked
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Done on main
  Scope and proposal           :done, 2026-09-14, 2026-09-27
  Architecture and spec        :done, 2026-09-28, 2026-10-11
  Accounts profiles guidelines :done, 2026-10-12, 2026-10-25
  Queue and signalling         :done, 2026-10-26, 2026-11-08
  Call history certificates    :done, 2026-11-09, 2026-11-17
  section Still open
  Post-call rating and relay   :active, 2026-11-17, 2026-11-22
  Reputation blocks prompts    :2026-11-23, 2026-11-29
  Formal test and staging      :2026-11-30, 2026-12-13
```

The dates in Figure 2 are a reading of the 14-week table, not a claim that each merge happened on those calendar days.

#### 2.4.5 Additional documentation

Pull requests on `main` are the progress record. Representative merges include account and profile work, the guidelines gate, matchmaking, the partner card, responsive call controls, call history, the CEFR templates and certificate review, local HTTPS for LAN testing, the rolling recording buffer, and the deployment workflow. The deviation log names the decision, the date, and who decided.

#### 2.4.6 Progress monitoring

Release 1, as a demonstrable loop, is ahead of the week-7–8 milestone and short of the week-9–10 exit. A learner on `main` can sign in, set languages, accept guidelines, match, talk on a direct path, and see the call in history. An administrator can review a certificate.

The gaps that still belong to release 1 are concrete:

- **Relay.** `specs/peer-call.md` records the decision to ship direct WebRTC with STUN and no TURN server. Networks that block a direct path cannot complete the call. The proposal's measure for "which path was used" has nothing to count until a relay exists.
- **Post-call rating.** Objective 5 says every caller sees a rating, tags, and an optional note. That screen is not merged. Session metadata for duration, participants, and whether the attempt connected does exist in call history.
- **Guidelines on the server.** The page gate is real. A client that called the queue API without accepting the guidelines would not receive the planned 403 from the queue service.
- **Profile fields.** Time zone and availability were in objectives 1 and 3 and are absent from the form and the validator.
- **Match filters.** Nearby proficiency and overlapping availability were in the proposal's Find Partner description. The matcher uses mutual languages and waiting time.
- **Privacy sentence.** The proposal said the audio and video are not stored. On 25 October 2026 the team decided to keep the latest 60 seconds when report evidence is saved, and to discard the buffer otherwise. Transcription through TurboScribe, which the same decision named, is not built. The buffer that is built encodes locally, uploads a WebM under about 60 seconds to a private bucket when evidence storage is configured, expires objects on a seven-day lifecycle, and allows playback only to an administrator. Production uploads are written to fail closed until a real misconduct report exists to authorize them. The in-call Report control saves that evidence. It does not file the moderation report, change reputation, or open an admin review queue.
- **Specification status.** `specs/specs.md` still says Draft, while `specs/implementation-plan.md` says feature code waits for Accepted. The repository has feature code anyway. The plan file was not rewritten into task briefs after the team started building.

Table 8 collects the proposal statements that the build has changed.

Table 8. Proposal statements that the build has changed.

| Date | Proposal | Build on `main` |
| --- | --- | --- |
| 20 Oct 2026 | JavaScript on the client and the server | TypeScript in both workspaces |
| 20 Oct 2026 | Google Sign-In is the account system | Form sign-up and login, with Google as an added path. Display name is the username |
| 21 Oct 2026 | Google covers login and logout | A Google session is bound to that token's subject. Logout of a Google session also revokes the Google credential in the browser. The raw ID token is not stored |
| 21 Oct 2026 | Users, including the wording around administrators, register with Google | Sign-up and Google create learners only. An administrator Google sign-in returns 403 and sets no cookie |
| 22 Oct 2026 | Queue entries as database records, all saved targets active, a one-way fallback after 60 seconds | In-memory queue. The learner checks targets for this attempt. Mutual fit only. No fallback |
| 22 Oct 2026 | A user cannot read another user's profile | A matched partner may see the partner card |
| 25 Oct 2026 | Calls are not recorded | Latest 60 seconds can be kept as report evidence. No transcript pipeline yet |
| 25 Oct 2026 | Administrators add exam templates without a code change | Templates live in the CEFR module and change by pull request |
| During the call work | Relay when the direct path is blocked, and a notice of which path was used | Direct path and STUN only |

Verification that does exist is recorded with the features. Call-history work is covered by server tests and by a Playwright test that an ended direct call appears for both users and survives a reload. Queue tests cover checked targets, leave, refresh, a second tab, and a real mutual match. Profile, sign-up, login, and session tests cover the account loop, including a login-injection case that is rejected in the browser before the request is sent. The recording verification note dated 17 November 2026 reports 122 passing backend tests, about 91 percent line coverage of the backend modules those tests load, a clip of 59.6 seconds after more than a minute of capture, and an administrator playback check against the private bucket. Those numbers belong to that verification note. They are not a usability study and they are not a measure of wait time or completion rate with outside learners.

#### 2.4.7 Acceptance tests for release 1.0

Table 5 restates the specification's release-1 criteria and the result against `main`. "Covered" means an automated test or a documented verification exercise exists. "Partial" means the product behaviour is present and the criterion is not fully met. "Not on main" means the behaviour is absent from this baseline.

Table 5. Release 1 acceptance tests.

| ID | Criterion | Result |
| --- | --- | --- |
| AC-001 | A first Google sign-in creates a user, a profile at weight 70, and a session cookie | Partial. Google sign-in and the weight default of 70 are on `main`. This report does not cite a single end-to-end test that asserts the weight value |
| AC-002 | Saving native, proficient, and target languages stores them, with proficient languages unverified | Covered by profile server tests and Playwright profile tests |
| AC-003 | `POST /queue` without guidelines acceptance returns 403 `GUIDELINES_REQUIRED` | Partial. The dashboard redirects first. The queue service does not throw that error |
| AC-004 | An eligible user with no partner stays queued with no maximum wait | Covered by queue tests |
| AC-005 | Mutual fit beats a longer-waiting one-way candidate, including after 60 seconds | Covered as a matchmaking rule. There is no one-way fallback to reject, because one-way matching was removed |
| AC-006 | `match.ready` shows the partner card and starts connecting, with no accept or reject | Covered by the two-user queue browser test and the call tests |
| AC-007 | A direct path is announced as direct, and a blocked path is announced as relay | Partial. Direct connection is tested, including a check that media is not relayed. The relay half of the criterion is not built |
| AC-008 | Mute and hang-up work on a mobile viewport, and hang-up ends the call for both people | Covered by the call browser tests |
| AC-009 | Hang-up before 6 seconds sets early drop-off, and hang-up at 6 seconds does not | Not confirmed as a stored flag. Duration is kept. The early-drop-off rule is specified and not shown as a history field in the README |
| AC-010 | An administrator can read wait, connected, path, duration, and leave flags, with no media in that payload | Partial. History stores the call record for the participants. A dedicated admin metadata view with path and wait is not the history screen |
| AC-011 | A finished call with a review and no report leaves no video object | Partial. Reviews are not on `main`. The buffer is discarded when Report is not confirmed. A confirmed Report does store a clip, which is the later rule |
| AC-012 | Report stores the latest 60 seconds, sends the file to TurboScribe, and keeps the reported user's id across a new session id | Partial. The 60-second evidence clip is implemented and was measured at 59.6 seconds in the 17 November note. TurboScribe and the misconduct-report row are not |
| AC-013 | An administrator approval stores that administrator's CEFR and sets verified | Covered by the certificate review flow and its tests |
| AC-014 | IELTS 8.5 maps to a proposed C2, IELTS 8.0 is borderline, and CELPIP returns four components | Covered by the CEFR module tests |

### 2.5 Release 2.0

Release 2 is the proposal's second iteration: reputation computed from reports, a block list, session history, a way to request a previous partner, optional prompts, and matchmaker settings the team can adjust. The detailed feature list also includes friend calls and, in the specification, a small group call. The proposal's out-of-scope section had excluded group calls. The specification later added a bounded group call. That conflict is unresolved on `main`, and no group call is built. This report treats the proposal's exclusion as the one to honour until the team writes a deviation that says otherwise.

#### 2.5.1 User stories

Table 6. Release 2 user stories and their state on `main`.

| Story | State on `main` |
| --- | --- |
| A learner can open a history of their own calls and, from an entry, see the partner card | Done. This story was planned for iteration 2 and is already merged |
| After a good finished session, weight increases. Low weight moves the learner to a lower-priority queue. Very low weight warns or bans | The `weight` column exists and defaults to 70. The update rules, the second queue, the warning gate, and the 24-hour ban ladder are not matchmaking behaviour on `main`. The queue does refuse a join while `banned_until` is in the future, so a future ban has a place to land |
| A learner can block a partner, and the pair is never matched again | Not on `main` |
| A learner can re-request a previous partner and give them 30 seconds to accept | Not on `main` |
| Two people who have already talked can start a friend call without the queue | Not on `main` |
| A misconduct report keeps the evidence, increments a count, and an administrator can dismiss it or mark it abusive | Evidence upload and admin playback exist. The report record, the count, the transcript, and the admin decision screen do not |
| Prompts during the call follow the two proficiency levels and the target language | Not on `main`. The dashboard shows a static prompt list |
| The team can change proficiency range, reputation threshold, and maximum wait, and then measure the effect | Not on `main`. Those settings are not runtime controls |

#### 2.5.2 Additional documentation

Release 2 behaviour is specified in `specs/specs.md` FR-014 through FR-024 and AC-015 through AC-028. The recording boundary, including what the buffer explicitly leaves for the reporting team, is `docs/recording-buffer.md` on `main`. The verification note is `docs/recording-verification.md`.

#### 2.5.3 Release plan 2.0

Release 2 is complete enough to evaluate the proposal's research question when all of the following are true:

1. Every ended call can collect a rating, tags, and an optional note, and a skipped screen stores nothing.
2. Weight changes from those reviews are visible in who gets matched next, including a lower-priority pool and a recovery path so one report is not permanent.
3. A block prevents a later match and prevents signalling.
4. Session history can start a re-request.
5. Report evidence is tied to a real misconduct report, retained only for that case, and reviewable by an administrator.
6. The measures named in the proposal can be computed: median time from joining the queue to a connected call, the share of waits that end with no partner, the share of calls that run to completion, the share that end in the first moments, and the number of reports per completed call.

Until those exist, the prototype can demonstrate the call and cannot yet answer whether the post-call record should change the next match.

#### 2.5.4 Iteration plan for release 2.0

The proposal placed this work in week 11, after the core loop. The sensible order, given what is already merged, is:

1. Finish the post-call rating on the existing call-history record, with no media attached to a rating.
2. Apply weight rules to the in-memory matcher, including the lower-priority pool, the warning, and the ban.
3. Add blocks and enforce them in matching and in signalling.
4. Add re-request from history, with the 30-second accept window.
5. Connect the existing evidence clip to a misconduct-report row, then add the administrator review screen. Transcription stays behind that row, because the buffer doc refuses to upload report media in production until a report authorizes it.
6. Replace the static dashboard prompts with the catalog described in FR-024, or record a deviation that the static list is the shipped prompt feature.
7. Only then run the evaluation measures in objective 4 and in the value proposition.

Friend calls and group calls wait until the two-person loop, the rating, and the block are reliable. Group calls remain out of scope under the submitted proposal.

#### 2.5.5 Additional documentation

No separate release-2 project plan has been accepted. `specs/implementation-plan.md` still says it is pending spec acceptance and contains a wave outline rather than task briefs. Wave 4 in that outline is the iteration-2 behaviour. The team should either accept the spec and fill those briefs, or replace the outline with the order in section 2.5.4.

#### 2.5.6 Progress monitoring

Release 2 is early. Two pieces that the schedule put in week 11 are already on `main` because other work needed them: call history, which the call feature writes for both participants, and the rolling evidence buffer, which was built so a later report has something to retain. The behaviour that makes release 2 a different product from release 1 is the part that changes the next match. That behaviour is not merged.

Risks that should be watched:

- **The privacy claim and the buffer can drift apart.** Learners currently see a disclosure on the report dialog. The community guidelines need to say the same thing before a demonstration, including who can open the file and how long the bucket keeps it.
- **Reputation built on a missing rating will be fiction.** Weight rules should wait for a stored review.
- **In-memory queue and match state die on restart.** That was accepted for a single server. It will confuse a staging test if the API restarts mid-wait, and it will not survive a second API process.
- **Direct-only calls will fail in some classrooms and cafés.** A demonstration plan that assumes every network can punch a direct path will fail for reasons that look like product bugs.
- **The deployment key.** The workflow is careful: a forced command, a digest check, a database backup, and a rollback. It cannot deploy until the dedicated public key is installed on the instance. The notes say that installation was still pending because SSH was unreachable from the laptop network used at the time.
- **Spec drift.** The Draft banner, the implementation plan, and the queue section of the README still describe an earlier gate than the code. A TAC reader who trusts only one of those files will get a different project.

#### 2.5.7 Acceptance tests for release 2.0

Table 7. Release 2 acceptance tests. All of these are specified. None of the weight, block, friend, group, or transcript outcomes are on `main`.

| ID | Criterion | Result |
| --- | --- | --- |
| AC-015 | A rating of 5 plus the agreed tags and a good session increases weight by the specified amount, and stores no video | Not on `main` |
| AC-016 | A user at weight 44 can match a regular-queue user when they are the only lower-priority candidate. Weight 45 stays in the regular pool | Not on `main` |
| AC-017 | Two lower-priority users can match each other | Not on `main` |
| AC-018 | A re-request with no answer for 30 seconds shows "no response", and a repeat inside 5 minutes returns 429 | Not on `main` |
| AC-019 | Signalling toward a user who has blocked the sender is not forwarded | Not on `main` |
| AC-020 | An accepted friend invite starts a call without the queue | Not on `main` |
| AC-021 | A group invite is capped and media stays among the participants who accepted | Not on `main`, and the proposal still excludes group calls |
| AC-022 | Crossing the warning threshold blocks the queue until the current guidelines are accepted again | Not on `main` |
| AC-023 | A 24-hour ban lifts by clearing `banned_until` and adding 1 to weight, without banning again by the lift itself | Not on `main`. The ban check on join exists |
| AC-024 | Three misconduct reports with no positive review between them ban the user | Not on `main` |
| AC-025 | The partner card shows a displayed score and a remaining tag, and does not show the raw weight | Not on `main`. The card shows languages and verification |
| AC-026 | Dismissing a report reverses the tag and notifies an offline reporter later. A non-admin cannot fetch the video | Partial. Non-admin playback is refused. Dismiss and notify are not built |
| AC-027 | Marking a report abusive sets the reporter's weight to at most 20 and requires the guidelines again | Not on `main` |
| AC-028 | A prompt with a translation in the matched target language is shown in that language | Not on `main` |

## 3.0 Conclusions

The prototype on `main` answers the first half of the project question. Two learners can create accounts, declare complementary languages, accept guidelines, match without browsing a directory, and hold a direct video call that leaves a history row and, only on an explicit report, a short private clip. Certificate review gives the administrator a concrete way to turn a claimed CEFR into a verified one. That is a working core, and it is ahead of the queue-and-match milestone in the week-7–8 plan.

The prototype does not yet answer the second half. The proposal's evaluation depends on a post-call report that changes the next match, on a relay when the direct path fails, and on counts of wait, failure, completion, early hang-up, and reports. The rating is unmerged. The relay was deliberately left out of the call feature. The counts have no study behind them. Weight is a stored default, not a rule the matcher applies.

Several written decisions are now the real design and should be treated as such in the demonstration: TypeScript, form accounts plus Google, an in-memory mutual queue, a partner card, code-reviewed CEFR templates, and a 60-second evidence buffer with admin-only playback. The sentences in the September proposal that contradict those decisions are historical. `docs/proposal-deviations.md` is the correction.

The specification's Draft banner is the main documentation defect. The code, the tests, and the deviation log have outrun it. A reader who stops at the banner will think feature work has not started. A reader who stops at the proposal will think calls are never stored and that a relay always saves a blocked network. This report is the snapshot that puts those sources in one place.

## 4.0 Recommendations

1. Accept `specs/specs.md`, or mark it Accepted with a dated list of the draft defaults the team is keeping. Then replace the pending implementation plan with the release-2 order in section 2.5.4.
2. Merge the post-call rating only after it stores a review and stores no media. Keep it separate from the in-call evidence action so a compliment cannot retain a recording.
3. Update the community guidelines, before any external demonstration, so they describe the rolling minute, the seven-day private retention, and administrator access.
4. Add the TURN relay and the on-screen path notice, or amend objective 2 so the prototype is explicitly direct-only and the demonstration networks are chosen with that limit.
5. Enforce guidelines acceptance, username, native language, and a target language inside the queue service, so the 403 in AC-003 matches the page gate.
6. Install the dedicated deploy key and run one observed deployment from `main`, including a failed-health rollback drill, before calling the staging objective done.
7. Defer friend calls and group calls until blocks and reputation are in the matcher. Leave group calls out unless the team writes a deviation that overturns the proposal's exclusion.
8. Run the proposal's measures on the staging build with scripted pairs before claiming wait time, completion, or report rate. Automated tests passing is the gate the proposal set for the suite. It is not a substitute for those measures.
9. Add the student numbers to the title page, and attach the approved proposal, which already lives in `docs/`, when the course submission asks for it as a separate file.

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

[13] HolaThere team, "Engineering guardrails," `docs/engineering-guardrails.md`, version 2026-10-17.

[14] HolaThere team, "Proposal deviations," `docs/proposal-deviations.md`, entries dated 20–25 October 2026.

[15] HolaThere team, "HolaThere spec," `specs/specs.md`, version 0.1, status Draft, last updated 2026-10-17, with later behaviour described by the deviation log and by `main`.

## Appendix A. Design document

### A.1 Context

HolaThere is a two-process web application in one npm workspace. The browser never opens PostgreSQL. All durable writes go through the server's repository layer. Secrets stay in the root `.env` on a developer machine and in the server's shared environment file in production. They are not committed.

### A.2 Components

| Component | Responsibility |
| --- | --- |
| Next.js client | Sign-up, sign-in, Google button, profile form, guidelines page, dashboard, queue panel, partner card, call screen, history, certificate upload, admin certificate screens |
| Node API | Sessions, profiles, guidelines acceptance, queue HTTP, certificate review, call-session reads, recording upload and admin playback |
| Socket.IO | Queue state for the owning tab, `match.ready`, and call signalling. The server checks that the socket belongs to a participant in that match |
| In-memory queue and match | One waiting entry per user. One active pair. Lost on process restart |
| PostgreSQL | Users, profiles, weight, guidelines version, certificate submissions, call sessions, recording-clip metadata |
| Object storage | Optional private bucket for evidence clips. Metadata points at the object. The database does not hold the media bytes |
| WebRTC | Direct media between the two browsers, with STUN at `stun:stun.cloudflare.com:3478` |

### A.3 Data the call is allowed to keep

A call-history row may keep who took part, whether the attempt connected, and how long it lasted. A recording-clip row may keep the session, the clip id, the duration, the size, and the expiry. The media object lives in the private bucket, expires on a seven-day lifecycle, and is also refused by the API after `expires_at`. Playback URLs are short-lived and require an administrator session. A rating, when it is added, is specified to keep no media.

### A.4 Match rule

Given two waiting learners, they match when each offers at least one language the other checked for this attempt. Offered languages are the native language and the proficient languages. Verified and unverified proficient languages both count. Among legal partners, the one who has been waiting longest is chosen. Waiting longer does not make an illegal partner legal.

### A.5 Session rule

The session cookie is HTTP-only. A Google session stores the Google subject inside the signed cookie payload and accepts a later request only while that subject still matches the account. A password session has no Google subject. Logout clears the cookie. Logout after Google sign-in also disables automatic Google sign-in in that browser.

## Appendix B. Test plan

### B.1 Goals

The testing strategy in the proposal has seven levels: unit, integration, system, user acceptance, usability, security, and performance. This appendix states what `main` actually runs, what it does not run, and what would have to be true before the evaluation numbers in the proposal can be published.

### B.2 Assumptions

- Local PostgreSQL is migrated and the root `.env` is present.
- Playwright runs against an already started `npm run dev`.
- Browser media tests use synthetic camera and microphone devices.
- The recording upload test can run without Amazon Web Services. A separate opt-in exercises the real bucket.
- Server tests use in-memory repositories where they are testing rules, and they do not require the development servers.

### B.3 Risks and assets

The asset is a large automated suite around accounts, matching, calls, certificates, and the recording window. The risk is treating that suite as the usability and performance study the proposal promised. A second risk is a green direct-path test hiding the missing relay. A third is running Playwright against a stale process and blaming the product.

### B.4 Features to be tested

Accounts and sessions, profile validation, guidelines acceptance, queue membership and ownership, mutual matchmaking, partner card, call setup and hang-up, mobile controls, screen share, call history, CEFR mapping, certificate review, recording-window length, and recording authorization.

### B.5 Features not to be tested as if they were done

Reputation math, blocks, friend and group calls, re-request, TurboScribe, the post-call rating, TURN relay, and any measure that needs a population of learners. Those tests should be written with the feature, not marked passed in advance.

### B.6 Types of testing

Table 9. Automated test suites on `main`.

| Level | What runs | Tool |
| --- | --- | --- |
| Unit and module | Account rules, Google admin refusal, session binding, profile rules, queue, matchmaking, call authorization, call history, CEFR templates, certificate validation, recording window and authorization | Node.js test runner, `npm run test:server` on `main` |
| Browser integration | Sign-up, password rules, login, login injection, session redirect, profile save, queue, mobile dashboard, two-browser call, recording dialog | Playwright, `npm test`, with the app already running |
| System | Two browsers on the LAN HTTPS address, or two profiles on one machine, through match and call | Manual script in the root README, plus the Playwright two-context call tests |
| Security | No session returns 401. Administrator Google sign-in returns 403. Learners cannot open recording playback. Login injection is rejected before the request. Unsigned access to the private bucket is refused | Server tests, Playwright, and the recording verification note |
| Performance and usability | Not run as a study. The proposal's targets remain: match within 20 seconds when a complement is already waiting, connect within 5 seconds on a direct path in similar geography, media around 150 ms in that lab, 90 percent of scripted users finishing unaided, and a 100 percent pass of the automated suite | Still to be scheduled |

Stress testing is not part of the current suites. The in-memory queue is specified for one process and a small concurrent set, which matches a prototype and does not match a load target.

### B.7 Schedule

Weeks 5–10 have added tests beside features. Week 12 in the proposal is the right slot for the scripted user-acceptance pass and for writing down wait, completion, and early hang-up from real sessions. That pass should wait until the rating screen is on the same build as the call, otherwise objective 5 cannot be scored.

## Appendix C. End-user and administrator notes

These notes are a short manual for the build on `main`. The root `README.md` is the full setup guide. Secret values stay with the project owner. This appendix does not repeat them.

### C.1 Learner

1. Open the site over HTTPS. In local development that is `https://localhost:3000`, or `https://<the host computer's LAN address>:3000` from a phone on the same network. Accept the browser's certificate warning for the local certificate, then allow the camera and microphone.
2. Create an account with an email, a username, and a password, or use the Google button. A new Google account stops on the username step. The username is the name partners see.
3. Save one native language, at least one proficient language with a claimed CEFR, and at least one target language. The languages offered are English, Spanish, and French. Optionally upload a certificate for a proficient language. The verified mark appears only after an administrator approves it.
4. Read the community guidelines and accept them. The dashboard stays closed until you do.
5. On the dashboard, leave checked the target languages you want for this attempt. Join the queue. You will see how long you have waited. Leave the queue if you want to stop. Matching is automatic. The partner card introduces the other person and does not ask you to approve them.
6. In the call, mute, turn the camera off, hang up, and, on a desktop browser, share a screen or switch audio devices. Hang-up ends the call for both people. Queue again is a separate, explicit action.
7. Open history to see past attempts, including ones that did not connect. From an entry you can open that partner's card.
8. During a call, Report in the header freezes the preceding minute and asks you to confirm. Confirming saves report evidence. It does not submit a rating. Cancel and the clip is discarded. You will not get a preview or a download.

### C.2 Administrator

1. Sign in with the administrator password account. Google sign-in will not open an administrator account.
2. Open the certificate queue. Each submission shows the uploaded file, the scores, and the level the CEFR module suggests. CELPIP is shown as separate component results. Type the CEFR you are willing to store, then approve or reject. Approval sets the verified mark to the value you typed.
3. Recording playback is a separate authorized route. It returns a short-lived link to the private object. It is not a public gallery, and it is not a substitute for the misconduct-review screen, which is not built.

### C.3 Operator

1. Install dependencies from the repository root, copy the environment file, create the PostgreSQL database, and run the migrations in order. Seed the local demo accounts only on a development database.
2. `npm run dev` starts the API and the HTTPS client together.
3. `npm run test:server` runs the backend suite. `npm test` runs Playwright and expects the dev servers to be up.
4. Production deploys from GitHub Actions on `main` into the existing Lightsail application, with a database backup and a rollback if health checks fail. Complete the one-time deploy-key installation in `docs/automatic-deployment.md` before relying on that workflow. Do not commit `.env` or the deploy private key.
