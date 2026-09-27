# Project Proposal

---

**Authors:** [(Peter) Nguyen, (MJ) Viernes, Kiana Kooshesh, Ernesse Marie Berlin, Moustafa Fadlalla, Deksan Said]

---
 
## Overview
 
In the modern age, there is a wide variety of tools and applications to support the process of learning a language. The tough part is finding an actual conversation between two people. To talk is to move along another's rhythm and respond on the fly, helping a language user become more proficient. That step is also where cost and coordination get in the way. A tutor has to be chosen, booked, and paid. A language-exchange partner usually has to be searched for, messaged, and scheduled. This project treats that speaking gap as the problem worth a four-month build. The domain matters because so much language study now happens in apps, while the act of holding a conversation still depends on another person being present.

This prototype, unanimously named HolaThere, is a peer-to-peer video call system with language exchange as its core design. Each person keeps a profile of the language they can use, the language they want to practice, their proficiency, and when they are available. They tap Find Partner, and the system places them in a one-to-one call with one complementary learner. Matchmaking is thin, and monitoring is modest and happens only after the call. The project is an academic prototype built over two iterations: the first makes the two-person call and the report reliable; the second lets reputation shape the match. The question under study is how far peer-to-peer video can carry a two-person learner call when the team builds that core and leaves every larger feature out.
 
---
 
## Executive Summary
 
### Problem Statement
 
Language learners lack a reliable way to find native speakers to practice with. Demand is clearly there: Duolingo reported 133.1 million monthly active users, 52.7 million daily active users, and 12.2 million paid subscribers in Q4 2025 [1]. Yet tutor marketplaces charge per session, and free alternatives force learners through manual searching, introductory messaging, and schedule negotiation with no guarantee of compatibility. Existing exchange platforms cannot verify a partner's proficiency, availability, or commitment, and many apps prioritize interest-based networking over language growth. Research on web-based language exchange confirms that logistical friction (scheduling conflicts, time-zone disparities, and variable commitment) creates major barriers to sustained practice [2]. Left unresolved, learners waste time on irrelevant conversations and lose the consistency needed for conversational fluency. The missing step is the gap between being ready to practice and being in a two-person conversation with a partner whose languages complement theirs - what eTandem research calls tandem practice [2]. This project does not replace a course or a teacher; it makes that two-person practice reachable without a search and without a fee.
 
### Proposed Solution
 
HolaThere connects two learners with a peer-to-peer video call. A learner fills in a profile once (proficient language, language of choice, proficient level, time-zone, short introduction) and accepts a short set of community guidelines. From then on the action is Find Partner. The matchmaker pairs them with one person whose languages run the other way, whose proficiency is close enough for a conversation, and who is free now. If that person is already waiting, the call starts; if not, the learner waits in a queue until someone compatible arrives or they leave. Reputation and block lists join the filters after people have been in calls, and a new account can be matched immediately because there is no history yet to judge. Either person can leave the call. There is no partner directory and no lesson to schedule. When the call ends, each person files a short report: a rating, category tags, and an optional note. The report and a few session facts are stored; the audio and video are not. Those reports become the reputation that shapes the next match. The build runs for two iterations in four months: the first makes the one-to-one call and the report work from start to finish, and the second lets reputation, blocks, and preferences change who is matched. The full loop and the iteration plan are described in Project Overview and In Scope.
 
---
 
## Project Overview
 
### Description
 
HolaThere is a bounded place where two language learners meet for one practice conversation. It is a video-call system with a language-exchange purpose, a thin matchmaker, and a monitoring layer that runs after the call. It is deliberately small: during the call, the only job is to connect two people and keep that connection up; afterward, the only job is to record what the two people report and a few facts about the session, then use that record the next time someone taps Find Partner. The research question follows from that limit: how far a peer-to-peer video system can function for two-person learner calls when matchmaking is thin and monitoring is a post-call report rather than someone watching the conversation.

