// Shared by the disposable feed worker and the UI. These are fictional
// profiles and scripted discussion prompts, independent of ballot choices.
const given = [
  "Maya", "Theo", "Zara", "Nico", "Amira", "Jules", "Lena", "Malik", "Priya", "Remy",
  "Caleb", "June", "Mateo", "Imani", "Ari", "Mina", "Hugo", "Kiran", "Elise", "Finn",
  "Sofia", "Ezra", "Anya", "Omar", "Dara", "Kit", "Noor", "Luca", "Mae", "Jonah", "Yara"
];
const family = [
  "Linden", "Reyes", "Okafor", "Kim", "Soto", "Desai", "Morris", "Silva", "Tan", "Reed",
  "Moreau", "Zhou", "Shah", "Pereira", "Chen", "Mensah", "Brooks", "Iqbal", "Park", "Rios",
  "Nolan", "Vega", "Patel", "Ali", "Price", "Costa", "Hsu", "Ahmed", "Bennett"
];

export function memberName(person: number): string {
  if (!Number.isInteger(person) || person < 0 || person >= 300) throw new RangeError("Unknown fictional member");
  // The two lists have coprime lengths, so pairs repeat only after 899 members.
  return given[person % given.length] + " " + family[person * 7 % family.length];
}

export const topics = [
  {
    community: "Library Friends",
    title: "Should the library stay open until 9 on Thursdays?",
    body: "Try six late Thursdays this autumn and count how many people use the extra two hours.",
    comments: [
      "I get off work at seven. I could finally pick up my holds myself.",
      "Would the study rooms stay open too?",
      "I hope so. Our language group needs somewhere quiet to meet.",
      "Six weeks feels about right for a trial.",
      "What would the extra staff hours cost?",
      "I’d hate to lose Saturday mornings to pay for this.",
      "Same here. Saturday is when we take the kids.",
      "Could we try it during exam season?",
      "Exams might make the place look busier than usual.",
      "Maybe three weeks before exams and three during?",
      "Please keep the printers running late too.",
      "I’d use the extra time just to sit with a book.",
      "Any chance the book club could move to Thursdays?",
      "The club could use the small room and leave the big tables free.",
      "Do the staff actually want a late shift?",
      "I’d like to hear from them before we commit.",
      "Could we count people still studying at seven as well as new arrivals?",
      "Good point. I’m usually halfway through my notes when they close."
    ]
  },
  {
    community: "Orchard Garden",
    title: "Should we put a pizza oven in the community garden?",
    body: "Use part of the garden fund for a shared outdoor oven beside the picnic tables.",
    comments: [
      "We already grow the tomatoes and basil!",
      "How much of the garden fund would that leave?",
      "The shed roof still leaks. I’d fix that first.",
      "Could a pizza night help pay for the roof?",
      "I’d bring dough if someone else handles the bookings.",
      "Can we use it for bread on Sunday mornings?",
      "Yes please, I have more sourdough starter than I know what to do with.",
      "Is the plan wood or electric?",
      "Smoke near the flats worries me.",
      "An electric one would settle that for me. Do we have power out there?",
      "There’s a socket in the shed, quite a way from the tables.",
      "I’d rather keep that corner for the seed swap.",
      "The seed swap only uses two tables once a month.",
      "Who takes the last shift and cleans up?",
      "We could pair each booking with a cleanup slot.",
      "Can we borrow an oven for one weekend first?",
      "A trial would tell us how long the queue gets.",
      "Count me in for a test night. I’ll bring the basil."
    ]
  },
  {
    community: "Makers Club",
    title: "Should we host a monthly repair café?",
    body: "Open the workshop on the first Saturday of each month for neighbours to mend things together.",
    comments: [
      "I’ve got a lamp that’s been waiting for this day.",
      "Would you take clothes too? My favourite jacket needs a zip.",
      "I can bring a sewing machine and teach basic mending.",
      "That jacket could be our first project.",
      "First Saturday clashes with the pottery class.",
      "Could we use the front room while they’re in the studio?",
      "The front room has better light for sewing anyway.",
      "How many repairs could we fit into a morning?",
      "I’d start with six bookings and leave a table for walk-ins.",
      "Please keep a few spots for people who don’t book online.",
      "Can we bring bikes or is it small things only?",
      "Bikes could go in the courtyard if it’s dry.",
      "Who covers the cost of spare parts?",
      "I have a box of spare buttons and zips to donate.",
      "Could we try one Saturday before taking on a monthly slot?",
      "I can help once a quarter. Every month would be a stretch.",
      "A rotating team might work. I’d take the second month.",
      "I’d come just to learn how to sew a button back on."
    ]
  }
] as const;
