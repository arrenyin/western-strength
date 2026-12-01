# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: Western University students deciding whether to join, many of whom have never lifted a barbell. They arrive from Instagram, Linktree or word of mouth and need to know what the club is, whether a beginner belongs, and how to show up to a first session.

Secondary (served, not prioritised): current members checking training times, events and records; lifters from other schools and clubs looking up the Western Strength Collegiate Classic.

## Product Purpose

The website of Western Strength, the student powerlifting club at Western University (London, ON, est. 2016). It turns a curious student into a member: explain the sport, show that beginners are welcome, give the schedule and the steps to join (Rubric membership, Instagram and WhatsApp), and introduce the exec team. Success means more new students come to a first session and sign up.

## Positioning

More than the campus gym, in three ways the user confirmed:
- **Real coaching:** a structured team program and technique clinics, with beginners taught from an empty bar.
- **Compete as a team:** members go to meets together, and the club hosts its own OPA-sanctioned meet, the Western Strength Collegiate Classic.
- **Community:** socials, group lifts and people to train with.

For 2026–27 the club describes its direction as moving from "a club at Western" to "a competitive powerlifting team".

## Operating Context

- The club meets every two weeks. Team training is on Saturdays at 1:00 pm, at Skywolf Barbell in London (also a sponsor).
- Membership is $180. The club email is strength.club@westernusc.ca (a public club address, fine to publish).
- Membership is bought as a UWO team membership on Rubric. There is no club waiver.
- Announcements go out on Instagram (@westernstrength) and in the team WhatsApp group.
- The 2026–27 calendar covers the AGM, Halloween Lift, Bar Night, seminars, Meet Prep Clinic and Mock Lift, the Collegiate Classic (Feb 27, 2027), a joint event with the rock climbing club, and the End of Year Social.
- The Collegiate Classic is a full 3-lift meet: OPA membership required, 50-lifter cap, $135 entry, Ramada by Wyndham London, register by Jan 27, 2027.
- The site is maintained through Claude Code by a non-technical exec. Edits are pushed to GitHub (arrenyin/western-strength) and auto-deploy to Vercel.

## Capabilities and Constraints

- The site is a static `public/index.html` with inline CSS and JS, deployed on Vercel from the `main` branch with no build step. Only `public/` is served, so project notes and server code stay private.
- The lifter board is the one dynamic part: the `api/` functions and `lib/board.js`, with entries in Upstash Redis (connected through Vercel). PRs that look normal go straight on the board; odd ones are held. Every PR sends an ntfy phone alert with Approve, Reject or Remove buttons, so there is no exec page or password. Exact bodyweight is never shown publicly, and rejected or replaced entries are deleted.
- It has these sections: about (the squat + bench + deadlift = total strip), lifter board (ranked by DOTS, filterable by weight class), training (Saturday details, with the lifter tools folded underneath: plate math in kg/lb, attempt planner, DOTS), events calendar, how to join, the club's meet with a countdown, exec team, FAQ and contact.
- The lifter tools exist, but the user didn't make them a binding requirement.
- **Undecided or missing facts** (they show on the site as placeholders and must not be invented):
  - banner photo
  - exec photos (waiting until all six are in)
- No custom domain yet. A .ca or .com is under consideration.
- Private contact details (such as the meet director's personal email) are not published.

## Brand Commitments

- **Name:** Western Strength.
- **Colour:** near-black with Western Purple #4F2683 as light (the crest's glow, cards, buttons), plus white and silver. No yellow outside real plate colours.
- **Mark:** the WS laurel crest is the main mark.
- **Voice:** beginner-friendly. Copy never assumes lifting experience, and powerlifting terms are explained when they come up.

## Evidence on Hand

- `index.html` contains the current copy, the exec bios (six execs for 2026–27) and the event calendar, taken from the club's Instagram, Linktree and the 2026 AGM slides.
- `favicon.png` and `apple-touch-icon.png` are made from the crest.
- **Absent:** the photos above, the record data, testimonials and membership numbers. Don't make any of these up.

## Product Principles

1. **A first-timer should feel welcome.** Every section should answer "can I do this if I've never lifted?" with a yes.
2. **Make showing up easy.** Where, when, how much and how to sign up beat everything else.
3. **Coaching, competition and community together.** This is a team that trains and competes, not just a gym.
4. **Real facts only.** Use placeholders until the club confirms details, records and photos.
