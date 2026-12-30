// Fictional public copy shared by the live feed and its disposable API client.
// Indices identify cast members within a run. Account IDs never leave the worker.
export const cast: readonly { name: string; role: string; bio: string }[] = [
  { name: "Ada Bell", role: "Neighbour", bio: "Walks the pond loop every morning with her dad." },
  { name: "Felix Wong", role: "Festival volunteer", bio: "Has a costume for just about every occasion." },
  { name: "Toby Vale", role: "Promoter", bio: "Runs a dog treat shop and hands out referral codes at the park." },
  { name: "Sana Malik", role: "Parent advocate", bio: "Organises quiet outings for children who find crowds overwhelming." },
  { name: "Rex Hart", role: "Vendor", bio: "Pitches new locations for Bluecup water stations." },
  { name: "Robin West", role: "Moderator", bio: "Checks Park Council submissions for a clear decision and a local purpose." },
  { name: "Ana Cruz", role: "Appeals moderator", bio: "Takes a second look at Park Council decisions on appeal." },
  { name: "Ivy Fox", role: "Moderator", bio: "Reviews programme ideas for the Festival Crew." },
  { name: "Dion Scott", role: "Challenger", bio: "Checks who pays for park improvements and who benefits." },
  { name: "Nell James", role: "Sceptic", bio: "Reads every proposal for fine print that might restrict access." },
  { name: "Jo Avery", role: "Owner and juror", bio: "Rules on Park Council challenges. Cannot decide an appeal of that ruling." },
  { name: "Sam Ortega", role: "Group owner", bio: "Opens Festival Crew questions for a vote after review." },
  { name: "Mira Chen", role: "Appeal juror", bio: "On the Festival Crew’s primary jury and the Park Council’s reserve jury. Checks for conflicts before hearing a case." },
  { name: "Inez Cole", role: "Swap organiser", bio: "Collects costumes for a free exchange at the festival." },
  { name: "Theo Brooks", role: "Appeal juror", bio: "First on the Park Council roster. Reviews public amenities and community sponsorships." },
  { name: "Leah Singh", role: "Appeal juror", bio: "Serves on the Park Council’s primary jury and volunteers at park events." },
  { name: "Nia Ford", role: "Reserve juror", bio: "Appointed before the park challenge. Available if the first eligible reserve cannot serve." },
  { name: "Alma Grant", role: "Group owner", bio: "Coordinates Library Circle and nominates its independent appeals council delegates." },
  { name: "Eli Tran", role: "Council delegate", bio: "Nominated by Library Circle. Has no membership in Park Council or Festival Crew." },
  { name: "Bea Ellis", role: "Council delegate", bio: "Reviews disputes about access and local events on Library Circle’s appeals council." },
  { name: "Sol Kim", role: "Council delegate", bio: "Library Circle appointed Sol to weigh evidence independently of the groups involved." },
  { name: "Luz Porter", role: "Group owner", bio: "Runs the Mediation Guild, separate from the festival, park and appeals council." },
  { name: "Noor Shah", role: "Independent arbitrator", bio: "Reviews unresolved appeals for the Mediation Guild. Cannot join the original review or the council vote." },
  { name: "Cal Reed", role: "Sound technician", bio: "Organises the acoustic stage and books local bands." },
  { name: "June Lin", role: "Programme editor", bio: "Checks festival listings against the signed venue rules." },
  { name: "Pia Moss", role: "Gardener", bio: "Coordinates planting days around the duck pond." },
  { name: "Tom Birch", role: "Volunteer", bio: "Checks dates and locations on the park calendar." },
  { name: "Omar Hill", role: "Appeal juror", bio: "Reviews the guild’s own cases. Has no role in outside arbitration." },
  { name: "Refund service", role: "Automated account", bio: "Submits a transaction when the deadline passes. The escrow contract fixes every recipient and amount." }
];
const [ada, felix, toby, sana, rex, robin, ana, ivy, dion, nell, jo, sam, mira, inez, theo, leah, nia, alma, eli, bea, sol,
  luz, noor, cal, june, pia, tom, omar, keeper] = cast.map((_, index) => index);
