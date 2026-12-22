// Offline explanation. The only data supplied by the CLI are published
// synthetic probability weights. No input ever triggers an actual release.
function explore(data) {
  const id = key => document.getElementById(key);
  const put = (key, text) => { id(key).textContent = text; };
  const slider = id("support");
  const percentage = (n, d) => {
    if (!d) return "N/A";
    if (n === 0 || n === d) return (n === 0 ? "0" : "100") + "%";
    if (100 * n / d < 0.1) return "<0.1%";
    if (100 * n / d > 99.9) return ">99.9%";
    return (100 * n / d).toFixed(1) + "%";
  };
  const cells = [];
  function update() {
    const count = Number(slider.value);
    put("total", count);
    put("action", count >= data.target ? "Request a cost estimate" : "Hold off on the estimate");
    put("distance", count >= data.target ? (count === data.target ? "At the target" : (count - data.target) + " above target")
      : (data.target - count) + " below target");
    id("less").disabled = count === 0;
    id("more").disabled = count === data.capacity;
    slider.style.setProperty("--at", 100 * count / data.capacity + "%");
    slider.setAttribute("aria-valuetext", count + " permitted yes replies");
    for (const [i, policy] of data.policies.entries()) {
      const row = policy.rows[count];
      const el = cells[i];
      const undecided = row.silent + row.inconclusive;
      const values = [row.correct, row.wrong, undecided];
      for (const [j, n] of values.entries()) {
        el.bars[j].style.width = 100 * n / row.denominator + "%";
        el.numbers[j].textContent = percentage(n, row.denominator);
      }
      el.detail.textContent = row.silent ? "No guidance" :
        percentage(row.wrong, row.correct + row.wrong) + " wrong among firm calls";
    }
    const binary = data.policies.find(p => p.rule === "two").rows[count];
    const middle = data.policies.find(p => p.rule === "uncertain").rows[count];
    put("takeaway", "With the 2× limit, a yes-or-no call goes wrong " + percentage(binary.wrong, binary.denominator) +
      " of the time. Allowing an inconclusive result brings that to " + percentage(middle.wrong, middle.denominator) +
      " of all cases, with " + percentage(middle.inconclusive, middle.denominator) + " left open.");
    put("illustration", count === 0 ? "Even with no qualifying yes replies, a randomized rule can occasionally recommend an estimate." :
      count === 11 || count === 12 ? "One person can tip the exact rule here. Compare the two sides of the target." :
      "Try 11 and 12 to see why the hardest cases sit right at the cutoff.");
    document.querySelectorAll("[data-count]").forEach(button => button.setAttribute("aria-pressed", button.dataset.count === slider.value));
  }
  function showRatio() {
    const two = id("repeat").checked;
    const factor = value => value === "unbounded" ? "Unbounded" : value + "×";
    for (const [i, policy] of data.policies.entries()) {
      cells[i].ratio.textContent = factor(two ? policy.independentPair : policy.ratio);
    }
    put("explanation", two ?
      "A second independent calculation about the same people can compound disclosure. These limits now cover both labels. The chart still shows accuracy per calculation." :
      "A buyer and its authorized AI see one identical label. Copying the label adds no new calculation. A new recipient still needs permission.");
  }
  const descriptions = {
    silent: ["Send nothing", "No study result"],
    exact: ["Exact cutoff", "12 or more qualify"],
    two: ["Binary · 2×", "More protection"],
    four: ["Binary · 4×", "More precision"],
    uncertain: ["Inconclusive allowed · 2×", "Three possible labels"]
  };
  for (const policy of data.policies) {
    const el = id("row").content.firstElementChild.cloneNode(true);
    el.querySelector("strong").textContent = descriptions[policy.rule][0];
    el.querySelector("small").textContent = descriptions[policy.rule][1];
    cells.push({
      bars: el.querySelectorAll(".bar i"), numbers: el.querySelectorAll("b"),
      detail: el.querySelector(".conditional"), ratio: el.querySelector(".ratio")
    });
    id("comparison").append(el);
  }
  function select(n) { slider.value = n; update(); }
  slider.addEventListener("input", update);
  id("more").onclick = () => select(Number(slider.value) + 1);
  id("less").onclick = () => select(Number(slider.value) - 1);
  document.querySelectorAll("[data-count]").forEach(b => { b.onclick = () => select(b.dataset.count); });
  id("repeat").onchange = showRatio;
  update();
  showRatio();
}