The experience is one loop. A new user creates a profile and reads the community guidelines, which say what conduct is expected and what will get a person removed from matching. Once they tap Find Partner, the matchmaker looks for one other user with the complementary language pair, a nearby proficiency level, overlapping availability, a reputation that still clears the bar, and no block in either direction. When a match is made, both people see a short card with the partner's display name, languages, and proficiency, and the call connects. The card is information, not a second approval step - the system has already chosen the partner. Either person may hang up and keep looking, and the pair can stay in one language if both prefer. No third person joins, no recording is made, and the media is not stored on a server we control; when a direct connection is possible the call uses it, and when a network blocks that path it falls back to a relay, with both people told which path was used. At the end, each person gets a short feedback screen: a rating, optional tags such as no-show, inappropriate behavior, or good partner, and an optional note. Three features carry this loop, and each depends on the others. One-to-one video is the core: two people, speaking, kept private because nothing is recorded. Matchmaking is the front door, so language fit, reputation, and blocks can be applied without inspecting the call. Post-call reporting is the only account of how the conversation went, and session metadata sits beside it: time waiting for a match, whether the call connected, whether the path was direct or relayed, how long the call lasted, and whether each person stayed to the end. Metadata describes the session; it does not contain what was said. Together the three close a loop: the matchmaker decides who meets, the call is the meeting, and the report decides who should meet next.

The two iterations are the project plan. Iteration one is the core: profiles, Find Partner, a completed one-to-one call, a post-call report, and session metadata. Iteration two turns those reports into matchmaking. What the prototype refuses to grow into is part of the same plan; it is recorded under Out of Scope so the build stays on the question above. Two use-case stories show the same loop in different lives - a university student in Toronto learning Spanish on a weeknight, and a working professional in Osaka learning English on a lunch break, with the queue respecting the hours they said they were free, but they are illustrations, not markets the prototype has to launch in, and not a limit to one campus. At the end of four months the team should be able to say, with numbers from the prototype, how long people waited for a partner, how often a call connected, how often it was finished, and how often a report was filed.

#### In Scope

*The goals are a working one-to-one call from end to end, a monitoring record that does not require storing the conversation, and an evaluation of whether that design is enough for two-person learner calls.*

**Iteration one, the core:**

- User profiles: native or strong language, target language, self-reported proficiency, time zone, and a short introduction.

- Community guidelines: to be accepted before the first match.

- Find Partner: the matchmaker pairs complementary languages, nearby proficiency, and overlapping availability. The user does not browse a list of people.

- A one-to-one video call between the two devices, with a relay when a direct path is blocked, and a plain notice of which path was used.

- A post-call report: rating, category tags, and an optional note.

- Session metadata for evaluation, as defined in Description. Media is not part of this record.

**Iteration two, once the core holds:**

- Reputation computed from reports and completed calls, with recovery over time so one report is not permanent. New accounts stay eligible until they have a history.

- A block list. Blocked pairs are not matched again.

- Session history and a way to request a previous partner again.

- Optional conversation prompts based on the two proficiency levels.

- Matchmaker settings the team can adjust and then measure: proficiency range, reputation score, and how long a person may wait in the queue.


#### Out of Scope

*The items below were considered and are excluded from this four-month build. Each one would change the product the working definition describes, or would take the time the core call needs.*

- Group calls. Multi-person sessions are out. Connecting two devices, falling back to a relay, and ending the call cleanly is the core. A group call is a different technical problem and a different social one. It waits until the two-person call works.

- A credit system. An early idea was to let people earn credit by practicing or helping, and spend it to keep coming back. That is a second product: a balance, earning rules, and something to spend the credit on. It does not help the team learn whether a two-person call and a post-call report are enough. The prototype is free to use for the duration of the project. No wallet and no rewards are built.

- Call recording, transcription, and automated analysis of speech or video. Recording was discussed, because a report is stronger if someone can check it against what was said. This version does not record. The report stands on its own, next to session metadata. Storing calls would break the privacy the user is promised, and it would add storage and review work this team cannot run. The decision is deliberate so the monitoring section and the privacy claim stay the same sentence.

- Live moderation during calls. No teammate watches a session in progress. A student team cannot staff every hour, and a watched call is a different product from the one under study. Harm is handled by ending the call, filing a report, blocking, and, in iteration two, keeping that person out of future matches.

