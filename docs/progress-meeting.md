# HolaThere — current release

Group 4 · 18 November 2026 · about week 10 of 14

A learner can sign in, set languages, accept the guidelines, match, complete a direct call, leave feedback, and see the call in history.

| Story | Acceptance Tests | Contributor |
| --- | --- | --- |
| A new learner can sign up, and can sign in with an email or a username | A new email and username open the profile. Login by email and by username open the dashboard. | Peter Nguyen |
| A learner can sign in with Google. An administrator cannot | A Google session is bound to one subject. An admin Google sign-in is refused. | Peter Nguyen |
| A learner saves a native language, proficient languages, and target languages | The profile saves English, Spanish, and French. A save with no native or proficient language is rejected. | Peter Nguyen |
| The community guidelines are accepted before the dashboard | Shown in the demo. No separate automated test yet. | Deksan Said |
| Find Partner matches one person whose languages fit both ways | Checked targets are submitted. A mutual pair matches. The longest-waiting compatible person wins. | Moustafa Fadlalla |
| Both people see a partner card. An unmatched learner does not | A matched user receives only the public partner fields. Anyone else is refused. | Kiana Kooshesh |
| The call connects, and either person can hang up | A direct call carries real media. Hang-up ends it for both people. Mute and hang-up work on a phone-sized screen. | Moustafa Fadlalla |
| The ended call appears in both histories | An ended direct call shows for both users and is still there after a reload. | Moustafa Fadlalla |
| A past call can open that partner's card | The partner card opens from history only when the two people have finished a call together. | Jumhar Viernes |
| After hang-up, each person can submit a rating, tags, and a note | Ending a call opens the feedback screen. The first review is saved. A second submit is rejected. | Peter Nguyen |
| A learner uploads a certificate, and an administrator approves the CEFR | IELTS bands map to a CEFR level. An upload stays unverified until an administrator approves it. | Jumhar Viernes |

## Demo

Two browsers. Sign in as `AdaByEmail` and `AdaByName` (password `Sup3r-Secret!`). Set complementary languages if the profiles are empty. Find Partner, show the card and the call, hang up, submit feedback, then open history.

If the call does not connect, show a call already in history. There is no relay.

## Still ahead

A saved rating updates a weight number. That weight does not yet change who is matched. Blocks, asking for a previous partner again, and friend calls are not in this release. A blocked network cannot fall back to a relay.