const park = "Park Council", festival = "Festival Crew", library = "Library Circle", guild = "Mediation Guild";
export const openingPc = 150;
// Only the disposable review API and its local test contracts use this clock.
export const appealWindowSeconds = 15;
export const reserveEscalationSeconds = 8;
export const councilEscalationSeconds = 12;
export const arbitrationDelaySeconds = 72;
export const arbitrationWindowSeconds = 18;
// The local review API compresses one day to two seconds. This clock
// starts at neutral expiry, independently of the crowdfunding timeline.
export const resubmissionDays = 7;
export const resubmissionDelaySeconds = resubmissionDays * 2;
export const reviewIntervalMs = 2180;
const delegates = [eli, bea, sol];

export const reviewGroups = [
  { name: park, owner: jo, primaryJurors: [theo, leah], reserveJurors: [mira, nia], arbitrationHome: guild, arbitrator: noor,
    councilHome: library, councilJurors: delegates, moderators: [robin, ana],
    rule: "Ask for a specific change to park facilities or hours. No sales pitches. Send festival ideas to the Festival Crew." },
  { name: festival, owner: sam, primaryJurors: [mira], reserveJurors: [nia], arbitrationHome: guild, arbitrator: noor,
    councilHome: library, councilJurors: delegates, moderators: [ivy],
    rule: "Suggest a family-friendly activity for this year’s festival. Give a time and location." },
  { name: library, owner: alma, primaryJurors: [ada], reserveJurors: [] as number[], councilJurors: [] as number[],
    arbitrationHome: null, arbitrator: null, councilHome: null, moderators: [] as number[], rule: "Provide independent review to neighbouring groups. Disclose every conflict." },
  { name: guild, owner: luz, primaryJurors: [omar], reserveJurors: [] as number[], councilJurors: [] as number[],
    arbitrationHome: null, arbitrator: null, councilHome: null, moderators: [] as number[],
    rule: "Hear unresolved appeals independently of the original community and council." }
];

// Only these two new groups use this split. Each slash is fully accounted
// for by the reward and fee, including a lost appeal that pays only the fee.
export const reviewTerms = {
  proposalBondPc: 100, challengeBondPc: 50, appealBondPc: 5, protocolFeePc: 5,
  successfulChallengeRewardPc: 95, failedChallengeProposerRewardPc: 45,
  jurorRewardWeight: 2, successfulChallengeReputation: 5, acceptedAmendmentReputation: 2
} as const;

export type CaseStep = {
  at: number;
  op: "Submit" | "Suggest" | "Redirect" | "Decline" | "Appeal" | "Uphold" | "Reopen" | "Publish" |
      "Challenge" | "Sustained" | "Rejected" | "BondedAppeal" | "SelectJuror" | "WithdrawJuror" | "Escalate" | "Council" |
      "ClearConflict" | "CouncilVote" | "Upheld" | "Overturned" | "Settle" | "Open" |
      "Arbitrate" | "ArbitratorUpheld" | "ArbitratorOverturned" | "Refund" |
      "EarlyResubmission" | "Resubmit" | "CheckQueue";
  actor: number;
  action: string;
  stage: string;
  detail: string;
  /** A curator's assignment target, verified by the worker against the API. */
  juror?: number;
  vote?: "Upheld" | "Overturned";
  group?: string;
};

type FeedCase = {
  arbitrationLabel?: string;
  revisedTitle?: string;
  title: string;
  group: string;
  disclosure?: string;
  challengeReason?: string;
  steps: readonly CaseStep[];
};

