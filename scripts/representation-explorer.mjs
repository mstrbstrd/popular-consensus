// Emit only precomputed synthetic comparisons. Native radio controls keep this
// usable locally with scripts, network access, form submission and storage off.
function option(name, id, title, selected, context) {
  return `<input type="radio" name="${name}" id="${id}"${selected ? " checked" : ""}>
<label for="${id}"><span class="sr">${context} </span>${title}</label>`;
}

function story(world, i) {
  const total = world.worldYes[i];
  const missingYes = total - world.yes;
  const b = world.groups[1];
  return `<div class="story" id="story${i}">
    <p>Of the 120 missing from group B, <b>${b.missingYes[i]}</b> would say yes. The 480 missing from A still include 216 who favour an estimate.</p>
    <div class="split" aria-hidden="true"><i class="mint" style="width:${total / 10}%"></i></div>
    <div class="legend"><b>${total} yes</b><span>500</span><b>${1000 - total} no</b></div>
    <p class="result">216 + ${missingYes} = ${total} yes. <b>${total > 500 ? "Yes" : "No"} has the majority.</b></p>
  </div>`;
}

function outcome(plan, row, pct, key) {
  const values = [
    ["Evidence favours yes", "mint", row.yes],
    ["Evidence favours no", "orange", row.no],
    ["Unresolved", "blue", row.unresolved]
  ];
  const note = row.eligibleYes === 500
    ? "At a tie, every message that picks a side is wrong. Most runs stay unresolved."
    : row.unresolved > 0.5
      ? "Most runs leave the question open. Missing replies could change the direction."
      : "Most runs favour the actual majority. This is still advice about one question.";
  return `<div class="outcome" id="${key}">
    <p class="mono">${plan.invited} invited · ${row.eligibleYes / 10}% support · ${row.rate * 100}% inclusion</p>
    ${values.map(([label, color, probability]) =>
      `<div class="legend"><span>${label}</span><b>${pct(probability)}</b></div>
      <div class="bar" aria-hidden="true"><i class="${color}" style="width:${100 * probability}%"></i></div>`).join("")}
    <p>${note}</p><p class="small">Exactly one adjusted count must reach ${plan.threshold} for a side to be named. If both or neither reach it, the result is unresolved.</p>
  </div>`;
}

