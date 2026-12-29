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
  { name: "Jo Avery", role: "Owner and juror", bio: "Runs the Park Council registry and rules on challenges and bonded appeals." },
  { name: "Sam Ortega", role: "Group owner", bio: "Opens Festival Crew questions for a vote after review." }
];
const [ada, felix, toby, sana, rex, robin, ana, ivy, dion, nell, jo, sam] = cast.map((_, index) => index);
const park = "Park Council", festival = "Festival Crew";

export const reviewGroups = [
  { name: park, owner: jo, moderators: [robin, ana],
    rule: "Ask for a specific change to park facilities or hours. No sales pitches. Send festival ideas to the Festival Crew." },
  { name: festival, owner: sam, moderators: [ivy],
    rule: "Suggest a family-friendly activity for this year’s festival. Give a time and location." }
];

// Only these two new groups use this split. Each slash is fully accounted
// for by the reward and fee, including a lost appeal that pays only the fee.
export const reviewTerms = {
  proposalBondPc: 100, challengeBondPc: 50, appealBondPc: 5, protocolFeePc: 5,
  successfulChallengeRewardPc: 95, failedChallengeProposerRewardPc: 45,
  jurorRewardWeight: 2, successfulChallengeReputation: 5
} as const;

export type CaseStep = {
  at: number;
  op: "Submit" | "Suggest" | "Redirect" | "Decline" | "Appeal" | "Uphold" | "Reopen" | "Publish" |
      "Challenge" | "Sustained" | "Rejected" | "BondedAppeal" | "Upheld" | "Open";
  actor: number;
  action: string;
  stage: string;
  detail: string;
  group?: string;
};

type FeedCase = {
  title: string;
  group: string;
  disclosure?: string;
  challengeReason?: string;
  steps: readonly CaseStep[];
};

// 'at' orders actions across cases. The worker posts each draft, reason and
// piece of evidence through the API before announcing its index to viewers.
export const cases: readonly FeedCase[] = [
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
      { at: 19, op: "Publish", actor: ana, action: "Approved the question", stage: "In registry",
        detail: "The draft gives the exact hours and says which facilities stay open." },
      { at: 21, op: "Challenge", actor: nell, action: "Challenged the wording", stage: "Challenged",
        detail: "The title suggests a park-wide quiet hour. Families might think the gates close until 10." },
      { at: 23, op: "Rejected", actor: jo, action: "Rejected the challenge", stage: "Accepted",
        detail: "The first sentence names the splash pad. The next one confirms the park stays open." },
      { at: 25, op: "Open", actor: jo, action: "Opened the poll", stage: "Open",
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
      { at: 18, op: "Challenge", actor: dion, action: "Challenged the disclosure", stage: "Challenged",
        detail: "Bluecup’s offer gives it exclusive ad space at the gate for two years. Rex left that out." },
      { at: 20, op: "Sustained", actor: jo, action: "Sustained the challenge", stage: "Rejected",
        detail: "The ad rights are payment for the station. The disclosure says there’s no such agreement." },
      { at: 22, op: "BondedAppeal", actor: rex, action: "Filed a bonded appeal", stage: "TCR appeal",
        detail: "Bluecup only wants its logo on the gate. The park still pays nothing." },
      { at: 24, op: "Upheld", actor: jo, action: "Upheld the ruling", stage: "Ruling upheld",
        detail: "Exclusive space for a logo is still advertising. The proposal stays out of the registry." }
    ]
  }
];