// Times are in review intervals. Half intervals interleave the hearings with the original cases.
const stories: readonly FeedCase[] = [
  {
    title: "Should we add a bench halfway around the pond?", group: park, steps: [
      { at: 0, op: "Submit", actor: ada, action: "Submitted a question", stage: "In review",
        detail: "Dad can walk the whole loop if he can stop for a rest under the big oak." },
      { at: 2, op: "Publish", actor: robin, action: "Approved the question", stage: "In registry",
        detail: "A specific spot and a clear yes or no. It can go to the registry." },
      { at: 6, op: "Open", actor: jo, action: "Opened the poll", stage: "Open",
        detail: "No one challenged the proposal. Ada gets her bond back." }
    ]
  },
  {
    title: "Should the festival open with a dinosaur parade?", group: park, steps: [
      { at: 1, op: "Submit", actor: felix, action: "Submitted a question", stage: "In review",
        detail: "Meet at the bandstand at noon on Saturday. Cardboard tails welcome." },
      { at: 4, op: "Suggest", actor: robin, action: "Suggested a redirect", stage: "Author’s choice",
        detail: "The Festival Crew picks the programme. Want to send this to them?" },
      { at: 8, op: "Redirect", actor: felix, action: "Accepted the redirect", stage: "In review", group: festival,
        detail: "Sent the original question to the Festival Crew for their review." },
      { at: 11, op: "Publish", actor: ivy, action: "Approved the redirect", stage: "In registry", group: festival,
        detail: "The bandstand is free at noon. Let’s put the parade to the crew." },
      { at: 16, op: "Open", actor: sam, action: "Opened the poll", stage: "Open", group: festival,
        detail: "The parade is on the festival ballot. Felix gets his bond back." }
    ]
  },
  {
    title: "Should every dog get a free PupPop treat?", group: park, steps: [
      { at: 3, op: "Submit", actor: toby, action: "Submitted a question", stage: "In review",
        detail: "Vote yes and order a box today. Use my referral code TOBY for a free treat!" },
      { at: 5, op: "Decline", actor: robin, action: "Declined the question", stage: "Declined",
        detail: "This is an ad for your shop. The council only reviews changes to the park." },
      { at: 7, op: "Appeal", actor: toby, action: "Appealed the decline", stage: "On appeal",
        detail: "Dog walkers use the park every day. Surely a giveaway is a local benefit?" },
      { at: 10, op: "Uphold", actor: ana, action: "Upheld the decline", stage: "Decline upheld",
        detail: "You still have to buy a box to get the treat. The rule on sales pitches applies." }
    ]
  },
  {
    title: "Should we try a quiet hour on Sunday mornings?", group: park, challengeReason: "MisleadingWording", steps: [
      { at: 9, op: "Submit", actor: sana, action: "Submitted a question", stage: "In review",
        detail: "Start the splash pad at 10 instead of 9 on Sundays. The rest of the park stays open." },
      { at: 12, op: "Decline", actor: robin, action: "Declined the question", stage: "Declined",
        detail: "We can’t ask everyone in a public park to keep quiet." },
      { at: 14, op: "Appeal", actor: sana, action: "Appealed the decline", stage: "On appeal",
        detail: "I’m asking to change the splash pad hours. Kids can still play and make noise." },
      { at: 17, op: "Reopen", actor: ana, action: "Overturned the decline", stage: "Reopened",
        detail: "The original proposal changes equipment hours, which falls under our rule. I’ve reopened it." },
      { at: 21, op: "Publish", actor: ana, action: "Approved the question", stage: "In registry",
        detail: "The draft gives the exact hours and says which facilities stay open." },
      { at: 24, op: "Challenge", actor: nell, action: "Challenged the wording", stage: "Challenged",
        detail: "The title suggests a park-wide quiet hour. Families might think the gates close until 10." },
      { at: 28, op: "Rejected", actor: jo, action: "Rejected the challenge", stage: "Appeal window",
        detail: "The first sentence names the splash pad. The next one confirms the park stays open." },
      { at: 35, op: "Settle", actor: jo, action: "Settled the unappealed ruling", stage: "Settled",
        detail: "No one appealed before the deadline. Sana earns the reward and her proposal bond stays in escrow until voting opens." },
      { at: 41, op: "Open", actor: jo, action: "Opened the poll", stage: "Open",
        detail: "Sana’s question is open for voting. Her proposal bond has been returned." }
    ]
  },
  {
    title: "Should we add a free water station at the gate?", group: park,
    disclosure: "No commercial sponsor or advertising agreement.", challengeReason: "UndisclosedSponsor", steps: [
      { at: 13, op: "Submit", actor: rex, action: "Submitted a question", stage: "In review",
        detail: "Bluecup will install a bottle refill station at no cost. There’s no commercial sponsor." },
      { at: 15, op: "Publish", actor: robin, action: "Approved the question", stage: "In registry",
        detail: "The proposal names a facility and a location. Rex reports no sponsorship." },
      { at: 19, op: "Challenge", actor: dion, action: "Challenged the disclosure", stage: "Challenged",
        detail: "Bluecup’s offer gives it exclusive ad space at the gate for two years. Rex left that out." },
      { at: 22, op: "Sustained", actor: jo, action: "Sustained the challenge", stage: "Appeal window",
        detail: "The ad rights are payment for the station. The disclosure says there’s no such agreement." },
      { at: 25, op: "BondedAppeal", actor: rex, action: "Filed a bonded appeal", stage: "TCR appeal",
        detail: "Bluecup only wants its logo on the gate. The park still pays nothing." },
      { at: 26, op: "SelectJuror", actor: jo, juror: theo, action: "Assigned Theo Brooks", stage: "Primary jury",
        detail: "I made the first ruling. Theo is first on the list the council approved before this challenge." },
      { at: 27, op: "WithdrawJuror", actor: theo, action: "Withdrew from the appeal", stage: "1 of 2 withdrew",
        detail: "My design studio worked on Bluecup’s proposal. I’m stepping aside so someone independent can hear the appeal." },
      { at: 29, op: "SelectJuror", actor: jo, juror: leah, action: "Assigned Leah Singh", stage: "Primary jury",
        detail: "Theo has stepped aside. Leah is the remaining member of our original jury." },
      { at: 32, op: "WithdrawJuror", actor: leah, action: "Withdrew from the appeal", stage: "Both jurors withdrew",
        detail: "I helped Dion check the advertising agreement. I can’t give an independent ruling on his challenge." },
      { at: 36, op: "Escalate", actor: jo, juror: mira, action: "Escalated to Mira Chen", stage: "Reserve jury",
        detail: "The escalation deadline has passed. Mira was first on the reserve list before the challenge, so she gets the case." },
      { at: 37, op: "WithdrawJuror", actor: mira, action: "Withdrew from the reserve jury", stage: "Reserve withdrew",
        detail: "My partner is negotiating a supply contract with Bluecup. I have a financial conflict." },
      { at: 38, op: "Escalate", actor: jo, juror: nia, action: "Assigned Nia Ford", stage: "Last reserve",
        detail: "Nia is next on the reserve roster. The council deadline stays the same." },
      { at: 39, op: "WithdrawJuror", actor: nia, action: "Withdrew from the appeal", stage: "All reserves withdrew",
        detail: "I drafted the gate signage agreement for the park. I can’t judge whether it was properly disclosed." },
      { at: 42, op: "Council", actor: jo, juror: eli, action: "Referred the case to the appeals council", stage: "Council assigned",
        detail: "Both reserves withdrew. After the deadline, three eligible delegates from Library Circle will hear the case." },
      { at: 43, op: "ClearConflict", actor: eli, action: "Cleared the conflict check", stage: "Council review",
        detail: "I have no role in Park Council, no business with Bluecup and no connection to either party." },
      { at: 44, op: "ClearConflict", actor: bea, action: "Cleared the conflict check", stage: "Council review",
        detail: "I have no connection to the park or the sponsor and took no part in the original decision." },
      { at: 45, op: "ClearConflict", actor: sol, action: "Cleared the conflict check", stage: "Ready to vote",
        detail: "I have no stake in the proposal and have never worked for either party." },
      { at: 47, op: "CouncilVote", actor: eli, vote: "Upheld", action: "Voted to uphold", stage: "One vote cast",
        detail: "Exclusive rights to the sign are sponsorship. The proposal says there is none." },
      { at: 48, op: "CouncilVote", actor: bea, vote: "Overturned", action: "Voted to overturn", stage: "Split 1–1",
        detail: "The logo is visible in the submitted plan. I think a minor correction would suffice." },
      { at: 49, op: "Upheld", actor: sol, vote: "Upheld", action: "Voted to uphold", stage: "Upheld 2–1",
        detail: "The drawings omit the two-year exclusivity term. That changes the offer materially." },
      { at: 50, op: "Settle", actor: jo, action: "Settled the upheld ruling", stage: "Settled",
        detail: "Two delegates upheld the ruling. Dion gets his challenge bond back and earns the reward." }
    ]
  },
  {
    title: "Should we host a free costume swap on Saturday?", group: festival, challengeReason: "Spam", steps: [
      { at: 18, op: "Submit", actor: inez, action: "Submitted a question", stage: "In review",
        detail: "Bring a costume to the east tent at 2 pm and take one home. No fee or purchase needed." },
      { at: 20, op: "Publish", actor: ivy, action: "Approved the question", stage: "In registry",
        detail: "The east tent is available. Families could reuse costumes for the parade." },
      { at: 23, op: "Challenge", actor: nell, action: "Reported a duplicate", stage: "Challenged",
        detail: "The festival already has a costume drive. Are we asking people to approve the same event twice?" },
      { at: 30, op: "Sustained", actor: sam, action: "Sustained the challenge", stage: "Appeal window",
        detail: "The costume drive is also at the east tent. I’m treating this as a duplicate." },
      { at: 31, op: "BondedAppeal", actor: inez, action: "Filed a bonded appeal", stage: "TCR appeal",
        detail: "The drive collects donations on Friday. This is a Saturday swap where families trade costumes." },
      { at: 33, op: "SelectJuror", actor: sam, juror: mira, action: "Referred the appeal to Mira Chen", stage: "Juror assigned",
        detail: "I ruled on the duplicate claim. The group’s standing appeal juror will check the two event listings." },
      { at: 34, op: "WithdrawJuror", actor: mira, action: "Withdrew from the appeal", stage: "Primary withdrew",
        detail: "I helped book Friday’s costume drive. Someone else should compare the two events." },
      { at: 40, op: "Escalate", actor: sam, juror: nia, action: "Assigned Nia Ford", stage: "Awaiting reserve",
        detail: "Nia is our only reserve. If she does not rule by the council deadline, the outside council can hear this appeal." },
      { at: 46, op: "Council", actor: sam, juror: eli, action: "Referred the unanswered appeal to the council", stage: "Reserve timed out",
        detail: "Nia did not respond. Her assignment expired and Library Circle’s three delegates can now review the original evidence." },
      { at: 51, op: "ClearConflict", actor: eli, action: "Cleared the conflict check", stage: "Council review",
        detail: "I’m outside Festival Crew and took no part in organising either event." },
      { at: 52, op: "ClearConflict", actor: bea, action: "Cleared the conflict check", stage: "Council review",
        detail: "I have no connection to the organisers, the event space or the original decision." },
      { at: 53, op: "ClearConflict", actor: sol, action: "Cleared the conflict check", stage: "Ready to vote",
        detail: "I have no role in Festival Crew and no relationship with either party." },
      { at: 54, op: "CouncilVote", actor: eli, vote: "Overturned", action: "Voted to overturn", stage: "One vote cast",
        detail: "Friday’s donation drive has a different purpose from Saturday’s exchange." },
      { at: 55, op: "CouncilVote", actor: bea, vote: "Upheld", action: "Voted to uphold", stage: "Split 1–1",
        detail: "The same tent and the same costumes make this part of the original event in my view." },
      { at: 56, op: "Overturned", actor: sol, vote: "Overturned", action: "Voted to overturn", stage: "Overturned 2–1",
        detail: "Visitors can take home a costume on Saturday. Friday’s drive only accepts donations." },
      { at: 57, op: "Settle", actor: sam, action: "Settled the overturned ruling", stage: "Settled",
        detail: "Two delegates overturned the decision. Inez gets her appeal deposit back and earns the reward. Nell never received a payout." },
      { at: 58, op: "Open", actor: sam, action: "Opened the poll", stage: "Open",
        detail: "The costume swap is on the ballot. Inez gets her full proposal bond back." }
    ]
  },
  {
    arbitrationLabel: "Stage amplifiers", title: "Should the acoustic stage allow amplifiers?", group: festival, challengeReason: "MisleadingWording", steps: [
      { at: 24.5, op: "Submit", actor: cal, action: "Submitted a question", stage: "In review",
        detail: "Let performers bring battery amps to the east tent. The organisers have already approved a trial." },
      { at: 25.5, op: "Publish", actor: ivy, action: "Approved the question", stage: "In registry",
        detail: "The proposal names the stage, equipment and location." },
      { at: 26.5, op: "Challenge", actor: june, action: "Challenged the approval claim", stage: "Challenged",
        detail: "The signed permit covers microphones for announcements only. No band has approval for an amplifier." },
      { at: 28.5, op: "Sustained", actor: sam, action: "Sustained the challenge", stage: "Appeal window",
        detail: "The organisers agreed to discuss a trial. The question incorrectly claims permission." },
      { at: 30.5, op: "BondedAppeal", actor: cal, action: "Filed a bonded appeal", stage: "TCR appeal",
        detail: "The organiser’s email says we can test the speakers. I took that as approval." },
      { at: 31.5, op: "SelectJuror", actor: sam, juror: mira, action: "Assigned Mira Chen", stage: "Primary jury",
        detail: "Mira was appointed before June challenged the listing." },
      { at: 33.5, op: "WithdrawJuror", actor: mira, action: "Withdrew from the appeal", stage: "Primary withdrew",
        detail: "My company supplies the amplifiers for this stage." },
      { at: 38.5, op: "Escalate", actor: sam, juror: nia, action: "Assigned Nia Ford", stage: "Awaiting reserve",
        detail: "The reserve jury can now review the permit." },
      { at: 47.5, op: "Council", actor: sam, juror: eli, action: "Referred the permit to Library Circle", stage: "Reserve timed out",
        detail: "Nia has not responded. The three delegates can check the permit and email." },
      { at: 50.5, op: "ClearConflict", actor: eli, action: "Cleared the conflict check", stage: "Council review",
        detail: "I have no involvement in the festival or the sound equipment business." },
      { at: 52.5, op: "ClearConflict", actor: bea, action: "Cleared the conflict check", stage: "Council review",
        detail: "I have no financial or personal connection to the organisers or musicians." },
      { at: 54.5, op: "ClearConflict", actor: sol, action: "Cleared the conflict check", stage: "Ready to vote",
        detail: "I do not work with the venue, suppliers or performers." },
      { at: 59, op: "CouncilVote", actor: eli, vote: "Upheld", action: "Voted to keep the ruling", stage: "One vote cast",
        detail: "The permit does not allow amplified music. Approval is still pending." },
      { at: 60, op: "CouncilVote", actor: bea, vote: "Overturned", action: "Voted to reverse the ruling", stage: "Split 1–1",
        detail: "I read the organiser’s email as permission for a brief test." },
      { at: 64, op: "Arbitrate", actor: noor, juror: noor, action: "Took the split appeal", stage: "Final arbitration",
        detail: "Sol never cast a deciding vote. The council’s time has ended. I will check the permit independently." },
      { at: 65, op: "ClearConflict", actor: noor, action: "Cleared the final conflict check", stage: "Independent review",
        detail: "I belong to the Mediation Guild. I have no ties to Festival Crew, Library Circle or either party." },
      { at: 68, op: "ArbitratorUpheld", actor: noor, action: "Upheld the ruling in arbitration", stage: "Final ruling",
        detail: "The email permits a sound check before opening. It does not authorise amplified performances during the festival." },
      { at: 69, op: "Settle", actor: noor, action: "Settled the final ruling", stage: "Settled",
        detail: "June gets her 50 PC deposit and a 95 PC reward. The treasury receives 10 PC in fees." }
    ]
  },
  {
    arbitrationLabel: "Wildflower strip", title: "Should we plant a wildflower strip by the pond?",
    revisedTitle: "Should volunteers plant wildflowers on the pond’s west bank?",
    group: park, challengeReason: "Spam", steps: [
      { at: 29.5, op: "Submit", actor: pia, action: "Submitted a question", stage: "In review",
        detail: "Plant native flowers along the west bank on the first Saturday in May." },
      { at: 32.5, op: "Publish", actor: robin, action: "Approved the question", stage: "In registry",
        detail: "The gardeners have named the planting area and date." },
      { at: 34.5, op: "Challenge", actor: tom, action: "Flagged a possible duplicate", stage: "Challenged",
        detail: "The city calendar already lists a planting day at the pond on Saturday." },
      { at: 35.5, op: "Sustained", actor: jo, action: "Sustained the challenge", stage: "Appeal window",
        detail: "This looks like the same work on the same day." },
      { at: 37.5, op: "BondedAppeal", actor: pia, action: "Filed a bonded appeal", stage: "TCR appeal",
        detail: "The city crew is replacing shrubs on the east bank. Our volunteers are planting flowers on the west bank." },
      { at: 39.5, op: "SelectJuror", actor: jo, juror: theo, action: "Assigned Theo Brooks", stage: "Primary jury",
        detail: "Theo will compare the planting plans. The clock continues if the jury or curator goes offline." },
      { at: 71, op: "Arbitrate", actor: noor, juror: noor, action: "Took the unanswered appeal", stage: "Final arbitration",
        detail: "Theo did not respond. The fixed deadline lets me take this case without waiting for a curator." },
      { at: 72, op: "ClearConflict", actor: noor, action: "Cleared the final conflict check", stage: "Awaiting final ruling",
        detail: "I have no connection to the gardening teams, Park Council or its reviewers. I have requested the planting maps." },
      { at: 79, op: "Refund", actor: keeper, action: "Returned all three deposits", stage: "Automatically refunded",
        detail: "No final decision arrived by the deadline. Pia gets 105 PC back and Tom gets 50 PC back. The question expires without a winner." },
      { at: 80.5, op: "EarlyResubmission", actor: pia, action: "Tried to resubmit too early", stage: "Too early",
        detail: "The seven-day wait starts when the case expires. No new draft entered the queue." },
      { at: 85.5, op: "Resubmit", actor: pia, action: "Resubmitted the planting plan", stage: "Pending moderator review",
        detail: "Plant native wildflowers by the west footpath on the first Saturday in May. The city’s shrub planting is on the opposite bank." },
      { at: 87.5, op: "CheckQueue", actor: robin, action: "Checked the original dispute", stage: "Pending moderator review",
        detail: "I can see the revised question in my queue, along with Tom’s duplicate flag, Pia’s appeal and the refund. It needs a fresh decision." }
    ]
  }
];

// Keep the worker, escrow and web validator on one strict sequence while
// allowing a countdown to run without generating placeholder events.
const times = stories.flatMap(c => c.steps.map(step => step.at)).sort((a, b) => a - b);
export const cases = stories.map(story => ({
  ...story,
  steps: story.steps.map(step => ({ ...step, tick: step.at, at: times.indexOf(step.at) }))
}));
