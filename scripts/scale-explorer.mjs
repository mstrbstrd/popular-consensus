export const number = value => value.toLocaleString("en-US");
export const percent = value => {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError("Invalid probability");
  if (value < 0.0001) return "<0.01%";
  if (value > 0.9999) return ">99.99%";
  return (100 * value).toFixed(2) + "%";
};

// No JavaScript, remote assets, forms or participant records in the export.
const pct = value => percent(value).replace("<", "&lt;").replace(">", "&gt;");
const cad = cents => "$" + number(cents / 100);

function bar(title, value, tone) {
  return `<div class="bar"><span>${title}</span><b>${pct(value)}</b>
    <div aria-hidden="true"><i class="${tone}" style="width:${100 * value}%"></i></div></div>`;
}

function panel({ size, equal, access, permission, limited }) {
  const { costs, results } = equal;
  const gap = access.results;
  const change = (row, name) => `<tr><th scope="row">${name}</th>
    <td>${number(row.costs.expectedCompletions)}</td><td>${number(row.expectedB)}</td>
    <td>${cad(row.costs.expectedSpendCents)}</td></tr>`;
  return `<article id="size${size}" aria-label="${number(size)} members">
  <div class="pair">
    <section>
      <h2>How often does the advice go the wrong way?</h2>
      <p>A wrong call means holding off when 54% favour an estimate. With either an access gap or a consent gap, group B is only a quarter as likely as A to be included.</p>
      ${bar("Equal chances", results.adviceWrong, "green")}
      ${bar("Either gap", gap.adviceWrong, "red")}
      ${bar("Limited replies", limited.results.adviceWrong, "blue")}
      <p class="note">${size <= 1_000
        ? "The limited case matches equal chances at this size. Both average " + number(equal.expectedPermitted) + " usable replies. Try 10,000 members to see them diverge."
        : "The limited case keeps chances equal while participation falls. Expect " + number(limited.expectedPermitted) + " usable replies instead of the usual " + number(equal.expectedPermitted) + "."}</p>
    </section>
    <section class="dark">
      <div class="tag">Inside the study · before privacy noise</div>
      <h2>Who gets counted?</h2>
      <div class="metrics"><div>Equal chances<b>${pct(results.meanSupport)}</b>mean support</div>
        <div>Either gap<b>${pct(gap.meanSupport)}</b>mean support</div></div>
      <p>90% of B support the estimate, compared with 45% of A. B makes up one in five members. Either gap brings its share of expected replies down to one in seventeen.</p>
      <p>${size === 100
        ? "The chance of including nobody from B rises from <strong>" + pct(Math.exp(equal.logNoB)) + "</strong> to <strong>" + pct(Math.exp(access.logNoB)) + "</strong>."
        : "The chance of including nobody from B is below 0.01% in both cases. Even a group that is almost always present can be underrepresented."}</p>
    </section>
  </div>
  <div class="pair">
    <section>
      <div class="tag">Participation · expected amounts</div>
      <h2>Same chances, different costs</h2>
      <p>Both gaps give B the same chance of inclusion. More people finish in the consent case. Everyone who finishes earns the same fee, including anyone who declines commercial use.</p>
      <table>
        <caption>Expected completions across both groups, replies from B with permission and total cost by scenario</caption>
        <thead><tr><th scope="col">Case</th><th scope="col">Finish<br>(all)</th><th scope="col">Included<br>from B</th><th scope="col">Spend<br>CAD</th></tr></thead>
        <tbody>${change(equal, "Equal")}${change(access, "Access gap")}${change(permission, "Consent gap")}</tbody>
      </table>
      <p class="note">Reserve <strong>${cad(costs.requiredReserveCents)}</strong> before invitations.
        ${costs.funded ? "This fits the $25,000 example budget." : "That leaves a " + cad(costs.shortfallCents) + " shortfall against $25,000. Pause invitations."}</p>
    </section>
    <section>
      <div class="tag">Stress test · equal chances</div>
      <h2>Five people or five percent?</h2>
      <p>How often would the advice go against the original majority if some included yes replies changed to no together?</p>
      ${bar("Up to five replies", results.fixedWrong, "blue")}
      ${bar("Up to 5% of replies", results.fractionWrong, "red")}
      <p class="note">Each case starts fresh. Five replies matter less as the group grows. Five percent can reverse a 54% majority even at a million members.</p>
    </section>
  </div>
  <section class="strip">
    <h2>Is the random adjustment causing this?</h2>
    <p>Before adjustment the advice disagrees with the community <b>${pct(results.rawWrong)}</b> of the time under equal chances and <b>${pct(gap.rawWrong)}</b> with either gap.
    The adjustment changes the advice <b>${pct(results.changed)}</b> and <b>${pct(gap.changed)}</b> of the time respectively. It can fix a mistake or introduce one.</p>
  </section>
  </article>`;
}