export function renderRepresentation(study, percent) {
  const pct = p => percent(p).replace("<", "&lt;").replace(">", "&gt;");
  const balanced = study.worlds[1];
  const selectors = [], results = [];
  for (const plan of study.plans) {
    for (const row of plan.scenarios) {
      const rate = row.rate * 100;
      const key = `r${plan.invited}-${row.eligibleYes}-${rate}`;
      selectors.push(`#n${plan.invited}:checked ~ #k${row.eligibleYes}:checked ~ #p${rate}:checked ~ .display #${key}`);
      results.push(outcome(plan, row, pct, key));
    }
  }
  const invites = study.plans.map(({ invited: n }) => option("invited", "n" + n, n.toLocaleString("en-US"), n === 800, "Invitations")).join("");
  const views = [460, 500, 540, 650].map(k => option("views", "k" + k, (k / 10) + "%", k === 540, "Actual support")).join("");
  const rates = [40, 80, 95, 100].map(p => option("rate", "p" + p, p + "%", p === 95, "Inclusion chance")).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Who speaks for the missing 600? · Popular Consensus 05</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f2e9;color:#123a32;font:16px/1.52 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1060px;margin:auto;padding:24px clamp(14px,4vw,46px) 48px}
header,.legend{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
.mono,header,legend,.prompt{font:700 .77rem/1.5 ui-monospace,monospace;text-transform:uppercase;letter-spacing:.07em}
header{border-bottom:2px solid;padding-bottom:14px}header span{background:#d1f493;border-radius:5px;padding:4px 9px}
h1{font:normal clamp(2.9rem,7.3vw,5.5rem)/.99 Georgia,serif;letter-spacing:-.055em;margin:32px 0 20px;max-width:800px;text-wrap:balance}
h2{font:normal clamp(1.8rem,4vw,2.8rem)/1.02 Georgia,serif;letter-spacing:-.035em;margin:14px 0 18px;text-wrap:balance}
p{margin:0 0 14px}p:last-child{margin:0}.lead{max-width:760px;font-size:clamp(1.06rem,2vw,1.28rem)}
.panel{border-radius:20px;background:#fffefa;padding:clamp(18px,3.2vw,32px);margin:18px 0}
.dark{background:#103a32;color:#fcfff5}.dark .mono{color:#d1f493}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:clamp(16px,4vw,45px);margin:26px 0 0}
.stack,.split,.bar{display:flex;height:28px;border-radius:5px;overflow:hidden;background:#ea9164}
.stack{margin:18px 0 6px}.stack i:nth-child(1){width:21.6%}.stack i:nth-child(2){width:60%;background:repeating-linear-gradient(-45deg,#dce0db 0 4px,#afbcb5 4px 6px)}
.mint{background:#79cf9a}.orange{background:#ea9164}.blue{background:#a4bffe}
.split{position:relative;margin:16px 0 6px}.split:after{position:absolute;left:50%;top:0;bottom:0;border-left:2px dashed #123a32;content:""}
.legend{line-height:1.3}.stack+.legend{font-size:.9rem;margin-bottom:18px}.result{margin:18px 0 0}
fieldset{min-width:0;margin:0;border:0;padding:0}legend{padding:0 0 9px}
input,.sr{position:absolute;overflow:hidden;clip-path:inset(50%);width:1px;height:1px;white-space:nowrap}
label{display:inline-block;border:1px solid #90a79e;padding:10px 16px;margin:0 4px 6px 0;cursor:pointer;border-radius:28px;font-size:.93rem;font-weight:650}
input:checked+label{background:#143e35;color:#fff;border-color:#143e35}
.dark input:checked+label{background:#d1f493;color:#103a32;border-color:#d1f493}
input:focus-visible+label{outline:3px solid #5074ee;outline-offset:2px}.dark input:focus-visible+label{outline-color:white}
label:hover{box-shadow:0 0 0 1px currentColor}
.story,.outcome{display:none}.story{margin-top:8px}
#s0:checked ~ #story0,#s1:checked ~ #story1,${selectors.join(",\n")}{display:block}
.prompt{display:block;margin:14px 0 7px}
.controls{display:grid;grid-template-columns:repeat(4,minmax(0,1fr)) minmax(0,4.4fr);align-items:center;margin-bottom:16px}
.controls .prompt,.controls>.small{grid-column:1/5;margin-right:12px}
.controls label{text-align:center;padding-inline:6px}
.display{grid-column:5;grid-row:1/8;margin-left:14px;padding:24px;border-radius:15px}
.bar{height:12px;margin:7px 0 16px;background:#365c53}
.small,footer{font-size:.9rem;color:#415d55}.dark .small{color:#dcf2e5}
details{border-top:1px solid #afbbaf;padding:16px 0}summary{cursor:pointer;font-weight:700}details p{max-width:780px;margin-top:14px}
footer{border-top:1px solid #afbbaf;padding-top:16px}
@media(max-width:810px){.pair{grid-template-columns:1fr}.controls{display:block}.controls label{padding-inline:12px}.display{padding:20px;margin:15px 0 0}}
@media(max-width:460px){main{padding-inline:12px}.panel{padding:16px}.display{padding:16px}label{padding:11px 12px;font-size:.86rem}.stack+.legend{font-size:.8rem}}
@media print{body{background:white}label{display:none}input:checked+label{display:inline-block}.panel,.display{break-inside:avoid}.dark,.dark .small,.dark .mono{background:white;color:black}.controls{display:block}.display{margin:12px 0 0}}
</style></head>
<body><main>
<header>Popular Consensus · Study 05 <span>Fictional community</span></header>
<h1>Who speaks for the missing 600?</h1>
<p class="lead">Should Maple Co-op ask for a price for a later Saturday bus? Of the 400 replies people let the planner use, 54% say yes. Can the planner tell what most of the 1,000 members want?</p>
<section class="panel dark"><div class="mono">01 · Change the hidden views</div>
<h2>Same replies. Opposite majorities.</h2>
<div class="pair"><div>
<p>Group A makes up 80% of both the membership and the replies. Group B makes up the other 20%. The proportions match perfectly.</p>
<div class="stack" aria-hidden="true"><i class="mint"></i><i></i></div>
<div class="legend"><b>216 yes</b><span>600 unknown</span><b>184 no</b></div>
<p>Both stories fit the same replies. Anywhere from <strong>${balanced.lowerYes} to ${balanced.upperYes}</strong> members could favour the estimate. Only this fictional exercise can reveal the missing views.</p>
</div>
<fieldset><legend>What if group B thought differently?</legend>
${option("story", "s0", "Story 1", true, "Read")}${option("story", "s1", "Story 2", false, "Read")}
${story(balanced, 0)}${story(balanced, 1)}
</fieldset></div></section>
<section class="panel">
<div class="mono">02 · Run a separate experiment</div>
<h2>Draw invitations before seeing answers</h2>
<p>Choose a plan. Everyone has the same chance of an invitation. Nobody replaces a person who declines. The calculation needs no group labels.</p>
<fieldset><legend class="sr">Experiment settings</legend><div class="controls">
<span class="prompt">How many get an invitation?</span>${invites}
<span class="prompt">How many actually favour yes?</span>${views}
<span class="prompt">Chance an invite leads to a usable reply</span>${rates}
<p class="small">Try 95% and 100% with 800 invited and 54% support. Missing even a few replies changes how often the evidence points one way.</p>
<div class="display dark" aria-live="polite">${results.join("\n")}</div>
</div></fieldset>
<p class="small">Each bar shows how often a message would appear across many fictional studies. All three outcomes count. For this comparison, replies are included independently at the same rate on both sides. Small values are rounded.</p>
</section>
<details open><summary>Why leave the question open?</summary>
<p>Each usable reply adds to one side. A missed invitation, an abstention or a refusal to share adds to neither. The rule adds a random adjustment to each count for privacy. It holds the cutoff fixed even if few reply.</p>
<p>Under the study assumptions, fewer than 1 in 100 runs on average would name a side that lacks a majority. That does <strong>not</strong> give each message a 99% chance of being true. Try 50% actual support. At a tie, every message that names a side is wrong.</p></details>
<details><summary>What would a member or planner see?</summary>
<p>Permission starts off. A member can skip the study or finish it without allowing commercial use. A withdrawal received before handoff excludes the reply. A later one stops future optional use. Copies already sent may remain. All completed replies earn the same fee.</p>
<p>North Transit and its approved AI assistant would get the same message once. These charts and counts stay out. Uncertain authority or withdrawal order pauses delivery, which can itself reveal information. There is no repeat draw.</p>
<p>Changing one person's contribution can at most double the probability of any one message in this model. Even with no usable replies a side could be named by chance. The calculation cannot establish anonymity across devices, operators or payments.</p></details>
<details><summary>What could invalidate this result?</summary>
<p>The 1,000-member list must be complete and fixed. Every possible invitation set of the selected size must be equally likely. We assume one truthful, stable yes or no view per person. A biased list, duplicate entries, false answers or new invitations to replace refusals can defeat the error calculation.</p>
<p>These are separate fictional studies. In a real proposal, members would have to approve the method and its limits before any collection. An estimate cannot bind a community or authorize spending.</p></details>
<footer>Offline study · 48 comparisons · No data collected · No live poll or release authorized</footer>
</main></body></html>`;
}
