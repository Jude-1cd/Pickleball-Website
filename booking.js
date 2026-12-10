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
  const STEP = 5, OPEN = C.openHour*60, CLOSE = C.closeHour*60;
  const blockId = (date, c, b) => `${date}_c${c+1}_f${b}`;

  let fb = window.PS_FB || null, selDate = null, selCourt = 0, startMin = null, endMin = null, taken = new Set();
  let view = new Date(); view.setDate(1);
  const today = new Date(); today.setHours(0,0,0,0);
  const last = new Date(today); last.setDate(last.getDate() + (C.daysAhead || 60));

  if(!configured){
    root.innerHTML = '<p class="note">Online booking is not available yet. Please contact us to reserve a court.</p>';
    return;
  }
  const st = document.createElement("style");
  st.textContent = ".timerow{display:grid;grid-template-columns:1fr 1fr;gap:.8rem}#bookedInfo{margin:.3rem 0 .6rem}#timeMsg{min-height:1.4rem;font-weight:600}#timeMsg.good{color:#14532d}#timeMsg.bad{color:#8a1c1c}";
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
            <div><label for="startIn">Start time</label><input id="startIn" type="text" placeholder="e.g. 8:30 AM" maxlength="10" autocomplete="off"></div>
            <div><label for="endIn">End time</label><input id="endIn" type="text" placeholder="e.g. 10:30 AM" maxlength="10" autocomplete="off"></div>
          </div>
          <p id="timeMsg" role="status"></p>
          <p class="note">Type any start time you like, for example 7:10 AM. Your end time is then 1 hour, 2 hours and so on later, for example 8:10 AM or 9:10 AM. We are open ${tl(OPEN)} to ${tl(CLOSE)}. Minimum ${C.minHours} hour, maximum ${C.maxHours} hours.</p>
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
  const tmsg = (t, kind) => { const m = $("timeMsg"); m.textContent = t; m.className = kind || ""; };
  const isFree = b => !taken.has(C.courts[selCourt] + "|" + b);

  // Understands: 8:30 AM, 8:30am, 830pm, 8am, 8, 20:30, 1030
  function parseTime(s){
    s = String(s).trim().toLowerCase().replace(/\./g,"").replace(/\s+/g,"");
    const m = s.match(/^(\d{1,2})(?::?(\d{2}))?(am|pm|a|p)?$/);
    if(!m) return null;
    let h = Number(m[1]); const min = m[2] ? Number(m[2]) : 0, ap = m[3];
    if(min > 59) return null;
    if(ap){
      if(h < 1 || h > 12) return null;
      if(ap[0] === "p" && h < 12) h += 12;
      if(ap[0] === "a" && h === 12) h = 0;
    } else {
      if(h > 24) return null;
      if(h < 12 && h*60 < OPEN) h += 12;   // "5" means 5 PM when we open at 7 AM
    }
    return h*60 + min;
  }

  function takenRange(b){
    let a = b, z = b + 1;
    while(a > 0 && !isFree(a-1)) a--;
    while(!isFree(z)) z++;
    return `${tl(a*STEP)} – ${tl(z*STEP)}`;
  }

  function check(){
    startMin = null; endMin = null;
    if(!selDate){ updateForm(); return; }
    const sv = $("startIn").value.trim(), ev = $("endIn").value.trim();
    const now = new Date(), isToday = selDate === ymd(now), nowMin = now.getHours()*60 + now.getMinutes();
    const minM = C.minHours*60, maxM = C.maxHours*60;
    const bad = t => { tmsg(t, "bad"); updateForm(); };
    if(!sv){ tmsg("Type your start time."); updateForm(); return; }
    const s = parseTime(sv);
    if(s === null) return bad("I could not read the start time. Type it like 7:10 AM.");
    if(s % STEP) return bad("Please use a start time in 5-minute steps, like 7:10 AM or 7:15 AM.");
    if(s < OPEN || s > CLOSE - minM) return bad(`We are open ${tl(OPEN)} to ${tl(CLOSE)}. The latest start time is ${tl(CLOSE - minM)}.`);
    if(isToday && s <= nowMin) return bad("That start time has already passed today.");
    if(!isFree(s/STEP)) return bad(`${tl(s)} is already booked (${takenRange(s/STEP)}). Please choose another start time.`);
    // the end times this start allows: 1 hour, 2 hours, ... until closing or the next booking
    const opts = [];
    for(let n = C.minHours; n <= C.maxHours; n++){
      const e = s + n*60;
      if(e > CLOSE) break;
      let ok = true;
      for(let b = s/STEP; b < e/STEP; b++) if(!isFree(b)){ ok = false; break; }
      if(!ok) break;
      opts.push(e);
    }
    if(!opts.length) return bad("There is not enough free time after that start. Please choose another start time.");
    const list = opts.map(tl).join(", ");
    if(!ev){ tmsg(`Now type your end time. From ${tl(s)} it can be: ${list}.`); updateForm(); return; }
    const e = parseTime(ev);
    if(e === null) return bad(`I could not read the end time. Type it like ${tl(opts[0])}.`);
    if(e <= s) return bad(`The end time must be after the start time. From ${tl(s)} it can be: ${list}.`);
    if(!opts.includes(e)){
      if((e - s) % 60) return bad(`The booking must be whole hours (1 hour, 2 hours...). From ${tl(s)} the end time can be: ${list}.`);
      if(e - s < minM) return bad(`The minimum booking is ${C.minHours} hour. From ${tl(s)} the end time can be: ${list}.`);
      if(e - s > maxM) return bad(`The maximum booking is ${C.maxHours} hours. From ${tl(s)} the end time can be: ${list}.`);
      if(e > CLOSE) return bad(`We close at ${tl(CLOSE)}. From ${tl(s)} the end time can be: ${list}.`);
      for(let b = s/STEP; b < e/STEP; b++) if(!isFree(b)) return bad(`That overlaps an existing booking (${takenRange(b)}). From ${tl(s)} the end time can be: ${list}.`);
      return bad(`From ${tl(s)} the end time can be: ${list}.`);
    }
    startMin = s; endMin = e;
    tmsg(`${tl(s)} – ${tl(e)} is available.`, "good");
    updateForm();
  }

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
        if(d.b5 !== undefined) taken.add(d.court + "|" + d.b5);
        else if(d.block !== undefined){ for(let k = 0; k < 6; k++) taken.add(d.court + "|" + (d.block*6 + k)); }
        else if(d.hour !== undefined){ for(let k = 0; k < 12; k++) taken.add(d.court + "|" + (d.hour*12 + k)); }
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

  function renderCourt(){
    const cb = $("courtBox"); cb.textContent = "";
    if(C.courts.length > 1){
      const l = document.createElement("label"); l.textContent = "Court"; l.htmlFor = "courtSel";
      const s = document.createElement("select"); s.id = "courtSel";
      C.courts.forEach((n,i) => { const o = document.createElement("option"); o.value = i; o.textContent = n; s.append(o); });
      s.value = selCourt;
      s.addEventListener("change", () => { selCourt = Number(s.value); renderBooked(); check(); });
      cb.append(l, s);
    }
  }

  for(const id of ["startIn","endIn"]){
    $(id).addEventListener("input", check);
    $(id).addEventListener("blur", () => {           // tidy what they typed, e.g. 830pm -> 8:30 PM
      const v = parseTime($(id).value);
      if(v !== null && v % STEP === 0 && v >= 0 && v <= 24*60){ $(id).value = tl(v % (24*60)); check(); }
    });
  }

  function updateForm(){
    const f = $("bookForm");
    if(selDate && startMin !== null && endMin !== null){
      f.hidden = false;
      $("chosen").textContent = `${prettyDate(selDate)}, ${tl(startMin)} – ${tl(endMin)}` + (C.courts.length > 1 ? `, ${C.courts[selCourt]}` : "");
    } else f.hidden = true;
  }

  async function pickDate(d){
    selDate = d; startMin = null; endMin = null; msg("");
    $("startIn").value = ""; $("endIn").value = ""; tmsg("");
    $("step2").hidden = false; $("pick").hidden = true;
    $("dateLbl").textContent = prettyDate(d);
    renderCal(); updateForm();
    await loadTaken(); renderCourt(); renderBooked(); check();
  }

  $("bookForm").addEventListener("submit", async e => {
    e.preventDefault();
    if(!fb){ msg("Still connecting. Please try again in a moment.", true); return; }
    if(!selDate || startMin === null || endMin === null){ msg("Please choose a date, start time and end time first.", true); return; }
    const name = $("bName").value.trim(), phone = $("bPhone").value.trim();
    if(!name || phone.length < 5){ msg("Please enter your name and a valid mobile number.", true); return; }
    const F = fb.F, batch = F.writeBatch(fb.db), court = C.courts[selCourt];
    for(let b = startMin/STEP; b < endMin/STEP; b++) batch.set(F.doc(fb.db,"slots",blockId(selDate, selCourt, b)), {date:selDate, court, b5:b});
    batch.set(F.doc(F.collection(fb.db,"bookings")), {
      name, phone, email:$("bEmail").value.trim(), players:Number($("bPlayers").value)||1,
      notes:$("bNotes").value.trim(), date:selDate, court, startMin, endMin,
      slotId:blockId(selDate, selCourt, startMin/STEP), status:"pending", createdAt:F.serverTimestamp()
    });
    $("bSend").disabled = true; msg("Sending...");
    try{
      await batch.commit();
      const when = `${prettyDate(selDate)}, ${tl(startMin)} – ${tl(endMin)}`;
      $("bookForm").reset(); $("bPlayers").value = 2;
      $("startIn").value = ""; $("endIn").value = ""; tmsg("");
      startMin = null; endMin = null; updateForm();
      msg(`Thank you, ${name}! Your booking request for ${when} was received. We will confirm it by phone or message.`);
      await loadTaken(); renderBooked(); check();
    }catch(err){
      msg("Sorry, that time was just taken or the booking could not be sent. Please choose another time.", true);
      await loadTaken(); renderBooked(); check();
    }
    $("bSend").disabled = false;
  });

  window.addEventListener("ps-fb-ready", () => { fb = window.PS_FB; if(selDate){ loadTaken().then(() => { renderBooked(); check(); }); } });
  renderCal();
})();