export function renderScale({ populations }) {
  const choices = populations.map(({ size }) =>
    `<input type="radio" name="population" id="n${size}" aria-controls="size${size}"${size === 10_000 ? " checked" : ""}><label for="n${size}">${number(size)}</label>`).join("\n");
  const selectors = populations.map(({ size }) => `#n${size}:checked ~ #size${size}`).join(", ");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Who gets heard? · Popular Consensus 04</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f2e9;color:#142d29;font:16px/1.52 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1080px;padding:26px clamp(14px,4vw,50px) 48px;margin:auto}
header,.metrics,.bar{display:flex;justify-content:space-between;gap:12px}
header{border-bottom:2px solid;padding-bottom:15px;align-items:center;flex-wrap:wrap}
.tag,legend,header{font:700 .76rem/1.5 ui-monospace,monospace;text-transform:uppercase;letter-spacing:.09em}
header span{padding:4px 9px;border-radius:4px;background:#ccf58e}
h1,h2{line-height:1.06;letter-spacing:-.043em;text-wrap:balance}
h1{font:normal clamp(3rem,8vw,6.5rem)/1 Georgia,serif;letter-spacing:-.06em;margin:34px 0 12px}
h2{font-size:clamp(1.45rem,2.8vw,1.95rem);margin:0 0 14px}
p{margin:0 0 1em}p:last-child{margin:0}
.lead{font-size:clamp(1.07rem,2.2vw,1.34rem);max-width:760px}
fieldset{padding:0;border:0;margin:28px 0 0;min-width:0}legend{padding:0;margin-bottom:10px}
input,caption{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden;white-space:nowrap}
label{display:inline-block;cursor:pointer;padding:11px clamp(10px,2vw,24px);border:1px solid #687b72;border-radius:30px;background:white;font-size:.94rem;font-weight:650;margin:0 3px 6px 0}
input:checked+label{background:#143e35;color:white}input:focus-visible+label{outline:3px solid #283cc1;outline-offset:2px}
label:hover{border-color:#112;box-shadow:0 1px 0 #112}
article{display:none}${selectors}{display:block}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:14px 0}
section{background:#fffffc;border-radius:18px;padding:clamp(16px,3vw,30px)}
.dark{background:#143e35;color:#fcfff4}.dark b,.dark .tag{color:#ccf58e}.strip{background:#e0edca}
.tag{margin-bottom:14px}
.metrics{justify-content:flex-start;gap:10%;margin:19px 0;font-size:.92rem}
.metrics b{display:block;font:normal clamp(2rem,4.2vw,2.8rem)/1.25 Georgia,serif}
.bar{margin:18px 0;flex-wrap:wrap;gap:5px}
.bar div{width:100%;background:#e6e9e4;border-radius:3px;overflow:hidden}
i{display:block;height:11px}.green{background:#19735e}.red{background:#c44724}.blue{background:#535bb2}
.note,footer{font-size:.9rem;color:#405750}
table{width:100%;border-collapse:collapse;font-size:clamp(.76rem,1.45vw,.93rem);margin-bottom:18px}
th,td{text-align:right;padding:9px 2px;border-bottom:1px solid #dce2d9}th:first-child{text-align:left}
details{padding:16px 0;border-bottom:1px solid #a8b5a9}summary{cursor:pointer;font-weight:700}details p{max-width:800px;margin:12px 0 4px}footer{margin-top:20px}
@media(max-width:740px){.pair{grid-template-columns:1fr}header{font-size:.68rem}}
@media(max-width:390px){main{padding-inline:10px}section{padding:14px}table{font-size:.71rem}th,td{padding:8px 1px}}
@media print{body{background:white}.dark,.dark b,.dark .tag{background:white;color:black}section{break-inside:avoid}input:not(:checked)+label{display:none}}
</style></head>
<body><main><header>Popular Consensus · Study 04 <span>Fictional community</span></header>
<h1>Who gets heard?</h1>
<p class="lead">Should Maple Co-op seek a price for a later Saturday bus? We gave <strong>54% of members</strong> a yes answer. Watch what happens when some views are less likely to count.</p>
<fieldset><legend>Choose the number of eligible members</legend>
${choices}
${populations.map(panel).join("\n")}
</fieldset>
<details><summary>How can two different problems look identical?</summary>
<p>Of every 100 members, 36 of the 80 in A and 18 of the 20 in B support the estimate. Normally half finish and four in five of those give permission. In the access case, only one in eight in B finishes. In the consent case, half finish but only one in five of those gives permission. Either way, a member of B has a one in ten chance of being included. The buyer cannot tell why from the advice.</p>
<p>Offer accessible participation without asking people to justify refusals. Do not pressure anyone to authorize commercial use. Nobody loses their rights or fee by declining.</p></details>
<details><summary>What would the buyer see?</summary>
<p>One piece of advice shared once by North Transit and its approved AI assistant, Route Helper. All numbers on this page are for the fictional study only. The commercial advice could never authorize a route or count as a vote.</p>
<p>Each currently permitted yes adds one, a permitted no subtracts one and everyone else adds zero. Maple would add a random integer once. A positive result suggests seeking an estimate. Even at zero replies, this could happen about 41% of the time. Reject this rule if a recommendation must prove participation.</p>
<p>Changing one person's contribution can at most double either label's probability in this ideal model. This limit covers only the one label. Timing, cancellations, payments, leaks and extra releases need separate review. A withdrawal received before handoff removes the contribution. When authority or order is uncertain, pause. A later withdrawal stops future optional use. Copies already sent may remain.</p></details>
<details><summary>Check the assumptions</summary>
<p>Everyone gets an invitation. Each person responds independently within their group, with the same participation chances for both answers. The limited case caps expected completions at 500, giving at most 400 expected usable replies. The switch tests round down and stop when no yes replies remain.</p>
<p>We sum probabilities over possible reply counts. The model rounds very small chances, so a displayed extreme is never a promise. All five sizes use the same privacy limit.</p>
<p>Illustrative Canadian costs include $1,000 upfront, ten cents per invitation and $2.40 per completion including a $2 fee. Reserve enough to cover every invitee finishing, even when nobody opts in.</p></details>
<footer>Offline synthetic study · No data collected · No real recommendation, payment or privacy approval</footer>
</main></body></html>`;
}
