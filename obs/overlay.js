const API='https://kwvbfqqeubisunidtckx.supabase.co/functions/v1/bonus-hunt/obs-snapshot';
const type=document.body.dataset.type,root=document.getElementById('content'),statusEl=document.getElementById('status');
const money=v=>'$'+Number(v||0).toFixed(2),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function stats(items){return '<div class="stats">'+items.map(([a,b])=>'<div class="stat"><small>'+esc(a)+'</small><strong>'+esc(b)+'</strong></div>').join('')+'</div>'}
function tiles(items,empty){return items.length?'<div class="list">'+items.join('')+'</div>':'<p class="empty">'+esc(empty)+'</p>'}
function tile(title,detail){return '<div class="tile"><strong>'+esc(title)+'</strong><span>'+esc(detail)+'</span></div>'}
function playerLabel(slot,players){const m=String(slot||'').match(/^Player (\d+)$/);if(!m)return String(slot||'TBD');const p=players[Number(m[1])-1];return p?'@'+(typeof p==='string'?p:p.name||'Player')+(p&&p.game?' · '+p.game:''):'Player '+m[1]+' · Waiting'}
function renderTournament(d){
 const players=d.players||[],rounds=d.rounds||[];
 let out=stats([['ENTRIES',players.length+' / '+(d.limit||8)],['STATUS',d.open?'ENTRIES OPEN':'ENTRIES CLOSED'],['MATCHES',rounds.reduce((n,r)=>n+(r||[]).length,0)]]);
 if(players.length)out+=tiles(players.map((p,i)=>tile('PLAYER '+(i+1)+' · @'+(typeof p==='string'?p:p.name||'Player'),[(p&&p.game)||'',(p&&p.slotType)||'',p&&Number(p.buyIn)>0?'Buy-in '+money(p.buyIn):''].filter(Boolean).join(' · '))),'No players entered yet.');
 if(rounds.length)out+='<div class="rounds">'+rounds.map((r,i)=>'<div class="round"><h3>ROUND '+(i+1)+'</h3>'+((r||[]).map((m,j)=>'<div class="match"><b>MATCH '+(j+1)+'</b><br>'+esc(playerLabel(m.a,players))+'<br>vs<br>'+esc(playerLabel(m.b,players))+(m.winner?'<br><span class="winner">WINNER: '+esc(playerLabel(m.winner,players))+'</span>':'')+'</div>').join(''))+'</div>').join('')+'</div>';
 root.innerHTML=out;
}
function renderBonus(d){
 const h=d.hunt,e=d.entries||[],paid=e.filter(x=>x.opened),total=paid.reduce((n,x)=>n+Number(x.payout||0),0);
 let out=stats([['HUNT',h?.name||'NO ACTIVE HUNT'],['START BALANCE',h?money(h.startingBalance):'—'],['BONUSES',e.length],['TOTAL PAYOUT',money(total)],['SLOT CALLS',d.queueOn?'ON':'OFF']]);
 if(h)out+='<div class="tile"><strong>'+esc(h.name||'Bonus Hunt')+'</strong><span>Started '+esc(new Date(h.startedAt).toLocaleString())+'</span></div>';
 out+=tiles(e.map((x,i)=>tile((i+1)+'. '+x.game,'@'+x.viewer+' · '+x.type+' · Spin '+money(x.spinCost)+' · '+(x.opened?'Payout '+money(x.payout):'WAITING FOR PAYOUT'))),'No bonuses added yet.');
 out+=tiles((d.queue||[]).map((x,i)=>tile('QUEUE #'+(i+1)+' · @'+x.viewer,x.game)),'Bonus Hunt queue is empty.');
 root.innerHTML=out;
}
function renderCozies(d){
 const e=d.entries||[],paid=e.filter(x=>x.opened),total=paid.reduce((n,x)=>n+Number(x.payout||0),0);
 let out=stats([['START BALANCE',money(d.startingBalance)],['BONUSES',e.length],['TOTAL PAYOUT',money(total)],['SLOT CALLS',d.queueOn?'ON':'OFF']]);
 out+=tiles(e.map((x,i)=>tile((i+1)+'. '+x.game,'@'+x.viewer+' · '+x.type+' · Spin '+money(x.spinCost)+' · '+(x.opened?'Payout '+money(x.payout):'WAITING FOR PAYOUT'))),'No Cozies bonuses added yet.');
 out+=tiles((d.queue||[]).map((x,i)=>tile('QUEUE #'+(i+1)+' · @'+x.viewer,x.game)),'Cozies queue is empty.');
 root.innerHTML=out;
}
function renderWheel(d){
 const names=d.names||[],games=d.games||[],last=d.lastSpin||null;
 const wheel=(items,label)=>'<article class="wheel-card"><h2>'+label+'</h2><div class="obs-wheel" style="background:'+wheelGradient(items)+'"><span>'+esc(items.length+' ENTRIES')+'</span></div><div class="obs-wheel-list">'+(items.length?items.map((x,i)=>'<span>'+esc((i+1)+'. '+x)+'</span>').join(''):'<em>No entries yet</em>')+'</div></article>';
 const winner=last?'<div class="obs-wheel-winner"><small>LAST SPIN · '+esc(last.kind||'RESULT')+'</small><strong>'+(last.name?'👑 '+esc(last.name):'')+(last.name&&last.game?' <span>+</span> ':'')+(last.game?'🎰 '+esc(last.game):'')+'</strong><small>'+esc(last.at?new Date(last.at).toLocaleString():'')+'</small></div>':'<div class="obs-wheel-winner"><small>LAST SPIN</small><strong>READY TO SPIN</strong></div>';
 root.innerHTML=winner+'<div class="obs-wheel-pair">'+wheel(names,'🎡 NAMES WHEEL')+wheel(games,'🎰 GAMES WHEEL')+'</div>';
}
function wheelGradient(items){
 if(!items.length)return 'conic-gradient(#182b3f,#243e56,#182b3f)';
 const colors=['#1686c4','#29baff','#477e9d','#ff7628','#d96832','#f7a15d','#237cae','#e58a4b'];
 const step=360/items.length,stops=[];
 items.forEach((_,i)=>{stops.push(colors[i%colors.length]+' '+(i*step)+'deg',colors[i%colors.length]+' '+((i+1)*step)+'deg');});
 return 'conic-gradient('+stops.join(',')+')';
}
function renderGiveaway(d){
 const entries=d.entries||[],winners=d.winners||[];
 let out=stats([['STATUS',d.open?'ENTRIES OPEN':'ENTRIES PAUSED'],['KEYWORD',d.keyword?'!'+d.keyword:'—'],['ENTRIES',entries.length],['LATEST WINNER',d.winner?'@'+d.winner:'—']]);
 out+=tiles(entries.map((x,i)=>tile((i+1)+'. @'+x.name,x.subscriber?'SUBSCRIBER ENTRY':'ENTRY')),'No giveaway entries yet.');
 out+=tiles(winners.map((x,i)=>tile('🏆 '+(i+1)+'. @'+x.name,x.date||'WINNER')),'No winners drawn yet.');
 root.innerHTML=out;
}
async function refresh(){
 try{
  const r=await fetch(API+'?t='+Date.now(),{cache:'no-store'});
  if(!r.ok)throw new Error('Snapshot unavailable');
  const j=await r.json(),snap=j.snapshot||{},data=snap[type]||{};
  if(type==='tournament')renderTournament(data);
  else if(type==='bonus_hunt')renderBonus(data);
  else if(type==='cozies')renderCozies(data);
  else if(type==='wheel')renderWheel(data);
  else renderGiveaway(data);
  statusEl.textContent='LIVE · '+(snap.updated_at?new Date(snap.updated_at).toLocaleTimeString():'WAITING FOR FIRST SYNC');
 }catch(e){statusEl.textContent='RECONNECTING';root.innerHTML='<p class="empty">Waiting for Daniel’s manager page to sync live data. Keep the manager signed in and open.</p>';}
}
refresh();setInterval(refresh,2500);