export function renderStudy(data) {
  const payload = JSON.stringify({ capacity: data.capacity, target: data.target, policies: data.policies }).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>One more rider · Popular Consensus</title>
<style>
*{box-sizing:border-box}
:root{--paper:#f5f5ee;--ink:#152d2a;--green:#006956;--hot:#c3472d;--haze:#d3d8cd;--soft:#505f59;--lime:#d6f5a4}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.45 system-ui,sans-serif}
main,header{max-width:1100px;margin:auto;padding:0 32px}
header{display:flex;justify-content:space-between;align-items:center;padding-top:24px;padding-bottom:18px;border-bottom:1px solid #bac6bc}
.brand,.tag,.cap{display:flex;align-items:center;gap:9px;font:650 11px/1.4 ui-monospace,monospace;text-transform:uppercase;letter-spacing:1.25px}
.logo{width:26px;height:26px;background:radial-gradient(circle,var(--green) 2.25px,transparent 2.5px) 0 0 / 8.5px 8.5px;transform:rotate(-12deg)}
.tag{font-weight:500;color:var(--soft)}.cap{color:var(--green)}
h1,h2,p{margin:0}h1{font:normal clamp(46px,7vw,80px)/1.02 Georgia,serif;letter-spacing:-.055em;margin:26px 0 10px}
.dek{max-width:775px;color:var(--soft);font-size:18px}
.board{display:grid;grid-template-columns:1fr 1.9fr;gap:32px;align-items:start;margin:30px 0 24px}
.panel{background:var(--ink);color:white;border-radius:18px;padding:26px;position:relative;overflow:hidden}
.panel .cap{color:var(--lime)}
.count{display:flex;align-items:center;justify-content:space-between;margin:18px 0 12px;gap:10px}
#total{font:normal 78px/.95 Georgia,serif;font-variant-numeric:lining-nums}
button,input{font:inherit;cursor:pointer}button{border:1px solid #68847c;background:none;color:inherit;border-radius:50px;min-height:40px;min-width:40px}
button:hover{background:#36514b}button:disabled{opacity:.4;cursor:default}
:focus-visible{outline:3px solid #e99d39;outline-offset:3px}
#support{width:100%;margin:5px 0;border:0;accent-color:var(--lime);height:24px;display:block;background:linear-gradient(to right,var(--lime) var(--at),#5e7772 var(--at)) left center/100% 5px no-repeat;appearance:none}
#support::-webkit-slider-thumb{appearance:none;height:20px;width:20px;border-radius:100%;border:2px solid var(--ink);background:var(--lime)}
.scale,.quick{display:flex;justify-content:space-between;align-items:center;font:12px ui-monospace,monospace;color:#d6e1d8}
.quick{justify-content:start;gap:6px;margin:16px 0 20px}.quick button{font:14px system-ui;min-width:0;flex:1}
.quick button[aria-pressed=true]{background:var(--lime);border-color:var(--lime);color:var(--ink)}
.decision{padding:17px 0;border-top:1px solid #536763;border-bottom:1px solid #536763}
#action{display:block;font-size:18px;margin:5px 0}#distance,.panel p{color:#ccdbd6;font-size:14px}.panel p{margin-top:16px}
h2{font:normal 30px/1.12 Georgia,serif;letter-spacing:-.035em}small,.conditional{display:block;color:var(--soft);font-size:12px}
.head,.entry{display:grid;grid-template-columns: minmax(158px,1.2fr) 2fr 82px;column-gap:14px;align-items:center}
.head{margin:14px 0 8px;font-size:12px;color:var(--soft)}.head>span:last-of-type{text-align:right}
.entry{padding:13px 0;border-top:1px solid #c7cec5}.entry strong{display:block;font-size:15px;line-height:1.2}
small{margin-top:4px}.bar{display:flex;border-radius:5px;overflow:hidden;height:14px;width:100%;background:var(--haze)}
.bar i:nth-child(1),.legend span:nth-child(1):before{background:var(--green)}
.bar i:nth-child(2),.legend span:nth-child(2):before{background:var(--hot)}
.bar i:nth-child(3),.legend span:nth-child(3):before{background:repeating-linear-gradient(120deg,#9aa9a2 0 1px,#dee3dc 1px 5px)}
.fig,.legend{display:grid;grid-template-columns:1fr 1fr 1fr;font-size:12px}
.legend span:before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px}
.fig{margin:4px 0 2px;font-variant-numeric:tabular-nums}.fig b{font-weight:600}
.entry>div:last-child{text-align:right}.ratio{justify-self:end;font:550 13px ui-monospace,monospace;color:var(--green)}
.note{border-left:3px solid var(--green);padding:1px 0 1px 13px;font-size:15px;margin:9px 0}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:32px;padding:24px 0;border-top:1px solid #b7c5b8}
.pair p,details p,footer{font-size:14px;color:var(--soft);margin-top:10px}
label.toggle{display:flex;gap:9px;align-items:center;font-weight:600;font-size:15px}#repeat{margin:0;width:19px;height:19px;accent-color:var(--green);flex-shrink:0}
details{border-top:1px solid #b7c5b8;padding:14px 0}summary{cursor:pointer;font-weight:600}details p{max-width:820px}footer{padding:15px 0 30px;border-top:1px solid #b7c5b8}
.mobile{display:none}
@media(max-width:900px){.board{gap:20px;grid-template-columns:1fr 1.65fr}.head,.entry{grid-template-columns:135px 1fr 76px;column-gap:8px}.panel{padding:20px}main,header{padding-left:22px;padding-right:22px}}
@media(max-width:760px){.board,.pair{display:block}.pair section+section{margin-top:20px}.board{margin-top:18px}.panel{margin-bottom:24px}.dek{font-size:16px}.count{margin:10px 0 0}#total{font-size:56px}.quick{margin:10px 0 14px}.decision{padding:12px 0}.tag,.brand{font-size:10px;letter-spacing:.6px}.panel p{margin-top:10px}.entry{grid-template-columns:1fr auto;gap:9px}.head{display:none}.plot{grid-column:1/-1;grid-row:2}.mobile{display:inline;font-weight:400;color:var(--soft)}.fig{font-size:13px}.entry strong{font-size:16px}.entry>div:last-child{align-self:start}main,header{padding-left:16px;padding-right:16px}.logo{width:20px;height:20px;background-size:6.7px 6.7px}.ratio{font-size:12px}.board h2{margin-bottom:14px}.conditional{margin-top:4px}.fig>div:last-child{text-align:right}.fig>div:nth-child(2){text-align:center}}
</style>
</head>
<body>
<header><span class="brand"><span class="logo" aria-hidden="true"></span>Popular Consensus</span><span class="tag">Study 03 · Fictional</span></header>
<main>
<h1>One more rider</h1>
<p class="dek">Should Maple Co-op request a cost estimate for a later Saturday bus? Try a target of 12 permitted yes replies. See how protecting one person's choice changes the advice.</p>
<noscript><style>.board,.pair{display:none}</style><p>This file needs JavaScript for the controls. At 12 qualifying replies, the 2× rule gives the wrong advice 33.3% of the time. With an inconclusive option it is wrong 8.3% of the time and gives no firm answer 75% of the time.</p></noscript>
<div class="board">
<section class="panel">
<label for="support" class="cap">Permitted yes replies</label>
<div class="count"><button id="less" aria-label="One fewer reply">−</button><output id="total" for="support">12</output><button id="more" aria-label="One more reply">+</button></div>
<input type="range" id="support" min="0" max="20" value="12">
<div class="scale"><span>0</span><span>Target 12</span><span>20</span></div>
<div class="quick" aria-label="Example counts"><button data-count="0">0</button><button data-count="9">9</button><button data-count="11">11</button><button data-count="12">12</button><button data-count="14">14</button></div>
<div class="decision"><span class="cap">Exact rule</span><strong id="action"></strong><span id="distance"></span></div>
<p id="illustration"></p>
</section>
<section>
<h2>How often would each rule agree?</h2>
<div class="head"><span>Rule</span><div class="legend"><span>Correct</span><span>Wrong</span><span>Open</span></div><span>Limit</span></div>
<div id="comparison"></div>
<template id="row"><div class="entry">
<div><strong></strong><small></small></div>
<div class="plot"><div class="bar" aria-hidden="true"><i></i><i></i><i></i></div>
<div class="fig"><div><b></b><span class="mobile"> right</span></div><div><b></b><span class="mobile"> wrong</span></div><div><b></b><span class="mobile"> open</span></div></div>
<div class="conditional"></div></div>
<div><span class="mobile">Limit </span><span class="ratio"></span></div></div></template>
<p class="note" id="takeaway" aria-live="polite"></p>
</section>
</div>
<div class="pair">
<section><span class="cap">What the limit means</span>
<p>Change just one person's contribution. A 2× limit means any particular label can become at most twice as likely. A smaller limit reduces how much the label can reveal. An exact cutoff lets one person flip the result with certainty. None of these limits covers payment records or names.</p></section>
<section><label class="toggle"><input type="checkbox" id="repeat">Compare two independent calculations</label><p id="explanation" aria-live="polite"></p></section>
</div>
<details><summary>What counts as correct or open?</summary>
<p>Correct means matching the illustrative target. Real ridership is unknown. Open means either sending no report or explicitly replying “inconclusive.” The last rule reports that middle label when the count after adding randomness is between 10 and 13. A firm call recommends an estimate or holding off. Percentages are calculated from ideal probabilities, with rounding.</p></details>
<details><summary>Whose choices are protected?</summary><p>This example assumes up to 20 possible places and one place per person. A separately authorized yes counts once. Other places add nothing and imply no opinion. Turnout, withdrawals, payment records, permission and other releases need separate safeguards. The model assumes the delivery schedule stays fixed and authorized. It gives no assurance about a live service.</p></details>
<footer>Maple Co-op · Synthetic probabilities only. Nothing here collects votes, sends data or approves a service change.</footer>
</main>
<script>(${explore.toString()})(${payload});</script>
</body>
</html>`;
}
