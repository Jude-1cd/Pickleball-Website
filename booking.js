(function(){
  const root = document.getElementById("bookApp");
  if(!root) return;
  const C = Object.assign({openHour:7, closeHour:21, courts:["Court 1"], daysAhead:60, minHours:1, maxHours:4}, window.BOOKING_CONFIG || {});
  const cfg = window.FIREBASE_CONFIG;
  const configured = !!(cfg && cfg.apiKey && !String(cfg.apiKey).startsWith("PASTE"));
  const pad = n => String(n).padStart(2,"0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const tl = m => { const h = Math.floor(m/60); return `${h%12||12}:${pad(m%60)} ${h>=12?"PM":"AM"}`; };
  const prettyDate = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y,m-1,d).toLocaleDateString("en-PH",{weekday:"long",year:"numeric",month:"long",day:"numeric"}); };
  const STEP = 30, OPEN = C.openHour*60, CLOSE = C.closeHour*60;
  const blockId = (date, c, b) => `${date}_c${c+1}_b${b}`;

  let fb = window.PS_FB || null, selDate = null, selCourt = 0, startMin = null, endMin = null, taken = new Set();
  let view = new Date(); view.setDate(1);
  const today = new Date(); today.setHours(0,0,0,0);
  const last = new Date(today); last.setDate(last.getDate() + (C.daysAhead || 60));

  if(!configured){
    root.innerHTML = '<p class="note">Online booking is not available yet. Please contact us to reserve a court.</p>';
    return;
  }
  const st = document.createElement("style");
  st.textContent = ".timerow{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}#bookedInfo{margin:.3rem 0 .6rem}";
  document.head.append(st);

  root.innerHTML = `
    <div class="bookgrid">
      <div class="cal">
        <div class="calhead">
          <button type="button" id="prevM" aria-label="Previous month">&lsaquo;</button>
          <strong id="monthLbl"></strong>
          <button type="button" id="nextM" aria-label="Next month">&rsaquo;</button>
        </div>
        <div class="dow"><span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span></div>
        <div class="days" id="days"></div>
      </div>
      <div>
        <div id="step2" hidden>
          <h3 id="dateLbl"></h3>
          <div id="courtBox"></div>
          <p class="note" id="bookedInfo"></p>
          <div class="timerow">
            <div><label for="startSel">Start time</label><select id="startSel"></select></div>
            <div><label for="endSel">End time</label><select id="endSel"></select></div>
          </div>
          <p class="note">Choose any start and end time in 30-minute steps (minimum ${C.minHours} hour, maximum ${C.maxHours} hours). Example: 8:30 AM to 10:30 AM.</p>
        </div>
        <p id="pick" class="note">Pick a date on the calendar to choose your time.</p>
        <form id="bookForm" hidden>
          <h3>Your details</h3>
          <p id="chosen" class="chosen"></p>
          <label for="bName">Full name *</label>
          <input id="bName" maxlength="80" required autocomplete="name">
          <label for="bPhone">Mobile number *</label>
          <input id="bPhone" type="tel" maxlength="30" required autocomplete="tel">
          <label for="bEmail">Email (optional)</label>
          <input id="bEmail" type="email" maxlength="100" autocomplete="email">
          <label for="bPlayers">Number of players</label>
          <input id="bPlayers" type="number" min="1" max="20" value="2">
          <label for="bNotes">Notes (optional)</label>
          <input id="bNotes" maxlength="300">
          <button class="btn" type="submit" id="bSend" style="margin-top:1rem;border:0;cursor:pointer">Send booking</button>
        </form>
        <p id="bMsg" role="status"></p>
      </div>
    </div>`;

  const $ = id => document.getElementById(id);
  const msg = (t, bad) => { const m = $("bMsg"); m.textContent = t; m.className = bad ? "bad" : "good"; };
  const isFree = b => !taken.has(C.courts[selCourt] + "|" + b);

  function renderCal(){
    $("monthLbl").textContent = view.toLocaleDateString("en-PH",{month:"long",year:"numeric"});
    const box = $("days"); box.textContent = "";
    const first = new Date(view.getFullYear(), view.getMonth(), 1).getDay();
    const count = new Date(view.getFullYear(), view.getMonth()+1, 0).getDate();
    for(let i=0;i<first;i++) box.append(document.createElement("span"));
    for(let d=1; d<=count; d++){
      const dt = new Date(view.getFullYear(), view.getMonth(), d);
      const b = document.createElement("button");
      b.type = "button"; b.textContent = d;
      b.disabled = dt < today || dt > last;
      if(ymd(dt) === selDate) b.className = "sel";
      b.addEventListener("click", () => pickDate(ymd(dt)));
      box.append(b);
    }
  }
  $("prevM").addEventListener("click", () => { view.setMonth(view.getMonth()-1); renderCal(); });
  $("nextM").addEventListener("click", () => { view.setMonth(view.getMonth()+1); renderCal(); });

  async function loadTaken(){
    taken = new Set();
    if(!fb){ msg("Connecting... please try again in a moment.", true); return; }
    try{
      const q = fb.F.query(fb.F.collection(fb.db,"slots"), fb.F.where("date","==",selDate));
      const snap = await fb.F.getDocs(q);
      snap.forEach(s => {
        const d = s.data();
        if(d.block !== undefined) taken.add(d.court + "|" + d.block);
        else if(d.hour !== undefined){ taken.add(d.court + "|" + (d.hour*2)); taken.add(d.court + "|" + (d.hour*2+1)); }
      });
    }catch(e){ msg("Could not load the available times. Please refresh the page.", true); }
  }

  function renderBooked(){
    const blocks = [];
    for(let b = OPEN/STEP; b < CLOSE/STEP; b++) if(!isFree(b)) blocks.push(b);
    const ranges = [];
    blocks.forEach(b => { const r = ranges[ranges.length-1]; if(r && r[1] === b) r[1] = b+1; else ranges.push([b, b+1]); });
    $("bookedInfo").textContent = ranges.length
      ? "Already booked: " + ranges.map(r => `${tl(r[0]*STEP)} – ${tl(r[1]*STEP)}`).join(", ")
      : "No bookings yet on this day.";
  }

  function renderEnds(){
    const es = $("endSel"); es.textContent = "";
    const ph = document.createElement("option"); ph.value = ""; ph.textContent = "Select end time"; es.append(ph);
    if(startMin === null){ es.disabled = true; endMin = null; return; }
    es.disabled = false;
    let valid = false;
    for(let e = startMin + STEP; e <= Math.min(CLOSE, startMin + C.maxHours*60); e += STEP){
      if(!isFree(e/STEP - 1)) break;
      if(e - startMin < C.minHours*60) continue;
      const o = document.createElement("option"); o.value = e; o.textContent = tl(e); es.append(o);
      if(e === endMin) valid = true;
    }
    if(!valid) endMin = null;
    es.value = endMin === null ? "" : endMin;
  }

  function renderTimes(){
    const cb = $("courtBox"); cb.textContent = "";
    if(C.courts.length > 1){
      const l = document.createElement("label"); l.textContent = "Court"; l.htmlFor = "courtSel";
      const s = document.createElement("select"); s.id = "courtSel";
      C.courts.forEach((n,i) => { const o = document.createElement("option"); o.value = i; o.textContent = n; s.append(o); });
      s.value = selCourt;
      s.addEventListener("change", () => { selCourt = Number(s.value); startMin = null; endMin = null; renderTimes(); updateForm(); });
      cb.append(l, s);
    }
    const now = new Date(), isToday = selDate === ymd(now), nowMin = now.getHours()*60 + now.getMinutes();
    const ss = $("startSel"); ss.textContent = "";
    const ph = document.createElement("option"); ph.value = ""; ph.textContent = "Select start time"; ss.append(ph);
    for(let m = OPEN; m <= CLOSE - C.minHours*60; m += STEP){
      const o = document.createElement("option"); o.value = m; o.textContent = tl(m);
      if(!isFree(m/STEP) || (isToday && m <= nowMin)){ o.disabled = true; o.textContent += " (not available)"; }
      ss.append(o);
    }
    ss.value = startMin === null ? "" : startMin;
    renderEnds(); renderBooked();
  }
  $("startSel").addEventListener("change", e => { startMin = e.target.value === "" ? null : Number(e.target.value); endMin = null; renderEnds(); updateForm(); });
  $("endSel").addEventListener("change", e => { endMin = e.target.value === "" ? null : Number(e.target.value); updateForm(); });

  function updateForm(){
    const f = $("bookForm");
    if(selDate && startMin !== null && endMin !== null){
      f.hidden = false;
      $("chosen").textContent = `${prettyDate(selDate)}, ${tl(startMin)} – ${tl(endMin)}` + (C.courts.length > 1 ? `, ${C.courts[selCourt]}` : "");
    } else f.hidden = true;
  }

  async function pickDate(d){
    selDate = d; startMin = null; endMin = null; msg("");
    $("step2").hidden = false; $("pick").hidden = true;
    $("dateLbl").textContent = prettyDate(d);
    renderCal(); updateForm();
    await loadTaken(); renderTimes();
  }

  $("bookForm").addEventListener("submit", async e => {
    e.preventDefault();
    if(!fb){ msg("Still connecting. Please try again in a moment.", true); return; }
    if(!selDate || startMin === null || endMin === null){ msg("Please choose a date, start time and end time first.", true); return; }
    const name = $("bName").value.trim(), phone = $("bPhone").value.trim();
    if(!name || phone.length < 5){ msg("Please enter your name and a valid mobile number.", true); return; }
    const F = fb.F, batch = F.writeBatch(fb.db), court = C.courts[selCourt];
    for(let b = startMin/STEP; b < endMin/STEP; b++) batch.set(F.doc(fb.db,"slots",blockId(selDate, selCourt, b)), {date:selDate, court, block:b});
    batch.set(F.doc(F.collection(fb.db,"bookings")), {
      name, phone, email:$("bEmail").value.trim(), players:Number($("bPlayers").value)||1,
      notes:$("bNotes").value.trim(), date:selDate, court, startMin, endMin,
      slotId:blockId(selDate, selCourt, startMin/STEP), status:"pending", createdAt:F.serverTimestamp()
    });
    $("bSend").disabled = true; msg("Sending...");
    try{
      await batch.commit();
      const when = `${prettyDate(selDate)}, ${tl(startMin)} – ${tl(endMin)}`;
      $("bookForm").reset(); $("bPlayers").value = 2; startMin = null; endMin = null; updateForm();
      msg(`Thank you, ${name}! Your booking request for ${when} was received. We will confirm it by phone or message.`);
      await loadTaken(); renderTimes();
    }catch(err){
      msg("Sorry, that time was just taken or the booking could not be sent. Please choose another time.", true);
      startMin = null; endMin = null; updateForm(); await loadTaken(); renderTimes();
    }
    $("bSend").disabled = false;
  });

  window.addEventListener("ps-fb-ready", () => { fb = window.PS_FB; if(selDate){ loadTaken().then(renderTimes); } });
  renderCal();
})();