- Payments, subscriptions, and paid tiers. Billing would spend the schedule on a store instead of on the call. The prototype does not take money.

- nFriends, contact lists, and messages outside the call. A social graph would turn the prototype into a network. Asking to be paired again with someone from session history covers the one need that matters here: speaking again with a partner who was a good fit.

- Native iOS and Android applications. The prototype is a web app that works in a mobile browser. Separate app-store builds are a later step, and iOS publishing would require tools and a paid developer account the whole team does not share.

- Lessons, drills, streaks, points, and leaderboards. Those belong to study apps. This project exists for the conversation those apps do not host. A closed campus or a single city is also out. The Toronto and Osaka stories are examples of the same session, not a launch market and not a restriction on who may create an account.

 
### Value Proposition
 
The first value is speaking time with a person, without turning every session into a purchase. Duolingo's scale shows how many people already study a language in an app [1]. That demand is for self-study. It is evidence of a large learner population, and it is not evidence that those users want this prototype specifically. Live practice with a professional is priced apart from that app. Preply's public English-tutor listings show average rates around US$25 an hour for native speakers [3]. Someone who wanted one such hour each week would be facing on the order of US$100 a month before a marketplace's own billing rules. HolaThere does not sell that professional hour and should not be described as an equal substitute for a teacher. Its value is additional speaking time with another learner, at no charge, for people who already study and still need someone to answer them.

The second value is the kind of practice a partner makes possible, stated at the size the research actually supports. A meta-analysis of 25 studies found that computer-mediated communication had a moderate positive effect on second-language oral proficiency compared with face-to-face communication or no interaction. The same analysis found that the effect depends on the task, the length of the activity, and how speaking was measured, and that this kind of communication can work against fluency and accuracy [4]. Virtual-exchange research describes the aim as authentic dialogue with learners outside one's usual class, and it also warns that reported gains are easy to overstate when assessment is thin [5]. An experimental study of 30 Japanese university students found that voice, video, and virtual-reality conversations all reduced foreign-language anxiety, with no statistically significant difference among the three [6]. Taken together, the honest claim is modest: a live video conversation is a plausible way to practice speaking and may lower the stress of doing it. It is not a guaranteed gain, and it depends on the pair having something to talk about. That is why iteration two includes optional prompts, and why the prototype will be judged on completed calls and reports rather than on an unmeasured promise of fluency.

The third value is less time spent assembling the practice. On a tutor marketplace the learner compares profiles and books a slot. On a typical exchange app the learner searches, writes to someone, and waits to see if a time can be agreed. HolaThere replaces that front end with Find Partner and a queue. The wait moves from a chain of messages into a single line, and only a complementary partner can enter that line. The project will not claim a specific number of hours saved until the prototype can measure them. The measures are median time from Find Partner to a connected call, the share of waits that end with no partner, the share of calls that run to completion, the share that ends in the first moments, and the number of reports per completed call. Session history, in the second iteration, adds a further saving: a pair that worked can be requested again, so the next session does not start from an empty search.

The fourth value is a narrower risk surface, with the limits stated plainly. Online harm is common enough to matter. Pew Research Center found that 41 percent of U.S. adults had experienced at least one of the forms of online harassment it measured [7]. A language call does not remove that risk, and an unrecorded call cannot be replayed to prove what happened. What the prototype can do is shrink the ways harm repeats and the amount of personal data it keeps. Pairs are one-to-one, so there is no room full of strangers. There is no public feed and no off-call mailbox. As Out of Scope records, there is no recording and no live moderation. A first offense can still happen, because a new account has no reputation yet. Keeping the recording out follows the same minimization principle NIST describes for personal data: collect and retain less, and there is less to expose [8]. Learners would use the prototype because the rules are visible and the session is small, not because every risk has been removed.
 
### Similar Products
 
italki is a marketplace that connects learners with tutors for paid one-to-one lessons over video. Tutors set their own prices, and the learner chooses a person and a time [9]. It resembles this prototype in the narrow sense that two people talk live. It differs in the arrangement: the other person is there as a teacher, the session is a purchase, and the learner does the searching. italki's strength is that choice, including both professional teachers and more informal community tutors. Its weakness, for the problem in this proposal, is that practice does not start until someone pays and a time is booked.

