(function(){
  const root = document.getElementById("bookApp");
  if(!root) return;
  const C = window.BOOKING_CONFIG || {openHour:7, closeHour:21, courts:["Court 1"], daysAhead:60};
  const cfg = window.FIREBASE_CONFIG;
  const configured = !!(cfg && cfg.apiKey && !String(cfg.apiKey).startsWith("PASTE"));
  const pad = n => String(n).padStart(2,"0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const hl = h => `${h%12||12}:00 ${h>=12?"PM":"AM"}`;
  const slotId = (date, c, h) => `${date}_c${c+1}_${h}`;
  const prettyDate = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y,m-1,d).toLocaleDateString("en-PH",{weekday:"long",year:"numeric",month:"long",day:"numeric"}); };

  let fb = window.PS_FB || null, selDate = null, selCourt = 0, selHour = null, taken = new Set();
  let view = new Date(); view.setDate(1);
  const today = new Date(); today.setHours(0,0,0,0);
  const last = new Date(today); last.setDate(last.getDate() + (C.daysAhead || 60));

  if(!configured){
    root.innerHTML = '<p class="note">Online booking is not available yet. Please contact us to reserve a court.</p>';
    return;
  }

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
          <p class="note" style="margin:.2rem 0 .6rem">Choose a start time (each booking is 1 hour).</p>
          <div class="slots" id="slots"></div>
        </div>
        <p id="pick" class="note">Pick a date on the calendar to see the available times.</p>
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
      snap.forEach(d => taken.add(d.id));
    }catch(e){ msg("Could not load the available times. Please refresh the page.", true); }
  }

  function renderSlots(){
    const cb = $("courtBox"); cb.textContent = "";
    if(C.courts.length > 1){
      const l = document.createElement("label"); l.textContent = "Court"; l.htmlFor = "courtSel";
      const s = document.createElement("select"); s.id = "courtSel";
      C.courts.forEach((n,i) => { const o = document.createElement("option"); o.value = i; o.textContent = n; s.append(o); });
      s.value = selCourt;
      s.addEventListener("change", () => { selCourt = Number(s.value); selHour = null; renderSlots(); updateForm(); });
      cb.append(l, s);
    }
    const box = $("slots"); box.textContent = "";
    const now = new Date(), isToday = selDate === ymd(now);
    for(let h = C.openHour; h < C.closeHour; h++){
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = `${hl(h)} – ${hl(h+1)}`;
      const gone = taken.has(slotId(selDate, selCourt, h)) || (isToday && h <= now.getHours());
      b.disabled = gone;
      if(gone) b.title = "Not available";
      if(h === selHour) b.className = "sel";
      b.addEventListener("click", () => { selHour = h; renderSlots(); updateForm(); });
      box.append(b);
    }
  }

  function updateForm(){
    const f = $("bookForm");
    if(selDate && selHour !== null){
      f.hidden = false;
      $("chosen").textContent = `${prettyDate(selDate)}, ${hl(selHour)} – ${hl(selHour+1)}` + (C.courts.length > 1 ? `, ${C.courts[selCourt]}` : "");
    } else f.hidden = true;
  }

  async function pickDate(d){
    selDate = d; selHour = null; msg("");
    $("step2").hidden = false; $("pick").hidden = true;
    $("dateLbl").textContent = prettyDate(d);
    renderCal(); updateForm();
    await loadTaken(); renderSlots();
  }

  $("bookForm").addEventListener("submit", async e => {
    e.preventDefault();
    if(!fb){ msg("Still connecting. Please try again in a moment.", true); return; }
    if(!selDate || selHour === null){ msg("Please choose a date and time first.", true); return; }
    const name = $("bName").value.trim(), phone = $("bPhone").value.trim();
    if(!name || phone.length < 5){ msg("Please enter your name and a valid mobile number.", true); return; }
    const id = slotId(selDate, selCourt, selHour);
    const F = fb.F, batch = F.writeBatch(fb.db);
    batch.set(F.doc(fb.db,"slots",id), {date:selDate, court:C.courts[selCourt], hour:selHour});
    batch.set(F.doc(F.collection(fb.db,"bookings")), {
      name, phone, email:$("bEmail").value.trim(), players:Number($("bPlayers").value)||1,
      notes:$("bNotes").value.trim(), date:selDate, court:C.courts[selCourt], hour:selHour,
      slotId:id, status:"pending", createdAt:F.serverTimestamp()
    });
    $("bSend").disabled = true; msg("Sending...");
    try{
      await batch.commit();
      const when = `${prettyDate(selDate)}, ${hl(selHour)} – ${hl(selHour+1)}`;
      $("bookForm").reset(); $("bPlayers").value = 2; selHour = null; updateForm();
      msg(`Thank you, ${name}! Your booking request for ${when} was received. We will confirm it by phone or message.`);
      await loadTaken(); renderSlots();
    }catch(err){
      msg("Sorry, that time was just taken or the booking could not be sent. Please choose another time.", true);
      selHour = null; updateForm(); await loadTaken(); renderSlots();
    }
    $("bSend").disabled = false;
  });

  window.addEventListener("ps-fb-ready", () => { fb = window.PS_FB; if(selDate){ loadTaken().then(renderSlots); } });
  renderCal();
})();