Preply is the same kind of product as italki, and it is included because it shows how established that model is, not because it offers a different idea. Learners book live one-to-one lessons with tutors who set their own rates. Preply's English-tutor directory lists average rates around US$25 an hour for native speakers [3]. The resemblance to this prototype is again the live pair. The difference is that every conversation is a billable lesson on a schedule. Preply's strength is a large tutor pool and tools for choosing and replacing a teacher. Its weakness is the one this project is built around: a learner who only wants to practice speaking still has to buy the conversation.

Babbel is a subscription course built by the company, organized around lessons rather than around other learners [10]. It shares an aim with this prototype, which is to move someone toward being able to speak, and it does not share the method. Practice stays inside the app. Some of its newer speaking features use a simulated partner. Babbel's strength is a structured path that can carry a beginner a long way without requiring another person to show up. Its weakness is the other side of that design: when the lesson ends, there is still no learner on the other end of a call.

Duolingo is the largest self-study app in this set. Lessons are short, game-like, and available on a free tier, with a paid subscription above that. It resembles this prototype only at the level of purpose: helping people learn a language. The product itself is a habit loop of exercises, increasingly shaped by automated content, rather than a live exchange. Duolingo's strength is scale and a free way to start. Its weakness for this proposal is that finishing a lesson is not the same as answering another person.

HelloTalk is the closest product. It is a language-exchange community in which people help each other with the languages they already speak, through text, voice notes, and video [11]. It is free at the core and charges for extras, and it is peer-to-peer in the social sense: the other person is another learner, not a hired tutor. That is also our arrangement. The difference is how a conversation starts and what else the product is. HelloTalk is a community to browse and message. This prototype is a queue: profile, Find Partner, one video call, report. HelloTalk's strength is that a large community makes some kind of partner easy to look for. Its weakness, relative to our question, is the weight around the call. Finding someone, keeping a chat going, and deciding whether to meet are left to the users. Safety on that kind of network also falls mainly on report and block controls. This prototype uses those same kinds of controls. It does not claim a stronger police force than HelloTalk. It claims a smaller place for something to go wrong: one call, no feed, no mailbox, and a matchmaker that can refuse the next pairing.

Tandem sits in the same category as HelloTalk, a directory of exchange partners plus conversation tools, and it is named here so the comparison is not mistaken for a survey of one app only [12]. Read as a group, the five products leave a specific opening. italki and Preply provide a live person if the learner will pay and book. Babbel and Duolingo are inexpensive to start and never put two learners on a call. HelloTalk, with Tandem beside it, already offers free peer exchange and asks the learner to find the partner. This prototype takes that last model and removes the search. The partner is chosen by rule, the meeting is one video call, and the record of the meeting is a report plus session metadata. That is a narrower product than any of the five, which is appropriate for a four-month build and is also the condition of the research question.
 
### Differentiators
 
The competitors fall into three arrangements: paid live lessons, self-study apps, and social language exchange. This prototype has three differences worth having, and only three. They are the match itself, the decision to monitor after the call, and a scope small enough to finish and measure. None of them is a feature a large company would be unable to copy later. They are defensible inside this project because the four-month plan exists to build them and to refuse the surrounding product. If the team adds the surrounding product back, the differences disappear and so does the question the prototype is for.

The first difference is one-tap complementary matchmaking. The learner sets a profile and preferences, taps Find Partner, and the system selects one person. The filters are the complementary language pair, nearby proficiency, availability, and later reputation and blocks. This matters because the time learners lose is the time before speaking: comparing tutors, writing to strangers, and settling a clock. As Similar Products shows, italki and Preply answer that wait by selling a booked hour, and HelloTalk and Tandem answer it with a directory and a chat. This prototype answers it with a queue. A large exchange app could add a similar button. What it could not add without changing its own product is a version in which the button is the whole product. That is the version this team can actually build, and the measures in the value section — wait time, failed waits, completed calls, early hangups — are how the team will know whether the queue was a real improvement or only a shorter way to reach an empty room.

The second difference is where monitoring sits. Conduct is handled after the call, through the report, the tags, and the note. The session's technical record is stored beside it. Reputation is the joint between those records and the next match. Nothing in the design requires a person to watch, and nothing keeps a copy of the conversation. This matters to learners who will not practice if they believe the call is being taped, and it matters to a student team that cannot employ moderators across time zones. Tutor platforms handle the same risk by putting a paid professional in the room and a payment record under the booking. HelloTalk handles it with community scale plus report and block. We are closer to HelloTalk than to the tutor sites, and we should say so. The difference we can defend is the surface area and the feedback loop: there is no feed and no off-call chat in which harm can continue, and a report changes a later match instead of sitting in a pile. The limit we have to defend just as clearly is that a first harmful call can still happen, and afterward the team will have the report and the metadata, not a tape. That limit is acceptable only while recording stays out of scope. The moment a recording feature returns, this paragraph becomes false.

The third difference is the boundary itself. The prototype is one-to-one on purpose, so iteration one can make a single call reliable before anyone discusses a group room. As Out of Scope records, the prototype does not host group calls, credits, lessons, or points. The student in Toronto and the professional in Osaka remain use-case stories for the same session. They are not a requirement to launch in two countries, and they are not a rule that only one college may join. What a competitor cannot casually copy is less a secret feature than a finished, documented limit: a four-month system whose matchmaking, call, and post-call report can be evaluated together, because nothing else was allowed to enter the build.
 
---
 
## References
 
[1] Duolingo, Inc., "Q4 and full year 2025 shareholder letter," Feb. 26, 2026. [Online]. Available: https://www.sec.gov/Archives/edgar/data/1562088/000162828026012513/q4fy25duolingo12-31x25shar.htm. [Accessed: Sep. 22, 2026].

[2] J. Bower and S. Kawaguchi, "Negotiation of meaning and corrective feedback in Japanese/English eTandem," Language Learning & Technology, vol. 15, no. 1, pp. 41–71, Feb. 2011, doi: 10.64152/10125/44237.

[3] Preply, "Online English tutors and teachers for private classes." [Online]. Available: https://preply.com/en/online/english-tutors. [Accessed: Sep. 22, 2026].

[4] H. Lin, "Computer-mediated communication (CMC) in L2 oral proficiency development: A meta-analysis," ReCALL, vol. 27, no. 3, pp. 261–287, Sep. 2015, doi: 10.1017/S095834401400041X.

[5] M. Dooly and M. Vinagre, "Research into practice: Virtual exchange in language teaching and learning," Language Teaching, vol. 55, no. 3, pp. 392–406, 2022, doi: 10.1017/S0261444821000069.

[6] J. York, K. Shibata, H. Tokutake, and H. Nakayama, "Effect of SCMC on foreign language anxiety and learning experience: A comparison of voice, video, and VR-based oral interaction," ReCALL, vol. 33, no. 1, pp. 49–70, Jan. 2021, doi: 10.1017/S0958344020000154.

[7] E. A. Vogels, "The state of online harassment," Pew Research Center, Jan. 13, 2021. [Online]. Available: https://www.pewresearch.org/internet/2021/01/13/the-state-of-online-harassment/. [Accessed: Sep. 22, 2026].

[8] E. McCallister, T. Grance, and K. Scarfone, "Guide to protecting the confidentiality of personally identifiable information (PII)," National Institute of Standards and Technology, Gaithersburg, MD, USA, NIST Special Publication 800-122, Apr. 2010.

[9] italki, "What is italki and how does it work?" [Online]. Available: https://www.italki.com/en/blog/what-is-italki. [Accessed: Sep. 22, 2026].

[10] Babbel, "How does Babbel work?" [Online]. Available: https://www.babbel.com/how-babbel-works. [Accessed: Sep. 22, 2026].

[11] HelloTalk, "Learn languages through language exchange." [Online]. Available: https://www.hellotalk.com/en. [Accessed: Sep. 22, 2026].

[12] Tandem, "Tandem language exchange." [Online]. Available: https://www.tandem.net/. [Accessed: Sep. 22, 2026].